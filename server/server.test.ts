import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeSnapshot, encodeInputs, type Snapshot } from "../shared/net/codec";
import { PROTOCOL_VERSION, type ServerMessage } from "../shared/net/messages";
import { distance } from "../shared/math/vec3";
import { OFFICIAL_PLANETS } from "../shared/planet/catalog";
import { encodeRecipe } from "../shared/planet/recipe";
import type { PlanetRoom } from "../shared/room/room";
import { FakeLink } from "../shared/room/testing";
import { neighbourhood, visitorAddress } from "./address";
import { ReportFile, startServer, type GameServer } from "./app";
import { readConfig } from "./config";
import { Galaxy } from "./galaxy";

const folder = mkdtempSync(join(tmpdir(), "empyre-"));
const reportFile = join(folder, "reports.jsonl");
let game: GameServer;
let url: string;

beforeAll(() => {
  game = startServer({ ...readConfig({}), port: 0, hostname: "127.0.0.1", maxPerAddress: 5, reportFile });
  url = `127.0.0.1:${game.server.port}`;
});
afterAll(async () => {
  await game.stop();
  rmSync(folder, { recursive: true });
});

class Browser {
  readonly messages: ServerMessage[] = [];
  readonly snapshots: Snapshot[] = [];
  readonly socket: WebSocket;
  closed: { code: number; reason: string } | null = null;

  constructor(readonly name: string, planet = "first-light") {
    this.socket = new WebSocket(`ws://${url}/play`);
    this.socket.binaryType = "arraybuffer";
    this.socket.onopen = () => this.say({
      t: "join", version: PROTOCOL_VERSION, planet, name, look: 1, token: `integration-token-${name}`, adult: true,
    });
    this.socket.onmessage = ({ data }) => {
      if (typeof data === "string") this.messages.push(JSON.parse(data));
      else this.snapshots.push(decodeSnapshot(data as ArrayBuffer)!);
    };
    this.socket.onclose = ({ code, reason }) => void (this.closed = { code, reason });
  }

  say(message: object): void {
    this.socket.send(JSON.stringify(message));
  }

  find<T extends ServerMessage["t"]>(type: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.messages.findLast((m): m is Extract<ServerMessage, { t: T }> => m.t === type);
  }

  async gets<T extends ServerMessage["t"]>(type: T): Promise<Extract<ServerMessage, { t: T }>> {
    return until(() => this.find(type));
  }
}

/** Visits a planet that must be there. */
function awake(galaxy: Galaxy, ref: string): PlanetRoom {
  const room = galaxy.visit(ref);
  if (typeof room === "string") throw new Error(`Couldn't visit ${ref}: ${room}`);
  return room;
}

async function until<T>(check: () => T | undefined | null | false, ms = 3000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const value = check();
    if (value) return value;
    if (performance.now() > end) throw new Error("Timed out waiting");
    await Bun.sleep(10);
  }
}

describe("over a real connection", () => {
  test("two people land, see each other move, and talk", async () => {
    const [ada, bo] = [new Browser("Ada"), new Browser("Bo")];
    const me = await ada.gets("welcome");
    const them = await bo.gets("welcome");
    expect(me.planet).toBe("first-light");

    const start = (await until(() => bo.snapshots.at(-1)?.self))!.body.position;
    for (let seq = 1; seq <= 40; seq++) {
      bo.socket.send(encodeInputs(0, [{ seq, aim: { x: 1, y: 0, z: 0 }, moveAngle: 0, moveAmount: 1, buttons: 0 }]));
      await Bun.sleep(12);
    }
    await until(() => (bo.snapshots.at(-1)?.ack ?? 0) >= 40);
    expect(distance(start, bo.snapshots.at(-1)!.self!.body.position)).toBeGreaterThan(2);
    expect(ada.snapshots.some((s) => s.players.some((p) => p.id === them.id))).toBe(true);

    bo.say({ t: "chat", text: "nice sunset" });
    const heard = await until(() => ada.find("chat"));
    expect(heard).toEqual({ t: "chat", from: them.id, text: "nice sunset" });
    ada.socket.close();
    bo.socket.close();
  });

  test("a planet code opens that planet, and a wrong one is refused", async () => {
    const lost = new Browser("Lost", "no-such-planet");
    expect((await lost.gets("error")).code).toBe("planet");
    await until(() => lost.closed);
    expect(lost.closed?.code).toBe(4004);
  });

  test("reports are written to disk", async () => {
    const [ada, bo] = [new Browser("Cy"), new Browser("Di")];
    const { id } = await bo.gets("welcome");
    await ada.gets("welcome");
    ada.say({ t: "report", target: id, reason: "scam" });
    await ada.gets("notice");
    const line = await until(() => {
      try {
        return readFileSync(reportFile, "utf8").trim();
      } catch {
        return null;
      }
    });
    expect(JSON.parse(line)).toMatchObject({ reason: "scam", planet: "first-light", target: { name: "Di" } });
    ada.socket.close();
    bo.socket.close();
  });

  test("the ping gives the server's clock", async () => {
    const ada = new Browser("Eve");
    await ada.gets("welcome");
    ada.say({ t: "ping", at: 123 });
    const pong = await ada.gets("pong");
    expect(pong.at).toBe(123);
    expect(Math.abs(pong.time - Date.now())).toBeLessThan(500);
    ada.socket.close();
  });

  test("someone flooding the server is cut off, others carry on", async () => {
    const [flooder, calm] = [new Browser("Flood"), new Browser("Calm")];
    await flooder.gets("welcome");
    await calm.gets("welcome");
    for (let i = 0; i < 1000; i++) flooder.say({ t: "ping", at: i });
    await until(() => flooder.closed);
    expect(flooder.closed?.code).toBe(4008);
    const seen = calm.snapshots.length;
    await until(() => calm.snapshots.length > seen + 3);
    calm.socket.close();
  });

  test("one address can only open so many connections", async () => {
    await Bun.sleep(100);
    const crowd = Array.from({ length: 8 }, (_, i) => new Browser(`Many ${i}`));
    await until(() => crowd.filter((b) => b.closed).length >= 3);
    expect(crowd.filter((b) => b.find("welcome")).length).toBeLessThanOrEqual(5);
    crowd.forEach((b) => b.socket.close());
    await Bun.sleep(100);
  });
});

