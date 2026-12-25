import { fbm, noise3, ridge } from "../math/noise";
import { Rng } from "../math/rng";
import { addScaled, cross, dot, length, normalize, set, smoothstep, sub, vec3, type Vec3 } from "../math/vec3";
import { createCell, CubeGrid } from "./cube-grid";
import type { Dials } from "./dials";
import type { Environment } from "./environment";
import type { Recipe } from "./recipe";

/** A levelled patch of ground, so buildings and fights have somewhere to be. */
export interface Pad {
  direction: Vec3;
  /** Metres that are completely flat. */
  flat: number;
  /** Metres at which the land is back to normal. */
  blend: number;
}

export interface TerrainHit {
  distance: number;
  point: Vec3;
}

/** How much of the planet is under the sea for each kind of land. */
const SEA_SHARE: Record<Dials["land"], number> = {
  plains: 0.24, dunes: 0.16, canyons: 0.26, craters: 0.2, islands: 0.52, ruins: 0.14,
};

/** Pads stand at least this far above the sea. */
const PAD_FREEBOARD = 1.3;

/**
 * The ground of one planet. Heights are baked into a grid once. After that, the
 * drawn mesh and every collision check read the same numbers.
 */
export class Terrain {
  readonly grid: CubeGrid;
  /** x, y, z for each vertex. The renderer uses this array as it is. */
  readonly positions: Float32Array;
  /** Radius of the sea's surface, or 0 on a dry planet. */
  readonly seaRadius: number;
  readonly minRadius: number;
  readonly maxRadius: number;

  private readonly cell = createCell();
  private readonly p0 = vec3();
  private readonly p1 = vec3();
  private readonly p2 = vec3();
  private readonly normal = vec3();
  private readonly probe = vec3();

  constructor(recipe: Recipe, readonly env: Environment, pads: readonly Pad[]) {
    this.grid = new CubeGrid(env.grid);
    const count = this.grid.vertexCount;
    const heights = new Float64Array(count);
    const land = createLand(recipe, env);
    this.grid.forEachVertex((index, d) => {
      heights[index] = land(d);
    });

    const share = env.liquid === "dry" ? 0 : SEA_SHARE[recipe.dials.land];
    const sea = share > 0 ? Float64Array.from(heights).sort()[Math.floor(count * share)] : -Infinity;
    this.seaRadius = share > 0 ? env.radius + sea : 0;

    const levels = pads.map((pad) => Math.max(land(pad.direction) * 0.6, sea + PAD_FREEBOARD, -2));
    this.positions = new Float32Array(count * 3);
    let min = Infinity;
    let max = 0;
    this.grid.forEachVertex((index, d) => {
      let height = heights[index];
      for (let p = 0; p < pads.length; p++) {
        const away = env.radius * Math.sqrt(squaredGap(d, pads[p].direction));
        if (away >= pads[p].blend) continue;
        const weight = 1 - smoothstep(pads[p].flat, pads[p].blend, away);
        height += (levels[p] - height) * weight;
      }
      const r = env.radius + height;
      this.positions[index * 3] = d.x * r;
      this.positions[index * 3 + 1] = d.y * r;
      this.positions[index * 3 + 2] = d.z * r;
      if (r < min) min = r;
      if (r > max) max = r;
    });
    this.minRadius = min - 0.5;
    this.maxRadius = max + 0.5;
  }

  /** Distance from the centre to the ground in this direction. `d` needn't be unit length. */
  radiusAt(d: Vec3): number {
    this.loadTriangle(d);
    return (dot(this.normal, this.p0) / dot(this.normal, d)) * length(d);
  }

  /** The slope under a point, as a unit vector. */
  normalAt(out: Vec3, d: Vec3): Vec3 {
    this.loadTriangle(d);
    return normalize(out, this.normal);
  }

  private loadTriangle(d: Vec3): void {
    const { face, i, j, a, b } = this.grid.locate(this.cell, d);
    const v00 = this.grid.vertex(face, i, j);
    const v11 = this.grid.vertex(face, i + 1, j + 1);
    this.read(this.p0, v00);
    if (a >= b) {
      this.read(this.p1, v00 + 1);
      this.read(this.p2, v11);
    } else {
      this.read(this.p1, v11);
      this.read(this.p2, v11 - 1);
    }
    sub(this.p1, this.p1, this.p0);
    sub(this.p2, this.p2, this.p0);
    cross(this.normal, this.p1, this.p2);
  }

  private read(out: Vec3, index: number): void {
    const p = this.positions;
    set(out, p[index * 3], p[index * 3 + 1], p[index * 3 + 2]);
  }

