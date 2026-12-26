import { LatheGeometry, Vector2, type Vector3 } from "three";
import { Bone, FOREARM, SHIN, THIGH, UPPER_ARM } from "./avatar-pose";
import { Glow, type ModelBuilder, type PartStyle, type Placement } from "./model-builder";
import { rgb, type Rgb } from "./palette";

/**
 * Shared pieces of the wardrobe: cloth, skin and metal, arms, hands, legs and shoes.
 *
 * Everyone faces +Z with +Y up, and their own right side is towards -X. Arms and
 * legs hang down -Y from their joint. On a forearm, +Z is the elbow side, so the
 * thumb is towards -Z and the palm faces the body.
 */

/** Which of the wearer's own colours a part takes. */
export const Slot = { Own: 0, Skin: 1, Top: 2, Hair: 3, Glow: 4, Bottom: 5 } as const;

const grey = (shade: number): Rgb => [shade, shade, shade];
type Extra = Partial<PartStyle>;
export const topCloth = (shade = 1, extra: Extra = {}): PartStyle => ({ color: grey(shade), slot: Slot.Top, smooth: true, ...extra });
export const bottomCloth = (shade = 1, extra: Extra = {}): PartStyle => ({ color: grey(shade), slot: Slot.Bottom, smooth: true, ...extra });
export const skin = (shade = 1, extra: Extra = {}): PartStyle => ({ color: grey(shade), slot: Slot.Skin, smooth: true, gloss: 0.12, ...extra });
export const hair = (shade = 1, extra: Extra = {}): PartStyle => ({ color: grey(shade), slot: Slot.Hair, smooth: true, gloss: 0.3, ...extra });
export const light = (bright = 1.1, extra: Extra = {}): PartStyle => ({ color: grey(1), slot: Slot.Glow, glow: Glow.Always, bright, ...extra });
const plain = (css: string, gloss = 0) => (extra: Extra = {}): PartStyle => ({ color: rgb(css), smooth: true, gloss, ...extra });

export const ink = plain("#23272e", 0.15);
export const strap = plain("#31363e", 0.1);
export const metal = plain("#a3abb1", 0.75);
export const cream = plain("#f0e7d7");
export const leather = plain("#5c3d2a", 0.3);
export const rubber = plain("#2a2725", 0.2);
export const soleWhite = plain("#ece5d8", 0.15);

export const chest = { bone: Bone.Chest };
export const hips = { bone: Bone.Hips };
export const head = { bone: Bone.Head };
export const SIDES = [-1, 1] as const;
export type Side = (typeof SIDES)[number];
export const armOf = (side: Side) => ({ bone: side < 0 ? Bone.ArmR : Bone.ArmL });
export const forearmOf = (side: Side) => ({ bone: side < 0 ? Bone.ForearmR : Bone.ForearmL });
export const thighOf = (side: Side) => ({ bone: side < 0 ? Bone.ThighR : Bone.ThighL });
export const shinOf = (side: Side) => ({ bone: side < 0 ? Bone.ShinR : Bone.ShinL });
export const footOf = (side: Side) => ({ bone: side < 0 ? Bone.FootR : Bone.FootL });

type Outline = [number, number][];
/** Bodies are wider than they are deep. */
const DEEP = 0.78;

/** The trunk, from the waist up to the neck, on the chest bone. */
export const TRUNK: Outline = [[0.001, -0.075], [0.15, -0.07], [0.182, -0.04], [0.188, 0.03], [0.2, 0.12], [0.222, 0.21], [0.24, 0.285], [0.238, 0.335], [0.176, 0.388], [0.1, 0.415]];

export function trunk(m: ModelBuilder, style: PartStyle, grow = 0, place: Placement = {}): void {
  m.lathe(TRUNK.map(([r, y]) => [r + (r > 0.01 ? grow : 0), y]), 16, { ...style, ...chest }, { size: [1, 1, DEEP], ...place });
}

/** Radius of the trunk's front at a height, for laying things on it. */
export function trunkFront(y: number, grow = 0): number {
  for (let i = 1; i < TRUNK.length; i++) {
    const [r1, y1] = TRUNK[i];
    const [r0, y0] = TRUNK[i - 1];
    if (y <= y1) return (r0 + ((r1 - r0) * (y - y0)) / (y1 - y0) + grow) * DEEP;
  }
  return 0.1 * DEEP;
}

/** A point on the trunk's surface, `x` across and `y` up. */
export function onTrunk(x: number, y: number, out = 0, back = false): [number, number, number] {
  const deep = trunkFront(y, out);
  const wide = deep / DEEP;
  const z = deep * Math.sqrt(Math.max(0, 1 - (x / wide) ** 2));
  return [x, y, back ? -z : z];
}

/** A thin line of stitching or piping laid along the trunk. */
export function seam(m: ModelBuilder, points: [number, number][], thickness: number, style: PartStyle, out = 0.002, back = false): void {
  m.sweep(points.map(([x, y]) => onTrunk(x, y, out, back)), points.map(() => thickness), 4, { ...style, ...chest });
}

