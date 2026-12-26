import { ACTION_IDS, type ActionId } from "../../shared/sim/actions";
import { clamp, mix, smoothstep } from "../../shared/math/vec3";

/**
 * Works out where every body part goes. A pose is a handful of targets (hips,
 * chest, head, two hands, two feet) and the limbs bend to reach them. That keeps
 * feet on the ground and hands on the gun without any animation files.
 *
 * The body faces +Z with +Y up. Its own right side is towards -X.
 */

export const Bone = {
  Hips: 0, Chest: 1, Head: 2, ArmR: 3, ForearmR: 4, ArmL: 5, ForearmL: 6,
  ThighR: 7, ShinR: 8, ThighL: 9, ShinL: 10, FootR: 11, FootL: 12, Gun: 13,
  /** Both move with the head. The eyes squash to blink, and the mouth opens to talk. */
  Eyes: 14, Mouth: 15,
} as const;
export const BONES = 16;
/** Three rows of four numbers for each bone. */
export const POSE_FLOATS = BONES * 12;

export const HIP_HEIGHT = 0.74;
export const CHEST_HEIGHT = 0.12;
export const NECK_HEIGHT = 0.42;
export const UPPER_ARM = 0.26;
export const FOREARM = 0.27;
export const THIGH = 0.33;
export const SHIN = 0.33;
export const ANKLE = 0.09;
const SHOULDER = { x: 0.255, y: 0.33, z: 0 };
const HIP_WIDTH = 0.115;

type V = [number, number, number];

export interface PoseInput {
  /** Seconds, for breathing and dancing. */
  time: number;
  /** Radians through the walk cycle. Advance it with distance walked, not time. */
  stride: number;
  /** Metres a second along the ground. */
  speed: number;
  /** Direction of travel compared with facing: forward and to the body's left. */
  travelZ: number;
  travelX: number;
  grounded: boolean;
  rising: number;
  jetting: boolean;
  wet: boolean;
  /** 0–5 for a gun, 7 for empty hands. */
  weapon: number;
  /** Look angle above level, in radians. */
  pitch: number;
  focus: boolean;
  reloading: boolean;
  /** 1 at the moment of firing, falling to 0. */
  recoil: number;
  action: ActionId;
  /** Seconds since the action began. */
  actionTime: number;
  /** For shared actions: true for the taller role, so arms don't overlap. */
  leads: boolean;
  /** Saying something, so the mouth moves. */
  talking: boolean;
  /** 0 to 1. Screws the eyes shut. */
  wince: number;
}

export const restingInput = (): PoseInput => ({
  time: 0, stride: 0, speed: 0, travelZ: 1, travelX: 0, grounded: true, rising: 0, jetting: false, wet: false,
  weapon: 7, pitch: 0, focus: false, reloading: false, recoil: 0, action: "none", actionTime: 0, leads: true,
  talking: false, wince: 0,
});

/** Heights on the head bone, where the eyes and mouth close to. */
export const EYE_Y = 0.24;
export const MOUTH_Y = 0.128;

/** How open the eyes are, 0 to 1. People blink every few seconds, each in their own time. */
function eyesOpen({ time, action, actionTime, wince }: PoseInput): number {
  if (action === "kiss" && actionTime > 0.5 && actionTime < 2.2) return 0.08;
  if (action === "hug" && actionTime > 0.3 && actionTime < 2.7) return 0.08;
  if (action === "laugh") return 0.16;
  const beat = time * 0.31;
  const turn = Math.floor(beat);
  // A different moment each time round, and now and then a double blink.
  const at = 0.15 + 0.6 * Math.abs(Math.sin(turn * 12.9898) * 0.5 + 0.5);
  const since = (beat - turn - at) / 0.31;
  const blink = (t: number) => (t > 0 && t < 0.15 ? Math.abs(t / 0.075 - 1) : 1);
  const open = Math.min(blink(since), turn % 4 === 0 ? blink(since - 0.24) : 1);
  return Math.max(0.08, Math.min(open, 1 - wince * 0.9));
}

