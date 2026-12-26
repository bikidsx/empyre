import { describe, expect, test } from "bun:test";
import { Rng } from "../math/rng";
import { distance, length, normalize, scale, vec3 } from "../math/vec3";
import { encodeInputs } from "../net/codec";
import { OFFICIAL_PLANETS } from "../planet/catalog";
import { TOWN } from "../planet/clock";
import { offset } from "../planet/layout";
import { SPRINT_SPEED, Button, TICK_RATE } from "../sim/constants";
import { testSpec } from "../sim/testing";
import { FakeLink, opposite, TestRoom } from "./testing";

const [hub] = OFFICIAL_PLANETS;
const haven = testSpec({}, "haven");

describe("the 50-person limit", () => {
  test("the 51st person waits in orbit, and lands when someone leaves", () => {
    const t = new TestRoom(haven);
    const links = Array.from({ length: 52 }, (_, i) => t.join(`Person ${i}`));
    expect(t.room.residents.size).toBe(50);
    expect(links[49].last("welcome")).toBeDefined();
    expect(links[50].last("welcome")).toBeUndefined();
    expect(links[50].last("orbit")?.place).toBe(1);
    expect(links[51].last("orbit")?.place).toBe(2);

    t.room.drop(links[0]);
    t.run(13 * TICK_RATE);
    expect(links[50].last("welcome")).toBeDefined();
    expect(links[51].last("orbit")?.place).toBe(1);
    expect(t.room.residents.size).toBe(50);
  });

  test("the planet never holds more than 50, whatever happens", () => {
    const t = new TestRoom(haven, { crowd: 30 });
    const links: FakeLink[] = [];
    for (let i = 0; i < 90; i++) {
      links.push(t.join(`Person ${i}`));
      if (i % 7 === 3) t.room.drop(links[i - 2]);
      t.run(5);
      expect(t.room.residents.size).toBeLessThanOrEqual(50);
    }
    t.run(20 * TICK_RATE, () => expect(t.room.residents.size).toBeLessThanOrEqual(50));
  });

  test("people waiting in orbit can watch, and leaving the queue moves others up", () => {
    const t = new TestRoom(haven);
    for (let i = 0; i < 50; i++) t.join(`Person ${i}`);
    const [a, b] = [t.join("Waiter"), t.join("Waitress")];
    t.run(16);
    const view = a.snapshots.at(-1)!;
    expect(view.self).toBeNull();
    expect(view.players).toHaveLength(50);
    t.room.drop(a);
    expect(b.last("orbit")?.place).toBe(1);
  });

  test("bots make way for people", () => {
    const t = new TestRoom({ ...haven, capacity: 10 }, { crowd: 10 });
    expect(t.room.residents.size).toBe(10);
    for (let i = 0; i < 10; i++) expect(t.join(`Person ${i}`).last("welcome")).toBeDefined();
    expect(t.room.people).toBe(10);
    expect(t.room.residents.size).toBe(10);
    expect(t.join("Late").last("orbit")?.place).toBe(1);
  });

  test("a deathmatch planet holds 16", () => {
    const t = new TestRoom(OFFICIAL_PLANETS[2]);
    for (let i = 0; i < 17; i++) t.join(`Person ${i}`);
    expect(t.room.residents.size).toBe(16);
  });
});

