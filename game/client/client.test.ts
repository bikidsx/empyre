import { describe, expect, test } from "bun:test";
import { distance, length, normalize, scale, vec3, type Vec3 } from "../../shared/math/vec3";
import type { PlayerView } from "../../shared/net/codec";
import type { ServerMessage } from "../../shared/net/messages";
import { OFFICIAL_PLANETS, type PlanetSpec } from "../../shared/planet/catalog";
import { TOWN } from "../../shared/planet/clock";
import { World } from "../../shared/planet/world";
import { PlanetRoom } from "../../shared/room/room";
import type { Link } from "../../shared/room/resident";
import { Button, TICK_MS } from "../../shared/sim/constants";
import { knock } from "../../shared/sim/movement";
import { testSpec } from "../../shared/sim/testing";
import { flattenForward } from "../../shared/math/sphere";
import { Interpolator } from "./interpolation";
import { Session, type Status } from "./session";
import { TimeSync } from "./time-sync";
import { LocalTransport, type Transport } from "./transport";

/** A server and any number of browsers sharing one pretend clock, with a slow network between them. */
class Lab {
  time = 5_000_000;
  readonly room: PlanetRoom;
  private readonly queue: { at: number; run: () => void }[] = [];
  readonly statuses: Status[] = [];
  readonly heard: ServerMessage[] = [];
  readonly links: { link: Link; transport: Transport }[] = [];
  refuse = false;
  /** Connections open, but nothing ever comes of them. */
  dead = false;

  constructor(readonly spec: PlanetSpec, private readonly latency = 0, private readonly jitter = 0, crowd = 0) {
    this.room = new PlanetRoom({ spec, now: () => this.time, crowd });
  }

  later(run: () => void, ms: number): void {
    this.queue.push({ at: this.time + ms, run });
  }

  private delay(): number {
    return this.latency + Math.random() * this.jitter;
  }

  connect = (): Transport => {
    // Messages stay in order, as they do on a real connection.
    let up = 0;
    let down = 0;
    const transport: Transport = { send: () => {}, close: () => this.room.drop(link), onMessage: () => {}, onOpen: () => {}, onClose: () => {} };
    const link: Link = {
      send: (data) => {
        down = Math.max(down, this.time + this.delay());
        this.queue.push({ at: down, run: () => transport.onMessage(data) });
      },
      close: (code) => this.later(() => transport.onClose(code), this.latency),
      backlog: () => 0,
    };
    transport.send = (data) => {
      up = Math.max(up, this.time + this.delay());
      this.queue.push({ at: up, run: () => this.room.receive(link, data) });
    };
    this.links.push({ link, transport });
    if (this.dead) {
      transport.send = () => {};
      return transport;
    }
    if (this.refuse) this.later(() => transport.onClose(1006), 10);
    else this.later(() => transport.onOpen(), this.latency);
    return transport;
  };

  join(name = "Ada"): Session {
    return new Session({
      spec: this.spec, world: new World(this.spec), connect: this.connect, now: () => this.time,
      profile: { name, look: 0, token: `lab-token-for-${name}` },
      onStatus: (status) => this.statuses.push(status), onMessage: (message) => this.heard.push(message),
      wait: (run, ms) => this.later(run, ms),
    });
  }

  /** Runs everything for a while. `act` is called each step for each browser. */
  run(ms: number, act?: () => void): void {
    const end = this.time + ms;
    while (this.time < end) {
      this.time += TICK_MS;
      const due = this.queue.filter((q) => q.at <= this.time).sort((a, b) => a.at - b.at);
      for (const item of due) {
        this.queue.splice(this.queue.indexOf(item), 1);
        item.run();
      }
      act?.();
      this.room.advance();
    }
  }
}

const aim = (session: Session, out: Vec3 = vec3()): Vec3 =>
  flattenForward(out, session.prediction.body.forward, normalize(vec3(), session.prediction.body.position));

const walk = (session: Session, buttons: number = Button.Sprint, amount = 1) => () => {
  session.update(TICK_MS / 1000);
  session.step({ aim: aim(session), moveAngle: 0, moveAmount: amount, buttons });
};

const canyon = testSpec({ land: "canyons", life: "meadow", liquid: "water" }, "haven", 4);

