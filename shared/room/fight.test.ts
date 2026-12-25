import { describe, expect, test } from "bun:test";
import { addScaled, distance, dot, length, normalize, scale, vec3 } from "../math/vec3";
import { OFFICIAL_PLANETS } from "../planet/catalog";
import { createClock, readClock, TOWN } from "../planet/clock";
import type { Law } from "../planet/dials";
import { offset } from "../planet/layout";
import { Button, MAX_HEALTH, TICK_RATE } from "../sim/constants";
import { isExposed } from "../sim/law";
import { testSpec, testWorld, timeAt } from "../sim/testing";
import { activeGun, takeGun, type WeaponId } from "../sim/weapons";
import { KILLS_TO_WIN, ROUND_MS } from "./fight";
import type { Resident } from "./resident";
import { eastOf, TestRoom, type FakeLink } from "./testing";

type Fighter = { link: FakeLink; r: Resident };

/** Two people facing each other on open ground. */
function duel(law: Law, phase = 0.5, metres = 8, dials = {}) {
  const spec = testSpec({ land: "ruins", ...dials }, law);
  const t = new TestRoom(spec, { startTime: timeAt(testWorld({ ...dials, land: "ruins" }, law), phase) });
  t.room.world.colliders.length = 0;
  t.room.world.collidersNear = () => [];
  const ada = t.land("Ada");
  const bo = t.land("Bo");
  const spot = offset(TOWN, 0, 24, 60);
  t.put(ada.r, spot);
  t.put(bo.r, offset(spot, metres, 0, 60));
  return { t, ada, bo };
}

const shoot = (t: TestRoom, from: Fighter, at: Fighter, ticks: number, height = 1) =>
  t.run(ticks, () => t.input(from.link, { aim: t.aimAt(from.r, at.r, height), buttons: Button.Fire | Button.Focus }));

const arm = (f: Fighter, id: WeaponId) => {
  takeGun(f.r.arms, id);
  f.r.arms.cooldown = 0;
};

describe("the three laws", () => {
  test("Haven: guns do nothing", () => {
    const { t, ada, bo } = duel("haven");
    shoot(t, ada, bo, 80);
    expect(bo.r.vitals.health + bo.r.vitals.shield).toBe(150);
    expect(activeGun(ada.r.arms).rounds).toBe(12);
  });

  test("Warzone: a sidearm kills in about a second", () => {
    const { t, ada, bo } = duel("warzone");
    shoot(t, ada, bo, 44);
    expect(bo.r.dead).toBe(true);
    expect(ada.r.kills).toBe(1);
    expect(bo.r.deaths).toBe(1);
  });

  test("Wild: daylight protects you, the dark doesn't", () => {
    const day = duel("wild", 0.5);
    shoot(day.t, day.ada, day.bo, 60);
    expect(day.bo.r.vitals.shield).toBe(50);
    const night = duel("wild", 0);
    shoot(night.t, night.ada, night.bo, 44);
    expect(night.bo.r.dead).toBe(true);
  });

  test("Wild: nobody can snipe into the dark from the safety of the light", () => {
    const { t, ada, bo } = duel("wild", 0.5, 8);
    // Put the pair either side of the line between day and night.
    const { world, clock } = t.room;
    let east = 0;
    while (east < 200 && !isExposed(world, clock, eastOf(TOWN, east, 60))) east += 0.5;
    t.put(ada.r, eastOf(TOWN, east - 4, 60));
    t.put(bo.r, eastOf(TOWN, east + 4, 60));
    expect(isExposed(world, clock, ada.r.up)).toBe(false);
    expect(isExposed(world, clock, bo.r.up)).toBe(true);
    shoot(t, ada, bo, 50);
    expect(bo.r.vitals.shield).toBe(50);
    shoot(t, bo, ada, 50);
    expect(ada.r.vitals.shield).toBe(50);
  });

  test("Wild: the town square is safe even at midnight", () => {
    const { t, ada, bo } = duel("wild", 0);
    t.put(ada.r, offset(TOWN, -4, 0, 60));
    t.put(bo.r, offset(TOWN, 4, 0, 60));
    shoot(t, ada, bo, 60);
    expect(bo.r.vitals.shield).toBe(50);
  });

  test("Blood Moon: daylight stops protecting you, the town still does", () => {
    const world = testWorld({}, "wild");
    // Dusk of day 6 to dawn of day 7 belongs to the 7th night.
    const clock = readClock(createClock(), world.env, timeAt(world, 0.95, 6));
    expect(clock.bloodMoon).toBe(true);
    const sunny = normalize(vec3(), scale(vec3(), TOWN, -1));
    expect(isExposed(world, clock, sunny)).toBe(true);
    expect(isExposed(world, clock, TOWN)).toBe(false);
  });

  test("on Wild planets guns are put away in the light and out in the dark", () => {
    const seen = (phase: number) => {
      const { t, ada } = duel("wild", phase);
      t.run(4);
      return ada.link.snapshots.at(-1)!.players[0].weapon;
    };
    expect(seen(0.5)).toBe(7);
    expect(seen(0)).toBe(0);
  });
});