describe("arriving", () => {
  const refusal = (extra: Parameters<TestRoom["join"]>[1], name = "Ada") => {
    const link = new TestRoom(haven).join(name, extra);
    return { code: link.last("error")?.code, closed: link.closed !== null, landed: link.last("welcome") !== undefined };
  };

  test("anyone who hasn't said they're 18 is turned away", () => {
    expect(refusal({ adult: false })).toEqual({ code: "adult", closed: true, landed: false });
  });

  test("old versions and bad names are turned away with a reason", () => {
    expect(refusal({ version: 0 }).code).toBe("version");
    expect(refusal({}, "!!").code).toBe("name");
  });

  test("two people with the same name can be told apart", () => {
    const t = new TestRoom(haven);
    t.join("Ada");
    const second = t.join("ada", { token: "somebody-else-entirely" });
    expect(t.room.residents.get(second.last("welcome")!.id)!.name).toBe("ada 2");
  });

  test("a name that only looks the same gets a number too", () => {
    const t = new TestRoom(haven);
    t.land("Ada");
    expect(t.land("Ad\u0430").r.name).toBe("Ad\u0430 2");
    expect(t.join("A.d.a", { token: "another-private-token" }).last("welcome")!.people.at(-1)!.name).toBe("A.d.a 3");
  });

  test("a guessable token can't be used to take over someone's place", () => {
    const t = new TestRoom(haven);
    t.join("Ada", { token: "abc" });
    const thief = t.join("Eve", { token: "abc" });
    expect(t.room.people).toBe(2);
    expect(thief.last("welcome")?.people.map((p) => p.name)).toEqual(["Ada", "Eve"]);
  });

  test("everyone hears about arrivals and departures", () => {
    const t = new TestRoom(haven);
    const ada = t.join("Ada");
    const bo = t.join("Bo");
    expect(ada.last("joined")?.person).toMatchObject({ name: "Bo", bot: false });
    expect(bo.last("welcome")?.people.map((p) => p.name)).toEqual(["Ada", "Bo"]);
    t.room.drop(bo);
    t.run(13 * TICK_RATE);
    expect(ada.last("left")?.id).toBe(bo.last("welcome")!.id);
  });

  test("messages before joining are ignored", () => {
    const t = new TestRoom(haven);
    const link = new FakeLink();
    t.say(link, { t: "chat", text: "hello?" });
    t.room.receive(link, encodeInputs(1, [{ seq: 1, aim: vec3(1, 0, 0), moveAngle: 0, moveAmount: 1, buttons: 0 }]));
    t.room.receive(link, "not json");
    t.room.receive(link, new Uint8Array([9, 9, 9]));
    expect(link.messages).toHaveLength(0);
  });

  test("a person who drops off gets the same place back within 12 seconds", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    t.room.drop(link);
    t.run(5 * TICK_RATE);
    const again = t.join("Ada");
    expect(again.last("welcome")?.id).toBe(r.id);
    t.run(20 * TICK_RATE);
    expect(t.room.residents.get(r.id)).toBe(r);
  });

  test("leaving on purpose frees your place at once, and everyone hears", () => {
    const t = new TestRoom(testSpec({}, "warzone"));
    const crowd = Array.from({ length: t.room.spec.capacity }, (_, i) => t.join(`Person ${i}`));
    const ada = t.join("Ada");
    expect(ada.last("orbit")?.place).toBe(1);
    const { id } = crowd[0].last("welcome")!;
    t.say(crowd[0], { t: "leave" });
    expect(ada.last("welcome")).toBeDefined();
    expect(crowd[1].all("left").map((m) => m.id)).toContain(id);
    // The connection closing afterwards changes nothing.
    t.room.drop(crowd[0]);
    expect(t.room.people).toBe(t.room.spec.capacity);
  });

  test("leaving the queue on purpose moves everyone up", () => {
    const t = new TestRoom(testSpec({}, "warzone"));
    for (let i = 0; i < t.room.spec.capacity; i++) t.join(`Person ${i}`);
    const [ada, bo] = [t.join("Ada"), t.join("Bo")];
    t.say(ada, { t: "leave" });
    expect(bo.last("orbit")?.place).toBe(1);
  });

  test("opening a second tab moves you there and closes the first", () => {
    const t = new TestRoom(haven);
    const first = t.join("Ada");
    const second = t.join("Ada");
    expect(first.closed).toBe("busy");
    expect(second.last("welcome")).toBeDefined();
    expect(t.room.people).toBe(1);
    t.room.drop(first);
    t.run(20 * TICK_RATE);
    expect(t.room.people).toBe(1);
  });

  test("losing your connection in orbit doesn't lose your place in line", () => {
    const t = new TestRoom(testSpec({}, "warzone"));
    const crowd = Array.from({ length: t.room.spec.capacity }, (_, i) => t.join(`Person ${i}`));
    const ada = t.join("Ada");
    const bo = t.join("Bo");
    const again = t.join("Ada");
    expect(ada.closed).toBe("busy");
    expect(again.last("orbit")?.place).toBe(1);
    expect(bo.last("orbit")?.place).toBe(2);
    t.room.drop(ada);
    expect(t.room.waiting).toHaveLength(2);
    t.room.remove([...t.room.residents.values()][0]);
    t.run(41);
    expect(again.last("welcome")).toBeDefined();
    expect(ada.last("welcome")).toBeUndefined();
    expect([...t.room.residents.values()].filter((r) => r.name.startsWith("Ada"))).toHaveLength(1);
    expect(crowd).toHaveLength(t.room.spec.capacity);
  });

  test("the planet knows when nobody is left", () => {
    const t = new TestRoom(haven, { crowd: 5 });
    expect(t.room.deserted).toBe(true);
    const link = t.join("Ada");
    expect(t.room.deserted).toBe(false);
    t.room.drop(link);
    t.run(13 * TICK_RATE);
    expect(t.room.deserted).toBe(true);
  });
});

