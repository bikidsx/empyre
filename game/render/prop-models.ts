import type { BufferGeometry } from "three";
import { hash01 } from "../../shared/math/rng";
import { LETTER_DEPTH, type PropKind } from "../../shared/planet/props";
import { Glow, ModelBuilder } from "./model-builder";
import { mixRgb, rgb, type Palette, type Rgb } from "./palette";

const dim = (c: Rgb, by: number): Rgb => [c[0] * by, c[1] * by, c[2] * by];

const WOOD = rgb("#7a5238");
const DARK_WOOD = rgb("#5a3a29");
const METAL = rgb("#3b4249");
const PALE_METAL = rgb("#8d979c");
const CONCRETE = rgb("#a39c92");
const CREAM = rgb("#f4e8d0");
const BRICK = rgb("#c4502f");
const GLASS = rgb("#1b2833");
const BULB = rgb("#ffcf87");
const FIRE = rgb("#ff7a1f");

/** Every prop, modelled to match its solid shape in shared/planet/props.ts. */
export function buildProp(kind: PropKind, p: Palette): BufferGeometry {
  const m = new ModelBuilder();
  switch (kind) {
    case "tree": tree(m, p); break;
    case "jungle-tree": jungleTree(m, p); break;
    case "mushroom": mushroom(m, p); break;
    case "crystal": crystal(m, p); break;
    case "dead-tree": deadTree(m, p); break;
    case "rock": rock(m, p, 0.95, 0.62, 3); break;
    case "boulder": rock(m, p, 2, 1.32, 8); break;
    case "lamp": lamp(m, p); break;
    case "campfire": campfire(m); break;
    case "bench": bench(m); break;
    case "dance-floor": danceFloor(m); break;
    case "crate": crate(m, p); break;
    case "wall": wall(m, p); break;
    case "pillar": pillar(m); break;
    case "house": house(m); break;
    case "tower": tower(m, p); break;
    case "lighthouse": lighthouse(m); break;
    case "arena-core": arenaCore(m); break;
    default: letter(m, kind.slice(-1)); break;
  }
  return m.build();
}

function tree(m: ModelBuilder, p: Palette): void {
  m.tube(0.15, 0.3, 2.6, 6, { color: WOOD }, { at: [0, 1.1, 0] });
  m.tube(0.05, 0.11, 1.1, 5, { color: WOOD }, { at: [0.36, 2, 0.05], turn: [0, 0, -0.75] });
  const leaf = { color: p.leaf, alt: p.leafAlt };
  m.lump(1.35, 1, 0.13, 1, { ...leaf, sway: 0.35 }, { at: [0, 3.25, 0], size: [1, 0.86, 1] });
  m.lump(0.85, 1, 0.14, 2, { ...leaf, sway: 0.45 }, { at: [0.95, 2.75, 0.35], size: [1, 0.85, 1] });
  m.lump(0.72, 1, 0.14, 3, { color: dim(p.leaf, 0.86), alt: dim(p.leafAlt, 0.9), sway: 0.45 }, { at: [-0.8, 2.7, -0.4] });
  m.lump(0.62, 1, 0.15, 4, { ...leaf, sway: 0.6 }, { at: [-0.15, 4.2, 0.25] });
}

function jungleTree(m: ModelBuilder, p: Palette): void {
  const trunk = rgb("#6b5138");
  m.tube(0.34, 0.5, 2.6, 7, { color: trunk }, { at: [0, 1.1, 0] });
  m.tube(0.27, 0.34, 2.6, 7, { color: dim(trunk, 1.12), sway: 0.08 }, { at: [0.08, 3.6, 0], turn: [0, 0, -0.06] });
  m.tube(0.18, 0.27, 2.4, 7, { color: trunk, sway: 0.18 }, { at: [0.22, 5.9, 0], turn: [0, 0, -0.06] });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571 + 0.3;
    m.box(0.12, 0.9, 0.5, { color: dim(trunk, 0.8) }, { at: [Math.cos(a) * 0.45, 0.15, Math.sin(a) * 0.45], turn: [0, -a + 1.57, 0] });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const long = 2.1 + (i % 3) * 0.35;
    const droop = -0.32 - (i % 2) * 0.22;
    m.lump(1, 0, 0.08, i, { color: i % 2 ? p.leaf : dim(p.leaf, 0.82), alt: p.leafAlt, sway: 0.55 }, {
      at: [0.3 + Math.cos(a) * long * 0.62, 7.1 + (i % 2) * 0.28, Math.sin(a) * long * 0.62],
      turn: [0, -a, droop], size: [long * 0.72, 0.16, 0.62],
    });
  }
  m.lump(0.62, 1, 0.12, 9, { color: p.leafAlt, sway: 0.4 }, { at: [0.3, 7.35, 0] });
  m.gem(0.17, 0, { color: p.accent, sway: 0.4 }, { at: [0.62, 6.85, 0.25] });
  m.gem(0.17, 0, { color: p.accent, sway: 0.4 }, { at: [0.05, 6.8, -0.3] });
}

