import { describe, expect, test } from "bun:test";
import { Rng } from "../math/rng";
import { addScaled, distance, dot, isFinite3, length, normalize, scale, vec3 } from "../math/vec3";
import { customPlanet } from "../planet/catalog";
import { createClock, readClock, TOWN } from "../planet/clock";
import { LAWS } from "../planet/dials";
import { offset } from "../planet/layout";
import { randomRecipe } from "../planet/recipe";
import { randomDirection } from "../planet/terrain";
import { World } from "../planet/world";
import { Button, SPRINT_SPEED, TICK_DT, WALK_SPEED } from "./constants";
import { copyBody, createBody, createStepResult, FUEL_SECONDS, JUMP_SPEED, knock, hopPhase, startHop, stepBody } from "./movement";
import { clockAt, standAt, testWorld, walk } from "./testing";

const plain = testWorld({}, "haven", 21, false);
const noon = clockAt(plain, 0.5);
const speedOver = (world: World, buttons: number, angle = 0) => {
  const body = standAt(world);
  walk(world, body, noon, 0.5, { buttons, angle });
  const from = { ...body.position };
  walk(world, body, noon, 1, { buttons, angle });
  return distance(from, body.position);
};

describe("walking", () => {
  test("walks at 5 m/s and sprints at 8", () => {
    expect(speedOver(plain, 0)).toBeCloseTo(WALK_SPEED, 0);
    expect(speedOver(plain, Button.Sprint)).toBeCloseTo(SPRINT_SPEED, 0);
  });

  test("you can't sprint backwards", () => {
    expect(speedOver(plain, Button.Sprint, Math.PI)).toBeCloseTo(WALK_SPEED, 0);
  });

  test("a full lap brings you back to where you started, in about 47 seconds", () => {
    const body = standAt(plain, vec3(0, 0, 1), vec3(1, 0, 0));
    const start = normalize(vec3(), body.position);
    const here = vec3();
    let lapTime = 0;
    let away = false;
    walk(plain, body, noon, 80, {
      buttons: Button.Sprint,
      each: (b, _, t) => {
        const gap = distance(normalize(here, b.position), start) * plain.env.radius;
        if (gap > 60) away = true;
        if (away && gap < 1.5) {
          lapTime = t;
          return false;
        }
      },
    });
    expect(lapTime).toBeGreaterThan(44);
    expect(lapTime).toBeLessThan(54);
  });

  test("feet stay on the ground all the way round, uphill and down", () => {
    const body = standAt(plain);
    walk(plain, body, noon, 40, {
      buttons: Button.Sprint,
      each: (b) => {
        expect(b.grounded).toBe(true);
        expect(Math.abs(length(b.position) - plain.terrain.radiusAt(b.position))).toBeLessThan(1e-6);
      },
    });
  });

  test("strafing right goes right", () => {
    const body = standAt(plain, vec3(0, 0, 1), vec3(1, 0, 0));
    walk(plain, body, noon, 1, { angle: Math.PI / 2 });
    expect(body.position.y).toBeLessThan(-3);
  });

  test("letting go stops you quickly", () => {
    const body = standAt(plain);
    walk(plain, body, noon, 1, { buttons: Button.Sprint });
    walk(plain, body, noon, 0.2, { amount: 0 });
    expect(length(body.velocity)).toBeLessThan(0.01);
  });
});

describe("jumping and flying", () => {
  const jumpHeight = (world: World, hold: number) => {
    const body = standAt(world);
    const floor = length(body.position);
    let top = 0;
    const watch = (b: typeof body) => void (top = Math.max(top, length(b.position) - floor));
    walk(world, body, clockAt(world, 0.4), hold, { amount: 0, buttons: Button.Jump, each: watch });
    walk(world, body, clockAt(world, 0.4), 12, { amount: 0, each: watch });
    expect(body.grounded).toBe(true);
    return top;
  };

  test("a tap jumps as high as physics says", () => {
    expect(jumpHeight(plain, 0.05)).toBeCloseTo((JUMP_SPEED * JUMP_SPEED) / 20, 0);
  });

  test("lower gravity jumps higher", () => {
    const heights = (["heavy", "normal", "light", "feather"] as const).map((gravity) =>
      jumpHeight(testWorld({ gravity }, "haven", 21, false), 0.05));
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1] * 1.3);
  });

  test("holding jump fires the jetpack until the fuel runs out", () => {
    expect(jumpHeight(plain, 2)).toBeGreaterThan(jumpHeight(plain, 0.05) + 4);
    const body = standAt(plain);
    walk(plain, body, noon, 0.16 + FUEL_SECONDS + 0.2, { amount: 0, buttons: Button.Jump });
    expect(body.fuel).toBe(0);
  });

  test("fuel comes back on the ground", () => {
    const body = standAt(plain);
    walk(plain, body, noon, 1, { amount: 0, buttons: Button.Jump });
    walk(plain, body, noon, 5, { amount: 0 });
    expect(body.fuel).toBeCloseTo(FUEL_SECONDS, 5);
  });

  test("nobody escapes the planet, even on feather gravity", () => {
    const world = testWorld({ gravity: "feather", wind: "gale" }, "haven", 21, false);
    const body = standAt(world);
    knock(body, scale(vec3(), TOWN, 60));
    let top = 0;
    walk(world, body, noon, 40, { each: (b) => void (top = Math.max(top, length(b.position))) });
    expect(top).toBeLessThan(world.env.radius + 48);
    expect(body.grounded).toBe(true);
  });

  test("holding jump doesn't bunny-hop", () => {
    const body = standAt(plain);
    let jumps = 0;
    walk(plain, body, noon, 8, { amount: 0, buttons: Button.Jump, each: (_, r) => void (jumps += r.jumped ? 1 : 0) });
    expect(jumps).toBe(1);
  });
});