/** How open the mouth is, 0 to 1. */
function mouthOpen({ time, action, actionTime, talking }: PoseInput): number {
  if (action === "laugh") return 0.55 + 0.45 * Math.abs(Math.sin(actionTime * 11));
  if (action === "slapped" && actionTime < 0.7) return 0.8;
  if (!talking) return 0;
  return Math.max(0, 0.45 + 0.4 * Math.sin(time * 17) + 0.3 * Math.sin(time * 29 + 1.3));
}

/** Where the body wants to be. Angles are [pitch forward, turn left, tilt]. */
interface Targets {
  hips: V;
  hipsTurn: V;
  chest: V;
  head: V;
  handR: V;
  handL: V;
  footR: V;
  footL: V;
  footPitchR: number;
  footPitchL: number;
  gun: V;
  gunTurn: V;
}

const TARGET_FLOATS = 32;

function writeTargets(t: Targets, input: PoseInput): void {
  const { time, speed } = input;
  const pace = clamp(speed / 8, 0, 1);
  const moving = smoothstep(0.2, 1.4, speed);
  const breath = Math.sin(time * 1.9) * 0.008 * (1 - moving);

  // Standing, breathing.
  t.hips = [0, HIP_HEIGHT - 0.035 + breath, 0];
  t.hipsTurn = [0, 0, 0];
  t.chest = [0.02 + breath, 0, 0];
  t.head = [-input.pitch * 0.55, 0, 0];
  t.handR = [-0.33, 0.66, 0.06];
  t.handL = [0.33, 0.66, 0.06];
  t.footR = [-HIP_WIDTH - 0.02, 0, 0];
  t.footL = [HIP_WIDTH + 0.02, 0, 0];
  t.footPitchR = t.footPitchL = 0;

  if (input.grounded && !input.wet) walk(t, input, pace, moving);
  else if (input.wet) swim(t, input);
  else fly(t, input);

  t.gun = [-0.17, 1.0, 0.3];
  t.gunTurn = [0, 0, 0];
  if (input.weapon < 6) holdGun(t, input);
  if (input.action !== "none") act(t, input);
}

/** One foot: on the ground for half the cycle, then swinging forward. */
function step(phase: number, reach: number, lift: number): { along: number; up: number; pitch: number } {
  const t = phase - Math.floor(phase);
  if (t < 0.5) return { along: reach * (1 - 4 * t), up: 0, pitch: t > 0.36 ? (t - 0.36) * 2.6 * reach * 2 : 0 };
  const u = (t - 0.5) * 2;
  return { along: -reach + 2 * reach * (u * u * (3 - 2 * u)), up: Math.sin(Math.PI * u) * lift, pitch: (0.55 - u) * 1.1 * reach * 2 };
}

/** Metres covered by one full cycle of two steps. */
export const strideLength = (speed: number): number => mix(1.15, 2.7, clamp(speed / 8, 0, 1));

function walk(t: Targets, input: PoseInput, pace: number, moving: number): void {
  const phase = input.stride / (Math.PI * 2);
  const reach = (strideLength(input.speed) / 4) * moving;
  const lift = mix(0.09, 0.27, pace) * moving;
  const right = step(phase, reach, lift);
  const left = step(phase + 0.5, reach, lift);
  const { travelX, travelZ } = input;
  t.footR = [-HIP_WIDTH + right.along * travelX, right.up, right.along * travelZ];
  t.footL = [HIP_WIDTH + left.along * travelX, left.up, left.along * travelZ];
  const straight = Math.abs(travelZ);
  t.footPitchR = right.pitch * straight * Math.sign(travelZ || 1);
  t.footPitchL = left.pitch * straight * Math.sign(travelZ || 1);

  const swing = Math.cos(input.stride) * moving;
  const bounce = Math.cos(input.stride * 2) * 0.028 * moving * (0.5 + pace);
  t.hips[1] += bounce - 0.05 * moving - 0.04 * pace;
  t.hipsTurn = [0, -swing * 0.16 * travelZ, 0];
  t.chest = [0.05 + 0.24 * pace * travelZ * moving, swing * 0.24 * travelZ, travelX * -0.07 * moving];
  const arm = mix(0.2, 0.36, pace) * travelZ;
  const bend = mix(0.7, 0.92, pace * moving);
  t.handR = [-0.3 + 0.05 * pace, bend + Math.max(0, -swing) * 0.13 * pace, 0.07 * moving - swing * arm];
  t.handL = [0.3 - 0.05 * pace, bend + Math.max(0, swing) * 0.13 * pace, 0.07 * moving + swing * arm];
}