function mushroom(m: ModelBuilder, p: Palette): void {
  const flesh = rgb("#f0dfc4");
  m.tube(0.32, 0.5, 2.7, 9, { color: flesh, alt: dim(flesh, 0.92) }, { at: [0, 1.2, 0] });
  m.tube(0.62, 0.42, 0.22, 9, { color: dim(flesh, 0.85) }, { at: [0, 1.95, 0] });
  // Gills glow softly after dark.
  m.tube(1.62, 0.55, 0.34, 14, { color: p.accent, glow: Glow.Night, bright: 0.9 }, { at: [0, 2.56, 0] });
  m.lump(1.75, 1, 0.045, 5, { color: p.leaf, alt: p.leafAlt }, { at: [0, 2.72, 0], size: [1, 0.42, 1] });
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const r = i === 0 ? 0 : 0.65 + (i % 3) * 0.32;
    m.lump(0.17 + (i % 3) * 0.06, 0, 0.1, i, { color: flesh }, {
      at: [Math.cos(a) * r, 2.76 + 0.7 * Math.sqrt(Math.max(0, 1 - (r / 1.75) ** 2)), Math.sin(a) * r], size: [1, 0.5, 1],
    });
  }
}

function crystal(m: ModelBuilder, p: Palette): void {
  const shard = (x: number, z: number, height: number, radius: number, lean: [number, number], bright: number) => {
    const style = { color: dim(p.leaf, 0.75), alt: dim(p.leafAlt, 0.75), glow: Glow.Always, bright };
    const turn: [number, number, number] = [lean[0], x * 3, lean[1]];
    m.tube(radius * 0.86, radius, height, 6, style, { at: [x - lean[1] * height * 0.5, height * 0.5 - 0.15, z + lean[0] * height * 0.5], turn });
    m.cone(radius * 0.86, radius * 2, 6, { ...style, bright: bright * 1.6 }, {
      at: [x - lean[1] * (height + radius), height - 0.15 + radius * 0.98, z + lean[0] * (height + radius)], turn,
    });
  };
  shard(0, 0, 2.1, 0.42, [0, 0.05], 0.32);
  shard(0.42, 0.18, 1.25, 0.26, [0.12, -0.32], 0.24);
  shard(-0.38, 0.24, 1.45, 0.24, [0.2, 0.28], 0.28);
  shard(0.05, -0.44, 1, 0.22, [-0.36, 0], 0.2);
  shard(-0.3, -0.36, 0.7, 0.16, [-0.3, 0.42], 0.2);
}

function deadTree(m: ModelBuilder, p: Palette): void {
  const bark = p.leaf;
  const alt = p.leafAlt;
  m.tube(0.16, 0.3, 2.4, 6, { color: bark, alt }, { at: [0, 1, 0], turn: [0, 0, 0.05] });
  m.tube(0.09, 0.16, 1.5, 5, { color: bark, alt, sway: 0.1 }, { at: [0.18, 2.75, 0], turn: [0.1, 0, -0.35] });
  const branch = (at: [number, number, number], turn: [number, number, number], long: number) => {
    m.tube(0.035, 0.09, long, 4, { color: dim(bark, 0.85), alt, sway: 0.25 }, { at, turn });
  };
  branch([-0.55, 2.35, 0.1], [0.1, 0, 0.95], 1.4);
  branch([0.75, 3.15, 0.2], [0.5, 0, -1.05], 1.2);
  branch([-0.05, 3.5, -0.42], [-0.75, 0, 0.1], 1.1);
  branch([0.35, 1.75, 0.45], [0.95, 0, -0.35], 0.9);
  // A lantern someone left behind.
  m.tube(0.012, 0.012, 0.5, 3, { color: METAL, sway: 0.4 }, { at: [-1.05, 2.45, 0.15] });
  m.tube(0.11, 0.13, 0.24, 6, { color: p.accent, glow: Glow.Night, bright: 4, sway: 0.4 }, { at: [-1.05, 2.1, 0.15] });
  m.cone(0.16, 0.12, 6, { color: METAL, sway: 0.4 }, { at: [-1.05, 2.28, 0.15] });
}