describe("special ground", () => {
  test("gliding falls slowly, but only with feather gravity and a gale", () => {
    const fall = (wind: "gale" | "breeze") => {
      const world = testWorld({ gravity: "feather", wind }, "haven", 21, false);
      const body = standAt(world);
      body.position = scale(vec3(), body.position, 1.4);
      body.grounded = false;
      body.fuel = 0;
      body.airTime = 1;
      walk(world, body, noon, 4, { amount: 0, buttons: Button.Jump });
      return -dot(body.velocity, normalize(vec3(), body.position));
    };
    expect(fall("gale")).toBeLessThan(1.8);
    expect(fall("breeze")).toBeGreaterThan(5);
  });

  test("a black hole at noon lifts everyone off the ground", () => {
    const world = testWorld({ sun: "black-hole" }, "haven", 21, false);
    const body = standAt(world);
    const floor = length(body.position);
    const pulse = clockAt(world, 0.5001);
    expect(pulse.gravityScale).toBe(0);
    walk(world, body, pulse, 5, { amount: 0 });
    expect(length(body.position) - floor).toBeGreaterThan(3);
    walk(world, body, clockAt(world, 0.6), 5, { amount: 0 });
    expect(body.grounded).toBe(true);
  });

  const wetSpot = (world: World, deeperThan: number) => {
    const rng = new Rng(2);
    for (;;) {
      const d = randomDirection(vec3(), rng);
      if (world.depthAt(d) > deeperThan) return d;
    }
  };

  test("you float in water with your head out, and it slows you down", () => {
    const world = testWorld({ liquid: "water", land: "islands" }, "haven", 21, false);
    const spot = wetSpot(world, 2.6);
    const body = createBody(scale(vec3(), spot, world.seaRadius + 2), vec3(1, 0, 0));
    body.grounded = false;
    walk(world, body, noon, 4, { amount: 0 });
    const depth = world.seaRadius - length(body.position);
    expect(depth).toBeGreaterThan(0.8);
    expect(depth).toBeLessThan(1.6);
  });

  test("the same sea holds you up once it freezes", () => {
    const world = testWorld({ liquid: "water", land: "islands", heat: "cold" }, "haven", 21, false);
    const spot = wetSpot(world, 2);
    const body = createBody(scale(vec3(), spot, world.seaRadius + 1), vec3(1, 0, 0));
    body.grounded = false;
    // Pick an hour that is dark at this spot.
    const night = [0, 0.25, 0.5, 0.75].map((p) => clockAt(world, p)).find((c) => world.seaIsSolid(c, spot))!;
    const result = walk(world, body, night, 2, { amount: 0 });
    expect(result.onIce).toBe(true);
    expect(length(body.position)).toBeCloseTo(world.seaRadius, 6);
  });

  test("ice is slippery", () => {
    const world = testWorld({ liquid: "water", land: "islands", heat: "frozen" }, "haven", 21, false);
    const spot = wetSpot(world, 2);
    const slide = createBody(scale(vec3(), spot, world.seaRadius), vec3(1, 0, 0));
    walk(world, slide, noon, 0.1, { amount: 1 });
    expect(length(slide.velocity)).toBeLessThan(2);
  });

  test("slime throws you out, higher on light gravity", () => {
    const bounce = (gravity: "normal" | "light") => {
      const world = testWorld({ liquid: "slime", land: "islands", gravity }, "haven", 21, false);
      const spot = wetSpot(world, 1);
      const body = createBody(scale(vec3(), spot, world.seaRadius + 1), vec3(1, 0, 0));
      body.grounded = false;
      let top = 0;
      let bounces = 0;
      walk(world, body, noon, 8, {
        amount: 0,
        each: (b, r) => {
          if (r.bounced) bounces++;
          if (bounces) top = Math.max(top, length(b.position) - world.seaRadius);
        },
      });
      expect(bounces).toBeGreaterThan(0);
      return top;
    };
    expect(bounce("light")).toBeGreaterThan(bounce("normal") + 1.5);
  });

  test("lava in a Haven throws you out; on a Warzone it lets you sink in", () => {
    const visit = (law: "haven" | "warzone") => {
      const world = testWorld({ liquid: "lava", land: "islands" }, law, 21, false);
      const spot = wetSpot(world, 1.2);
      const body = createBody(scale(vec3(), spot, world.seaRadius + 0.5), vec3(1, 0, 0));
      body.grounded = false;
      let bounced = false;
      let deepest = 0;
      walk(world, body, noon, 1.5, {
        amount: 0,
        each: (_, r) => {
          bounced ||= r.bounced;
          deepest = Math.max(deepest, r.depth);
        },
      });
      return { bounced, deepest };
    };
    expect(visit("haven").bounced).toBe(true);
    expect(visit("warzone").bounced).toBe(false);
    expect(visit("warzone").deepest).toBeGreaterThan(0.5);
  });

  test("mushroom caps bounce you", () => {
    const world = testWorld({ life: "mushrooms" });
    const cap = world.colliders.find((c) => c.bounce)!;
    const body = createBody(scale(vec3(), cap.up, length(cap.position) + cap.top + 2), vec3(1, 0, 0));
    body.grounded = false;
    let bounced = false;
    walk(world, body, noon, 2, { amount: 0, each: (_, r) => void (bounced ||= r.bounced) });
    expect(bounced).toBe(true);
  });

  test("cliffs can't be walked up", () => {
    const world = testWorld({ land: "canyons" }, "haven", 5, false);
    const rng = new Rng(3);
    const normal = vec3();
    let tried = 0;
    while (tried < 25) {
      const d = randomDirection(vec3(), rng);
      if (dot(world.terrain.normalAt(normal, d), d) > 0.5) continue;
      tried++;
      // Start below the cliff and run straight at it.
      const uphill = normalize(vec3(), addScaled(vec3(), scale(vec3(), normal, -1), d, dot(normal, d)));
      const foot = normalize(vec3(), addScaled(vec3(), d, uphill, -3.5 / 60));
      if (world.flatness(foot) < 0.85) continue;
      const body = createBody(scale(vec3(), foot, world.terrain.radiusAt(foot)), uphill);
      const start = length(body.position);
      walk(world, body, noon, 0.8, { buttons: Button.Sprint });
      expect(length(body.position) - start).toBeLessThan(4.5);
    }
  });
});

