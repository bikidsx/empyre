import { IcosahedronGeometry, Vector3 } from "three";
import { EYE_Y, MOUTH_Y, Bone } from "./avatar-pose";
import { bothSides, cream, hair, head, ink, light, metal, skin, Slot, topCloth } from "./avatar-parts";
import { Glow, type ModelBuilder, type PartStyle } from "./model-builder";
import { rgb } from "./palette";

/** Middle of the head, above the neck joint. */
const Y = 0.235;
const R = 0.275;
type P = [number, number, number];

/** Pushes a ball's points into the shape of a head: full cheeks, a soft chin, a rounder back. */
function skull(p: Vector3): void {
  const down = Math.max(0, -p.y / R);
  p.x *= 0.985 - 0.1 * down ** 3 + 0.018 * Math.exp(-(((p.y + 0.08) / 0.07) ** 2));
  if (p.z > 0) p.z *= 0.95 - 0.02 * down;
  else p.z *= 1.0 - 0.08 * down * down;
  if (p.y > 0) p.y *= 0.985;
}

/** How far forward the face is at a point, so features sit on the skin. */
export function faceAt(x: number, y: number): number {
  const h = (y - Y) / R;
  return R * 0.95 * Math.sqrt(Math.max(0, 1 - h * h - (x / R) ** 2)) * (1 - 0.02 * Math.max(0, -h));
}

/** Everything under the hair and clothes: head, ears, nose and neck. */
export function buildBareHead(m: ModelBuilder): void {
  m.lathe([[0.082, -0.05], [0.07, 0.0], [0.072, 0.05]], 10, { ...skin(0.9), ...head });
  m.mouldBall(R, 20, skull, { ...skin(), ...head, keep: true }, { at: [0, Y, 0] });
  bothSides((side) => {
    m.mouldBall(0.056, 10, (p) => {
      p.x *= 0.5;
      p.y *= p.y > 0 ? 1.12 : 0.95;
      p.z *= 0.82;
    }, { ...skin(0.97), ...head }, { at: [side * 0.272, Y - 0.018, -0.012], turn: [0, side * -0.35, 0] });
    m.ball(0.03, { ...skin(0.72), ...head }, { at: [side * 0.292, Y - 0.018, 0.002], size: [0.5, 1.1, 0.8], turn: [0, side * -0.35, 0] }, 7);
    // A little warmth in the cheeks.
    m.ball(0.046, { ...skin(), color: [1, 0.77, 0.72], ...head }, { at: [side * 0.148, Y - 0.07, faceAt(0.148, Y - 0.07) - 0.012], size: [1, 0.72, 0.34], turn: [0, side * 0.6, 0] }, 9);
  });
  m.mouldBall(0.027, 9, (p) => void (p.y *= p.y > 0 ? 1.25 : 0.8), { ...skin(), color: [1, 0.9, 0.86], ...head }, { at: [0, Y - 0.038, faceAt(0, Y - 0.038) + 0.006] });
}

// --- Faces ---

const LINE = rgb("#20130f");
const MOUTH = rgb("#5e1f22");

interface Face {
  /** How far the brows lift in the middle. Below 0 looks stern. */
  brow?: number;
  browThick?: number;
  /** Width of the smile and how far its corners lift. */
  smile?: number;
  lift?: number;
  lashes?: boolean;
  noEyes?: boolean;
}