function rock(m: ModelBuilder, p: Palette, radius: number, squash: number, seed: number): void {
  const stone = mixRgb(p.cliff, p.peak, 0.25);
  m.lump(radius, 1, 0.13, seed, { color: stone, alt: dim(p.cliff, 1.15) }, { at: [0, radius * 0.18, 0], size: [1, squash / 0.95, 0.94] });
  m.lump(radius * 0.42, 0, 0.16, seed + 5, { color: dim(stone, 0.88), alt: p.cliff }, { at: [radius * 0.85, 0.05, radius * 0.4] });
}

function lamp(m: ModelBuilder, p: Palette): void {
  m.tube(0.2, 0.28, 0.26, 8, { color: METAL }, { at: [0, 0.05, 0] });
  m.tube(0.05, 0.08, 2.9, 7, { color: METAL }, { at: [0, 1.5, 0] });
  m.tube(0.13, 0.06, 0.12, 8, { color: PALE_METAL }, { at: [0, 2.9, 0] });
  m.gem(0.25, 1, { color: mixRgb(p.lamp, BULB, 0.6), glow: Glow.Night, bright: 6 }, { at: [0, 3.14, 0] });
  m.cone(0.3, 0.16, 8, { color: METAL }, { at: [0, 3.44, 0] });
}

function campfire(m: ModelBuilder): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    m.lump(0.17, 0, 0.15, i, { color: rgb("#7b746c"), alt: rgb("#8f877c") }, { at: [Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55] });
  }
  for (let i = 0; i < 3; i++) {
    m.tube(0.07, 0.08, 0.9, 5, { color: DARK_WOOD }, { at: [0, 0.14, 0], turn: [Math.PI / 2 - 0.2, i * 1.05, 0] });
  }
  m.cone(0.27, 0.95, 5, { color: FIRE, glow: Glow.Always, bright: 5, sway: 1 }, { at: [0, 0.55, 0] });
  m.cone(0.17, 0.62, 5, { color: rgb("#ffd05a"), glow: Glow.Always, bright: 7, sway: 1 }, { at: [0.1, 0.42, 0.08] });
  m.cone(0.13, 0.5, 5, { color: FIRE, glow: Glow.Always, bright: 4, sway: 1 }, { at: [-0.13, 0.36, -0.06] });
}

function bench(m: ModelBuilder): void {
  m.box(2, 0.07, 0.22, { color: WOOD }, { at: [0, 0.42, 0.14] });
  m.box(2, 0.07, 0.22, { color: dim(WOOD, 1.12) }, { at: [0, 0.42, -0.14] });
  for (const x of [-0.78, 0.78]) m.box(0.12, 0.62, 0.42, { color: METAL }, { at: [x, 0.09, 0] });
}

function danceFloor(m: ModelBuilder): void {
  m.box(8, 0.6, 8, { color: rgb("#22262c") }, { at: [0, -0.18, 0] });
  const tiles = [rgb("#ff5a5f"), rgb("#ffb02e"), rgb("#2ec4b6"), rgb("#f4f1de")];
  for (let x = 0; x < 7; x++) {
    for (let z = 0; z < 7; z++) {
      const color = tiles[Math.floor(hash01(x, z, 4) * tiles.length)];
      m.box(1, 0.05, 1, { color, glow: Glow.Beat, bright: 1.6, sway: 0 }, { at: [(x - 3) * 1.1, 0.135, (z - 3) * 1.1] });
    }
  }
}