function fly(t: Targets, input: PoseInput): void {
  const falling = clamp(-input.rising / 8, 0, 1);
  const sway = Math.sin(input.time * 5) * 0.03;
  if (input.jetting) {
    t.footR = [-HIP_WIDTH - 0.03, 0.1, -0.2 + sway];
    t.footL = [HIP_WIDTH + 0.03, 0.17, -0.12 - sway];
    t.footPitchR = t.footPitchL = 0.7;
    t.chest = [0.16, 0, sway];
    t.handR = [-0.46, 0.78, -0.06];
    t.handL = [0.46, 0.78, -0.06];
  } else {
    t.footR = [-HIP_WIDTH - 0.03, 0.24 - falling * 0.1, 0.16];
    t.footL = [HIP_WIDTH + 0.03, 0.12, -0.14];
    t.footPitchR = 0.2;
    t.footPitchL = 0.6;
    t.chest = [0.1 - falling * 0.1, 0, 0];
    t.handR = [-0.48, 1.02 + falling * 0.32, 0.08 + sway];
    t.handL = [0.48, 1.02 + falling * 0.32, 0.08 - sway];
  }
}

function swim(t: Targets, input: PoseInput): void {
  const beat = input.time * 3.4;
  t.hipsTurn = [0.35, 0, Math.sin(beat * 0.5) * 0.06];
  t.chest = [0.05, 0, 0];
  t.head[0] -= 0.35;
  t.footR = [-HIP_WIDTH, 0.16 + Math.sin(beat * 2) * 0.1, -0.3];
  t.footL = [HIP_WIDTH, 0.16 - Math.sin(beat * 2) * 0.1, -0.3];
  t.footPitchR = t.footPitchL = 1;
  const pull = Math.sin(beat);
  t.handR = [-0.45 - 0.1 * pull, 1.02, 0.28 + 0.16 * Math.cos(beat)];
  t.handL = [0.45 + 0.1 * pull, 1.02, 0.28 + 0.16 * Math.cos(beat)];
}

/** Where each gun is held: how far out, and where the left hand supports it. */
const GRIPS: readonly { out: number; drop: number; support: V }[] = [
  { out: 0.42, drop: 0, support: [0.03, -0.03, -0.01] },
  { out: 0.31, drop: 0.03, support: [0.02, -0.02, 0.2] },
  { out: 0.26, drop: 0.06, support: [0.02, -0.01, 0.34] },
  { out: 0.26, drop: 0.05, support: [0.02, -0.01, 0.32] },
  { out: 0.25, drop: 0.04, support: [0.02, -0.01, 0.38] },
  { out: 0.2, drop: -0.1, support: [0.05, -0.1, 0.26] },
];

function holdGun(t: Targets, input: PoseInput): void {
  const grip = GRIPS[input.weapon];
  const pitch = input.pitch;
  // Swing the gun round the shoulder as the view tips up and down.
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const out = grip.out - input.recoil * 0.09 + (input.focus ? 0.03 : 0);
  const height = t.hips[1] + CHEST_HEIGHT + (input.focus ? 0.4 : 0.32) - grip.drop;
  t.gun = [input.focus ? -0.09 : -0.15, height + s * out, 0.04 + c * out];
  t.gunTurn = [-pitch - input.recoil * 0.13, 0, 0];
  t.chest[0] = t.chest[0] * 0.5 - pitch * 0.3;
  t.chest[1] = t.chest[1] * 0.3 + 0.16;
  t.head[1] = -0.12;
  t.handR = [...t.gun];
  const [sx, sy, sz] = grip.support;
  t.handL = [t.gun[0] + sx, t.gun[1] + sy * c + sz * s, t.gun[2] + sz * c - sy * s];
  if (input.reloading) {
    // Left hand drops to the belt and comes back up with a magazine.
    const cycle = (input.time * 1.15) % 1;
    const down = Math.sin(cycle * Math.PI);
    t.gunTurn = [t.gunTurn[0] + 0.45, 0, 0.35];
    t.handL = [mix(t.handL[0], 0.24, down), mix(t.handL[1], 0.74, down), mix(t.handL[2], 0.08, down)];
  }
}

