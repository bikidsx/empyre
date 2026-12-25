import { describe, expect, test } from "bun:test";
import { Rng } from "../math/rng";
import { addScaled, cross, distance, dot, length, normalize, scale, vec3, type Vec3 } from "../math/vec3";
import { customPlanet, OFFICIAL_PLANETS } from "./catalog";
import { createClock, readClock, TOWN } from "./clock";
import { placeSolid, pushOut, rayCollider, topRadius, type Frame } from "./colliders";
import { DIALS, LAWS } from "./dials";
import { offset } from "./layout";
import { PROP_SOLIDS } from "./props";
import { randomRecipe } from "./recipe";
import { randomDirection } from "./terrain";
import { World } from "./world";

const [hub, wild, war] = OFFICIAL_PLANETS.map((spec) => new World(spec));

const frame: Frame = { position: vec3(0, 60, 0), right: vec3(1, 0, 0), up: vec3(0, 1, 0), forward: vec3(0, 0, 1) };

describe("colliders", () => {
  const box = placeSolid(frame, { shape: "box", x: 0, z: 0, halfX: 2, halfZ: 1, bottom: 0, top: 3 }, 1);
  const post = placeSolid(frame, { shape: "cylinder", radius: 1, bottom: 0, top: 3 }, 1);

  test("a body walking into a box is pushed straight back out", () => {
    const feet = vec3(2.2, 60, 0.3);
    const n = vec3();
    expect(pushOut(box, feet, 0.4, 1.8, 0.5, n)).toBe(true);
    expect(feet.x).toBeCloseTo(2.4, 9);
    expect(feet.z).toBeCloseTo(0.3, 9);
    expect(n).toEqual({ x: 1, y: 0, z: 0 });
  });

  test("a body stuck inside leaves by the nearest side", () => {
    const feet = vec3(0.1, 60, -0.8);
    pushOut(box, feet, 0.4, 1.8, 0.5, vec3());
    expect(feet.z).toBeCloseTo(-1.4, 9);
  });

  test("a post pushes in the direction you came from", () => {
    const feet = vec3(0.6, 60, 0.8);
    pushOut(post, feet, 0.4, 1.8, 0.5, vec3());
    expect(Math.hypot(feet.x, feet.z)).toBeCloseTo(1.4, 9);
  });

  test("standing on top or passing underneath is left alone", () => {
    expect(pushOut(box, vec3(0, 62.8, 0), 0.4, 1.8, 0.5, vec3())).toBe(false);
    const high = placeSolid(frame, { shape: "box", x: 0, z: 0, halfX: 2, halfZ: 2, bottom: 2.5, top: 3 }, 1);
    expect(pushOut(high, vec3(0, 60, 0), 0.4, 1.8, 0.5, vec3())).toBe(false);
  });

  test("the top is found only over the shape", () => {
    expect(topRadius(post, vec3(0, 1, 0), 0)).toBeCloseTo(63, 9);
    expect(topRadius(post, normalize(vec3(), vec3(0.1, 1, 0)), 0)).toBe(0);
  });

  test("rays hit the near side, and miss what they should", () => {
    expect(rayCollider(box, vec3(10, 61, 0), vec3(-1, 0, 0), 50)).toBeCloseTo(8, 9);
    expect(rayCollider(post, vec3(10, 61, 0), vec3(-1, 0, 0), 50)).toBeCloseTo(9, 9);
    expect(rayCollider(post, vec3(10, 61, 1.2), vec3(-1, 0, 0), 50)).toBe(Infinity);
    expect(rayCollider(box, vec3(10, 64, 0), vec3(-1, 0, 0), 50)).toBe(Infinity);
    expect(rayCollider(box, vec3(10, 61, 0), vec3(-1, 0, 0), 5)).toBe(Infinity);
    expect(rayCollider(box, vec3(10, 61, 0), vec3(1, 0, 0), 50)).toBe(Infinity);
    expect(rayCollider(post, vec3(0, 70, 0), vec3(0, -1, 0), 50)).toBeCloseTo(7, 9);
  });
});

