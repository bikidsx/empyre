import { describe, expect, test } from "bun:test";
import { addScaled, distance, dot, length, normalize, scale, vec3 } from "../math/vec3";
import { TOWN } from "../planet/clock";
import { offset } from "../planet/layout";
import { blastAt, BLAST_RADIUS, createVitals, hurt, rayBody, recover } from "./combat";
import { cometLifetime, launchComet, orbitSpeed, stepComet } from "./comet";
import { Button, MAX_HEALTH, MAX_SHIELD, TICK_DT } from "./constants";
import { clockAt, testWorld } from "./testing";
import {
  activeGun, copyArms, createArms, currentSpread, damageAt, pelletDirection, stepArms, takeGun, WEAPON_IDS, WEAPONS, type WeaponId,
} from "./weapons";

const armedWith = (id: WeaponId) => {
  const arms = createArms();
  if (id !== "sidearm") takeGun(arms, id);
  arms.cooldown = 0;
  return arms;
};

/** Holds the trigger at a full-health target and returns seconds from first shot to kill. */
function timeToKill(id: WeaponId): number {
  const arms = armedWith(id);
  const target = createVitals();
  let first = -1;
  for (let tick = 0; tick < 400; tick++) {
    const fired = stepArms(arms, Button.Fire, TICK_DT, true);
    if (!fired) continue;
    if (first < 0) first = tick;
    const weapon = WEAPONS[fired];
    if (hurt(target, weapon.damage * weapon.pellets)) return (tick - first) * TICK_DT;
  }
  return Infinity;
}

describe("guns match the game plan", () => {
  const planned: Record<WeaponId, number> = {
    sidearm: 1.0, buzzer: 0.75, scattergun: 0.86, ranger: 0.75, longshot: 1.5, comet: 1.33,
  };
  for (const id of WEAPON_IDS) {
    test(`${WEAPONS[id].name} kills in ${planned[id]} s`, () => {
      expect(Math.abs(timeToKill(id) - planned[id])).toBeLessThan(0.03);
    });
  }

  test("a Longshot headshot kills in one", () => {
    expect(hurt(createVitals(), damageAt(WEAPONS.longshot, 60, true))).toBe(true);
    expect(hurt(createVitals(), damageAt(WEAPONS.longshot, 60, false))).toBe(false);
  });
});

describe("ammunition", () => {
  test("empties, reloads by itself, and the count adds up", () => {
    const arms = armedWith("ranger");
    let shots = 0;
    for (let i = 0; i < 24 * 5; i++) if (stepArms(arms, Button.Fire, TICK_DT, true)) shots++;
    expect(shots).toBe(24);
    expect(arms.reload).toBeGreaterThan(0);
    for (let i = 0; i < 1.75 / TICK_DT; i++) stepArms(arms, 0, TICK_DT, true);
    expect(activeGun(arms).rounds).toBe(24);
    expect(activeGun(arms).spare).toBe(24 * 3);
  });

  test("a gun with nothing left is dropped for the other one", () => {
    const arms = armedWith("comet");
    expect(arms.guns).toHaveLength(2);
    for (let i = 0; i < 4000 && arms.guns.length > 1; i++) stepArms(arms, Button.Fire, TICK_DT, true);
    expect(arms.guns.map((g) => g.id)).toEqual(["sidearm"]);
  });

  test("the sidearm never runs out", () => {
    const arms = createArms();
    let shots = 0;
    for (let i = 0; i < 40 * 120; i++) if (stepArms(arms, Button.Fire, TICK_DT, true)) shots++;
    expect(shots).toBeGreaterThan(250);
  });

  test("guns stay silent where they aren't allowed", () => {
    const arms = createArms();
    for (let i = 0; i < 100; i++) expect(stepArms(arms, Button.Fire, TICK_DT, false)).toBeNull();
    expect(activeGun(arms).rounds).toBe(12);
  });
});