  /**
   * First place a straight line meets the ground, or null. Steps along the line
   * in small strides near the ground and long ones high above it, then narrows
   * down the crossing.
   */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): TerrainHit | null {
    const p = this.probe;
    let before = 0;
    let t = 0;
    while (t <= maxDistance) {
      addScaled(p, origin, direction, t);
      const r = length(p);
      if (r > this.maxRadius) {
        // Above every hilltop. Leave if heading out, otherwise skip ahead.
        const climb = dot(p, direction);
        if (climb >= 0) return null;
        before = t;
        t += Math.max(0.5, (r - this.maxRadius) * 0.9);
        continue;
      }
      const above = r - this.radiusAt(p);
      if (above <= 0) {
        if (t === 0) return { distance: 0, point: { x: p.x, y: p.y, z: p.z } };
        return this.narrow(origin, direction, before, t);
      }
      before = t;
      t += above < 2 ? 0.5 : Math.min(above * 0.4, 4);
    }
    return null;
  }

  private narrow(origin: Vec3, direction: Vec3, above: number, below: number): TerrainHit {
    const p = this.probe;
    for (let i = 0; i < 10; i++) {
      const middle = (above + below) / 2;
      addScaled(p, origin, direction, middle);
      if (length(p) > this.radiusAt(p)) above = middle;
      else below = middle;
    }
    addScaled(p, origin, direction, above);
    return { distance: above, point: { x: p.x, y: p.y, z: p.z } };
  }
}

function squaredGap(a: Vec3, b: Vec3): number {
  const x = a.x - b.x;
  const y = a.y - b.y;
  const z = a.z - b.z;
  return x * x + y * y + z * z;
}

/** Returns a function giving height in metres above the planet's average radius. */
function createLand(recipe: Recipe, env: Environment): (d: Vec3) => number {
  const seed = recipe.seed;
  const R = env.radius;
  /** Noise whose features are about `size` metres across. */
  const hills = (d: Vec3, size: number, octaves: number, salt: number) => {
    const f = R / size;
    return fbm(d.x * f, d.y * f, d.z * f, octaves, seed + salt);
  };

  switch (recipe.dials.land) {
    case "plains":
      return (d) => hills(d, 24, 3, 0) * 5.5 + hills(d, 7, 2, 40) * 0.6;

    case "dunes":
      return (d) => {
        // Bend the lines so the dunes curl instead of running dead straight.
        const bend = hills(d, 30, 2, 60) * 9;
        const f = R / 17;
        const crest = ridge(d.x * f + bend * 0.12, d.y * f * 0.45, d.z * f + bend * 0.12, 1, seed);
        return crest * crest * 5.5 - 2 + hills(d, 26, 2, 80) * 2;
      };

    case "canyons":
      return (d) => {
        const n = hills(d, 27, 3, 0);
        const shelf = smoothstep(-0.05, 0.05, n) * 6.5 + smoothstep(0.2, 0.28, n) * 5;
        return shelf - 3.5 + hills(d, 6, 2, 30) * 0.7;
      };

    case "craters": {
      const craters = placeCraters(seed, R);
      return (d) => {
        let bowl = 0;
        let rim = 0;
        for (const c of craters) {
          const away = (R * Math.sqrt(squaredGap(d, c.direction))) / c.radius;
          if (away >= 1.6) continue;
          if (away < 1) bowl = Math.min(bowl, c.depth * (away * away - 1));
          rim = Math.max(rim, c.depth * 0.42 * (1 - smoothstep(0, 0.6, Math.abs(away - 1))));
        }
        return bowl + rim + hills(d, 20, 3, 0) * 1.8;
      };
    }

    case "islands":
      return (d) => {
        const n = hills(d, 25, 3, 0);
        const peaks = smoothstep(0.1, 0.5, n) * 5;
        return n * 9 + peaks + hills(d, 6, 2, 30) * 0.5;
      };

    case "ruins":
      return (d) => hills(d, 32, 2, 0) * 3 + noise3(d.x * R * 0.2, d.y * R * 0.2, d.z * R * 0.2, seed) * 0.25;
  }
}

function placeCraters(seed: number, radius: number): { direction: Vec3; radius: number; depth: number }[] {
  const rng = new Rng(seed ^ 0x5bd1e995);
  const count = Math.round((radius * radius) / 150);
  return Array.from({ length: count }, (_, i) => {
    // A few big ones first, then plenty of small ones.
    const size = i < count * 0.25 ? rng.range(0.2, 0.3) * radius : rng.range(0.07, 0.15) * radius;
    return { direction: randomDirection(vec3(), rng), radius: size, depth: Math.min(6, size * 0.38) };
  });
}

/** Evenly spread random direction, without trigonometry. */
export function randomDirection(out: Vec3, rng: Rng): Vec3 {
  for (;;) {
    set(out, rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
    const l = dot(out, out);
    if (l > 0.01 && l <= 1) return normalize(out, out);
  }
}