describe("shooting", () => {
  test("both sides hear about it", () => {
    const { t, ada, bo } = duel("warzone");
    shoot(t, ada, bo, 3);
    expect(ada.link.last("hit")).toMatchObject({ target: bo.r.id, amount: 25, killed: false });
    expect(bo.link.last("hurt")).toMatchObject({ amount: 25, by: ada.r.id });
  });

  test("walls stop bullets", () => {
    const { t, ada, bo } = duel("warzone", 0.5, 8);
    const middle = normalize(vec3(), addScaled(vec3(), ada.r.up, bo.r.up, 1));
    t.room.world.raycast = (_o, _d, max) => Math.min(max, distance(ada.r.body.position, scale(vec3(), middle, 60)) - 1);
    shoot(t, ada, bo, 40);
    expect(bo.r.vitals.shield).toBe(50);
  });

  test("shots are judged by where the shooter saw the target", () => {
    const run = (viewDelay: number) => {
      const { t, ada, bo } = duel("warzone", 0.5, 10);
      arm(ada, "longshot");
      // Bo sprints sideways. Ada aims at where Bo was `viewDelay` ticks ago.
      const trail: ReturnType<typeof vec3>[] = [];
      let aim = vec3(1, 0, 0);
      t.run(30, () => {
        trail.push({ ...bo.r.body.position });
        t.input(bo.link, { aim: vec3(0, 1, 0), moveAmount: 1, buttons: Button.Sprint });
      });
      const seen = trail[trail.length - 1 - 6];
      const eye = addScaled(vec3(), ada.r.body.position, ada.r.up, 1.55);
      const chest = addScaled(vec3(), seen, normalize(vec3(), seen), 1);
      aim = normalize(vec3(), addScaled(vec3(), chest, eye, -1));
      t.input(ada.link, { aim, buttons: Button.Fire | Button.Focus }, t.room.tick - viewDelay);
      t.run(1);
      return bo.r.vitals.shield < 50;
    };
    expect(run(7)).toBe(true);
    expect(run(0)).toBe(false);
  });

  test("nobody can claim to have seen someone seconds ago", () => {
    const { t, ada, bo } = duel("warzone", 0.5, 10);
    arm(ada, "longshot");
    const old = { ...bo.r.body.position };
    t.run(44, () => t.input(bo.link, { aim: vec3(0, 1, 0), moveAmount: 1, buttons: Button.Sprint }));
    const eye = addScaled(vec3(), ada.r.body.position, ada.r.up, 1.55);
    const aim = normalize(vec3(), addScaled(vec3(), addScaled(vec3(), old, normalize(vec3(), old), 1), eye, -1));
    t.input(ada.link, { aim, buttons: Button.Fire | Button.Focus }, t.room.tick - 44);
    t.run(1);
    expect(bo.r.vitals.shield).toBe(50);
  });

  test("a Scattergun hits hard up close and barely tickles from afar", () => {
    const damage = (metres: number) => {
      const { t, ada, bo } = duel("warzone", 0.5, metres);
      arm(ada, "scattergun");
      shoot(t, ada, bo, 1);
      return 150 - bo.r.vitals.health - bo.r.vitals.shield;
    };
    expect(damage(2)).toBeGreaterThan(80);
    expect(damage(16)).toBeLessThan(40);
  });

  test("new arrivals are protected until they fire or 2.5 seconds pass", () => {
    const { t, ada, bo } = duel("warzone");
    bo.r.protectedUntil = t.room.tick + 100;
    shoot(t, ada, bo, 20);
    expect(bo.r.vitals.shield).toBe(50);
    shoot(t, bo, ada, 1);
    shoot(t, ada, bo, 20);
    expect(bo.r.vitals.shield).toBeLessThan(50);
  });
});