describe("people who wander off", () => {
  test("give up their place after three minutes if someone is waiting", () => {
    const t = new TestRoom({ ...haven, capacity: 2 });
    const [idle, busy] = [t.join("Idle"), t.join("Busy")];
    const next = t.join("Next");
    const seconds = (n: number, act: () => void) => {
      for (let i = 0; i < n; i++) {
        t.time += 960;
        act();
        t.run(1);
        if (i % 2 === 0) t.run(40 - (t.room.tick % 40));
      }
    };
    seconds(60, () => t.input(busy, { moveAmount: 1 }));
    expect(idle.closed).toBeNull();
    seconds(90, () => t.input(busy, { moveAmount: 1 }));
    expect(idle.last("error")?.code).toBe("idle");
    expect(busy.closed).toBeNull();
    expect(next.last("welcome")).toBeDefined();
  });

  test("can rest much longer when nobody needs the place", () => {
    const t = new TestRoom(haven);
    const idle = t.join("Idle");
    t.run(1);
    t.time += 10 * 60_000;
    t.run(41);
    expect(idle.closed).toBeNull();
    t.time += 6 * 60_000;
    t.run(41);
    expect(idle.closed).toBe("idle");
  });

  test("looking around or chatting counts as being there", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    t.time += 14 * 60_000;
    t.say(link, { t: "chat", text: "still here" });
    t.run(41);
    t.time += 14 * 60_000;
    t.input(link, { aim: vec3(0, 1, 0) });
    t.run(41);
    expect(t.room.residents.get(r.id)).toBe(r);
  });
});

describe("the server is in charge", () => {
  test("normal inputs move you at normal speed", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    t.put(r, TOWN);
    const from = { ...r.body.position };
    t.run(TICK_RATE, () => t.input(link, { moveAmount: 1, buttons: Button.Sprint }));
    expect(distance(from, r.body.position)).toBeGreaterThan(SPRINT_SPEED - 1.5);
    expect(distance(from, r.body.position)).toBeLessThan(SPRINT_SPEED + 0.5);
  });

  test("sending inputs five times too fast doesn't make you faster", () => {
    const travelled = (perTick: number) => {
      const t = new TestRoom(testSpec({ land: "ruins" }));
      const { link, r } = t.land("Speedy");
      t.put(r, vec3(0, 1, 0.1));
      let path = 0;
      let last = { ...r.body.position };
      t.run(3 * TICK_RATE, () => {
        for (let i = 0; i < perTick; i++) t.input(link, { moveAmount: 1, buttons: Button.Sprint });
        path += distance(last, r.body.position);
        last = { ...r.body.position };
      });
      return path;
    };
    expect(travelled(5)).toBeLessThan(travelled(1) * 1.12);
  });

  test("replayed and out-of-order inputs are ignored", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    const step = (seq: number) => ({ seq, aim: vec3(1, 0, 0), moveAngle: 0, moveAmount: 1, buttons: 0 });
    t.room.receive(link, encodeInputs(1, [step(5), step(6)]));
    t.room.receive(link, encodeInputs(1, [step(5), step(6)]));
    t.room.receive(link, encodeInputs(1, [step(2)]));
    expect(r.queue).toHaveLength(2);
    t.run(3);
    expect(r.lastSeq).toBe(6);
    t.room.receive(link, encodeInputs(1, [step(4)]));
    expect(r.queue).toHaveLength(0);
  });

  test("cutting your connection in mid-air doesn't leave you hanging there", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    t.put(r, TOWN);
    t.run(30, () => t.input(link, { buttons: Button.Jump }));
    expect(r.body.grounded).toBe(false);
    t.run(4 * TICK_RATE);
    expect(r.body.grounded).toBe(true);
  });
});