function act(t: Targets, input: PoseInput): void {
  const s = input.actionTime;
  const { time } = input;
  const settle = smoothstep(0, 0.25, s);
  switch (input.action) {
    case "wave": {
      const w = Math.sin(s * 11) * 0.13;
      t.handR = [-0.42 + w, 1.62, 0.12];
      t.chest[2] = 0.06;
      t.head = [-0.05, 0, -0.12];
      break;
    }
    case "salute":
      t.handR = [-0.2, 1.6, 0.22];
      t.chest[0] = -0.04;
      t.footR[0] = -HIP_WIDTH * 0.7;
      t.footL[0] = HIP_WIDTH * 0.7;
      break;
    case "laugh": {
      const shake = Math.sin(s * 22) * 0.03;
      t.hips[1] -= 0.05 + shake;
      t.chest = [0.28 + shake * 2, 0, 0];
      t.head = [-0.35 + shake * 3, 0, Math.sin(s * 5) * 0.08];
      t.handR = [-0.1, 0.98, 0.26];
      t.handL = [0.12, 0.94, 0.26];
      break;
    }
    case "teleport": {
      // Lifted by the chest, arms drifting out.
      const rise = smoothstep(0, 0.4, s);
      t.hips[1] += 0.1 * rise;
      t.chest = [-0.14 * rise, 0, 0];
      t.head = [-0.3 * rise, 0, 0];
      t.handR = [-0.44, 0.78 + 0.12 * rise, 0.02];
      t.handL = [0.44, 0.78 + 0.12 * rise, 0.02];
      t.footR = [-HIP_WIDTH, 0.08 * rise, -0.03];
      t.footL = [HIP_WIDTH, 0.05 * rise, 0.02];
      t.footPitchR = t.footPitchL = 0.5 * rise;
      break;
    }
    case "sit":
      t.hips = [0, 0.4 * settle + HIP_HEIGHT * (1 - settle), -0.08];
      t.chest = [-0.06, Math.sin(time * 0.5) * 0.05, 0];
      t.footR = [-0.17, 0, 0.36];
      t.footL = [0.17, 0, 0.4];
      t.handR = [-0.22, 0.52, 0.2];
      t.handL = [0.22, 0.52, 0.2];
      break;
    case "dance":
      dance(t, time);
      break;
    case "high-five": {
      const hit = smoothstep(0.25, 0.5, s) * (1 - smoothstep(0.75, 1.1, s));
      const wind = smoothstep(0, 0.25, s) * (1 - hit);
      t.handR = [-0.2 - 0.12 * wind, 1.2 + 0.42 * Math.max(wind, hit), 0.1 + 0.36 * hit - 0.12 * wind];
      t.chest = [0.06 * hit, 0.35 * hit - 0.25 * wind, 0];
      break;
    }
    case "hug": {
      const hold = settle * (1 - smoothstep(2.6, 3, s));
      const sway = Math.sin(time * 1.7) * 0.05;
      t.chest = [0.14 * hold, 0, sway];
      t.hipsTurn = [0, 0, sway * 0.6];
      t.head = [0.12, (input.leads ? 0.5 : -0.5) * hold, 0.14 * hold];
      const high = input.leads ? 1.26 : 1.0;
      t.handR = [-0.16, high, 0.5];
      t.handL = [0.16, input.leads ? 1.1 : 1.16, 0.52];
      break;
    }
    case "kiss": {
      const lean = smoothstep(0.2, 0.8, s) * (1 - smoothstep(2.1, 2.5, s));
      t.chest = [0.2 * lean, 0, 0];
      t.head = [0.14 * lean, 0, (input.leads ? 0.2 : -0.2) * lean];
      t.hips[1] += input.leads ? 0 : 0.03 * lean;
      t.handR = [-0.2, 0.92, 0.42];
      t.handL = [0.2, 0.92, 0.42];
      if (!input.leads) t.footL = [HIP_WIDTH, 0.34 * lean, -0.24 * lean];
      break;
    }
    case "slap": {
      const wind = smoothstep(0, 0.14, s) * (1 - smoothstep(0.16, 0.26, s));
      const swing = smoothstep(0.16, 0.3, s) * (1 - smoothstep(0.5, 0.85, s));
      t.chest = [0.08 * swing, -0.6 * wind + 0.7 * swing, 0];
      t.handR = [-0.62 * wind + 0.22 * swing - 0.3 * (1 - wind - swing), 1.42, -0.12 * wind + 0.62 * swing];
      break;
    }
    case "slapped": {
      const sting = 1 - smoothstep(0.55, 1, s);
      t.head = [0.1, 0.95 * sting, 0.2 * sting];
      t.chest = [0.05, 0.4 * sting, 0.14 * sting];
      t.handR = [-0.05, mix(0.7, 1.42, sting), 0.26];
      break;
    }
  }
}