function crate(m: ModelBuilder, p: Palette): void {
  m.box(1.32, 1.5, 1.32, { color: rgb("#8b7353"), alt: rgb("#5f7376") }, { at: [0, 0.52, 0] });
  const edge = { color: METAL };
  for (const x of [-0.64, 0.64]) for (const z of [-0.64, 0.64]) m.box(0.13, 1.56, 0.13, edge, { at: [x, 0.52, z] });
  for (const y of [1.24, 0.12]) {
    for (const s of [-0.64, 0.64]) {
      m.box(1.3, 0.12, 0.13, edge, { at: [0, y, s] });
      m.box(0.13, 0.12, 1.3, edge, { at: [s, y, 0] });
    }
  }
  m.box(1.33, 0.16, 1.33, { color: p.accent, glow: Glow.Night, bright: 0.9 }, { at: [0, 0.7, 0] });
}

function wall(m: ModelBuilder, p: Palette): void {
  for (let i = 0; i < 3; i++) {
    const tone = [1, 0.9, 1.06][i];
    m.box(1.54, 2 + (i % 2) * 0.06, 0.6, { color: dim(CONCRETE, tone) }, { at: [(i - 1) * 1.6, 0.47, 0] });
  }
  m.box(4.8, 0.13, 0.64, { color: METAL }, { at: [0, 1.46, 0] });
  m.box(4.4, 0.07, 0.68, { color: p.accent, glow: Glow.Night, bright: 1.6 }, { at: [0, 1.2, 0] });
}

function pillar(m: ModelBuilder): void {
  m.box(1.3, 0.5, 1.3, { color: CONCRETE }, { at: [0, 0.05, 0] });
  m.tube(0.46, 0.54, 3.5, 9, { color: dim(CREAM, 0.8), alt: CONCRETE }, { at: [0, 2, 0] });
  m.box(1.2, 0.3, 1.2, { color: CONCRETE }, { at: [0, 3.88, 0] });
  m.lump(0.6, 0, 0.2, 4, { color: dim(CONCRETE, 0.92) }, { at: [0.1, 4.12, 0], size: [1, 0.42, 0.9] });
}

function house(m: ModelBuilder): void {
  const plaster = { color: rgb("#c9b79a"), alt: rgb("#a7a59f") };
  const inside = { color: rgb("#8d7f6c"), alt: rgb("#7d7b76") };
  m.box(6.4, 4.2, 0.5, plaster, { at: [0, 1.1, -3] });
  m.box(0.5, 4.2, 6, plaster, { at: [-3, 1.1, 0] });
  m.box(0.5, 4.2, 4.2, plaster, { at: [3, 1.1, -0.9] });
  m.box(2.4, 4.2, 0.5, plaster, { at: [-2, 1.1, 3] });
  m.box(1.6, 2.4, 0.5, plaster, { at: [2.4, 0.2, 3] });
  m.box(3.2, 0.3, 3.2, inside, { at: [-1.4, 3.15, -1.4] });
  // Broken edges along the top.
  for (let i = 0; i < 5; i++) {
    m.lump(0.42, 0, 0.2, i, plaster, { at: [-2.6 + i * 1.3, 3.2, -3], size: [1, 0.55 + (i % 2) * 0.4, 0.55] });
  }
  const frame = { color: DARK_WOOD };
  const pane = { color: BULB, glow: Glow.Night, bright: 1.7 };
  const opening = (x: number, y: number, z: number, side: boolean, lit: boolean) => {
    const size = (w: number, h: number, d: number): [number, number, number] => (side ? [d, h, w] : [w, h, d]);
    m.box(...size(1.15, 1.25, 0.6), frame, { at: [x, y, z] });
    m.box(...size(0.88, 0.98, 0.66), lit ? pane : { color: GLASS }, { at: [x, y, z] });
  };
  opening(-1.4, 1.7, -3, false, true);
  opening(1.5, 1.7, -3, false, false);
  opening(-3, 1.7, 0.9, true, true);
  opening(3, 1.7, -1.4, true, false);
  m.box(0.18, 2.5, 0.62, frame, { at: [-0.74, 1.2, 3] });
}