describe("web pages", () => {
  test("the planet list counts people, never bots", async () => {
    await Bun.sleep(50);
    const { planets } = (await (await fetch(`http://${url}/planets`)).json()) as { planets: { id: string; people: number }[] };
    expect(planets.map((p) => p.id)).toEqual(["first-light", "halfdark", "crater-nine"]);
    const room = awake(game.galaxy, "first-light");
    expect(room.residents.size).toBeGreaterThan(room.people);
    expect(planets[0].people).toBe(room.people);
  });

  test("health works and unknown pages don't", async () => {
    expect(((await (await fetch(`http://${url}/health`)).json()) as { ok: boolean }).ok).toBe(true);
    expect((await fetch(`http://${url}/etc/passwd`)).status).toBe(404);
    expect((await fetch(`http://${url}/play`)).status).toBe(426);
  });

  test("only listed sites may connect when a list is set", async () => {
    const strict = startServer({ ...readConfig({ ALLOWED_ORIGINS: "https://empyre.example" }), port: 0, hostname: "127.0.0.1", reportFile });
    const ask = (origin?: string) =>
      fetch(`http://127.0.0.1:${strict.server.port}/play`, { headers: origin ? { origin } : {} }).then((r) => r.status);
    expect(await ask("https://evil.example")).toBe(403);
    expect(await ask()).toBe(403);
    expect(await ask("https://empyre.example")).toBe(426);
    await strict.stop();
  });
});

test("one address can't keep opening new planets to wear the server out", async () => {
  const small = startServer({ ...readConfig({ JOINS_PER_MINUTE: "3" }), port: 0, hostname: "127.0.0.1", reportFile });
  const ask = () => fetch(`http://127.0.0.1:${small.server.port}/play`).then((r) => r.status);
  expect([await ask(), await ask(), await ask(), await ask()]).toEqual([426, 426, 426, 429]);
  await small.stop();
});

