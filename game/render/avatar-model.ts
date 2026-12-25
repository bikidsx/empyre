import type { BufferGeometry } from "three";
import { ANKLE, Bone, FOREARM, SHIN, THIGH, UPPER_ARM } from "./avatar-pose";
import { addGun } from "./gun-models";
import { Glow, ModelBuilder, type PartStyle } from "./model-builder";
import { rgb } from "./palette";

/** Which of the wearer's own colours a part takes. */
export const Slot = { Own: 0, Skin: 1, Suit: 2, Hair: 3, Glow: 4 } as const;

/** Hair styles are variants 1 to 7. Guns are 8 to 13. 0 is always visible. */
export const GUN_VARIANT = 8;

export const SKINS = ["#ffd9b8", "#f0b98d", "#d99763", "#b06f42", "#7d4a2c", "#4f2f20", "#8fc7a4", "#a9b6e8"].map((c) => rgb(c));
export const SUITS = ["#e2512e", "#f0a92b", "#2f8f6b", "#2c6fb0", "#d95f86", "#ece4d4", "#4a4f57", "#7a4b34"].map((c) => rgb(c));
export const HAIRS = ["#1d1715", "#4a2c1b", "#8a4b22", "#e0ae55", "#c5c2bd", "#d8432f", "#2f9d92", "#f07fa4"].map((c) => rgb(c));
export const GLOWS = ["#ffd9a0", "#ff5a4a", "#ffb52e", "#5df08e", "#48e0e8", "#5aa2ff", "#ff6fae", "#ffffff"].map((c) => rgb(c));

const DARK = rgb("#262a31");
const BOOT = rgb("#33302f");
const WHITE = rgb("#ffffff");
const EYE = rgb("#15110f");

/**
 * One mesh containing the body, every hairstyle and every gun. The shader hides
 * whatever someone isn't wearing, which is how 50 different people can be drawn
 * in a single call.
 */
export function buildAvatar(detail = 1): BufferGeometry {
  const m = new ModelBuilder(detail);
  const suit = (shade = 1, extra: Partial<PartStyle> = {}): PartStyle =>
    ({ color: [shade, shade, shade], slot: Slot.Suit, smooth: true, ...extra });
  const skin: PartStyle = { color: WHITE, slot: Slot.Skin, smooth: true };
  const glow: PartStyle = { color: WHITE, slot: Slot.Glow, glow: Glow.Always, bright: 1.1 };

  // Hips and chest. A sturdy little body under a big head.
  const hips = { bone: Bone.Hips };
  m.ball(0.2, { ...suit(0.72), ...hips }, { size: [1, 0.72, 0.8], at: [0, 0.02, 0] }, 10);
  m.tube(0.205, 0.205, 0.05, 10, { color: DARK, ...hips }, { at: [0, 0.1, 0], size: [1, 1, 0.8] });
  m.box(0.07, 0.055, 0.03, { ...glow, ...hips }, { at: [0, 0.1, 0.165] });

  const chest = { bone: Bone.Chest };
  m.tube(0.225, 0.19, 0.3, 11, { ...suit(), ...chest }, { at: [0, 0.14, 0], size: [1, 1, 0.8] });
  m.ball(0.226, { ...suit(), ...chest }, { at: [0, 0.29, 0], size: [1, 0.55, 0.8] }, 11);
  m.tube(0.115, 0.14, 0.07, 9, { color: DARK, ...chest }, { at: [0, 0.4, 0] });
  m.box(0.2, 0.12, 0.05, { ...suit(0.6), smooth: false, ...chest }, { at: [0, 0.2, 0.172], turn: [-0.08, 0, 0] });
  m.box(0.13, 0.026, 0.056, { ...glow, ...chest }, { at: [0, 0.215, 0.176], turn: [-0.08, 0, 0] });
  // Jetpack.
  m.box(0.25, 0.26, 0.07, { color: DARK, ...chest }, { at: [0, 0.22, -0.185] });
  for (const x of [-0.085, 0.085]) {
    m.tube(0.066, 0.066, 0.27, 8, { color: rgb("#8f979d"), smooth: true, ...chest }, { at: [x, 0.24, -0.24] });
    m.ball(0.066, { color: rgb("#8f979d"), ...chest }, { at: [x, 0.375, -0.24], size: [1, 0.7, 1] }, 8);
    m.tube(0.038, 0.062, 0.08, 8, { color: DARK, ...chest }, { at: [x, 0.07, -0.24] });
    m.tube(0.07, 0.07, 0.028, 8, { ...glow, ...chest }, { at: [x, 0.28, -0.24] });
  }

  buildHead(m, skin);
  buildHair(m);

  for (const side of [-1, 1]) {
    const right = side < 0;
    const arm = { bone: right ? Bone.ArmR : Bone.ArmL };
    m.ball(0.092, { ...suit(), ...arm }, {}, 9);
    m.tube(0.079, 0.066, UPPER_ARM, 8, { ...suit(0.94), ...arm }, { at: [0, -UPPER_ARM / 2, 0] });
    const fore = { bone: right ? Bone.ForearmR : Bone.ForearmL };
    m.ball(0.067, { ...suit(0.94), ...fore }, {}, 8);
    m.tube(0.066, 0.074, FOREARM * 0.72, 8, { ...suit(0.88), ...fore }, { at: [0, -FOREARM * 0.36, 0] });
    m.tube(0.082, 0.082, 0.03, 9, { ...glow, ...fore }, { at: [0, -FOREARM * 0.72, 0] });
    m.ball(0.079, { color: DARK, ...fore }, { at: [0, -FOREARM * 0.98, 0.005], size: [0.92, 1.05, 1] }, 9);
    m.ball(0.033, { color: DARK, ...fore }, { at: [-side * 0.06, -FOREARM * 0.92, 0.045] }, 6);

    const thigh = { bone: right ? Bone.ThighR : Bone.ThighL };
    m.tube(0.105, 0.086, THIGH, 9, { ...suit(0.8), ...thigh }, { at: [0, -THIGH / 2, 0] });
    const shin = { bone: right ? Bone.ShinR : Bone.ShinL };
    m.ball(0.088, { ...suit(0.8), ...shin }, {}, 8);
    m.box(0.105, 0.1, 0.05, { color: DARK, ...shin }, { at: [0, 0.0, 0.07] });
    m.tube(0.086, 0.092, SHIN * 0.7, 9, { ...suit(0.8), ...shin }, { at: [0, -SHIN * 0.32, 0] });
    const foot = { bone: right ? Bone.FootR : Bone.FootL };
    m.tube(0.1, 0.108, 0.13, 9, { color: BOOT, smooth: true, ...foot }, { at: [0, 0.035, -0.005] });
    m.ball(0.112, { color: BOOT, ...foot }, { at: [0, -0.022, 0.065], size: [0.95, 0.66, 1.45] }, 10);
    m.box(0.19, 0.036, 0.31, { color: rgb("#8d8478"), ...foot }, { at: [0, -ANKLE + 0.018, 0.055] });
  }

  for (let gun = 0; gun < 6; gun++) addGun(m, gun, { bone: Bone.Gun, variant: GUN_VARIANT + gun }, 1.12);
  return m.build();
}