describe("carrying guns", () => {
  test("two at most, and a third replaces the one in hand", () => {
    const arms = createArms();
    takeGun(arms, "ranger");
    takeGun(arms, "longshot");
    expect(arms.guns.map((g) => g.id)).toEqual(["sidearm", "longshot"]);
  });

  test("picking up the same gun refills it, but not when it's full", () => {
    const arms = armedWith("buzzer");
    expect(takeGun(arms, "buzzer")).toBe(false);
    stepArms(arms, Button.Fire, TICK_DT, true);
    expect(takeGun(arms, "buzzer")).toBe(true);
    expect(arms.guns).toHaveLength(2);
  });

  test("swapping acts once per press and cancels a reload", () => {
    const arms = armedWith("ranger");
    stepArms(arms, Button.Swap, TICK_DT, true);
    stepArms(arms, Button.Swap, TICK_DT, true);
    expect(activeGun(arms).id).toBe("sidearm");
    stepArms(arms, 0, TICK_DT, true);
    stepArms(arms, Button.Swap, TICK_DT, true);
    expect(activeGun(arms).id).toBe("ranger");
  });

  test("a copy is independent", () => {
    const a = armedWith("ranger");
    const b = copyArms(createArms(), a);
    stepArms(b, Button.Fire, TICK_DT, true);
    expect(activeGun(a).rounds).toBe(24);
    expect(activeGun(b).rounds).toBe(23);
  });
});

describe("spread", () => {
  test("pellets stay inside the cone and repeat exactly for the same shot", () => {
    const aim = normalize(vec3(), vec3(0.3, 0.8, -0.5));
    for (let shot = 0; shot < 300; shot++) {
      const a = pelletDirection(vec3(), aim, 0.07, 3, shot, 2);
      expect(length(a)).toBeCloseTo(1, 9);
      expect(Math.acos(Math.min(1, dot(a, aim)))).toBeLessThanOrEqual(0.0702);
      expect(pelletDirection(vec3(), aim, 0.07, 3, shot, 2)).toEqual(a);
    }
  });

  test("focusing tightens it, and long bursts widen it", () => {
    const arms = armedWith("ranger");
    const calm = currentSpread(arms, 0);
    expect(currentSpread(arms, Button.Focus)).toBeLessThan(calm);
    for (let i = 0; i < 40; i++) stepArms(arms, Button.Fire, TICK_DT, true);
    expect(currentSpread(arms, 0)).toBeGreaterThan(calm);
  });

  test("damage falls with distance and never below its floor", () => {
    const w = WEAPONS.buzzer;
    expect(damageAt(w, 5, false)).toBe(14);
    expect(damageAt(w, 100, false)).toBeCloseTo(14 * 0.45, 9);
    expect(damageAt(w, 18, false)).toBeLessThan(14);
  });
});

describe("health and shield", () => {
  test("shield goes first, then health", () => {
    const v = createVitals();
    hurt(v, 60);
    expect(v).toMatchObject({ shield: 0, health: 90 });
  });

  test("the dead can't be hurt or healed", () => {
    const v = createVitals();
    expect(hurt(v, 500)).toBe(true);
    expect(hurt(v, 500)).toBe(false);
    recover(v, 100, true);
    expect(v.health).toBe(0);
  });

  test("shield returns after five quiet seconds, unless the air is toxic", () => {
    const v = createVitals();
    const toxic = createVitals();
    hurt(v, 50);
    hurt(toxic, 50);
    for (let i = 0; i < 4.9 / TICK_DT; i++) recover(v, TICK_DT, true);
    expect(v.shield).toBe(0);
    for (let i = 0; i < 6 / TICK_DT; i++) {
      recover(v, TICK_DT, true);
      recover(toxic, TICK_DT, false);
    }
    expect(v.shield).toBe(MAX_SHIELD);
    expect(toxic.shield).toBe(0);
    expect(v.health).toBe(MAX_HEALTH);
  });
});