/** A ribbed knitted band, for cuffs, waists and collars. */
export function rib(m: ModelBuilder, radius: number, height: number, style: PartStyle, place: Placement, ribs = 20): void {
  m.tube(radius, radius * 0.985, height, ribs, { ...style, smooth: false }, place);
}

// --- Arms and hands ---

export interface Sleeve {
  upper: PartStyle;
  fore: PartStyle;
  /** Radius at the shoulder, elbow and wrist. */
  shoulder: number;
  elbow: number;
  wrist: number;
  /** Where it ends down the forearm, 0 to 1. */
  ends?: number;
  /** Extra width halfway down the forearm, for loose cloth. */
  loose?: number;
}

export function sleeve(m: ModelBuilder, side: Side, s: Sleeve): void {
  const arm = armOf(side);
  const fore = forearmOf(side);
  const loose = s.loose ?? 0;
  // Sloping shoulders: tucked in towards the neck, widest a little way down.
  const wide = s.shoulder * 0.9;
  m.ball(wide, { ...s.upper, ...arm }, { at: [side * -0.012, -0.006, 0], size: [1.04, 0.94, 1] }, 11);
  m.lathe([[s.elbow, -UPPER_ARM], [s.elbow + (wide - s.elbow) * 0.5 + loose * 0.6, -UPPER_ARM * 0.6], [wide * 1.0, -0.05], [wide * 0.96, -0.004]], 10, { ...s.upper, ...arm });
  m.ball(s.elbow * 1.02, { ...s.fore, ...fore }, {}, 10);
  const end = -FOREARM * 0.82 * (s.ends ?? 1);
  m.lathe([[s.wrist * 0.6, end + 0.004], [s.wrist, end], [s.wrist + loose, end + 0.045], [s.elbow + loose * 0.7, end * 0.45], [s.elbow, 0]], 10, { ...s.fore, ...fore });
}

/** Bare skin from the shoulder or elbow down. */
export function bareArm(m: ModelBuilder, side: Side): void {
  sleeve(m, side, { upper: skin(), fore: skin(), shoulder: 0.066, elbow: 0.053, wrist: 0.04, loose: 0.004 });
}

/** A loosely closed hand: right for holding a gun, a friend or nothing at all. */
export function hand(m: ModelBuilder, side: Side, style: PartStyle, tips: PartStyle = style): void {
  const bone = forearmOf(side);
  const palm = { ...style, ...bone };
  const finger = { ...tips, ...bone };
  m.lathe([[0.03, -0.235], [0.036, -0.215], [0.038, -0.19]], 8, palm);
  m.rounded(0.054, 0.082, 0.092, 0.024, { ...palm, keep: true }, { at: [side * 0.004, -0.262, 0.002], turn: [0, 0, side * -0.06] }, 2);
  for (let i = 0; i < 4; i++) {
    const z = -0.03 + i * 0.0215;
    const long = [0.95, 1.06, 1, 0.84][i];
    const y = -0.292;
    m.sweep(
      [[side * 0.002, y, z], [side * 0.006, y - 0.03 * long, z], [side * 0.026, y - 0.046 * long, z], [side * 0.046, y - 0.03 * long, z]],
      [0.0145, 0.0142, 0.0132, 0.0105], 5, finger,
    );
  }
  m.sweep([[side * 0.004, -0.238, -0.036], [side * 0.016, -0.272, -0.06], [side * 0.034, -0.3, -0.055]], [0.018, 0.0165, 0.0125], 5, finger);
}

/** A glowing band round the wrist. */
export function wristLight(m: ModelBuilder, side: Side, radius: number, at = 0.74): void {
  m.tube(radius, radius, 0.024, 12, { ...light(), ...forearmOf(side) }, { at: [0, -FOREARM * at, 0] });
}

// --- Legs and shoes ---

/** Hips and seat, on the hip bone. */
export function pelvis(m: ModelBuilder, style: PartStyle, grow = 0): void {
  m.lathe([[0.001, -0.12], [0.1, -0.115], [0.17 + grow, -0.075], [0.196 + grow, -0.01], [0.194 + grow, 0.05], [0.184 + grow, 0.095]], 14, { ...style, ...hips }, { size: [1, 1, 0.82] });
}

export function belt(m: ModelBuilder, style: PartStyle, buckle: PartStyle): void {
  m.tube(0.2, 0.203, 0.042, 16, { ...style, ...hips }, { at: [0, 0.075, 0], size: [1, 1, 0.82] });
  m.rounded(0.066, 0.05, 0.022, 0.009, { ...buckle, ...hips, keep: true }, { at: [0, 0.075, 0.17] });
}

/** Radii down one leg: hip, knee, calf and ankle. */
export interface Leg {
  thigh: PartStyle;
  shin: PartStyle;
  hip: number;
  knee: number;
  calf: number;
  ankle: number;
  /** Where the cloth ends down the shin, 0 to 1. */
  ends?: number;
}

