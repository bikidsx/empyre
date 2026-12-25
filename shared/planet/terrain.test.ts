import { describe, expect, test } from "bun:test";
import { Rng } from "../math/rng";
import { fibonacciPoint } from "../math/sphere";
import { addScaled, cross, distance, dot, length, normalize, scale, sub, vec3 } from "../math/vec3";
import { OFFICIAL_PLANETS } from "./catalog";
import { TOWN } from "./clock";
import { createCell, CubeGrid } from "./cube-grid";
import { DIALS, type Dials } from "./dials";
import { deriveEnvironment } from "./environment";
import { randomDirection, Terrain } from "./terrain";

const base = OFFICIAL_PLANETS[0].recipe;
const TOWN_PAD = { direction: TOWN, flat: 12, blend: 22 };

function build(dials: Partial<Dials> = {}, seed = 12, pads = [TOWN_PAD]) {
  const recipe = { ...base, seed, dials: { ...base.dials, ...dials } };
  return new Terrain(recipe, deriveEnvironment(recipe), pads);
}

describe("cube grid", () => {
  test("finds the right cell for every corner and centre", () => {
    const grid = new CubeGrid(12);
    const cell = createCell();
    const d = vec3();
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < 12; j++) {
        for (let i = 0; i < 12; i++) {
          const a = grid.vertexDirection(vec3(), face, i, j);
          const b = grid.vertexDirection(vec3(), face, i + 1, j + 1);
          normalize(d, { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
          grid.locate(cell, d);
          expect([cell.face, cell.i, cell.j]).toEqual([face, i, j]);
          expect(cell.a).toBeGreaterThan(0.2);
          expect(cell.a).toBeLessThan(0.8);
        }
      }
    }
  });

  test("every triangle faces outwards", () => {
    const grid = new CubeGrid(6);
    const directions: ReturnType<typeof vec3>[] = [];
    grid.forEachVertex((_, d) => directions.push({ ...d }));
    const triangles = grid.triangles();
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [directions[triangles[t]], directions[triangles[t + 1]], directions[triangles[t + 2]]];
      const n = cross(vec3(), sub(vec3(), b, a), sub(vec3(), c, a));
      expect(dot(n, a)).toBeGreaterThan(0);
    }
  });

  test("cells are close to the same size everywhere", () => {
    const grid = new CubeGrid(16);
    let min = 9;
    let max = 0;
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 16; j++) {
        const gap = distance(grid.vertexDirection(vec3(), 0, i, j), grid.vertexDirection(vec3(), 0, i + 1, j));
        min = Math.min(min, gap);
        max = Math.max(max, gap);
      }
    }
    expect(max / min).toBeLessThan(2.1);
  });
});