describe("time runs at the same speed for everyone", () => {
  /** Sends 40 inputs a second in bunches, and returns how many Sidearm shots came out in a minute. */
  const shotsFired = (every: number, perBunch: number) => {
    const t = new TestRoom(testSpec({}, "warzone"));
    const { link, r } = t.land("Ada");
    let shots = 0;
    let last = r.arms.shots;
    t.run(60 * TICK_RATE, (i) => {
      r.vitals.health = 100;
      if (i % every === 0) for (let n = 0; n < perBunch; n++) t.input(link, { aim: { ...r.up }, buttons: Button.Fire });
      shots += r.arms.shots - last;
      last = r.arms.shots;
    });
    return shots;
  };

  test("going quiet and then sending everything at once gains nothing", () => {
    const honest = shotsFired(1, 1);
    for (const every of [10, 12, 14, 16, 18, 20, 24]) expect(shotsFired(every, 10)).toBeLessThanOrEqual(honest * 1.02);
  });

  test("sending fewer inputs doesn't make you fall slowly", () => {
    const fall = (every: number) => {
      const t = new TestRoom(haven);
      const { link, r } = t.land("Ada");
      t.put(r, TOWN);
      r.moveTo(scale(vec3(), r.body.position, 1 + 14 / length(r.body.position)), r.body.forward, 1);
      r.body.grounded = false;
      let ticks = 0;
      while (!r.body.grounded && ticks < 1000) t.run(1, () => void (ticks++ % every === 0 && t.input(link, {})));
      return ticks;
    };
    const honest = fall(1);
    for (const every of [2, 6, 9]) expect(fall(every)).toBeLessThan(honest + 14);
  });

  test("the lag from one network hiccup goes away again", () => {
    for (const stall of [16, 20, 40, 80]) {
      const t = new TestRoom(haven);
      const { link, r } = t.land("Ada");
      t.run(40, () => t.input(link, {}));
      t.run(stall);
      for (let n = 0; n < stall; n++) t.input(link, {});
      t.run(3 * TICK_RATE, () => t.input(link, {}));
      expect(r.queue.length).toBeLessThanOrEqual(3);
    }
  });

  test("ordinary jitter never costs a step, even right after landing", () => {
    /** Walks for five seconds. Messages arrive in order, but up to `jitter` ticks late. */
    const walk = (jitter: number) => {
      const rng = new Rng(9);
      const t = new TestRoom(haven);
      const { link, r } = t.land("Ada");
      t.put(r, TOWN);
      t.run(30);
      let sent = 0;
      let arrived = 0;
      const due: number[] = [];
      t.run(240, (tick) => {
        if (tick < 200) due[sent++] = Math.max(due[sent - 2] ?? 0, tick + Math.floor(rng.next() * (jitter + 1)));
        while (arrived < sent && due[arrived] <= tick) {
          arrived++;
          t.input(link, { moveAmount: 1 });
        }
      });
      return { ...r.body.position };
    };
    for (const jitter of [2, 4, 6]) expect(distance(walk(0), walk(jitter))).toBeLessThan(1e-9);
  });

  test("a short hiccup costs nothing: every step still counts", () => {
    /** Always 70 inputs over 70 ticks. Eight of them may arrive late, all together. */
    const walk = (late: boolean) => {
      const t = new TestRoom(haven);
      const { link, r } = t.land("Ada");
      t.put(r, TOWN);
      const go = () => t.input(link, { moveAmount: 1 });
      t.run(20, go);
      t.run(8, late ? undefined : go);
      if (late) for (let n = 0; n < 8; n++) go();
      t.run(42, go);
      return { ...r.body.position };
    };
    expect(distance(walk(false), walk(true))).toBeLessThan(1e-9);
  });
});