function tower(m: ModelBuilder, p: Palette): void {
  const body = { color: rgb("#77716a"), alt: rgb("#5d666c") };
  m.box(4.8, 9.2, 4.8, body, { at: [0, 3.5, 0] });
  m.box(6, 0.4, 6, { color: CONCRETE }, { at: [0, 8.2, 0] });
  m.box(5.1, 0.35, 5.1, { color: dim(CONCRETE, 0.8) }, { at: [0, 4.1, 0] });
  for (let floor = 0; floor < 3; floor++) {
    for (let i = 0; i < 3; i++) {
      for (let side = 0; side < 4; side++) {
        const lit = hash01(floor, i, side, 9) < 0.45;
        const y = 1.4 + floor * 2.35 + (floor > 0 ? 0.35 : 0);
        const x = (i - 1) * 1.45;
        const place: [number, number, number] = side < 2 ? [x, y, side ? 2.41 : -2.41] : [side === 2 ? 2.41 : -2.41, y, x];
        const size: [number, number, number] = side < 2 ? [0.85, 1.2, 0.08] : [0.08, 1.2, 0.85];
        m.box(...size, lit ? { color: BULB, glow: Glow.Night, bright: 1.5 } : { color: GLASS }, { at: place });
      }
    }
  }
  m.box(0.14, 5.4, 0.5, { color: p.accent, glow: Glow.Night, bright: 3.4 }, { at: [2.56, 5.1, 2.3] });
  m.tube(0.04, 0.06, 2.6, 4, { color: METAL }, { at: [-1.7, 9.6, -1.7] });
  m.bead(0.13, { color: rgb("#ff3b2f"), glow: Glow.Night, bright: 6 }, { at: [-1.7, 10.95, -1.7] });
}

function lighthouse(m: ModelBuilder): void {
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const h = 12.6 / bands;
    const r = (y: number) => 2.05 - (y / 12.6) * 0.62;
    m.tube(r((i + 1) * h), r(i * h), h, 16, { color: i % 2 ? BRICK : CREAM }, { at: [0, -0.6 + (i + 0.5) * h, 0] });
  }
  m.tube(2.3, 2.6, 0.8, 16, { color: CONCRETE }, { at: [0, 0, 0] });
  m.tube(2.35, 1.7, 0.5, 16, { color: CREAM }, { at: [0, 12.15, 0] });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    m.box(0.07, 0.85, 0.07, { color: METAL }, { at: [Math.cos(a) * 2.25, 12.8, Math.sin(a) * 2.25] });
  }
  m.tube(2.3, 2.3, 0.06, 28, { color: METAL }, { at: [0, 13.22, 0] });
  m.tube(1.05, 1.05, 2.2, 10, { color: BULB, glow: Glow.Night, bright: 7 }, { at: [0, 13.5, 0] });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    m.box(0.09, 2, 0.09, { color: METAL }, { at: [Math.cos(a) * 1.1, 13.4, Math.sin(a) * 1.1] });
  }
  m.cone(1.5, 1.3, 14, { color: BRICK }, { at: [0, 15.2, 0] });
  m.ball(0.2, { color: METAL }, { at: [0, 15.95, 0] }, 8);
  m.box(1.1, 2.1, 0.5, { color: DARK_WOOD }, { at: [0, 1.2, 1.95] });
  for (const [y, a] of [[4.6, 0.6], [7.4, 2.6], [9.8, 4.4]]) {
    const r = 2.0 - (y / 12.6) * 0.62;
    m.box(0.5, 0.8, 0.3, { color: BULB, glow: Glow.Night, bright: 2 }, { at: [Math.sin(a) * r, y, Math.cos(a) * r], turn: [0, a, 0] });
  }
}

function arenaCore(m: ModelBuilder): void {
  const cold = rgb("#5fd8ff");
  m.tube(4.05, 4.3, 1.6, 12, { color: rgb("#41474f") }, { at: [0, 0.34, 0] });
  m.tube(4.2, 4.2, 0.12, 12, { color: cold, glow: Glow.Always, bright: 2.2 }, { at: [0, 1.02, 0] });
  m.tube(3.7, 3.9, 0.08, 12, { color: rgb("#596068") }, { at: [0, 1.17, 0] });
  m.tube(0.62, 0.95, 4.1, 6, { color: rgb("#2f343b") }, { at: [0, 3.2, 0] });
  for (let i = 0; i < 3; i++) {
    m.tube(0.82 - i * 0.06, 0.84 - i * 0.06, 0.16, 6, { color: cold, glow: Glow.Always, bright: 3.4 }, { at: [0, 2.2 + i * 1.15, 0] });
  }
  m.gem(0.55, 0, { color: cold, glow: Glow.Always, bright: 4 }, { at: [0, 5.5, 0], size: [0.8, 1.2, 0.8] });
}

type Points = [number, number][];