describe("solid things", () => {
  test("a wall stops you, and you slide along it", () => {
    const world = testWorld({}, "warzone");
    const wall = world.props.find((p) => p.kind === "wall")!;
    const d = normalize(vec3(), addScaled(vec3(), wall.position, wall.forward, 3));
    const body = createBody(scale(vec3(), d, world.terrain.radiusAt(d)), scale(vec3(), wall.forward, -1));
    walk(world, body, noon, 2);
    const rel = addScaled(vec3(), body.position, wall.position, -1);
    expect(dot(rel, wall.forward)).toBeGreaterThan(0.6);
  });

  test("you can jump on a crate and stand there", () => {
    const world = testWorld({ gravity: "light" }, "warzone");
    const crate = world.props.find((p) => p.kind === "crate")!;
    const body = createBody(scale(vec3(), crate.up, length(crate.position) + 2.5), crate.forward);
    body.grounded = false;
    walk(world, body, noon, 2, { amount: 0 });
    expect(body.grounded).toBe(true);
    expect(length(body.position)).toBeCloseTo(length(crate.position) + 1.3, 2);
  });
});

describe("teleporting to someone", () => {
  test("you stand still while you come apart and while you come together", () => {
    const body = standAt(plain, vec3(0, 1, 0), vec3(1, 0, 0));
    const from = { ...body.position };
    startHop(body, normalize(vec3(), vec3(1, 0.2, 0)), plain.env.radius);
    const phases: number[] = [];
    const moved: number[] = [];
    let last = { ...from };
    walk(plain, body, noon, 4, { amount: 0, each: (b, r) => {
      if (r.finishedHop) return false;
      phases.push(hopPhase(b));
      moved.push(distance(b.position, last));
      last = { ...b.position };
      return true;
    } });
    // It only ever goes forward, through light in the middle.
    for (let i = 1; i < phases.length; i++) expect(phases[i]).toBeGreaterThanOrEqual(phases[i - 1]);
    expect(phases[0]).toBeLessThan(0.05);
    expect(phases.at(-1)).toBeGreaterThan(0.95);
    // Nobody is seen sliding: all the movement happens while they're gone.
    phases.forEach((phase, i) => {
      if (phase < 0.49 || phase > 0.51) expect(moved[i]).toBeLessThan(0.02);
    });
    expect(moved.reduce((a, b) => a + b, 0)).toBeGreaterThan(50);
  });

  test("is quick: the far side of the planet is under three seconds away", () => {
    const body = standAt(plain, vec3(0, 1, 0), vec3(1, 0, 0));
    startHop(body, vec3(0, -1, 0), plain.env.radius);
    expect(body.hopDuration).toBeLessThan(3);
  });

  test("lands beside the target from anywhere on the planet", () => {
    const rng = new Rng(6);
    for (let i = 0; i < 20; i++) {
      const body = standAt(plain, randomDirection(vec3(), rng));
      const target = randomDirection(vec3(), rng);
      startHop(body, target, plain.env.radius);
      expect(body.hopDuration).toBeLessThanOrEqual(4);
      let done = false;
      walk(plain, body, noon, 4.2, { amount: 0, each: (_, r) => !(done = r.finishedHop) });
      expect(done).toBe(true);
      expect(distance(normalize(vec3(), body.position), target) * 60).toBeLessThan(0.1);
      expect(length(body.position)).toBeCloseTo(plain.terrain.radiusAt(target), 3);
    }
  });

  test("works to the exact far side of the planet", () => {
    const body = standAt(plain, vec3(0, 1, 0), vec3(1, 0, 0));
    startHop(body, vec3(0, -1, 0), plain.env.radius);
    walk(plain, body, noon, 4.2, { amount: 0 });
    expect(isFinite3(body.position)).toBe(true);
    expect(body.position.y).toBeLessThan(-50);
  });
});