function features(m: ModelBuilder, f: Face = {}): void {
  const { brow = 0.008, browThick = 0.0125, smile = 0.052, lift = 0.014, lashes = false } = f;
  const eyes = { bone: Bone.Eyes };
  bothSides((side) => {
    const x = side * 0.1;
    if (!f.noEyes) {
      const z = faceAt(0.1, EYE_Y);
      const turn: P = [0, side * 0.33, 0];
      m.ball(0.05, { color: rgb("#fffaf2"), gloss: 0.5, ...eyes, keep: true }, { at: [x, EYE_Y, z - 0.012], size: [0.86, 1.16, 0.48], turn }, 12);
      m.ball(0.036, { color: rgb("#4a2a1a"), gloss: 0.6, ...eyes }, { at: [x - side * 0.004, EYE_Y - 0.002, z + 0.002], size: [0.86, 1.16, 0.42], turn }, 10);
      m.ball(0.0245, { color: rgb("#0d0908"), gloss: 0.8, ...eyes, keep: true }, { at: [x - side * 0.005, EYE_Y - 0.002, z + 0.0085], size: [0.88, 1.18, 0.42], turn }, 9);
      m.ball(0.0105, { color: rgb("#ffffff"), glow: Glow.Always, bright: 0.5, ...eyes }, { at: [x - 0.013, EYE_Y + 0.02, z + 0.016] }, 6);
      m.ball(0.0055, { color: rgb("#ffffff"), glow: Glow.Always, bright: 0.3, ...eyes }, { at: [x + 0.01, EYE_Y - 0.018, z + 0.0155] }, 5);
      // The upper lid shades the eye, and the lash line gives it an edge.
      m.dome(0.054, 0.36, { ...skin(0.93), ...eyes }, { at: [x, EYE_Y + 0.003, z - 0.0135], size: [0.9, 1.17, 0.56], turn: [0.24, turn[1], 0] }, 12);
      const lid: P[] = [-1, -0.5, 0, 0.5, 1].map((t) => {
        const lx = x + t * 0.044;
        const ly = EYE_Y + 0.044 - 0.03 * t * t - (side * t > 0 ? 0.002 : 0.008) * Math.abs(t);
        return [lx, ly, faceAt(lx, ly) + 0.0075 - 0.004 * t * t];
      });
      if (lashes) lid[side > 0 ? 4 : 0] = [x + side * 0.066, EYE_Y + 0.034, faceAt(0.166, EYE_Y + 0.034) + 0.012];
      const thick = lashes ? 0.0085 : 0.0055;
      m.sweep(lid, side > 0 ? [0.001, thick * 0.8, thick, thick, lashes ? 0.001 : thick * 0.6] : [lashes ? 0.001 : thick * 0.6, thick, thick, thick * 0.8, 0.001], 4, { color: LINE, ...eyes });
      if (lashes) {
        for (const t of [0.35, 0.7]) {
          const lx = x + side * t * 0.05;
          m.sweep([[lx, EYE_Y + 0.036 - t * 0.012, z + 0.006], [lx + side * 0.014, EYE_Y + 0.058 - t * 0.012, z + 0.011 - t * 0.012]], [0.005, 0.0004], 4, { color: LINE, ...eyes });
        }
      }
    }
    const b = (bx: number, by: number): P => [side * bx, by, faceAt(bx, by) + 0.004];
    m.sweep([b(0.052, Y + 0.088 + brow), b(0.092, Y + 0.104 + brow * 0.4), b(0.142, Y + 0.088)], [browThick * 0.8, browThick, 0.002], 5, { ...hair(0.8), ...head, keep: true }, {}, 0.6, [0, Y, 0]);
  });

  const lip = (t: number): P => {
    const lx = t * smile;
    const ly = MOUTH_Y + lift * t * t - lift * 0.4;
    return [lx, ly, faceAt(lx, ly) + 0.002];
  };
  m.sweep([-1, -0.55, 0, 0.55, 1].map(lip), [0.002, 0.006, 0.0065, 0.006, 0.002], 5, { color: MOUTH, ...head });
  const open = { bone: Bone.Mouth };
  m.ball(0.04, { color: rgb("#3a1114"), ...open }, { at: [0, MOUTH_Y - 0.004, faceAt(0, MOUTH_Y) - 0.004], size: [1, 0.86, 0.32] }, 10);
  m.ball(0.024, { color: rgb("#c4525a"), ...open }, { at: [0, MOUTH_Y - 0.02, faceAt(0, MOUTH_Y) + 0.001], size: [1.1, 0.6, 0.4] }, 8);
}

/** A flat ring standing in front of an eye. */
function lens(m: ModelBuilder, x: number, r: number, frame: PartStyle, glass?: PartStyle): void {
  const z = faceAt(0.1, EYE_Y) + 0.034;
  const ring: P[] = Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return [x + Math.cos(a) * r, EYE_Y + Math.sin(a) * r * 0.96, z - Math.abs(x + Math.cos(a) * r) * 0.16];
  });
  m.sweep(ring, ring.map(() => 0.0085), 5, { ...frame, ...head });
  if (glass) m.ball(r, { ...glass, ...head }, { at: [x, EYE_Y, z - 0.018], size: [1, 0.96, 0.12], turn: [0, Math.sign(x) * 0.16, 0] }, 12);
}