describe("prediction", () => {
  test("running over rough ground, the browser and server agree without a single correction", () => {
    const lab = new Lab(canyon, 60);
    const session = lab.join();
    lab.run(600);
    const from = { ...session.prediction.body.position };
    lab.run(20_000, walk(session));
    expect(distance(from, session.prediction.body.position)).toBeGreaterThan(10);
    expect(session.prediction.corrections).toBe(0);
  });

  test("jumping and flying agree too, even on a jittery connection", () => {
    const lab = new Lab(canyon, 40, 50);
    const session = lab.join();
    lab.run(600);
    let i = 0;
    lab.run(15_000, () => {
      session.update(0.025);
      session.step({ aim: aim(session), moveAngle: Math.sin(i / 60), moveAmount: 1, buttons: i++ % 60 < 25 ? Button.Jump : 0 });
    });
    // A burst of late messages can cost a step now and then. It should be rare.
    expect(session.prediction.corrections).toBeLessThan(6);
  });

  test("you move at once, long before the server answers", () => {
    const lab = new Lab(canyon, 300);
    const session = lab.join();
    lab.run(1500);
    const from = { ...session.prediction.body.position };
    lab.run(200, walk(session));
    expect(distance(from, session.prediction.body.position)).toBeGreaterThan(0.6);
  });

  test("a shove from the server is accepted, and the picture eases instead of jumping", () => {
    const lab = new Lab(canyon, 50);
    const session = lab.join();
    lab.run(600);
    lab.run(500, walk(session, 0, 0));
    const r = lab.room.residents.get(session.id)!;
    knock(r.body, vec3(6, 6, 0));
    const drawn = vec3();
    const last = { ...session.prediction.body.position };
    let biggest = 0;
    lab.run(1500, () => {
      walk(session, 0, 0)();
      session.prediction.drawn(drawn, 0, session.clock, 0.025);
      biggest = Math.max(biggest, distance(drawn, last));
      Object.assign(last, drawn);
    });
    expect(session.prediction.corrections).toBeGreaterThan(0);
    expect(distance(session.prediction.body.position, r.body.position)).toBeLessThan(0.5);
    expect(biggest).toBeLessThan(0.9);
  });

  test("ammunition matches the server while shooting", () => {
    const lab = new Lab(OFFICIAL_PLANETS[2], 70);
    const session = lab.join();
    lab.run(600);
    let shots = 0;
    lab.run(5000, () => {
      session.update(0.025);
      if (session.step({ aim: aim(session), moveAngle: 0, moveAmount: 0, buttons: Button.Fire })) shots++;
    });
    lab.run(400, walk(session, 0, 0));
    const r = lab.room.residents.get(session.id)!;
    expect(shots).toBeGreaterThan(15);
    expect(session.prediction.arms.shots).toBe(r.arms.shots);
    expect(session.prediction.arms.guns).toEqual(r.arms.guns);
  });

  test("drawing between steps moves smoothly", () => {
    const lab = new Lab(canyon);
    const session = lab.join();
    lab.run(300);
    lab.run(1000, walk(session, 0));
    const a = session.prediction.drawn(vec3(), 0, session.clock, 0.001);
    const b = session.prediction.drawn(vec3(), 0.0125, session.clock, 0.001);
    const c = session.prediction.drawn(vec3(), 0.025, session.clock, 0.001);
    expect(distance(a, b)).toBeCloseTo(distance(b, c), 1);
    expect(distance(a, c)).toBeGreaterThan(0.08);
  });
});