describe("hitting people", () => {
  const feet = vec3(0, 60, 0);
  const up = vec3(0, 1, 0);
  const shoot = (height: number, side = 0) => rayBody(vec3(10, 60 + height, side), vec3(-1, 0, 0), feet, up, 50);

  test("chest is a body shot, face is a headshot", () => {
    expect(shoot(1)).toMatchObject({ head: false });
    expect(shoot(1)!.distance).toBeCloseTo(9.58, 2);
    expect(shoot(1.6)).toMatchObject({ head: true });
  });

  test("near misses miss", () => {
    expect(shoot(1.95)).toBeNull();
    expect(shoot(1, 0.5)).toBeNull();
    expect(shoot(-0.1)).toBeNull();
    expect(rayBody(vec3(10, 61, 0), vec3(1, 0, 0), feet, up, 50)).toBeNull();
    expect(rayBody(vec3(10, 61, 0), vec3(-1, 0, 0), feet, up, 5)).toBeNull();
  });

  test("shooting straight down from above hits the head", () => {
    expect(rayBody(vec3(0, 70, 0), vec3(0, -1, 0), feet, up, 50)).toMatchObject({ head: true });
  });
});

describe("explosions", () => {
  const feet = vec3(0, 60, 0);
  const up = vec3(0, 1, 0);

  test("hurt less with distance and nothing past the edge", () => {
    const at = (x: number) => blastAt(vec3(x, 60.9, 0), feet, up, 120);
    expect(at(0)!.damage).toBeCloseTo(120, 5);
    expect(at(2)!.damage).toBeLessThan(at(1)!.damage);
    expect(at(BLAST_RADIUS + 0.5)).toBeNull();
  });

  test("push away from the blast and up", () => {
    const { push } = blastAt(vec3(1.5, 60, 0), feet, up, 120)!;
    expect(push.x).toBeLessThan(0);
    expect(push.y).toBeGreaterThan(3);
  });
});