describe("planets waking and sleeping", () => {
  test("an empty planet sleeps after 30 seconds and can be woken", () => {
    let time = 0;
    const galaxy = new Galaxy({ maxPlanets: 5, now: () => time });
    galaxy.visit("halfdark");
    expect(galaxy.size).toBe(1);
    for (let i = 0; i < 40; i++) {
      time += 1000;
      galaxy.step();
    }
    expect(galaxy.size).toBe(0);
    awake(galaxy, "halfdark");
  });

  const code = (seed: number) => encodeRecipe({ ...OFFICIAL_PLANETS[0].recipe, seed });
  const visitor = (n: number) => ({
    t: "join", version: PROTOCOL_VERSION, planet: "", name: `Visitor ${n}`, look: 0, token: `galaxy-test-token-${n}`, adult: true,
  });

  test("there is a limit on planets awake at once, but official ones always open", () => {
    const galaxy = new Galaxy({ maxPlanets: 2 });
    for (const n of [1, 2]) awake(galaxy, code(n)).receive(new FakeLink(), JSON.stringify(visitor(n)));
    expect(galaxy.visit(code(3))).toBe("full");
    awake(galaxy, code(1));
    for (const { id } of OFFICIAL_PLANETS) awake(galaxy, id);
    expect(galaxy.visit("nowhere")).toBe("unknown");
  });

  test("an empty planet makes way for one someone wants to visit", () => {
    let time = 0;
    const galaxy = new Galaxy({ maxPlanets: 2, now: () => time });
    awake(galaxy, code(1)).receive(new FakeLink(), JSON.stringify(visitor(1)));
    awake(galaxy, code(2));
    time += 1000;
    galaxy.step();
    awake(galaxy, code(3));
    expect(galaxy.size).toBe(2);
    expect(awake(galaxy, code(1)).people).toBe(1);
  });

  test("when a planet breaks, everyone on it and waiting for it is let go", () => {
    const galaxy = new Galaxy({ maxPlanets: 5 });
    const war = awake(galaxy, "crater-nine");
    const links = Array.from({ length: 24 }, (_, n) => {
      const link = new FakeLink();
      // A real socket tells the room as soon as it closes.
      link.close = (_code, reason) => {
        link.closed = reason;
        war.drop(link);
      };
      war.receive(link, JSON.stringify(visitor(n)));
      return link;
    });
    expect(war.waiting).toHaveLength(8);
    war.advance = () => {
      throw new Error("test failure, expected");
    };
    const { error } = console;
    console.error = () => {};
    galaxy.step();
    console.error = error;
    expect(links.filter((link) => link.closed === null)).toHaveLength(0);
  });

  test("a planet that breaks is closed without taking the others down", () => {
    const galaxy = new Galaxy({ maxPlanets: 5 });
    const broken = awake(galaxy, "first-light");
    galaxy.visit("halfdark");
    broken.advance = () => {
      throw new Error("test failure, expected");
    };
    const { error } = console;
    console.error = () => {};
    galaxy.step();
    console.error = error;
    expect(galaxy.size).toBe(1);
  });
});

test("settings fall back safely when they're nonsense", () => {
  expect(readConfig({ PORT: "abc", MAX_PLANETS: "-4" })).toMatchObject({ port: 4100, maxPlanets: 200 });
  expect(readConfig({ PORT: "9000", ALLOWED_ORIGINS: " https://a.example , https://b.example " })).toMatchObject({
    port: 9000, origins: ["https://a.example", "https://b.example"],
  });
});

describe("telling visitors apart", () => {
  const from = (headers: Record<string, string>, settings: { addressHeader?: string; proxies?: number }) =>
    visitorAddress(new Headers(headers), "10.0.0.1", { addressHeader: null, proxies: 0, ...settings });

  test("headers are ignored unless the settings say to trust them", () => {
    expect(from({ "x-forwarded-for": "6.6.6.6", "fly-client-ip": "6.6.6.6" }, {})).toBe("10.0.0.1");
  });

  test("with proxies in front, only what they added is believed", () => {
    const headers = { "x-forwarded-for": "6.6.6.6, 203.0.113.9, 198.51.100.2" };
    expect(from(headers, { proxies: 1 })).toBe("198.51.100.2");
    expect(from(headers, { proxies: 2 })).toBe("203.0.113.9");
  });

  test("a host's own header wins", () => {
    expect(from({ "fly-client-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" }, { addressHeader: "fly-client-ip", proxies: 1 })).toBe("203.0.113.9");
  });

  test("one IPv6 network counts as one place", () => {
    expect(neighbourhood("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(neighbourhood("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(neighbourhood("2001:db8:1:3::1")).not.toBe(neighbourhood("2001:db8:1:2::1"));
    expect(neighbourhood("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(neighbourhood("::1")).toBe("0:0:0:0::/64");
  });

  test("the server says what address it sees, so the settings can be checked", async () => {
    expect(await (await fetch(`http://${url}/whoami`)).json()).toEqual({ address: "127.0.0.1" });
  });
});

test("a full report file is set aside instead of growing for ever", async () => {
  const file = join(folder, "small.jsonl");
  await Bun.write(file, "x".repeat(300));
  const reports = new ReportFile(file, 200);
  const report = { time: 1, planet: "first-light", reason: "scam", reporter: { name: "A", token: "a" }, target: { name: "B", token: "b" }, chat: [] } as const;
  const { warn } = console;
  console.warn = () => {};
  await Promise.all([reports.add({ ...report, chat: [] }), reports.add({ ...report, chat: [], time: 2 })]);
  console.warn = warn;
  expect(readFileSync(`${file}.old`, "utf8")).toHaveLength(300);
  expect(readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line).time)).toEqual([1, 2]);
});