/** Radians a second. One bounce for each beat of the dance floor's music (108 a minute). */
export const DANCE_BEAT = Math.PI * 1.8;

/** A loose eight-count: bounce, arm pumps, then a shoulder roll. */
function dance(t: Targets, time: number): void {
  const beat = time * DANCE_BEAT;
  const part = Math.floor(beat / (Math.PI * 4)) % 3;
  const bounce = Math.abs(Math.sin(beat));
  const side = Math.sin(beat * 0.5);
  t.hips = [side * 0.09, HIP_HEIGHT - 0.13 + bounce * 0.08, 0];
  t.hipsTurn = [0, side * 0.3, side * -0.12];
  t.head = [bounce * 0.16 - 0.05, -side * 0.25, side * 0.12];
  t.footR = [-0.2, side > 0.4 ? 0.09 : 0, 0.03];
  t.footL = [0.2, side < -0.4 ? 0.09 : 0, 0.03];
  t.footPitchR = side > 0.4 ? 0.5 : 0;
  t.footPitchL = side < -0.4 ? 0.5 : 0;
  if (part === 0) {
    t.chest = [0.06, -side * 0.35, side * 0.14];
    t.handR = [-0.36, 1.02 + 0.3 * Math.max(0, side), 0.28];
    t.handL = [0.36, 1.02 + 0.3 * Math.max(0, -side), 0.28];
  } else if (part === 1) {
    t.chest = [-0.06, side * 0.2, 0];
    t.handR = [-0.36 - side * 0.12, 1.62 + bounce * 0.12, 0.08];
    t.handL = [0.36 - side * 0.12, 1.62 + bounce * 0.12, 0.08];
  } else {
    t.chest = [0.05, side * 0.55, -side * 0.1];
    t.handR = [-0.5, 1.16 + side * 0.22, 0.12 + side * 0.2];
    t.handL = [0.5, 1.16 - side * 0.22, 0.12 - side * 0.2];
  }
}

// --- Turning targets into bones ---

/** One character's body, easing from pose to pose so nothing ever snaps. */
export class Poser {
  private readonly now = new Float64Array(TARGET_FLOATS);
  private readonly goal = new Float64Array(TARGET_FLOATS);
  private fresh = true;
  private readonly targets = {} as Targets;

  /** Writes the bones into `out` starting at `at`, in the body's own space. */
  update(input: PoseInput, dt: number, out: Float32Array, at: number): void {
    writeTargets(this.targets, input);
    flatten(this.goal, this.targets);
    const { now, goal } = this;
    // Feet follow quickly so they don't slide. The rest is a little looser.
    const quick = 1 - Math.exp(-dt * 34);
    const loose = 1 - Math.exp(-dt * 15);
    const aim = 1 - Math.exp(-dt * 45);
    for (let i = 0; i < TARGET_FLOATS; i++) {
      const blend = this.fresh ? 1 : i >= 26 ? aim : i >= 18 ? quick : input.weapon < 6 && i >= 12 ? aim : loose;
      now[i] += (goal[i] - now[i]) * blend;
    }
    this.fresh = false;
    solve(now, out, at);
    squash(out, at, Bone.Eyes, EYE_Y, eyesOpen(input));
    squash(out, at, Bone.Mouth, MOUTH_Y, mouthOpen(input));
  }