describe("the Comet", () => {
  const world = testWorld({ land: "plains" }, "warzone", 21, false);
  world.colliders.length = 0;
  const clock = clockAt(world, 0.3);
  const muzzle = scale(vec3(), TOWN, world.terrain.radiusAt(TOWN) + 1.5);

  test("flies at orbit speed: about 25 m/s here, a lap in about 15 s", () => {
    expect(orbitSpeed(world.env)).toBeCloseTo(24.5, 1);
    expect((2 * Math.PI * 60) / orbitSpeed(world.env)).toBeCloseTo(15.4, 1);
  });

  test("fired level, it circles the planet and comes back to you", () => {
    const comet = launchComet(1, 1, muzzle, vec3(1, 0, 0), world.env);
    let nearest = Infinity;
    let returned = 0;
    while (!stepComet(comet, world, clock, TICK_DT)) {
      const height = length(comet.position) - world.terrain.radiusAt(comet.position);
      expect(height).toBeGreaterThan(0.2);
      expect(height).toBeLessThan(6);
      const gap = distance(comet.position, muzzle);
      if (comet.age > 8 && gap < nearest) {
        nearest = gap;
        returned = comet.age;
      }
    }
    expect(nearest).toBeLessThan(2);
    expect(returned).toBeGreaterThan(14);
    expect(returned).toBeLessThan(17);
  });

  test("aimed at the horizon, it orbits on every size of planet", () => {
    for (const size of ["moonlet", "planet", "giant"] as const) {
      const place = testWorld({ size }, "warzone", 21, false);
      place.colliders.length = 0;
      const from = scale(vec3(), TOWN, place.terrain.radiusAt(TOWN) + 1.5);
      const dip = Math.acos(place.env.radius / (place.env.radius + 1.5));
      const aim = normalize(vec3(), addScaled(vec3(), vec3(1, 0, 0), TOWN, -Math.tan(dip)));
      const comet = launchComet(1, 1, from, aim, place.env);
      expect(comet.orbiting).toBe(true);
      const lap = (2 * Math.PI * place.env.radius) / orbitSpeed(place.env);
      while (!stepComet(comet, place, clock, TICK_DT));
      expect(comet.age).toBeGreaterThan(lap * 0.9);
    }
  });

  test("it always ends, even if it never hits anything", () => {
    const comet = launchComet(1, 1, muzzle, normalize(vec3(), addScaled(vec3(), vec3(1, 0, 0), TOWN, 0.6)), world.env);
    let ticks = 0;
    while (!stepComet(comet, world, clock, TICK_DT)) ticks++;
    expect(ticks * TICK_DT).toBeLessThanOrEqual(cometLifetime(world.env) + 0.1);
  });

  test("fired at your feet, it goes off at once", () => {
    const comet = launchComet(1, 1, muzzle, scale(vec3(), TOWN, -1), world.env);
    let ticks = 0;
    while (!stepComet(comet, world, clock, TICK_DT)) ticks++;
    expect(ticks).toBeLessThan(5);
    expect(length(comet.position) - world.terrain.radiusAt(TOWN)).toBeLessThan(0.1);
  });

  test("walls stop it", () => {
    const fort = testWorld({}, "warzone");
    const wall = fort.props.find((p) => p.kind === "wall")!;
    const d = normalize(vec3(), addScaled(vec3(), wall.position, wall.forward, 4));
    const from = scale(vec3(), d, fort.terrain.radiusAt(d) + 1);
    const comet = launchComet(1, 1, from, scale(vec3(), wall.forward, -1), fort.env);
    while (!stepComet(comet, fort, clock, TICK_DT));
    expect(comet.age).toBeLessThan(0.3);
  });

  test("on heavy canyon planets it drops short instead of orbiting", () => {
    const heavy = testWorld({ gravity: "heavy", land: "canyons" }, "warzone", 21, false);
    const from = scale(vec3(), TOWN, heavy.terrain.radiusAt(TOWN) + 1.5);
    const comet = launchComet(1, 1, from, vec3(1, 0, 0), heavy.env);
    expect(comet.orbiting).toBe(false);
    while (!stepComet(comet, heavy, clock, TICK_DT));
    expect(comet.age).toBeLessThan(4);
  });

  test("it can be fired across town from any side without hitting its own ground", () => {
    for (let i = 0; i < 8; i++) {
      const target = offset(TOWN, Math.cos(i) * 10, Math.sin(i) * 10, 60);
      const aim = normalize(vec3(), addScaled(vec3(), scale(vec3(), target, 60), scale(vec3(), TOWN, 60), -1));
      const comet = launchComet(1, 1, muzzle, aim, world.env);
      for (let t = 0; t < 12; t++) expect(stepComet(comet, world, clock, TICK_DT)).toBe(false);
    }
  });
});

describe("swapping guns", () => {
  const carrying = (id: "longshot" | "scattergun" | "comet") => {
    const arms = createArms();
    takeGun(arms, id);
    arms.cooldown = 0;
    return arms;
  };
  const step = (arms: ReturnType<typeof createArms>, buttons: number) => stepArms(arms, buttons, TICK_DT, true);

  test("doesn't make a slow gun fire any faster", () => {
    for (const id of ["longshot", "scattergun", "comet"] as const) {
      const arms = carrying(id);
      expect(step(arms, Button.Fire)).toBe(id);
      let ticks = 0;
      // Away and straight back again, then hold the trigger.
      for (const buttons of [Button.Swap, 0, Button.Swap]) {
        step(arms, buttons);
        ticks++;
      }
      while (step(arms, Button.Fire) === null) ticks++;
      expect((ticks + 1) * TICK_DT).toBeGreaterThanOrEqual(60 / WEAPONS[id].shotsPerMinute - TICK_DT * 1.01);
    }
  });

  test("still lets you follow up quickly with the other gun", () => {
    const arms = carrying("longshot");
    step(arms, Button.Fire);
    step(arms, Button.Swap);
    let ticks = 1;
    while (step(arms, Button.Fire) === null) ticks++;
    expect(activeGun(arms).id).toBe("sidearm");
    expect(ticks * TICK_DT).toBeLessThan(0.45);
  });
});