describe("planet layout", () => {
  test("rebuilding a planet gives the same props in the same places", () => {
    const again = new World(OFFICIAL_PLANETS[1]);
    expect(again.props).toEqual(wild.props);
    expect(again.pickups).toEqual(wild.pickups);
    expect(again.spawns).toEqual(wild.spawns);
  });

  test("EMPYRE stands on the hub and reads left to right from the town", () => {
    const letters = hub.props.filter((p) => p.kind.startsWith("letter-"));
    expect(letters.map((p) => p.kind.slice(-1)).join("")).toBe("EMPYRE");
    const eye = scale(vec3(), TOWN, hub.terrain.radiusAt(TOWN) + 1.7);
    const middle = normalize(vec3(), addScaled(vec3(), letters[2].position, letters[3].position, 1));
    const look = normalize(vec3(), addScaled(vec3(), scale(vec3(), middle, 61), eye, -1));
    const right = cross(vec3(), look, TOWN);
    const across = letters.map((p) => dot(addScaled(vec3(), p.position, eye, -1), right));
    for (let i = 1; i < across.length; i++) expect(across[i]).toBeGreaterThan(across[i - 1] + 4);
    // Each letter's front faces the town.
    for (const p of letters) expect(dot(p.forward, addScaled(vec3(), eye, p.position, -1))).toBeGreaterThan(0);
  });

  test("no letters overlap", () => {
    const letters = hub.props.filter((p) => p.kind.startsWith("letter-"));
    for (let i = 1; i < letters.length; i++) {
      expect(distance(letters[i].position, letters[i - 1].position)).toBeGreaterThan(6);
    }
  });

  test("every prop stands on the ground, upright, with proper axes", () => {
    for (const world of [hub, wild, war]) {
      for (const p of world.props) {
        expect(Math.abs(length(p.position) - world.terrain.radiusAt(p.up))).toBeLessThan(0.35);
        expect(dot(p.right, p.up)).toBeCloseTo(0, 9);
        expect(length(p.right)).toBeCloseTo(1, 9);
        expect(distance(cross(vec3(), p.right, p.up), p.forward)).toBeLessThan(1e-9);
      }
    }
  });

  test("everyone spawns on dry ground with room to stand, on any planet", () => {
    const worlds = [hub, wild, war];
    for (let i = 0; i < 24; i++) worlds.push(new World(customPlanet(randomRecipe(i * 31 + 1, LAWS[i % 3]))));
    for (const world of worlds) {
      expect(world.spawns.length).toBeGreaterThanOrEqual(12);
      for (const spawn of world.spawns) {
        const feet = scale(vec3(), spawn.direction, world.terrain.radiusAt(spawn.direction));
        expect(length(feet)).toBeGreaterThan(world.seaRadius);
        for (const c of world.collidersNear(spawn.direction)) {
          expect(pushOut(c, { ...feet }, 0.4, 1.8, 0.5, vec3())).toBe(false);
        }
      }
    }
  });

  test("weapons exist only where fighting does, and every armed planet has a Comet", () => {
    expect(hub.pickups).toHaveLength(0);
    for (const world of [wild, war]) {
      const guns = world.pickups.flatMap((p) => (p.kind.type === "weapon" ? [p.kind.weapon] : []));
      expect(guns).toContain("comet");
      expect(world.pickups.some((p) => p.kind.type === "health")).toBe(true);
    }
  });

  test("pickups can be reached: dry and not inside anything", () => {
    for (const world of [wild, war]) {
      for (const pickup of world.pickups) {
        expect(length(pickup.position)).toBeGreaterThan(world.seaRadius);
        for (const c of world.collidersNear(pickup.direction)) {
          expect(pushOut(c, { ...pickup.position }, 0.3, 1.2, 0.5, vec3())).toBe(false);
        }
      }
    }
  });

  test("plants grow only on dry land, away from the town", () => {
    for (const p of hub.props.filter((prop) => prop.kind === "tree")) {
      expect(length(p.position)).toBeGreaterThan(hub.seaRadius);
      expect(distance(p.up, TOWN) * hub.env.radius).toBeGreaterThan(27);
    }
  });

  test("a full giant planet stays within its prop budget", () => {
    const recipe = randomRecipe(2, "wild");
    for (const land of DIALS.land) {
      const world = new World(customPlanet({ ...recipe, dials: { ...recipe.dials, size: "giant", land: land.id, life: "jungle" } }));
      expect(world.props.length).toBeLessThan(500);
    }
  });
});