  reset(): void {
    this.fresh = true;
  }
}

function flatten(out: Float64Array, t: Targets): void {
  out.set(t.hips, 0);
  out.set(t.hipsTurn, 3);
  out.set(t.chest, 6);
  out.set(t.head, 9);
  out.set(t.handR, 12);
  out.set(t.handL, 15);
  out.set(t.footR, 18);
  out.set(t.footL, 21);
  out[24] = t.footPitchR;
  out[25] = t.footPitchL;
  out.set(t.gun, 26);
  out.set(t.gunTurn, 29);
}

/** Copies the head bone, flattened towards one height. */
function squash(out: Float32Array, at: number, bone: number, height: number, open: number): void {
  const to = at + bone * 12;
  out.copyWithin(to, at + Bone.Head * 12, at + Bone.Head * 12 + 12);
  for (let row = to; row < to + 12; row += 4) {
    out[row + 3] += out[row + 1] * height * (1 - open);
    out[row + 1] *= open;
  }
}

/** A 3×4 matrix stored row by row, in a plain array. */
type Mat = Float64Array;
const mat = (): Mat => new Float64Array(12);

function turnMove(out: Mat, pitch: number, turn: number, tilt: number, x: number, y: number, z: number): Mat {
  const [cx, sx, cy, sy, cz, sz] = [
    Math.cos(pitch), Math.sin(pitch), Math.cos(turn), Math.sin(turn), Math.cos(tilt), Math.sin(tilt),
  ];
  // Turn, then pitch, then tilt.
  out[0] = cy * cz + sy * sx * sz;
  out[1] = -cy * sz + sy * sx * cz;
  out[2] = sy * cx;
  out[3] = x;
  out[4] = cx * sz;
  out[5] = cx * cz;
  out[6] = -sx;
  out[7] = y;
  out[8] = -sy * cz + cy * sx * sz;
  out[9] = sy * sz + cy * sx * cz;
  out[10] = cy * cx;
  out[11] = z;
  return out;
}

function multiply(out: Mat, a: Mat, b: Mat): Mat {
  for (let r = 0; r < 3; r++) {
    const [a0, a1, a2, a3] = [a[r * 4], a[r * 4 + 1], a[r * 4 + 2], a[r * 4 + 3]];
    out[r * 4] = a0 * b[0] + a1 * b[4] + a2 * b[8];
    out[r * 4 + 1] = a0 * b[1] + a1 * b[5] + a2 * b[9];
    out[r * 4 + 2] = a0 * b[2] + a1 * b[6] + a2 * b[10];
    out[r * 4 + 3] = a0 * b[3] + a1 * b[7] + a2 * b[11] + a3;
  }
  return out;
}

const apply = (m: Mat, x: number, y: number, z: number): V => [
  m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11],
];

const hips = mat();
const chest = mat();
const head = mat();
const local = mat();
const upper = mat();
const lower = mat();
const end: V = [0, 0, 0];