/** Letter outlines, 7 m tall and about 5 m wide, with the corners cut off. */
const OUTLINES: Record<string, { outline: Points; holes: Points[]; bulbs: Points[] }> = {
  E: {
    outline: [[-2.5, 0.3], [-2.2, 0], [2.5, 0], [2.5, 1.5], [-0.9, 1.5], [-0.9, 2.75], [1.9, 2.75], [1.9, 4.25], [-0.9, 4.25], [-0.9, 5.5], [2.5, 5.5], [2.5, 7], [-2.2, 7], [-2.5, 6.7]],
    holes: [], bulbs: [[[-1.7, 0.75], [-1.7, 6.25]], [[-1.7, 0.75], [2, 0.75]], [[-1.7, 3.5], [1.4, 3.5]], [[-1.7, 6.25], [2, 6.25]]],
  },
  M: {
    outline: [[-3, 0], [-1.4, 0], [-1.4, 4.2], [0, 2.2], [1.4, 4.2], [1.4, 0], [3, 0], [3, 7], [1.7, 7], [0, 4.6], [-1.7, 7], [-3, 7]],
    holes: [], bulbs: [[[-2.2, 0.6], [-2.2, 6.2]], [[2.2, 0.6], [2.2, 6.2]], [[-2.2, 6.2], [0, 3.4]], [[0, 3.4], [2.2, 6.2]]],
  },
  P: {
    outline: [[-2.5, 0], [-0.9, 0], [-0.9, 2.5], [1.8, 2.5], [2.5, 3.2], [2.5, 6.3], [1.8, 7], [-2.5, 7]],
    holes: [[[-0.9, 4], [-0.9, 5.5], [0.9, 5.5], [0.9, 4]]],
    bulbs: [[[-1.7, 0.6], [-1.7, 6.25]], [[-1.7, 6.25], [1.7, 6.25]], [[1.7, 6.25], [1.7, 3.25]], [[1.7, 3.25], [-1.7, 3.25]]],
  },
  Y: {
    outline: [[-0.8, 0], [0.8, 0], [0.8, 3], [2.9, 7], [1.15, 7], [0, 4.7], [-1.15, 7], [-2.9, 7], [-0.8, 3]],
    holes: [], bulbs: [[[0, 0.6], [0, 3.3]], [[0, 3.3], [1.95, 6.6]], [[0, 3.3], [-1.95, 6.6]]],
  },
  R: {
    outline: [[-2.5, 0], [-0.9, 0], [-0.9, 2.5], [-0.2, 2.5], [0.9, 0], [2.65, 0], [1.4, 2.6], [1.9, 2.6], [2.5, 3.2], [2.5, 6.3], [1.8, 7], [-2.5, 7]],
    holes: [[[-0.9, 4], [-0.9, 5.5], [0.9, 5.5], [0.9, 4]]],
    bulbs: [[[-1.7, 0.6], [-1.7, 6.25]], [[-1.7, 6.25], [1.7, 6.25]], [[1.7, 6.25], [1.7, 3.25]], [[1.7, 3.25], [-1.7, 3.25]], [[0.5, 3.25], [1.75, 0.6]]],
  },
};

/** One letter of EMPYRE: a painted sign with a line of bulbs that come on at dusk. */
function letter(m: ModelBuilder, name: string): void {
  const { outline, holes, bulbs } = OUTLINES[name];
  m.slab(outline, holes, LETTER_DEPTH, 0.13, { color: rgb("#e2512e") });
  m.slab(outline, holes, 0.12, 0.05, { color: CREAM }, { at: [0, 0, LETTER_DEPTH / 2 + 0.02], size: [0.94, 0.955, 1] });
  const seen = new Set<string>();
  for (const [a, b] of bulbs) {
    const length = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    const count = Math.round(length / 0.52);
    for (let i = 0; i <= count; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / count;
      const y = a[1] + ((b[1] - a[1]) * i) / count;
      const key = `${Math.round(x * 4)},${Math.round(y * 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      m.bead(0.13, { color: BULB, glow: Glow.Night, bright: 7.5 }, { at: [x * 0.94, y * 0.955, LETTER_DEPTH / 2 + 0.14] });
    }
  }
  // Feet, so it stands on the ground rather than floating on uneven spots.
  m.box(name === "Y" ? 1.8 : 4.6, 1.2, 1.2, { color: METAL }, { at: [0, -0.55, 0] });
}