export const FACES: readonly ((m: ModelBuilder) => void)[] = [
  // Calm
  (m) => features(m),
  // Grin: a wide open smile full of teeth.
  (m) => {
    features(m, { brow: 0.016, smile: 0.001 });
    const z = faceAt(0, MOUTH_Y);
    m.mouldBall(0.07, 14, (p) => {
      // Cut the top off a ball to make a half-moon.
      p.y = p.y > 0.004 ? 0.004 + (p.x / 0.07) ** 2 * 0.012 : p.y * 0.72;
      p.z *= 0.42;
    }, { color: MOUTH, ...head, keep: true }, { at: [0, MOUTH_Y + 0.008, z - 0.019] });
    m.mouldBall(0.06, 12, (p) => {
      p.y = p.y > 0.002 ? 0.002 + (p.x / 0.06) ** 2 * 0.009 : Math.max(-0.014, p.y);
      p.z *= 0.44;
    }, { color: rgb("#fffaf0"), gloss: 0.5, ...head }, { at: [0, MOUTH_Y + 0.008, z - 0.012] });
  },
  // Freckles
  (m) => {
    features(m, { lift: 0.018 });
    for (const [x, y] of [[0.062, 0.176], [0.082, 0.163], [0.1, 0.178], [0.118, 0.165], [0.137, 0.177], [0.02, 0.187]]) {
      bothSides((side) => m.ball(0.0062, { ...skin(0.6), ...head }, { at: [side * x, y, faceAt(x, y) + 0.001], size: [1, 1, 0.5] }, 5));
    }
  },
  // Beard: jaw and moustache, in the hair colour.
  (m) => {
    features(m, { browThick: 0.016, lift: 0.008 });
    m.mouldBall(R * 1.045, 20, (p) => {
      skull(p);
      const side = Math.abs(p.x) / R;
      const edge = -0.085 - 0.02 * Math.cos(side * 3) + side * 0.075;
      if (p.y > edge || p.z < -0.02) p.multiplyScalar(0.86);
      else p.y *= 1.06;
      // Room for the mouth.
      if (Math.abs(p.x) < 0.062 && p.y > -0.142 && p.y < -0.08) p.multiplyScalar(0.9);
    }, { ...hair(0.9), gloss: 0.1, ...head, keep: true }, { at: [0, Y, 0] });
    bothSides((side) => {
      const b = (x: number, y: number): P => [side * x, y, faceAt(x, y) + 0.008];
      m.sweep([b(0.004, 0.162), b(0.035, 0.158), b(0.072, 0.134), b(0.082, 0.108)], [0.013, 0.0155, 0.011, 0.002], 6, { ...hair(), gloss: 0.1, ...head });
    });
  },
  // Glasses: round wire frames.
  (m) => {
    features(m, { brow: 0.014 });
    bothSides((side) => {
      lens(m, side * 0.1, 0.071, ink({ gloss: 0.6 }));
      m.sweep([[side * 0.17, EYE_Y + 0.012, 0.222], [side * 0.262, EYE_Y + 0.012, 0.11], [side * 0.288, EYE_Y, -0.01]], [0.0075, 0.0075, 0.006], 4, { ...ink({ gloss: 0.6 }), ...head });
    });
    m.sweep([[-0.031, EYE_Y + 0.01, 0.272], [0, EYE_Y + 0.02, 0.282], [0.031, EYE_Y + 0.01, 0.272]], [0.0075, 0.0075, 0.0075], 4, { ...ink({ gloss: 0.6 }), ...head });
  },
  // Shades: one wraparound visor, lit along the top.
  (m) => {
    features(m, { noEyes: true, brow: 0.018, lift: 0.01 });
    const band = (lift: number, out: number): P[] => [-1, -0.8, -0.5, 0, 0.5, 0.8, 1].map((t) => {
      const a = t * 1.45;
      return [Math.sin(a) * (R + out), EYE_Y + lift, Math.cos(a) * (R * 0.95 + out)];
    });
    m.sweep(band(0, 0.012), [0.03, 0.05, 0.053, 0.047, 0.053, 0.05, 0.03], 8, { ...ink({ gloss: 1 }), ...head, keep: true }, {}, 0.3, [0, EYE_Y, -0.05]);
    m.sweep(band(0.049, 0.016), [0.004, 0.0065, 0.0065, 0.0065, 0.0065, 0.0065, 0.004], 4, { ...light(1.3), ...head });
  },
  // Lashes
  (m) => {
    features(m, { lashes: true, browThick: 0.009, brow: 0.012, smile: 0.044, lift: 0.016 });
    const z = faceAt(0, MOUTH_Y);
    m.sweep([[-0.04, MOUTH_Y - 0.002, z - 0.006], [-0.012, MOUTH_Y + 0.006, z + 0.002], [0, MOUTH_Y + 0.003, z + 0.003], [0.012, MOUTH_Y + 0.006, z + 0.002], [0.04, MOUTH_Y - 0.002, z - 0.006]], [0.001, 0.008, 0.007, 0.008, 0.001], 5, { color: rgb("#b8434e"), gloss: 0.5, ...head });
    m.sweep([[-0.03, MOUTH_Y - 0.007, z - 0.003], [0, MOUTH_Y - 0.013, z + 0.003], [0.03, MOUTH_Y - 0.007, z - 0.003]], [0.001, 0.0095, 0.001], 5, { color: rgb("#c9525c"), gloss: 0.5, ...head });
  },
  // Paint: two stripes under each eye and one down the brow, in the wearer's light.
  (m) => {
    features(m, { brow: -0.012, browThick: 0.015, lift: 0.004, smile: 0.046 });
    const paint = (extra: Partial<PartStyle> = {}): PartStyle => ({ ...light(0.35), ...head, ...extra });
    bothSides((side) => {
      for (const [y, long] of [[0.168, 0.062], [0.146, 0.044]]) {
        const p = (x: number, dy: number): P => [side * x, y + dy, faceAt(x, y + dy) + 0.0015];
        m.sweep([p(0.085, 0), p(0.085 + long * 0.5, 0.004), p(0.085 + long, 0.012)], [0.0075, 0.008, 0.002], 4, paint(), {}, 0.5, [0, Y, 0]);
      }
    });
    m.sweep([[0, Y + 0.17, faceAt(0, Y + 0.17) + 0.002], [0, Y + 0.115, faceAt(0, Y + 0.115) + 0.002], [0, Y + 0.06, faceAt(0, Y + 0.06) + 0.003]], [0.004, 0.0095, 0.001], 4, paint(), {}, 0.5, [0, Y, 0]);
  },
];