describe("finding what's nearby", () => {
  test("the fast lookup never misses a collider the slow way finds", () => {
    const rng = new Rng(4);
    for (const world of [hub, wild, war]) {
      for (let n = 0; n < 1500; n++) {
        const anchor = rng.pick(world.colliders);
        const d = normalize(vec3(), anchor.position);
        const near = offset(d, rng.range(-3, 3), rng.range(-3, 3), world.env.radius);
        const feet = scale(vec3(), near, world.terrain.radiusAt(near));
        const slow = world.colliders.filter((c) => pushOut(c, { ...feet }, 0.45, 1.8, 0.5, vec3()));
        const fast = world.collidersNear(near);
        for (const c of slow) expect(fast.includes(c)).toBe(true);
      }
    }
  });

  test("you can stand on a crate but not be lifted onto a tower", () => {
    const support = { radius: 0, collider: null };
    const crate = war.props.find((p) => p.kind === "crate")!;
    const ground = war.terrain.radiusAt(crate.up);
    expect(war.support(support, crate.up, ground + 1.3).radius).toBeCloseTo(length(crate.position) + 1.3, 3);
    expect(war.support(support, crate.up, ground).radius).toBeCloseTo(ground, 6);
  });
});

describe("sight", () => {
  const above = (world: World, d: Vec3, h: number) => scale(vec3(), d, world.terrain.radiusAt(d) + h);

  test("people on opposite sides of the planet can't see each other", () => {
    expect(war.canSee(above(war, TOWN, 2), above(war, scale(vec3(), TOWN, -1), 2))).toBe(false);
  });

  test("the arena core blocks the view across it", () => {
    const west = offset(TOWN, -6, 0, war.env.radius);
    const east = offset(TOWN, 6, 0, war.env.radius);
    expect(war.canSee(above(war, west, 0.8), above(war, east, 0.8))).toBe(false);
    expect(war.canSee(above(war, west, 9), above(war, east, 9))).toBe(true);
  });

  test("raycasts agree with canSee", () => {
    const rng = new Rng(9);
    for (let i = 0; i < 300; i++) {
      const a = above(wild, randomDirection(vec3(), rng), 1.6);
      const b = above(wild, randomDirection(vec3(), rng), 1.6);
      expect(wild.canSee(a, b)).toBe(wild.canSee(b, a));
    }
  });
});

describe("special ground", () => {
  test("the town square is safe and has an edge", () => {
    expect(wild.inTownSquare(TOWN)).toBe(true);
    expect(wild.inTownSquare(offset(TOWN, 14, 0, 60))).toBe(true);
    expect(wild.inTownSquare(offset(TOWN, 17, 0, 60))).toBe(false);
  });

  test("the sea on Halfdark is solid at night and open by day", () => {
    const { env } = wild;
    const at = (phase: number) => readClock(createClock(), env, (3 + phase - env.dayOffset) * env.dayLength);
    expect(wild.seaIsSolid(at(0), TOWN)).toBe(true);
    expect(wild.seaIsSolid(at(0.5), TOWN)).toBe(false);
  });

  test("jungle plants clean the air around them only", () => {
    const recipe = randomRecipe(6, "haven");
    const jungle = new World(customPlanet({ ...recipe, dials: { ...recipe.dials, air: "toxic", life: "jungle", land: "plains" } }));
    const plant = jungle.props.find((p) => p.kind === "jungle-tree")!;
    expect(jungle.hasCleanAir(plant.position)).toBe(true);
    expect(jungle.hasCleanAir(scale(vec3(), plant.position, 1.3))).toBe(false);
  });
});

test("every kind of prop has a solid shape defined", () => {
  for (const world of [hub, wild, war]) for (const p of world.props) expect(PROP_SOLIDS[p.kind]).toBeDefined();
});