function solve(p: Float64Array, out: Float32Array, at: number): void {
  const put = (bone: number, m: Mat) => out.set(m, at + bone * 12);

  turnMove(hips, p[3], p[4], p[5], p[0], p[1], p[2]);
  put(Bone.Hips, hips);
  multiply(chest, hips, turnMove(local, p[6], p[7], p[8], 0, CHEST_HEIGHT, 0));
  put(Bone.Chest, chest);
  // The head turns against the chest, so people keep looking where they're looking.
  multiply(head, chest, turnMove(local, p[9] - p[6] * 0.8, p[10] - p[7] * 0.75, p[11] - p[8] * 0.6, 0, NECK_HEIGHT, 0));
  put(Bone.Head, head);

  for (const side of [-1, 1]) {
    const isRight = side < 0;
    const hand = isRight ? 12 : 15;
    const shoulder = apply(chest, side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    // Elbows point down, back and a little out.
    limb(shoulder, [p[hand], p[hand + 1], p[hand + 2]], UPPER_ARM, FOREARM, [side * 0.55, -0.75, -0.6]);
    put(isRight ? Bone.ArmR : Bone.ArmL, upper);
    put(isRight ? Bone.ForearmR : Bone.ForearmL, lower);

    const foot = isRight ? 18 : 21;
    const pitch = p[isRight ? 24 : 25];
    const hip = apply(hips, side * HIP_WIDTH, -0.02, 0);
    // The heel lifts as the foot tips forward.
    const ankle: V = [p[foot], p[foot + 1] + ANKLE + Math.max(0, pitch) * 0.09, p[foot + 2] - Math.max(0, pitch) * 0.03];
    limb(hip, ankle, THIGH, SHIN, [side * 0.12, 0.1, 1]);
    put(isRight ? Bone.ThighR : Bone.ThighL, upper);
    put(isRight ? Bone.ShinR : Bone.ShinL, lower);
    put(isRight ? Bone.FootR : Bone.FootL, turnMove(local, pitch, side * 0.12, 0, end[0], end[1], end[2]));
  }
  put(Bone.Gun, turnMove(local, p[29], p[30], p[31], p[26], p[27], p[28]));
}

/**
 * Bends a two-part limb so its end reaches a target, leaning the joint towards
 * `pole`. If the target is out of reach, the limb points straight at it.
 */
function limb(root: V, target: V, a: number, b: number, pole: V): void {
  let dx = target[0] - root[0];
  let dy = target[1] - root[1];
  let dz = target[2] - root[2];
  const wanted = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  const reach = clamp(wanted, Math.abs(a - b) + 0.02, (a + b) * 0.9995);
  dx /= wanted;
  dy /= wanted;
  dz /= wanted;
  // Direction the joint bends: the pole with the part along the limb removed.
  const along = pole[0] * dx + pole[1] * dy + pole[2] * dz;
  let px = pole[0] - dx * along;
  let py = pole[1] - dy * along;
  let pz = pole[2] - dz * along;
  const l = Math.sqrt(px * px + py * py + pz * pz) || 1;
  px /= l;
  py /= l;
  pz /= l;
  const forward = (reach * reach + a * a - b * b) / (2 * reach);
  const out = Math.sqrt(Math.max(0, a * a - forward * forward));
  const jx = root[0] + dx * forward + px * out;
  const jy = root[1] + dy * forward + py * out;
  const jz = root[2] + dz * forward + pz * out;
  end[0] = root[0] + dx * reach;
  end[1] = root[1] + dy * reach;
  end[2] = root[2] + dz * reach;
  point(upper, root[0], root[1], root[2], jx, jy, jz, px, py, pz);
  point(lower, jx, jy, jz, end[0], end[1], end[2], px, py, pz);
}

/** A bone at `from` with its -Y axis pointing at `to`, and +Z towards the pole. */
function point(m: Mat, fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, px: number, py: number, pz: number): void {
  let yx = fx - tx;
  let yy = fy - ty;
  let yz = fz - tz;
  const l = Math.sqrt(yx * yx + yy * yy + yz * yz) || 1;
  yx /= l;
  yy /= l;
  yz /= l;
  const d = px * yx + py * yy + pz * yz;
  let zx = px - yx * d;
  let zy = py - yy * d;
  let zz = pz - yz * d;
  const k = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
  zx /= k;
  zy /= k;
  zz /= k;
  m[0] = yy * zz - yz * zy;
  m[4] = yz * zx - yx * zz;
  m[8] = yx * zy - yy * zx;
  m[1] = yx;
  m[5] = yy;
  m[9] = yz;
  m[2] = zx;
  m[6] = zy;
  m[10] = zz;
  m[3] = fx;
  m[7] = fy;
  m[11] = fz;
}

export const actionFromIndex = (index: number): ActionId => ACTION_IDS[index] ?? "none";