describe("the connection", () => {
  test("a dropped connection comes back to the same place", () => {
    const lab = new Lab(canyon, 20);
    const session = lab.join();
    lab.run(400);
    lab.run(2000, walk(session));
    const { id } = session;
    const where = { ...session.prediction.body.position };
    const { link, transport } = lab.links[0];
    lab.room.drop(link);
    transport.onClose(1006);
    expect(session.status.is).toBe("reconnecting");
    lab.run(1500, walk(session, 0, 0));
    expect(session.status.is).toBe("playing");
    expect(session.id).toBe(id);
    expect(distance(where, session.prediction.body.position)).toBeLessThan(4);
  });

  test("a connection that dies without a word is noticed and replaced", () => {
    const lab = new Lab(canyon, 20);
    const session = lab.join();
    lab.run(1000, walk(session, 0, 0));
    const { id } = session;
    // The phone changed network. Nothing arrives any more, and nobody says so.
    lab.links[0].transport.onMessage = () => {};
    lab.run(4000, walk(session, 0, 0));
    expect(session.status.is).toBe("playing");
    lab.run(4000, walk(session, 0, 0));
    expect(lab.links).toHaveLength(2);
    expect(session.status.is).toBe("playing");
    expect(session.id).toBe(id);
  });

  test("a server that never answers doesn't hang for ever", () => {
    const lab = new Lab(canyon);
    lab.dead = true;
    const session = lab.join();
    lab.run(9000, () => session.update(TICK_MS / 1000));
    expect(session.status.is).toBe("reconnecting");
    lab.run(70_000, () => session.update(TICK_MS / 1000));
    expect(session.status).toMatchObject({ is: "ended", code: "lost" });
  });

  test("time with the page hidden isn't mistaken for a dead connection", () => {
    const lab = new Lab(canyon, 20);
    const session = lab.join();
    lab.run(1000, walk(session, 0, 0));
    lab.time += 60_000;
    session.update(0.1);
    expect(session.status.is).toBe("playing");
  });

  test("practising alone, you can walk away for an hour, and leaving stops the planet", async () => {
    let time = 1_000_000;
    const room = new PlanetRoom({ spec: canyon, now: () => time, idleLimits: false, crowd: 2 });
    const transport = new LocalTransport(room);
    const statuses: Status[] = [];
    const session = new Session({
      spec: canyon, world: room.world, connect: () => transport, now: () => time, onStatus: (s) => statuses.push(s),
      profile: { name: "Ada", look: 0, token: "practice-token-for-ada" },
    });
    await Bun.sleep(60);
    time += 60 * 60_000;
    await Bun.sleep(80);
    for (let i = 0; i < 41; i++) room.advance();
    await Bun.sleep(5);
    expect(session.status.is).toBe("playing");
    session.close();
    const { tick } = room;
    await Bun.sleep(80);
    expect(room.tick).toBe(tick);
  });

  test("a planet running in this browser stops when it sends you away", async () => {
    const room = new PlanetRoom({ spec: canyon, crowd: 0 });
    const session = new Session({
      spec: canyon, world: room.world, connect: () => new LocalTransport(room),
      profile: { name: "Ada", look: 0, token: "practice-token-for-ada" },
    });
    await Bun.sleep(40);
    const [me] = room.residents.values();
    me.link!.close(4002, "idle");
    await Bun.sleep(5);
    expect(session.status.is).toBe("ended");
    const { tick } = room;
    await Bun.sleep(80);
    expect(room.tick).toBe(tick);
  });

  test("it gives up after several failures and says so plainly", () => {
    const lab = new Lab(canyon);
    lab.refuse = true;
    const session = lab.join();
    lab.run(25_000);
    expect(session.status).toMatchObject({ is: "ended", code: "lost" });
  });

  test("being refused for a reason isn't retried", () => {
    const lab = new Lab(canyon);
    const session = lab.join("!");
    lab.run(3000);
    expect(session.status).toMatchObject({ is: "ended", code: "name" });
    expect(lab.links).toHaveLength(1);
  });

  test("a full planet puts you in orbit, then lands you", () => {
    const lab = new Lab({ ...canyon, capacity: 1 });
    const first = lab.join("Ada");
    lab.run(300);
    const second = lab.join("Bo");
    lab.run(500, () => second.update(0.025));
    expect(second.status).toEqual({ is: "orbit", place: 1 });
    expect(second.others.sample().size).toBe(1);
    first.close();
    lab.run(14_000, () => second.update(0.025));
    expect(second.status.is).toBe("playing");
  });
});