// --- Hair and headgear ---

/**
 * Cuts a ball off along a wavy line. The row of points nearest the line slides
 * onto it, so the edge is clean, and the rest tuck away inside the head.
 */
function trim(p: Vector3, radius: number, edge: number, row: number): boolean {
  if (p.y >= edge) return false;
  // The next row in turns straight under, like the lip of a hat.
  const onEdge = p.y > edge - row;
  if (onEdge || p.y > edge - row * 2) {
    const wide = (Math.sqrt(Math.max(0, radius * radius - edge * edge)) / Math.max(1e-4, Math.hypot(p.x, p.z))) * (onEdge ? 1 : 0.78);
    p.x *= wide;
    p.z *= wide;
    p.y = edge;
    return !onEdge;
  }
  p.multiplyScalar(0.8);
  return true;
}

/** Hair over the skull. `edge` says how low it comes at each angle: 0 is the front, 1 the back. */
function scalp(m: ModelBuilder, radius: number, style: PartStyle, edge: (around: number) => number, extra?: (p: Vector3, around: number) => void): void {
  const row = (radius * Math.PI) / Math.max(4, Math.round(Math.max(4, Math.round(24 * m.detail)) * 0.7));
  m.mouldBall(radius, 24, (p) => {
    const around = Math.atan2(Math.abs(p.x), p.z) / Math.PI;
    const below = trim(p, radius, edge(around), row);
    skull(p);
    if (!below) extra?.(p, around);
  }, { ...style, ...head, keep: true }, { at: [0, Y, 0] });
}

const blend = (stops: [number, number][]) => (t: number): number => {
  for (let i = 1; i < stops.length; i++) {
    const [t1, v1] = stops[i];
    const [t0, v0] = stops[i - 1];
    if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return stops[stops.length - 1][1];
};
const HAIRLINE = blend([[0, 0.125], [0.25, 0.1], [0.4, 0.02], [0.5, 0.0], [0.62, -0.08], [1, -0.15]]);

/** A point just off the skull: `around` in radians from the front, `up` in radians from level. */
function onSkull(around: number, up: number, out = 0): P {
  const p = new Vector3(Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)).multiplyScalar(R);
  skull(p);
  const n = p.clone().normalize();
  return [p.x + n.x * out, Y + p.y + n.y * out, p.z + n.z * out];
}

/** A tapering lock of hair through some points. */
function lock(m: ModelBuilder, points: P[], thick: number, style: PartStyle, flat = 0.55): void {
  const last = points.length - 1;
  m.sweep(points, points.map((_, i) => (i === last ? 0 : thick * (i === 0 ? 0.72 : 1 - (i / last) * 0.35))), 5, { ...style, ...head }, {}, flat, [0, Y + 0.02, -0.02]);
}

const short = (m: ModelBuilder): void => {
  scalp(m, R * 1.055, hair(0.92), HAIRLINE);
  // Swept across from a side parting, in overlapping locks.
  for (let i = 0; i < 7; i++) {
    const a = -0.75 + i * 0.25;
    const shade = 0.94 + (i % 2) * 0.1;
    lock(m, [onSkull(a * 0.35 - 0.3, 1.25, 0.022), onSkull(a * 0.7 - 0.12, 0.9, 0.045), onSkull(a + 0.02, 0.56, 0.036), onSkull(a + 0.2, 0.36 + (i % 3) * 0.03, 0.014)], 0.05, hair(shade));
  }
  for (let i = 0; i < 5; i++) {
    const a = 1.9 + i * 0.6;
    lock(m, [onSkull(a, 1.15, 0.018), onSkull(a, 0.7, 0.032), onSkull(a, 0.2, 0.026), onSkull(a, -0.25, 0.004)], 0.066, hair(0.92 + (i % 2) * 0.1));
  }
};

