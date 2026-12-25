import { describe, expect, test } from "bun:test";
import { distance, isFinite3, length } from "../math/vec3";
import { OFFICIAL_PLANETS } from "../planet/catalog";
import { offset } from "../planet/layout";
import { SPRINT_SPEED, TICK_RATE } from "../sim/constants";
import { testSpec } from "../sim/testing";
import { TestRoom } from "./testing";

const [hub, wild, war] = OFFICIAL_PLANETS;
const bots = (t: TestRoom) => [...t.room.residents.values()].filter((r) => r.isBot);

describe("bots", () => {
  test("are always labelled as bots, with different names", () => {
    const t = new TestRoom(hub, { crowd: 14 });
    const link = t.join("Ada");
    const { people } = link.last("welcome")!;
    expect(people.filter((p) => !p.bot).map((p) => p.name)).toEqual(["Ada"]);
    expect(link.all("left")).toHaveLength(1); // One bot made way.
    expect(new Set(people.map((p) => p.name)).size).toBe(people.length);
  });

  test("are announced as bots when they arrive later", () => {
    const t = new TestRoom(testSpec({}, "haven"), { crowd: 3 });
    const ada = t.land("Ada");
    const bo = t.land("Bo");
    t.room.remove(bo.r);
    t.run(41);
    const news = ada.link.all("joined").filter((m) => m.person.name !== "Bo");
    expect(news.length).toBeGreaterThan(0);
    for (const { person } of news) expect(person.bot).toBe(true);
  });

  test("leave one by one as people arrive, and return when they go", () => {
    const t = new TestRoom(hub, { crowd: 6 });
    const links = ["Ada", "Bo", "Cy", "Di"].map((name) => t.join(name));
    expect(bots(t)).toHaveLength(2);
    for (const link of links) t.room.drop(link);
    t.run(14 * TICK_RATE);
    expect(bots(t)).toHaveLength(6);
  });

  test("get about, and never move faster than a person can", () => {
    const t = new TestRoom(hub, { crowd: 12 });
    const paths = new Map(bots(t).map((b) => [b, { last: { ...b.body.position }, total: 0 }]));
    t.run(60 * TICK_RATE, () => {
      for (const [b, path] of paths) {
        const step = distance(path.last, b.body.position);
        if (b.body.grounded) expect(step).toBeLessThan((SPRINT_SPEED / TICK_RATE) * 2.5);
        path.total += step;
        path.last = { ...b.body.position };
      }
    });
    const movers = [...paths.values()].filter((p) => p.total > 25);
    expect(movers.length).toBeGreaterThan(8);
  });

  test("fight each other in a Warzone, and most deaths aren't lava", () => {
    const t = new TestRoom(war, { crowd: 8 });
    const link = t.join("Ada");
    t.run(120 * TICK_RATE);
    const kills = link.all("kill");
    expect(kills.length).toBeGreaterThan(8);
    const byGun = kills.filter((k) => k.how !== "lava" && k.how !== "fall");
    expect(byGun.length / kills.length).toBeGreaterThan(0.7);
  });

  test("pick up better guns", () => {
    const t = new TestRoom(war, { crowd: 8 });
    const seen = new Set<string>();
    t.run(60 * TICK_RATE, () => {
      for (const b of bots(t)) for (const g of b.arms.guns) seen.add(g.id);
    });
    expect(seen.size).toBeGreaterThan(3);
  });

  test("a person who stands still in the open survives more than a couple of seconds", () => {
    const t = new TestRoom(war, { crowd: 8 });
    const { link, r } = t.land("Ada");
    const lives: number[] = [];
    let since = 0;
    let wasDead = false;
    t.run(90 * TICK_RATE, () => {
      t.input(link, {});
      if (r.dead && !wasDead) lives.push(since);
      since = r.dead ? 0 : since + 1 / TICK_RATE;
      wasDead = r.dead;
    });
    const average = lives.reduce((a, b) => a + b, 0) / Math.max(1, lives.length);
    if (lives.length) expect(average).toBeGreaterThan(5);
  });

  test("don't fight in the light on a Wild planet", () => {
    const t = new TestRoom(wild, { crowd: 14 });
    const link = t.join("Ada");
    t.run(90 * TICK_RATE);
    for (const kill of link.all("kill")) expect(kill.how).not.toBe("lava");
    for (const b of bots(t)) if (t.room.world.inTownSquare(b.up)) expect(t.room.mayFire(b)).toBe(false);
  });

  test("wave when a person comes near", () => {
    const t = new TestRoom(testSpec({}, "haven"), { crowd: 6 });
    const { link, r } = t.land("Ada");
    t.run(90 * TICK_RATE, (i) => {
      if (i % 40 === 0) t.put(r, offset(bots(t)[0].up, 3, 0, 60));
    });
    expect(link.all("acted").some((a) => a.action === "wave")).toBe(true);
  });

  test("survive five minutes on every official planet without breaking anything", () => {
    for (const spec of [hub, wild, war]) {
      const t = new TestRoom(spec, { crowd: spec.capacity });
      t.run(5 * 60 * TICK_RATE);
      for (const b of bots(t)) {
        expect(isFinite3(b.body.position)).toBe(true);
        expect(length(b.body.position)).toBeLessThan(t.room.world.env.radius + 50);
      }
    }
  }, 60_000);
});