/** Middle of the head, above the neck joint. */
const HEAD_Y = 0.235;
const HEAD_R = 0.275;

function buildHead(m: ModelBuilder, skin: PartStyle): void {
  const head = { bone: Bone.Head };
  m.tube(0.075, 0.085, 0.09, 8, { ...skin, ...head }, { at: [0, 0.0, 0] });
  m.ball(HEAD_R, { ...skin, ...head }, { at: [0, HEAD_Y, 0], size: [1, 0.98, 0.95] }, 14);
  for (const side of [-1, 1]) {
    m.ball(0.052, { ...skin, ...head }, { at: [side * HEAD_R * 0.98, HEAD_Y - 0.02, -0.01], size: [0.6, 1, 0.9] }, 7);
    m.ball(0.04, { color: EYE, ...head }, { at: [side * 0.098, HEAD_Y + 0.012, 0.236], size: [0.82, 1.35, 0.5] }, 8);
    m.ball(0.012, { color: WHITE, glow: Glow.Always, bright: 0.4, ...head }, { at: [side * 0.098 - 0.012, HEAD_Y + 0.034, 0.254] }, 5);
    m.box(0.07, 0.016, 0.02, { color: [0.75, 0.75, 0.75], slot: Slot.Hair, ...head }, {
      at: [side * 0.1, HEAD_Y + 0.098, 0.232], turn: [-0.3, side * 0.34, side * 0.1],
    });
  }
  m.ball(0.022, { ...skin, color: [0.94, 0.9, 0.88], ...head }, { at: [0, HEAD_Y - 0.036, 0.262] }, 6);
  m.box(0.062, 0.011, 0.012, { color: rgb("#7a3b34"), ...head }, { at: [0, HEAD_Y - 0.095, 0.242], turn: [0.3, 0, 0] });
}