describe("terrain", () => {
  test("two builds of the same planet are identical, byte for byte", () => {
    for (const land of DIALS.land) {
      expect(build({ land: land.id }).positions).toEqual(build({ land: land.id }).positions);
    }
  });

  test("the hub's ground never changes by accident", () => {
    const { positions } = build({}, base.seed);
    let hash = 7;
    for (let i = 0; i < positions.length; i += 97) hash = (Math.imul(hash, 31) + Math.round(positions[i] * 1000)) | 0;
    expect(hash).toMatchSnapshot();
  });

  test("the ground you stand on is exactly the ground that is drawn", () => {
    const terrain = build({ land: "canyons" });
    const triangles = terrain.grid.triangles();
    const p = terrain.positions;
    const rng = new Rng(3);
    for (let n = 0; n < 3000; n++) {
      const t = rng.int(0, triangles.length / 3 - 1) * 3;
      const corner = (k: number) => vec3(p[triangles[t + k] * 3], p[triangles[t + k] * 3 + 1], p[triangles[t + k] * 3 + 2]);
      let u = rng.range(0.02, 0.96);
      let v = rng.range(0.02, 0.96);
      if (u + v > 0.98) [u, v] = [(1 - u) * 0.9, (1 - v) * 0.9];
      if (u + v > 0.98) continue;
      const [a, b, c] = [corner(0), corner(1), corner(2)];
      const point = vec3(
        a.x + (b.x - a.x) * u + (c.x - a.x) * v,
        a.y + (b.y - a.y) * u + (c.y - a.y) * v,
        a.z + (b.z - a.z) * u + (c.z - a.z) * v,
      );
      expect(terrain.radiusAt(point)).toBeCloseTo(length(point), 4);
    }
  });

  test("there are no gaps: a tiny step never jumps, even across cube edges", () => {
    const terrain = build({ land: "plains" });
    const rng = new Rng(8);
    const a = vec3();
    const step = vec3();
    for (let n = 0; n < 5000; n++) {
      randomDirection(a, rng);
      randomDirection(step, rng);
      const b = normalize(vec3(), addScaled(vec3(), a, step, 1e-5));
      expect(Math.abs(terrain.radiusAt(a) - terrain.radiusAt(b))).toBeLessThan(0.01);
    }
  });

  test("the direction's length doesn't matter", () => {
    const terrain = build();
    const d = normalize(vec3(), vec3(0.3, -0.5, 0.7));
    expect(terrain.radiusAt(scale(vec3(), d, 77))).toBeCloseTo(terrain.radiusAt(d), 9);
  });

  test("slopes point away from the planet", () => {
    const terrain = build({ land: "craters" });
    const d = vec3();
    const n = vec3();
    for (let i = 0; i < 2000; i++) {
      fibonacciPoint(d, i, 2000);
      terrain.normalAt(n, d);
      expect(dot(n, d)).toBeGreaterThan(0);
      expect(length(n)).toBeCloseTo(1, 9);
    }
  });

  test("the town is level and above the sea on every kind of planet", () => {
    for (const land of DIALS.land) {
      for (const seed of [1, 2, 3, 4]) {
        const terrain = build({ land: land.id }, seed);
        const centre = terrain.radiusAt(TOWN);
        expect(centre).toBeGreaterThan(terrain.seaRadius + 1);
        const near = normalize(vec3(), addScaled(vec3(), TOWN, vec3(1, 0, 0), 8 / 60));
        expect(Math.abs(terrain.radiusAt(near) - centre)).toBeLessThan(0.05);
      }
    }
  });

  test("land stays within walking height of the average", () => {
    for (const land of DIALS.land) {
      const terrain = build({ land: land.id });
      expect(terrain.minRadius).toBeGreaterThan(48);
      expect(terrain.maxRadius).toBeLessThan(76);
    }
  });

  test("islands are about half sea, and a dry planet has none", () => {
    const terrain = build({ land: "islands" });
    const d = vec3();
    let wet = 0;
    for (let i = 0; i < 5000; i++) if (terrain.radiusAt(fibonacciPoint(d, i, 5000)) < terrain.seaRadius) wet++;
    expect(wet / 5000).toBeGreaterThan(0.38);
    expect(wet / 5000).toBeLessThan(0.6);
    expect(build({ liquid: "dry" }).seaRadius).toBe(0);
  });
});

describe("lines of sight", () => {
  test("a line straight down hits the ground below", () => {
    const terrain = build();
    const d = normalize(vec3(), vec3(0.2, 0.9, -0.4));
    const start = scale(vec3(), d, 90);
    const hit = terrain.raycast(start, scale(vec3(), d, -1), 100);
    expect(hit?.distance).toBeCloseTo(90 - terrain.radiusAt(d), 1);
  });

  test("a level line is stopped by the horizon, not carried on for ever", () => {
    const terrain = build({ land: "ruins" });
    const eye = scale(vec3(), TOWN, terrain.radiusAt(TOWN) + 1.6);
    expect(terrain.raycast(eye, vec3(1, 0, 0), 200)).toBeNull();
    // From head height the horizon is about 13 degrees below level on a 60 m planet.
    const down = normalize(vec3(), addScaled(vec3(), vec3(1, 0, 0), TOWN, -0.35));
    const hit = terrain.raycast(eye, down, 200);
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeLessThan(15);
  });

  test("a line pointing away finds nothing", () => {
    const terrain = build();
    expect(terrain.raycast(scale(vec3(), TOWN, 80), TOWN, 500)).toBeNull();
  });

  test("the hit point sits on the surface", () => {
    const terrain = build({ land: "canyons" });
    const rng = new Rng(1);
    let hits = 0;
    for (let i = 0; i < 500; i++) {
      const from = randomDirection(vec3(), rng);
      scale(from, from, terrain.radiusAt(from) + 3);
      const hit = terrain.raycast(from, randomDirection(vec3(), rng), 80);
      if (!hit) continue;
      hits++;
      expect(Math.abs(length(hit.point) - terrain.radiusAt(hit.point))).toBeLessThan(0.05);
    }
    expect(hits).toBeGreaterThan(200);
  });
});