export function leg(m: ModelBuilder, side: Side, l: Leg): void {
  m.lathe([[l.knee, -THIGH], [l.knee * 1.03, -THIGH * 0.78], [l.hip * 0.98, -THIGH * 0.3], [l.hip, 0.0], [l.hip * 0.72, 0.055]], 11, { ...l.thigh, ...thighOf(side) });
  m.ball(l.knee * 1.01, { ...l.shin, ...shinOf(side) }, {}, 10);
  const end = -SHIN * (l.ends ?? 0.9);
  m.lathe([[l.ankle * 0.6, end + 0.004], [l.ankle, end], [l.calf, end * 0.55], [l.knee, 0]], 11, { ...l.shin, ...shinOf(side) }, { at: [0, 0, 0] });
}

/** A few soft folds where cloth bunches above a shoe. */
export function folds(m: ModelBuilder, side: Side, radius: number, style: PartStyle): void {
  for (const [y, r] of [[0.78, 1.06], [0.86, 1.1]] as const) {
    m.tube(radius * r * 0.96, radius * r, 0.02, 11, { ...style, ...shinOf(side) }, { at: [0, -SHIN * y, 0.002], turn: [0.08, 0, side * 0.06] });
  }
}

export interface Shoe {
  upper: PartStyle;
  sole: PartStyle;
  toe?: PartStyle;
  laces?: PartStyle;
  /** Height of the sole, in metres. */
  thick?: number;
  /** How far it comes up the ankle. 0 for a trainer, 1 for a boot. */
  tall?: number;
  /** A glowing line along the sole. */
  lit?: boolean;
  wide?: number;
}

/** The foot bone sits at the ankle, 9 cm above the ground. */
export function shoe(m: ModelBuilder, side: Side, s: Shoe): void {
  const foot = footOf(side);
  const thick = s.thick ?? 0.032;
  const wide = s.wide ?? 1;
  const ground = -0.09;
  // One outline seen from above, narrower at the heel and waist than across the toes.
  const shape = (point: Vector3, height: number) => {
    const along = (point.z + 1) / 2;
    const width = 0.056 + 0.022 * Math.sin(Math.min(1, along * 1.12) * 2.4) + along * 0.008;
    point.x *= width * wide;
    point.z = -0.078 + along * 0.258;
    point.y *= height;
  };
  m.mouldBall(1, 14, (p) => {
    const flat = Math.max(-0.25, p.y);
    const along = (p.z + 1) / 2;
    // High over the ankle, sloping down to the toes.
    const tall = 0.125 - 0.062 * along * along - 0.012 * Math.sin(along * Math.PI);
    p.y = flat;
    shape(p, tall);
  }, { ...s.upper, ...foot, keep: true }, { at: [0, ground + thick + 0.018, 0] });
  m.mould(new LatheGeometry([new Vector2(0.0001, 0), new Vector2(0.94, 0), new Vector2(1.03, 0.25), new Vector2(1.03, 0.85), new Vector2(0.96, 1), new Vector2(0.0001, 1)], m.detail < 1 ? 6 : 14), (p) => shape(p, thick), { ...s.sole, ...foot, smooth: false, keep: true }, { at: [0, ground, 0] });
  if (s.lit) {
    m.mould(new LatheGeometry([new Vector2(1.0, 0.3), new Vector2(1.075, 0.42), new Vector2(1.075, 0.6), new Vector2(1.0, 0.72)], 14), (p) => shape(p, thick), { ...light(0.9), ...foot }, { at: [0, ground, 0] });
  }
  if (s.toe) {
    m.mouldBall(1, 10, (p) => {
      p.z = Math.max(p.z, 0.34);
      const flat = Math.max(-0.25, p.y);
      const along = (p.z + 1) / 2;
      p.y = flat;
      shape(p, 0.13 - 0.062 * along * along - 0.012 * Math.sin(along * Math.PI));
      p.x *= 1.03;
      p.z += 0.003;
    }, { ...s.toe, ...foot }, { at: [0, ground + thick + 0.018, 0] });
  }
  const tall = s.tall ?? 0;
  m.lathe([[0.06, -0.02], [0.067, 0.02], [0.066 + tall * 0.016, 0.045 + tall * 0.075], [0.058 + tall * 0.016, 0.052 + tall * 0.08]], 11, { ...s.upper, ...foot }, { at: [0, 0, -0.012], size: [1, 1, 1.12] });
  if (s.laces) {
    for (let i = 0; i < 3; i++) {
      m.sweep([[-0.026, 0.012 - i * 0.012, 0.052 + i * 0.026], [0, 0.021 - i * 0.012, 0.056 + i * 0.026], [0.026, 0.012 - i * 0.012, 0.052 + i * 0.026]], [0.006, 0.0065, 0.006], 4, { ...s.laces, ...foot });
    }
  }
}

/** Runs something for the right side, then the left. */
export const bothSides = (run: (side: Side) => void): void => SIDES.forEach(run);
