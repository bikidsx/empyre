import { DataTexture, NearestFilter, RGBAIntegerFormat, UnsignedIntType } from "three";
import { BOTTOMS } from "./avatar-bottoms";
import { buildBareHead, FACES, HEADS } from "./avatar-heads";
import { Bone } from "./avatar-pose";
import { buildJetpack, TOPS } from "./avatar-tops";
import { addGun } from "./gun-models";
import { ModelBuilder } from "./model-builder";
import { rgb } from "./palette";
import * as choices from "./palette-choices";

export const SKINS = choices.SKINS.map((c) => rgb(c.css));
export const CLOTHES = choices.CLOTHES.map((c) => rgb(c.css));
export const HAIRS = choices.HAIRS.map((c) => rgb(c.css));
export const GLOWS = choices.GLOWS.map((c) => rgb(c.css));

/**
 * Every head, face, top, bottom and gun is cut into pieces of the same size and
 * kept in one texture. Someone is drawn as a list of the pieces they're wearing,
 * and everyone's lists are drawn together, so 50 people in different outfits
 * cost one draw and nothing is spent on clothes nobody has on.
 */
export const PIECE_TRIANGLES = 48;
export const PIECE_CORNERS = PIECE_TRIANGLES * 3;
export const WARDROBE_WIDTH = 512;
/** Corners are stored as whole numbers across this many metres, centred on the bone. */
export const MODEL_SPAN = 4;

/** Parts of an outfit, so one can change without the others. */
export const Part = { Body: 0, Head: 1, Face: 2, Top: 3, Bottom: 4, Gun: 5 } as const;

/** Where a garment is in the texture: its first piece and how many. */
export interface Pieces {
  from: number;
  count: number;
}

const GUNS = Array.from({ length: 6 }, (_, gun) => (m: ModelBuilder) => addGun(m, gun, { bone: Bone.Gun, gloss: 0.4, keep: true }, 1.12));
const BODY = [(m: ModelBuilder) => {
  buildBareHead(m);
  buildJetpack(m);
}];
/** In the order of `Part`. */
const RACKS: readonly (readonly ((m: ModelBuilder) => void)[])[] = [BODY, HEADS, FACES, TOPS, BOTTOMS, GUNS];

/** Close enough to see a zip, across the square, and further off. */
export const LEVELS = [1, 0.52, 0.3] as const;
export const FAR = LEVELS.length - 1;
/** Room for everything at every level. A test checks it all fits. */
const ROWS = 960;
/** Most pieces one person can be made of, close up. A test checks this too. */
export const MOST_PIECES = 345;

/**
 * Makes clothes the first time someone needs them, so nobody waits for a whole
 * wardrobe before the game starts.
 */
export class Wardrobe {
  readonly texture: DataTexture;
  private readonly data = new Uint32Array(ROWS * WARDROBE_WIDTH * 4);
  private readonly made = new Map<number, Pieces>();
  private pieces = 0;
  /** Milliseconds left for sewing this frame. */
  private spare = Infinity;

  constructor() {
    this.texture = new DataTexture(this.data, WARDROBE_WIDTH, ROWS, RGBAIntegerFormat, UnsignedIntType);
    this.texture.internalFormat = "RGBA32UI";
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
  }

  get used(): number {
    return (this.pieces * PIECE_CORNERS) / (ROWS * WARDROBE_WIDTH);
  }

  /** Call at the start of a frame with the time there is to spare. */
  begin(milliseconds: number): void {
    this.spare = milliseconds;
  }

  /** A garment at a level of detail, or at another level if there's no time to make that one now. */
  find(level: number, part: number, index: number): Pieces {
    const key = level * 1000 + part * 100 + index;
    const ready = this.made.get(key);
    if (ready) return ready;
    if (this.spare <= 0) {
      for (let other = FAR; other >= 0; other--) {
        const instead = this.made.get(other * 1000 + part * 100 + index);
        if (instead) return instead;
      }
      // The simplest version is quick to make, and someone with no legs is worse than a slow frame.
      if (level !== FAR) return this.find(FAR, part, index);
    }
    const started = performance.now();
    const pieces = this.make(LEVELS[level], RACKS[part][index]);
    this.spare -= performance.now() - started;
    this.made.set(key, pieces);
    return pieces;
  }

  /** Makes more of the wardrobe ahead of time. Returns true once everything is ready. */
  prepare(milliseconds: number): boolean {
    const until = performance.now() + milliseconds;
    for (let level = FAR; level >= 0; level--) {
      for (let part = 0; part < RACKS.length; part++) {
        for (let index = 0; index < RACKS[part].length; index++) {
          if (this.made.has(level * 1000 + part * 100 + index)) continue;
          if (performance.now() >= until) return false;
          this.spare = Infinity;
          this.find(level, part, index);
        }
      }
    }
    return true;
  }

  private make(detail: number, build: (m: ModelBuilder) => void): Pieces {
    const m = new ModelBuilder(detail);
    build(m);
    const from = this.pieces;
    const count = Math.ceil(m.triangleCount / PIECE_TRIANGLES);
    const start = from * PIECE_CORNERS;
    const end = start + count * PIECE_CORNERS;
    if (end > ROWS * WARDROBE_WIDTH) throw new Error("The wardrobe is full");
    packCorners(m, this.data, start * 4);
    // Send only the new rows to the graphics card.
    for (let row = Math.floor(start / WARDROBE_WIDTH); row * WARDROBE_WIDTH < end; row++) {
      const first = Math.max(start, row * WARDROBE_WIDTH);
      this.texture.addUpdateRange(first * 4, (Math.min(end, (row + 1) * WARDROBE_WIDTH) - first) * 4);
    }
    this.texture.needsUpdate = true;
    this.pieces += count;
    return { from, count };
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Squeezes each corner into 16 bytes: position, normal, colour, bone and finish. */
function packCorners(m: ModelBuilder, out: Uint32Array, start: number): void {
  const { positions, normals, colors, extras } = m.corners;
  const count = positions.length / 3;
  const place = (v: number) => (Math.min(1, Math.max(0, v / MODEL_SPAN + 0.5)) * 65535 + 0.5) | 0;
  const lean = (v: number) => ((Math.min(1, Math.max(-1, v)) * 0.5 + 0.5) * 1023 + 0.5) | 0;
  // Halved, so a part can be up to twice as bright as the colour it's tinted with.
  const shade = (v: number) => (Math.sqrt(Math.min(1, Math.max(0, v / 2))) * 255 + 0.5) | 0;
  for (let i = 0; i < count; i++) {
    const p = i * 3;
    const e = i * 4;
    const to = start + e;
    const kind = Math.floor(extras[e]);
    const bright = ((extras[e] - kind) * 63 + 0.5) | 0;
    out[to] = place(positions[p]) | (place(positions[p + 1]) << 16);
    out[to + 1] = place(positions[p + 2]) | (extras[e + 2] << 16) | (extras[e + 3] << 20) | (Math.min(1, kind) << 24) | (bright << 26);
    out[to + 2] = lean(normals[p]) | (lean(normals[p + 1]) << 10) | (lean(normals[p + 2]) << 20);
    out[to + 3] = shade(colors[p]) | (shade(colors[p + 1]) << 8) | (shade(colors[p + 2]) << 16) | (((extras[e + 1] * 255 + 0.5) | 0) << 24);
  }
}

/** Top of the head, for placing names and speech. */
export const HEAD_TOP = 1.86;