describe("knocks", () => {
  test("an upward shove takes you off the ground", () => {
    const body = standAt(plain);
    knock(body, scale(vec3(), TOWN, 8));
    walk(plain, body, noon, 0.3, { amount: 0 });
    expect(body.grounded).toBe(false);
    expect(length(body.position)).toBeGreaterThan(plain.terrain.radiusAt(TOWN) + 1);
  });
});

describe("browser and server agreement", () => {
  test("replaying the same inputs gives exactly the same result", () => {
    const world = testWorld({ land: "canyons", life: "mushrooms", liquid: "water" }, "wild", 8);
    const rng = new Rng(77);
    const a = standAt(world);
    const b = createBody(a.position, a.forward);
    copyBody(b, a);
    const result = createStepResult();
    const aim = vec3();
    const clock = clockAt(world, 0.3);
    const inputs = Array.from({ length: 4000 }, (_, i) => ({
      aim: { ...randomDirection(aim, rng) },
      moveAngle: rng.range(-3, 3), moveAmount: rng.next(), buttons: i % 50 < 30 ? rng.int(0, 63) : Button.Sprint,
    }));
    for (const input of inputs) stepBody(a, input, world, clock, TICK_DT, result);
    for (const input of inputs) stepBody(b, input, world, clock, TICK_DT, result);
    expect(b).toEqual(a);
  });
});

test("nobody falls through the world or breaks the maths, on 30 random planets", () => {
  for (let i = 0; i < 30; i++) {
    const world = new World(customPlanet(randomRecipe(i * 17 + 3, LAWS[i % 3])));
    const rng = new Rng(i);
    const body = standAt(world, world.spawns[0].direction);
    const result = createStepResult();
    const clock = createClock();
    const aim = randomDirection(vec3(), rng);
    let buttons = 0;
    let angle = 0;
    for (let t = 0; t < 2400; t++) {
      if (t % 20 === 0) {
        randomDirection(aim, rng);
        buttons = rng.int(0, 63);
        angle = rng.range(-3.1, 3.1);
      }
      readClock(clock, world.env, i * 60_000 + t * 25);
      stepBody(body, { aim, moveAngle: angle, moveAmount: 1, buttons }, world, clock, TICK_DT, result);
      expect(isFinite3(body.position)).toBe(true);
      const depth = world.terrain.radiusAt(body.position) - length(body.position);
      expect(depth).toBeLessThan(0.01);
      expect(length(body.position)).toBeLessThan(world.env.radius + 60);
      expect(length(body.velocity)).toBeLessThan(60);
    }
  }
});

test("standing still on level ground never drifts", () => {
  const body = standAt(plain, offset(TOWN, 3, 3, 60));
  const from = { ...body.position };
  walk(plain, body, noon, 30, { amount: 0 });
  expect(distance(from, body.position)).toBeLessThan(1e-6);
});