describe("what gets sent", () => {
  test("people over the horizon are left out, people nearby never are", () => {
    const t = new TestRoom(haven);
    const { link, r: me } = t.land("Ada");
    const { r: near } = t.land("Bo");
    const { r: far } = t.land("Cy");
    t.put(me, TOWN);
    t.put(near, offset(TOWN, 15, 0, 60));
    t.put(far, opposite(TOWN));
    t.run(4);
    const ids = link.snapshots.at(-1)!.players.map((p) => p.id);
    expect(ids).toContain(near.id);
    expect(ids).not.toContain(far.id);
  });

  test("nobody with a clear line of sight is ever hidden", () => {
    const t = new TestRoom(hub, { crowd: 50 });
    const { link, r: me } = t.land("Ada");
    for (let round = 0; round < 6; round++) {
      t.run(80);
      const shown = new Set(link.snapshots.at(-1)!.players.map((p) => p.id));
      const eye = scale(vec3(), me.up, length(me.body.position) + 3);
      for (const r of t.room.residents.values()) {
        if (r === me) continue;
        const head = scale(vec3(), r.up, length(r.body.position) + 1.7);
        if (t.room.world.canSee(eye, head)) expect(shown.has(r.id)).toBe(true);
      }
    }
  });

  test("traffic with 50 people stays under the plan's 48 kbit/s", () => {
    const t = new TestRoom(hub, { crowd: 50 });
    const { link } = t.land("Ada");
    t.run(40);
    link.bytes = 0;
    t.run(10 * TICK_RATE);
    const kbits = (link.bytes * 8) / 10 / 1000;
    expect(kbits).toBeGreaterThan(5);
    expect(kbits).toBeLessThan(54);
  });

  test("fights update 20 times a second, peaceful planets 10", () => {
    const rate = (index: number) => {
      const t = new TestRoom(OFFICIAL_PLANETS[index]);
      const { link } = t.land("Ada");
      t.run(TICK_RATE);
      return link.snapshots.length;
    };
    expect(rate(0)).toBe(10);
    expect(rate(2)).toBe(20);
  });

  test("a stalled connection is skipped instead of piling up", () => {
    const t = new TestRoom(haven);
    const { link } = t.land("Ada");
    link.waiting = 1_000_000;
    t.run(40);
    expect(link.snapshots).toHaveLength(0);
  });

  test("the snapshot carries your own exact position and last input", () => {
    const t = new TestRoom(haven);
    const { link, r } = t.land("Ada");
    t.run(40, () => t.input(link, { moveAmount: 1 }));
    const { self, ack } = link.snapshots.at(-1)!;
    expect(distance(self!.body.position, r.body.position)).toBeLessThan(1e-4);
    expect(ack).toBe(r.lastSeq);
  });
});

test("everyone starts on their feet in the town of a peaceful planet", () => {
  const t = new TestRoom(hub);
  for (let i = 0; i < 30; i++) {
    const { r } = t.land(`Person ${i}`);
    expect(distance(normalize(vec3(), r.body.position), TOWN) * 60).toBeLessThan(15);
    expect(length(r.body.position)).toBeCloseTo(t.room.world.terrain.radiusAt(r.up), 6);
  }
});