describe("the Comet in a fight", () => {
  test("a direct hit takes most of someone's health, and everyone sees the bang", () => {
    const { t, ada, bo } = duel("warzone", 0.5, 12);
    arm(ada, "comet");
    shoot(t, ada, bo, 1);
    expect(bo.link.last("comet")).toMatchObject({ owner: ada.r.id });
    t.run(40);
    expect(bo.link.last("boom")).toBeDefined();
    expect(150 - bo.r.vitals.health - bo.r.vitals.shield).toBeGreaterThan(90);
  });

  test("a miss flies round the planet and can hit the person who fired it", () => {
    const { t, ada, bo } = duel("warzone", 0.5, 12);
    t.room.remove(bo.r);
    arm(ada, "comet");
    t.input(ada.link, { aim: vec3(1, 0, 0), buttons: Button.Fire });
    t.run(2);
    expect(t.room.fight.comets).toHaveLength(1);
    let hurtAt = 0;
    t.run(20 * TICK_RATE, (i) => {
      if (!hurtAt && ada.link.last("hurt")) hurtAt = i / TICK_RATE;
    });
    expect(hurtAt).toBeGreaterThan(13);
    expect(hurtAt).toBeLessThan(18);
    expect(ada.r.kills).toBe(0);
  });

  test("the blast shoves people, and a rocket at your feet launches you", () => {
    const { t, ada } = duel("warzone", 0.5, 30);
    arm(ada, "comet");
    const floor = length(ada.r.body.position);
    t.input(ada.link, { aim: scale(vec3(), ada.r.up, -1), buttons: Button.Fire });
    let top = 0;
    t.run(40, () => void (top = Math.max(top, length(ada.r.body.position) - floor)));
    expect(top).toBeGreaterThan(1.5);
    expect(ada.r.dead).toBe(false);
  });

  test("someone who joins late is told about rockets in the air", () => {
    const { t, ada } = duel("warzone", 0.5, 12);
    arm(ada, "comet");
    t.input(ada.link, { aim: vec3(-1, 0, 0), buttons: Button.Fire });
    t.run(10);
    expect(t.land("Cy").link.last("comet")).toBeDefined();
  });
});

describe("dying and coming back", () => {
  test("you return after five seconds with full health and just a sidearm", () => {
    const { t, ada, bo } = duel("warzone");
    arm(bo, "ranger");
    shoot(t, ada, bo, 44);
    expect(bo.r.dead).toBe(true);
    expect(ada.link.last("kill")).toEqual({ t: "kill", killer: ada.r.id, victim: bo.r.id, how: "sidearm", head: false });
    t.run(4.5 * TICK_RATE);
    expect(bo.r.dead).toBe(true);
    t.run(TICK_RATE);
    expect(bo.r.dead).toBe(false);
    expect(bo.r.vitals).toMatchObject({ health: 100, shield: 50 });
    expect(bo.r.arms.guns.map((g) => g.id)).toEqual(["sidearm"]);
  });

  test("the dead can't move, shoot or act", () => {
    const { t, ada, bo } = duel("warzone");
    shoot(t, ada, bo, 44);
    const from = { ...bo.r.body.position };
    t.say(bo.link, { t: "act", action: "wave" });
    shoot(t, bo, ada, 40);
    expect(bo.r.body.position).toEqual(from);
    expect(bo.r.action).toBeNull();
    expect(ada.r.vitals.shield).toBe(50);
  });

  test("being pushed into lava counts for whoever hurt you last", () => {
    const { t, ada, bo } = duel("warzone", 0.5, 8, { liquid: "lava" });
    shoot(t, ada, bo, 10);
    t.run(60, () => {
      bo.r.depth = 1;
      bo.r.vitals.calm = 0;
      if (!bo.r.dead && t.room.tick % 10 === 9) t.room.fight.damage(bo.r, 30, { by: null, how: "lava", from: null });
    });
    expect(bo.r.dead).toBe(true);
    expect(ada.link.last("kill")).toMatchObject({ killer: ada.r.id, how: "lava" });
    expect(ada.r.kills).toBe(1);
  });

  test("lava burns in a Warzone and is harmless in a Haven", () => {
    const burn = (law: Law) => {
      const spec = testSpec({ liquid: "lava", land: "islands" }, law);
      const t = new TestRoom(spec);
      const { r } = t.land("Ada");
      const wet = Array.from({ length: 370 }, (_, i) => eastOf(TOWN, i, 60)).find((d) => t.room.world.depthAt(d) > 1.5)!;
      t.put(r, wet);
      t.run(50);
      return r.vitals.health + r.vitals.shield;
    };
    expect(burn("warzone")).toBeLessThan(130);
    expect(burn("haven")).toBe(150);
  });
});

