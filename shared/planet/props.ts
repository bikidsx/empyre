import type { Solid } from "./colliders";

export type PropKind =
  | "tree" | "jungle-tree" | "mushroom" | "crystal" | "dead-tree"
  | "rock" | "boulder"
  | "lamp" | "campfire" | "bench" | "dance-floor"
  | "crate" | "wall" | "pillar" | "house" | "tower"
  | "lighthouse" | "arena-core"
  | "letter-E" | "letter-M" | "letter-P" | "letter-Y" | "letter-R";

const box = (x: number, z: number, halfX: number, halfZ: number, bottom: number, top: number): Solid =>
  ({ shape: "box", x, z, halfX, halfZ, bottom, top });
const post = (radius: number, top: number, bottom = -0.5): Solid => ({ shape: "cylinder", radius, bottom, top });

export const LETTER_HEIGHT = 7;
export const LETTER_DEPTH = 1.7;
/** A letter's upright strokes, as x from–to and y from–to. */
type Stroke = [x0: number, x1: number, y0: number, y1: number];

const LETTERS: Record<string, Stroke[]> = {
  E: [[-2.5, -0.9, 0, 7], [-0.9, 2.5, 0, 1.5], [-0.9, 1.9, 2.75, 4.25], [-0.9, 2.5, 5.5, 7]],
  M: [[-3, -1.4, 0, 7], [1.4, 3, 0, 7], [-1.4, 1.4, 3, 6]],
  P: [[-2.5, -0.9, 0, 7], [-0.9, 2.5, 5.5, 7], [-0.9, 2.5, 2.5, 4], [0.9, 2.5, 4, 5.5]],
  Y: [[-0.8, 0.8, 0, 3.6], [-2.8, -0.6, 3.6, 7], [0.6, 2.8, 3.6, 7]],
  R: [[-2.5, -0.9, 0, 7], [-0.9, 2.5, 5.5, 7], [-0.9, 2.5, 2.5, 4], [0.9, 2.5, 4, 5.5], [0.8, 2.6, 0, 2.5]],
};

const letter = (name: string): Solid[] =>
  LETTERS[name].map(([x0, x1, y0, y1]) =>
    box((x0 + x1) / 2, 0, (x1 - x0) / 2, LETTER_DEPTH / 2, y0 === 0 ? -1.5 : y0, y1));

/** What you bump into, stand on and hide behind. Sizes in metres at scale 1. */
export const PROP_SOLIDS: Record<PropKind, readonly Solid[]> = {
  tree: [post(0.3, 3.2)],
  "jungle-tree": [post(0.42, 7)],
  mushroom: [post(0.42, 2.5), { shape: "cylinder", radius: 1.7, bottom: 2.5, top: 3.2, bounce: true }],
  crystal: [post(0.6, 2.5)],
  "dead-tree": [post(0.26, 3.4)],
  rock: [post(0.85, 0.8)],
  boulder: [post(1.8, 1.9)],
  lamp: [post(0.14, 3.2)],
  campfire: [post(0.5, 0.25)],
  bench: [box(0, 0, 1, 0.26, -0.3, 0.45)],
  "dance-floor": [box(0, 0, 4, 4, -0.5, 0.16)],
  crate: [box(0, 0, 0.7, 0.7, -0.3, 1.3)],
  wall: [box(0, 0, 2.4, 0.3, -0.6, 1.5)],
  pillar: [post(0.55, 4.4)],
  house: [
    box(0, -3, 3.2, 0.25, -1, 3.2),
    box(-3, 0, 0.25, 3, -1, 3.2),
    box(3, -0.9, 0.25, 2.1, -1, 3.2),
    box(-2, 3, 1.2, 0.25, -1, 3.2),
    box(2.4, 3, 0.8, 0.25, -1, 1.4),
    box(-1.4, -1.4, 1.6, 1.6, 3, 3.3),
  ],
  tower: [box(0, 0, 2.4, 2.4, -1, 8), box(0, 0, 3, 3, 8, 8.4)],
  lighthouse: [post(2, 12), { shape: "cylinder", radius: 2.35, bottom: 11.9, top: 12.4 }, { shape: "cylinder", radius: 1.1, bottom: 12.4, top: 15 }],
  "arena-core": [post(4.2, 1.2), { shape: "cylinder", radius: 0.9, bottom: 1.2, top: 5.4 }],
  "letter-E": letter("E"),
  "letter-M": letter("M"),
  "letter-P": letter("P"),
  "letter-Y": letter("Y"),
  "letter-R": letter("R"),
};

/** Props that light up the dark: height of the light and how far it reaches, in metres. */
export const PROP_LIGHTS: Partial<Record<PropKind, { height: number; reach: number }>> = {
  lamp: { height: 3.1, reach: 11 },
  campfire: { height: 0.9, reach: 12 },
  crystal: { height: 1.2, reach: 6 },
  "arena-core": { height: 5, reach: 16 },
  lighthouse: { height: 14, reach: 26 },
  "dance-floor": { height: 1, reach: 9 },
};

/** Plants that make toxic air breathable nearby. */
export const CLEAN_AIR_PLANTS: ReadonlySet<PropKind> = new Set(["jungle-tree"]);
export const CLEAN_AIR_REACH = 5;