function buildHair(m: ModelBuilder): void {
  const y = HEAD_Y;
  const hair = (variant: number, shade = 1): PartStyle =>
    ({ color: [shade, shade, shade], slot: Slot.Hair, smooth: true, bone: Bone.Head, variant });

  // 1 Short: a cap of hair with a swept fringe.
  m.ball(0.296, hair(1), { at: [0, y + 0.045, -0.035], size: [1, 0.9, 0.98] }, 11);
  for (let i = 0; i < 5; i++) {
    m.ball(0.075, hair(1, 0.92), { at: [-0.16 + i * 0.08, y + 0.205 - Math.abs(i - 1) * 0.012, 0.19], size: [1, 0.62, 0.9] }, 7);
  }
  // 2 Bob.
  m.ball(0.312, hair(2), { at: [0, y + 0.035, -0.045], size: [1.03, 0.95, 0.97] }, 11);
  for (const side of [-1, 1]) m.ball(0.13, hair(2, 0.94), { at: [side * 0.215, y - 0.12, 0.0], size: [0.72, 1.35, 1.15] }, 9);
  m.ball(0.2, hair(2, 0.9), { at: [0, y - 0.13, -0.17], size: [1.2, 0.95, 0.62] }, 10);
  for (let i = 0; i < 6; i++) m.ball(0.06, hair(2, 0.95), { at: [-0.16 + i * 0.064, y + 0.165, 0.222], size: [0.85, 1, 0.6] }, 7);
  // 3 Mohawk.
  for (let i = 0; i < 7; i++) {
    const a = -1.15 + i * 0.42;
    m.cone(0.075, 0.25 - Math.abs(i - 2.5) * 0.018, 5, { ...hair(3, 0.88 + (i % 2) * 0.12), smooth: false }, {
      at: [0, y + Math.cos(a) * 0.345, -Math.sin(a) * 0.335], turn: [-a, 0, 0], size: [0.55, 1, 1.25],
    });
  }
  // 4 Afro.
  m.lump(0.375, 1, 0.03, 11, { ...hair(4), smooth: false }, { at: [0, y + 0.185, -0.15], size: [1.02, 0.94, 0.92] });
  for (const side of [-1, 1]) m.lump(0.17, 1, 0.05, 12, { ...hair(4, 0.93), smooth: false }, { at: [side * 0.24, y + 0.03, -0.09] });
  // 5 Beanie, in the wearer's light colour.
  m.ball(0.3, { ...hair(5), slot: Slot.Suit }, { at: [0, y + 0.075, -0.03], size: [1, 0.9, 0.98] }, 11);
  m.tube(0.298, 0.302, 0.09, 14, { ...hair(5, 0.78), slot: Slot.Suit }, { at: [0, y + 0.105, -0.008], turn: [-0.1, 0, 0] });
  m.lump(0.078, 1, 0.1, 3, { ...hair(5, 1.1), smooth: false }, { at: [0, y + 0.37, -0.05] });
  m.ball(0.2, hair(5, 0.9), { at: [0, y - 0.09, -0.15], size: [1.18, 0.75, 0.6] }, 9);
  // 6 Bun.
  m.ball(0.294, hair(6), { at: [0, y + 0.035, -0.042], size: [1, 0.92, 0.98] }, 11);
  m.lump(0.125, 1, 0.06, 7, hair(6, 1.06), { at: [0, y + 0.31, -0.1] });
  m.tube(0.07, 0.08, 0.035, 8, { ...hair(6), slot: Slot.Glow }, { at: [0, y + 0.225, -0.075], turn: [-0.3, 0, 0] });
  // 7 Helmet: hard shell, brow light and a little aerial.
  m.dome(0.322, 0.62, { ...hair(7, 0.96), slot: Slot.Suit }, { at: [0, y + 0.02, -0.02], turn: [-0.62, 0, 0] }, 16);
  m.tube(0.314, 0.322, 0.045, 14, { ...hair(7), color: DARK, slot: Slot.Own }, { at: [0, y + 0.075, -0.005], turn: [-0.42, 0, 0] });
  m.box(0.2, 0.034, 0.03, { ...hair(7), slot: Slot.Glow, glow: Glow.Always, bright: 1.6, smooth: false }, { at: [0, y + 0.262, 0.222], turn: [-0.72, 0, 0] });
  for (const side of [-1, 1]) m.tube(0.075, 0.075, 0.05, 9, { ...hair(7), color: DARK, slot: Slot.Own }, { at: [side * 0.31, y, -0.01], turn: [0, 0, Math.PI / 2] });
  m.tube(0.008, 0.012, 0.24, 4, { ...hair(7), color: DARK, slot: Slot.Own }, { at: [0.3, y + 0.2, -0.05], turn: [0.1, 0, -0.12] });
  m.ball(0.024, { ...hair(7), slot: Slot.Glow, glow: Glow.Always, bright: 3 }, { at: [0.316, y + 0.325, -0.036] }, 6);
}

/** Top of the head, for placing names and speech. */
export const HEAD_TOP = 1.86;