describe("deathmatch rounds", () => {
  const war = OFFICIAL_PLANETS[2];

  test("first to 25 wins, then a new round starts clean", () => {
    const t = new TestRoom(war);
    const ada = t.land("Ada");
    const bo = t.land("Bo");
    ada.r.kills = KILLS_TO_WIN - 1;
    t.put(ada.r, offset(TOWN, 0, 14, 40));
    t.put(bo.r, offset(ada.r.up, 3, 0, 40));
    t.room.fight.damage(bo.r, 500, { by: ada.r, how: "sidearm", from: null });
    expect(t.room.fight.round).toMatchObject({ phase: "break", winner: ada.r.id });
    expect(bo.link.last("round")?.round).toMatchObject({ phase: "break", winner: ada.r.id });

    shoot(t, ada, bo, 40);
    expect(ada.r.kills).toBe(KILLS_TO_WIN);
    t.run(13 * TICK_RATE);
    expect(t.room.fight.round.phase).toBe("playing");
    expect([ada.r.kills, bo.r.kills, bo.r.dead]).toEqual([0, 0, false]);
  });

  test("time runs out after eight minutes, and a tie has no winner", () => {
    const t = new TestRoom(war);
    const ada = t.land("Ada");
    t.land("Bo");
    t.time += ROUND_MS;
    t.run(1);
    expect(t.room.fight.round).toMatchObject({ phase: "break", winner: null });
    t.time += 13_000;
    t.run(1);
    ada.r.kills = 3;
    t.time += ROUND_MS + 1000;
    t.run(1);
    expect(t.room.fight.round).toMatchObject({ winner: ada.r.id });
  });

  test("people come back far from their enemies", () => {
    const t = new TestRoom(war);
    const ada = t.land("Ada");
    let total = 0;
    for (let i = 0; i < 20; i++) {
      const bo = t.land(`Bo ${i}`);
      total += distance(ada.r.body.position, bo.r.body.position);
      t.room.remove(bo.r);
    }
    expect(total / 20).toBeGreaterThan(38);
  });
});

describe("pickups", () => {
  test("walking over a gun takes it, and it returns 20 seconds later", () => {
    const t = new TestRoom(OFFICIAL_PLANETS[1]);
    const { link, r } = t.land("Ada");
    const index = t.room.world.pickups.findIndex((p) => p.kind.type === "weapon" && p.kind.weapon === "scattergun");
    t.put(r, t.room.world.pickups[index].direction);
    t.run(5);
    expect(r.arms.guns.map((g) => g.id)).toEqual(["sidearm", "scattergun"]);
    expect(link.last("pickup")).toMatchObject({ index, by: r.id, back: false });
    expect(t.room.fight.takenPickups()).toEqual([index]);
    t.put(r, TOWN);
    t.run(21 * TICK_RATE);
    expect(t.room.fight.takenPickups()).toEqual([]);
  });

  test("health is only taken by someone who needs it", () => {
    const t = new TestRoom(OFFICIAL_PLANETS[1]);
    const { r } = t.land("Ada");
    const index = t.room.world.pickups.findIndex((p) => p.kind.type === "health");
    t.put(r, t.room.world.pickups[index].direction);
    t.run(5);
    expect(t.room.fight.takenPickups()).toEqual([]);
    r.vitals.health = 20;
    t.run(5);
    expect(r.vitals.health).toBeGreaterThanOrEqual(80);
    expect(r.vitals.health).toBeLessThanOrEqual(MAX_HEALTH);
  });
});

describe("weather that hits back", () => {
  test("meteors give a warning, then land", () => {
    const t = new TestRoom(testSpec({ weather: "meteors" }, "warzone"));
    const { link } = t.land("Ada");
    t.run(40 * TICK_RATE);
    const warnings = link.all("hazard");
    expect(warnings.length).toBeGreaterThan(3);
    expect(warnings[0].kind).toBe("meteor");
    expect(link.all("boom").filter((b) => b.big).length).toBeGreaterThanOrEqual(warnings.length - 1);
  });

  test("in thick air, lightning goes for whoever is highest", () => {
    const t = new TestRoom(testSpec({ weather: "lightning", air: "thick", land: "plains" }, "warzone"));
    const { link, r: high } = t.land("High");
    const { r: low } = t.land("Low");
    t.run(60 * TICK_RATE, () => {
      const flat = offset(TOWN, 2, 2, 60);
      t.room.standAt(high, flat, vec3(1, 0, 0));
      scale(high.body.position, high.up, length(high.body.position) + 6);
      t.room.standAt(low, scale(vec3(), TOWN, -1), vec3(1, 0, 0));
      high.vitals.health = 100;
    });
    const strikes = link.all("hazard");
    expect(strikes.length).toBeGreaterThan(3);
    for (const s of strikes) expect(dot(normalize(vec3(), s.at), high.up)).toBeGreaterThan(0.99);
  });

  test("storms are only a show in a Haven", () => {
    const t = new TestRoom(testSpec({ weather: "meteors" }, "haven"));
    const { r } = t.land("Ada");
    t.run(60 * TICK_RATE);
    expect(r.vitals.health + r.vitals.shield).toBe(150);
  });
});