describe("other people", () => {
  const view = (id: number, metres: number): PlayerView => {
    const d = normalize(vec3(), vec3(metres / 60, 0.2, 1));
    return { id, position: scale(vec3(), d, 60), forward: vec3(1, 0, 0), pitch: 0, flags: 1, weapon: 7, action: 0, condition: 1 };
  };

  test("move smoothly between updates", () => {
    const others = new Interpolator();
    let now = 0;
    const seen: number[] = [];
    for (let tick = 0; tick < 200; tick += 1) {
      now += 25;
      if (tick % 4 === 0) others.add({ tick, ack: 0, self: null, players: [view(1, tick * 0.2)] }, now);
      others.advance(0.025, now);
      const p = others.sample().get(1);
      if (p && tick > 60) seen.push(p.position.x);
    }
    const steps = seen.slice(1).map((x, i) => x - seen[i]);
    const average = steps.reduce((a, b) => a + b) / steps.length;
    for (const step of steps) expect(Math.abs(step - average)).toBeLessThan(average * 0.5);
    const speed = length(others.sample().get(1)!.velocity);
    expect(speed).toBeGreaterThan(5);
    expect(speed).toBeLessThan(8.1);
  });

  test("a respawn isn't drawn as a dash across the planet", () => {
    const others = new Interpolator();
    others.add({ tick: 4, ack: 0, self: null, players: [view(1, 0)] }, 100);
    others.add({ tick: 8, ack: 0, self: null, players: [view(1, 40)] }, 200);
    for (let now = 200; now < 400; now += 16) others.advance(0.016, now);
    expect(length(others.sample().get(1)!.velocity)).toBe(0);
  });

  test("the delay grows on an uneven connection and shrinks again", () => {
    const others = new Interpolator();
    let now = 0;
    for (let i = 0; i < 40; i++) others.add({ tick: i * 2, ack: 0, self: null, players: [] }, (now += 50));
    const calm = others.delay;
    for (let i = 40; i < 80; i++) others.add({ tick: i * 2, ack: 0, self: null, players: [] }, (now += i % 2 ? 130 : 1));
    expect(others.delay).toBeGreaterThan(calm + 1);
    for (let i = 80; i < 400; i++) others.add({ tick: i * 2, ack: 0, self: null, players: [] }, (now += 50));
    expect(others.delay).toBeLessThan(calm + 0.7);
  });

  test("a shot at a running target hits through 80 ms of delay", () => {
    const lab = new Lab(testSpec({ land: "ruins" }, "warzone"), 80);
    lab.room.world.colliders.length = 0;
    const [ada, bo] = [lab.join("Ada"), lab.join("Bo")];
    lab.run(800);
    const [a, b] = [lab.room.residents.get(ada.id)!, lab.room.residents.get(bo.id)!];
    lab.room.standAt(a, TOWN, vec3(0, 1, 0));
    lab.room.standAt(b, normalize(vec3(), vec3(-0.12, 0.42, 0.98)), vec3(1, 0, 0));
    a.protectedUntil = b.protectedUntil = 0;
    lab.run(3500, () => {
      bo.update(0.025);
      bo.step({ aim: aim(bo), moveAngle: 0, moveAmount: 1, buttons: 0 });
      ada.update(0.025);
      const target = ada.others.sample().get(bo.id);
      if (!target) return;
      const eye = scale(vec3(), ada.prediction.body.position, (length(ada.prediction.body.position) + 1.55) / length(ada.prediction.body.position));
      const chest = scale(vec3(), target.position, (length(target.position) + 1) / length(target.position));
      const look = normalize(vec3(), vec3(chest.x - eye.x, chest.y - eye.y, chest.z - eye.z));
      ada.step({ aim: look, moveAngle: 0, moveAmount: 0, buttons: Button.Fire | Button.Focus, });
    });
    const hits = lab.heard.filter((m) => m.t === "hit").length;
    expect(hits).toBeGreaterThan(5);
  });
});

describe("the shared clock", () => {
  test("lands within a few milliseconds of the server, even with uneven delays", () => {
    let now = 0;
    const sync = new TimeSync(() => now);
    const ahead = 123_456;
    for (let i = 0; i < 30; i++) {
      const sent = now;
      const there = 20 + Math.random() * 60;
      const back = 20 + Math.random() * 60;
      const serverTime = sent + there + ahead;
      now += there + back;
      sync.pong(sent, serverTime);
      now += 1000;
    }
    expect(Math.abs(sync.serverTime() - (now + ahead))).toBeLessThan(25);
    expect(sync.ping).toBeGreaterThan(40);
  });
});