export const HEADS: readonly ((m: ModelBuilder) => void)[] = [
  // Shaved: a close crop with a crisp hairline.
  (m) => scalp(m, R * 1.014, { ...hair(0.85), gloss: 0 }, HAIRLINE),
  // Short
  short,
  // Bob: a straight fringe and ends that curl under the jaw.
  (m) => {
    scalp(m, R * 1.08, hair(0.95), blend([[0, 0.13], [0.24, 0.08], [0.34, -0.12], [0.5, -0.19], [1, -0.2]]), (p, around) => {
      const low = Math.max(0, -p.y / R);
      if (around > 0.28) p.x *= 1 + low * 0.1;
      if (p.z < 0) p.z *= 1 + low * 0.14;
    });
    for (let i = 0; i < 9; i++) {
      const a = -0.62 + i * 0.155;
      lock(m, [onSkull(a * 0.5, 1.2, 0.024), onSkull(a * 0.9, 0.8, 0.04), onSkull(a, 0.46, 0.034), onSkull(a * 1.02, 0.3, 0.018)], 0.036, hair(0.96 + (i % 2) * 0.1), 0.7);
    }
    bothSides((side) => {
      for (let i = 0; i < 4; i++) {
        const a = side * (0.92 + i * 0.27);
        const [x, , z] = onSkull(a, -0.2, 0.026);
        lock(m, [onSkull(a * 0.96, 0.8, 0.018), onSkull(a, 0.25, 0.028), [x, Y - 0.1, z], [x * 0.94, Y - 0.2, z * 0.98 + 0.006], [x * 0.8, Y - 0.225, z * 0.9 + 0.02]], 0.058, hair(0.96 + (i % 2) * 0.1), 0.5);
      }
    });
    for (let i = 0; i < 5; i++) {
      const a = Math.PI - 0.84 + i * 0.42;
      const [x, , z] = onSkull(a, -0.25, 0.03);
      lock(m, [onSkull(a, 0.8, 0.02), onSkull(a, 0.1, 0.034), [x * 1.04, Y - 0.13, z * 1.04], [x * 0.98, Y - 0.215, z * 0.98], [x * 0.84, Y - 0.24, z * 0.84]], 0.078, hair(0.94 + (i % 2) * 0.08), 0.5);
    }
  },
  // Mohawk: shaved sides and a tall crest from brow to nape.
  (m) => {
    scalp(m, R * 1.012, { ...hair(0.5), gloss: 0 }, HAIRLINE);
    for (let i = 0; i < 11; i++) {
      const up = 0.62 + i * 0.235;
      const over = up > Math.PI / 2;
      const root = onSkull(over ? Math.PI : 0, over ? Math.PI - up : up, -0.02);
      const n = new Vector3(0, Math.sin(up), Math.cos(up));
      const tall = 0.17 + 0.075 * Math.sin((i / 10) * Math.PI) - (i > 8 ? 0.05 : 0);
      const wave = (i % 2 ? 1 : -1) * 0.018;
      const tip: P = [wave, root[1] + n.y * tall, root[2] + n.z * tall - 0.055];
      const middle: P = [wave * 0.6, root[1] + n.y * tall * 0.55, root[2] + n.z * tall * 0.6 - 0.008];
      m.sweep([root, middle, tip], [0.066, 0.058, 0], 6, { ...hair(0.9 + (i % 2) * 0.16), ...head, keep: i % 2 === 0 }, {}, 0.42);
    }
  },
  // Afro: one big cloud made of many small ones.
  (m) => {
    scalp(m, R * 1.05, hair(0.8), HAIRLINE);
    const cloud = { ...hair(0.95), gloss: 0, ...head };
    m.lump(0.372, 2, 0.016, 11, { ...cloud, keep: true }, { at: [0, Y + 0.155, -0.105], size: [1.06, 0.95, 0.96] });
    if (m.detail < 1) return;
    const p = new IcosahedronGeometry(1, 1).getAttribute("position");
    const seen = new Set<string>();
    for (let i = 0; i < p.count; i++) {
      const v = new Vector3().fromBufferAttribute(p, i);
      const key = `${v.x.toFixed(2)}${v.y.toFixed(2)}${v.z.toFixed(2)}`;
      // Keep the face clear.
      if (seen.has(key) || (v.z > 0.45 && v.y < 0.42) || v.y < -0.62) continue;
      seen.add(key);
      const shade = 0.9 + (i % 3) * 0.07;
      m.lump(0.125 + (i % 4) * 0.012, 1, 0.05, i, { ...cloud, color: [shade, shade, shade] }, { at: [v.x * 0.29, Y + 0.155 + v.y * 0.256, -0.105 + v.z * 0.262] });
    }
  },
  // Beanie: ribbed knit in the top's colour, with hair showing below.
  (m) => {
    scalp(m, R * 1.045, hair(0.92), blend([[0, 0.14], [0.35, 0.06], [0.45, -0.06], [0.6, -0.13], [1, -0.17]]));
    m.mouldBall(0.305, 32, (p) => {
      const ridge = 1 + 0.016 * Math.cos(Math.atan2(p.x, p.z) * 8) * (1 - Math.max(0, p.y / 0.305) ** 4);
      p.x *= ridge;
      p.z *= ridge * 0.98;
      p.y = p.y < 0.02 ? 0.02 : p.y * 1.1;
    }, { ...topCloth(), ...head, keep: true }, { at: [0, Y + 0.055, -0.022], turn: [-0.13, 0, 0] });
    m.tube(0.31, 0.315, 0.092, 30, { ...topCloth(0.76), smooth: false, ...head }, { at: [0, Y + 0.105, -0.016], turn: [-0.13, 0, 0] });
    m.lump(0.074, 1, 0.12, 3, { ...cream(), smooth: false, ...head }, { at: [0, Y + 0.42, -0.075] });
    m.rounded(0.062, 0.042, 0.012, 0.005, { ...light(0.7), ...head }, { at: [0.0, Y + 0.142, 0.302], turn: [-0.13, 0, 0] });
    bothSides((side) => lock(m, [onSkull(side * 1.15, 0.2, 0.03), onSkull(side * 1.18, -0.1, 0.034), onSkull(side * 1.12, -0.42, 0.012)], 0.036, hair(1.04)));
  },
  // Bun: pulled back tight, tied with a glowing band, two loose strands.
  (m) => {
    scalp(m, R * 1.04, hair(0.94), HAIRLINE, (p) => {
      const groove = 1 + 0.01 * Math.cos(Math.atan2(p.x, p.y) * 18);
      p.multiplyScalar(groove);
    });
    const c: P = [0, Y + 0.345, -0.105];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ring = (t: number, r: number, h: number): P => [c[0] + Math.cos(a + t) * r, c[1] + h, c[2] + Math.sin(a + t) * r];
      m.sweep([ring(0, 0.05, -0.065), ring(0.6, 0.098, -0.03), ring(1.3, 0.094, 0.03), ring(2.1, 0.04, 0.072)], [0.034, 0.048, 0.044, 0.012], 6, { ...hair(0.96 + (i % 2) * 0.12), ...head, keep: true });
    }
    m.tube(0.072, 0.08, 0.034, 12, { ...light(1), ...head }, { at: [0, Y + 0.272, -0.082], turn: [-0.3, 0, 0] });
    bothSides((side) => lock(m, [onSkull(side * 0.5, 0.72, 0.012), onSkull(side * 0.88, 0.42, 0.04), onSkull(side * 1.02, 0.02, 0.045), onSkull(side * 0.96, -0.36, 0.022)], 0.02, hair(1.1), 0.8));
  },
  // Helmet: a hard shell with a raised visor, a brow light and a little aerial.
  (m) => {
    const shell = { ...topCloth(0.98, { gloss: 0.7 }), ...head, keep: true };
    m.mouldBall(0.325, 26, (p) => {
      const around = Math.atan2(Math.abs(p.x), p.z) / Math.PI;
      trim(p, 0.325, around < 0.32 ? 0.105 : around < 0.5 ? 0.105 - ((around - 0.32) / 0.18) * 0.265 : -0.16, m.detail < 0.5 ? 0.2 : m.detail < 1 ? 0.13 : 0.06);
      p.z *= 0.98;
    }, shell, { at: [0, Y + 0.02, -0.018] });
    m.tube(0.326, 0.33, 0.034, 20, { ...ink(), ...head }, { at: [0, Y + 0.118, -0.012], turn: [-0.34, 0, 0], size: [1, 1, 0.99] });
    const arc = (up: number, out: number, wide: number): P[] => [-1, -0.6, 0, 0.6, 1].map((t) => {
      const a = t * wide;
      return [Math.sin(a) * (0.33 + out) * Math.cos(up), Y + 0.02 + Math.sin(up) * (0.33 + out), Math.cos(a) * (0.32 + out) * Math.cos(up) - 0.018];
    });
    m.sweep(arc(0.62, 0.012, 1.05), [0.03, 0.054, 0.058, 0.054, 0.03], 8, { ...ink({ gloss: 1 }), ...head }, {}, 0.34, [0, Y, 0]);
    m.sweep(arc(0.98, 0.006, 0.42), [0.01, 0.013, 0.013, 0.013, 0.01], 5, { ...light(1.7), ...head });
    m.sweep([[0, Y + 0.31, 0.17], [0, Y + 0.355, 0], [0, Y + 0.3, -0.19], [0, Y + 0.13, -0.32]], [0.012, 0.026, 0.024, 0.01], 6, { ...topCloth(0.72, { gloss: 0.5 }), ...head });
    bothSides((side) => {
      m.tube(0.08, 0.086, 0.045, 14, { ...ink(), ...head }, { at: [side * 0.318, Y - 0.005, -0.012], turn: [0, 0, side * Math.PI / 2] });
      m.tube(0.045, 0.045, 0.054, 12, { ...metal(), ...head }, { at: [side * 0.324, Y - 0.005, -0.012], turn: [0, 0, side * Math.PI / 2] });
      m.sweep([[side * 0.3, Y - 0.07, 0.01], [side * 0.235, Y - 0.2, 0.075], [side * 0.03, Y - 0.29, 0.13]], [0.014, 0.013, 0.013], 5, { ...ink(), ...head });
    });
    m.sweep([[0.335, Y + 0.05, -0.04], [0.345, Y + 0.2, -0.06], [0.34, Y + 0.34, -0.085]], [0.011, 0.0065, 0.005], 5, { ...ink(), ...head });
    m.ball(0.02, { ...light(3), ...head }, { at: [0.34, Y + 0.35, -0.086] }, 8);
  },
  // Long: parted in the middle, falling past the shoulders.
  (m) => {
    scalp(m, R * 1.06, hair(0.95), blend([[0, 0.16], [0.2, 0.08], [0.36, -0.08], [0.5, -0.17], [1, -0.2]]));
    bothSides((side) => {
      for (let i = 0; i < 4; i++) {
        const a = side * (0.34 + i * 0.36);
        const [x, , z] = onSkull(a + side * 0.35, -0.2, 0.05);
        const back = i * 0.022;
        lock(m, [[side * 0.006, Y + 0.284, 0.1 - i * 0.05], onSkull(a, 0.95 - i * 0.03, 0.03), onSkull(a + side * 0.25, 0.42, 0.045), [x, Y - 0.06, z * 0.94 - back], [x * 1.02, Y - 0.24, z * 0.84 - back], [x * 0.94, Y - 0.42 + i * 0.02, z * 0.72 - back]], 0.055, hair(0.96 + (i % 2) * 0.1));
      }
    });
    for (let i = 0; i < 7; i++) {
      const a = Math.PI - 0.96 + i * 0.32;
      const [x, , z] = onSkull(a, -0.3, 0.045);
      lock(m, [onSkull(a, 1.1, 0.02), onSkull(a, 0.4, 0.045), [x * 1.08, Y - 0.1, z * 1.04], [x * 1.12, Y - 0.3, z * 0.96 - 0.03], [x * 1.02, Y - 0.5 + (i % 2) * 0.03, z * 0.9 - 0.05]], 0.07, hair(0.93 + (i % 2) * 0.1));
    }
  },
  // Locs: thick ropes from the crown, some tipped with beads.
  (m) => {
    scalp(m, R * 1.05, { ...hair(0.8), gloss: 0 }, HAIRLINE);
    for (let ring = 0; ring < 3; ring++) {
      const count = [9, 11, 12][ring];
      for (let i = 0; i < count; i++) {
        // Leave the face clear.
        const open = 0.72 + ring * 0.05;
        const a = open + (i / (count - 1)) * (Math.PI * 2 - open * 2);
        const wiggle = Math.sin(i * 2.3 + ring) * 0.016;
        const out = 0.034 + (2 - ring) * 0.026;
        const [x, , z] = onSkull(a, -0.1, out);
        const long = 0.2 + ((i * 7 + ring * 3) % 5) * 0.02 + (2 - ring) * 0.012;
        const thick = 0.031;
        const end: P = [x * 1.0 + wiggle, Y - long, z];
        m.sweep(
          [onSkull(a * 0.96 + 0.12, 1.42 - ring * 0.32, 0.004), onSkull(a, 1.0 - ring * 0.25, 0.026 + (2 - ring) * 0.007), onSkull(a, 0.45 - ring * 0.1, 0.032 + (2 - ring) * 0.016), [x + wiggle * 0.6, Y - 0.05, z], [x * 1.02 - wiggle, Y - long * 0.6, z], end],
          [thick * 0.7, thick, thick * 1.02, thick, thick * 0.94, thick * 0.66], 7,
          { ...hair(0.92 + ((i + ring) % 3) * 0.09), gloss: 0.05, ...head, keep: (i + ring) % 2 === 0 },
        );
        if (i % 4 === 1) m.tube(0.029, 0.029, 0.026, 9, { ...(i % 8 === 1 ? light(0.8) : metal()), ...head }, { at: [end[0], end[1] + 0.032, end[2]] });
      }
    }
  },
  // Cap: curved brim, six panels, hair curling out behind.
  (m) => {
    scalp(m, R * 1.045, hair(0.92), blend([[0, 0.14], [0.35, 0.06], [0.45, -0.05], [0.6, -0.12], [1, -0.17]]));
    m.mouldBall(0.302, 24, (p) => {
      p.y = p.y < 0 ? 0 : p.y * 0.98;
      p.z *= p.z > 0 ? 0.985 : 1;
    }, { ...topCloth(), ...head, keep: true }, { at: [0, Y + 0.085, -0.02], turn: [-0.1, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const at = (up: number): P => [Math.sin(a) * Math.cos(up) * 0.304, Y + 0.085 + Math.sin(up) * 0.298, Math.cos(a) * Math.cos(up) * 0.3 - 0.02 - Math.sin(up) * 0.03];
      m.sweep([at(0.1), at(0.6), at(1.05), at(1.5)], [0.004, 0.005, 0.005, 0.003], 4, { ...topCloth(0.68), ...head });
    }
    m.ball(0.02, { ...topCloth(0.7), ...head }, { at: [0, Y + 0.382, -0.05], size: [1, 0.5, 1] }, 8);
    m.mouldBall(0.2, 16, (p) => {
      p.z = p.z < 0 ? 0 : p.z * 1.0;
      p.x *= 1.16;
      p.y = p.y * 0.075 - (p.x / 0.232) ** 2 * 0.052 - p.z * 0.22;
    }, { ...topCloth(0.8), ...head, keep: true }, { at: [0, Y + 0.13, 0.225] });
    m.rounded(0.1, 0.06, 0.014, 0.006, { ...cream(), ...head }, { at: [0, Y + 0.225, 0.246], turn: [-0.46, 0, 0] });
    m.rounded(0.06, 0.02, 0.014, 0.006, { ...light(0.9), ...head }, { at: [0, Y + 0.226, 0.254], turn: [-0.46, 0, 0] });
    for (let i = 0; i < 5; i++) {
      const a = Math.PI - 0.7 + i * 0.35;
      lock(m, [onSkull(a, 0.1, 0.02), onSkull(a, -0.25, 0.034), onSkull(a, -0.55, 0.034), onSkull(a, -0.62, 0.07)], 0.05, hair(0.96 + (i % 2) * 0.1));
    }
    bothSides((side) => lock(m, [onSkull(side * 1.2, 0.2, 0.02), onSkull(side * 1.22, -0.08, 0.028), onSkull(side * 1.16, -0.36, 0.008)], 0.032, hair(1.04)));
  },
  // Headphones over short hair.
  (m) => {
    short(m);
    const band: P[] = Array.from({ length: 9 }, (_, i) => {
      const a = -1.5 + (i / 8) * 3;
      return [Math.sin(a) * 0.342, Y + 0.012 + Math.cos(a) * 0.358, -0.03];
    });
    m.sweep(band, band.map(() => 0.03), 7, { ...ink({ gloss: 0.5 }), ...head, keep: true }, {}, 0.62, [0, Y, -0.03]);
    m.sweep(band.slice(2, 7).map(([x, y, z]) => [x * 0.955, y - 0.016, z] as P), [0.012, 0.02, 0.022, 0.02, 0.012], 7, { ...topCloth(0.9), ...head }, {}, 0.7, [0, Y, -0.03]);
    bothSides((side) => {
      const turn: P = [0, 0, side * Math.PI / 2];
      m.tube(0.098, 0.09, 0.046, 16, { ...topCloth(0.95, { gloss: 0.3 }), ...head }, { at: [side * 0.322, Y - 0.01, -0.02], turn });
      m.tube(0.076, 0.09, 0.03, 16, { ...ink({ gloss: 0.5 }), ...head }, { at: [side * 0.355, Y - 0.01, -0.02], turn });
      m.tube(0.058, 0.058, 0.036, 16, { ...light(1.1), ...head }, { at: [side * 0.356, Y - 0.01, -0.02], turn });
      m.tube(0.042, 0.042, 0.042, 14, { ...ink({ gloss: 0.6 }), ...head }, { at: [side * 0.357, Y - 0.01, -0.02], turn });
    });
  },
];

export { Slot };
