import { LatheGeometry, Vector2 } from "three";
import { SHIN, THIGH } from "./avatar-pose";
import {
  belt, bothSides, bottomCloth, cream, folds, footOf, hips, ink, leather, leg, light, metal, pelvis, rib, rubber, shinOf, shoe, skin, soleWhite, strap, thighOf,
} from "./avatar-parts";
import type { ModelBuilder, PartStyle } from "./model-builder";

type P = [number, number, number];

/** A pocket flap or panel on the outside of the thigh. */
function thighPocket(m: ModelBuilder, side: -1 | 1, style: PartStyle, flap: PartStyle, out: number): void {
  const thigh = thighOf(side);
  m.rounded(0.034, 0.125, 0.105, 0.012, { ...style, ...thigh, keep: true }, { at: [side * out, -0.17, 0.0] });
  m.rounded(0.04, 0.036, 0.112, 0.01, { ...flap, ...thigh }, { at: [side * (out + 0.002), -0.115, 0.0] });
  m.ball(0.008, { ...metal(), ...thigh }, { at: [side * (out + 0.023), -0.12, 0] }, 6);
}

export const BOTTOMS: readonly ((m: ModelBuilder) => void)[] = [
  // Flight suit: knee pads, a leg pocket and strapped boots.
  (m) => {
    pelvis(m, bottomCloth(0.86));
    belt(m, ink(), light(1.1));
    bothSides((side) => {
      leg(m, side, { thigh: { ...bottomCloth(0.92), keep: true }, shin: { ...bottomCloth(0.9), keep: true }, hip: 0.112, knee: 0.084, calf: 0.088, ankle: 0.076 });
      m.sweep([[side * 0.11, -0.02, 0.0], [side * 0.1, -0.16, 0.0], [side * 0.087, -0.31, 0.0]], [0.005, 0.005, 0.005], 4, { ...bottomCloth(0.5), ...thighOf(side) });
      const shin = shinOf(side);
      m.rounded(0.108, 0.112, 0.05, 0.02, { ...ink(), ...shin }, { at: [0, 0.004, 0.066] });
      m.rounded(0.074, 0.05, 0.02, 0.008, { ...strap({ gloss: 0.3 }), ...shin }, { at: [0, 0.008, 0.093] });
      for (const y of [0.04, -0.034]) m.tube(0.092, 0.092, 0.014, 11, { ...ink(), ...shin }, { at: [0, y, 0] });
      shoe(m, side, { upper: rubber(), sole: ink(), tall: 1, thick: 0.034, laces: strap() });
      m.tube(0.0895, 0.0925, 0.028, 12, { ...ink(), ...shin }, { at: [0, -SHIN * 0.76, -0.006] });
      m.tube(0.0905, 0.0925, 0.012, 12, { ...light(0.8), ...shin }, { at: [0, -SHIN * 0.7, -0.005] });
      for (const [y, z] of [[0.008, 0.03], [0.045, 0.012]] as const) m.rounded(0.142, 0.02, 0.1, 0.008, { ...strap(), ...footOf(side) }, { at: [0, y, z], turn: [0.5, 0, 0] });
    });
    m.rounded(0.032, 0.11, 0.086, 0.011, { ...bottomCloth(0.72), ...thighOf(-1) }, { at: [-0.098, -0.17, 0.01] });
    m.rounded(0.036, 0.014, 0.07, 0.005, { ...light(0.7), ...thighOf(-1) }, { at: [-0.1, -0.13, 0.01] });
  },

  // Jeans: rolled hems, pale stitching and canvas trainers.
  (m) => {
    pelvis(m, bottomCloth(0.94));
    belt(m, leather(), metal());
    m.sweep([[0, 0.05, 0.164], [0.004, -0.02, 0.166], [0, -0.08, 0.135]], [0.006, 0.006, 0.005], 4, { ...bottomCloth(0.62), ...hips });
    bothSides((side) => {
      leg(m, side, { thigh: { ...bottomCloth(0.98), keep: true }, shin: { ...bottomCloth(0.96), keep: true }, hip: 0.113, knee: 0.088, calf: 0.086, ankle: 0.082, ends: 0.74 });
      const thread: PartStyle = { color: [0.82, 0.55, 0.24], ...thighOf(side) };
      m.sweep([[side * 0.1125, 0.0, 0.01], [side * 0.106, -0.14, 0.01], [side * 0.09, -0.32, 0.008]], [0.0028, 0.0028, 0.0028], 3, thread);
      m.sweep([[side * 0.125, 0.045, 0.118], [side * 0.142, 0.01, 0.098], [side * 0.186, -0.005, 0.045]], [0.0045, 0.0045, 0.0045], 4, { color: [0.82, 0.55, 0.24], ...hips });
      m.rounded(0.085, 0.085, 0.014, 0.006, { ...bottomCloth(0.88), ...hips }, { at: [side * 0.09, 0.0, -0.152], turn: [0.1, side * 0.35, 0] });
      const shin = shinOf(side);
      m.lathe([[0.08, -SHIN * 0.82], [0.0955, -SHIN * 0.82], [0.097, -SHIN * 0.64], [0.085, -SHIN * 0.63]], 12, { ...bottomCloth(1.5), ...shin, keep: true });
      m.lathe([[0.0545, -0.33], [0.052, -0.2]], 10, { ...cream(), ...shin });
      shoe(m, side, { upper: { ...bottomCloth(0.55), keep: true }, sole: soleWhite(), toe: soleWhite(), laces: cream(), tall: 0.35, thick: 0.034, lit: true });
      m.ball(0.017, { ...light(0.8), ...footOf(side) }, { at: [side * 0.066, 0.008, -0.01], size: [0.4, 1, 1] }, 8);
    });
  },

  // Cargo: loose legs, big pockets and heavy boots.
  (m) => {
    pelvis(m, bottomCloth(0.9), 0.008);
    belt(m, strap(), metal());
    m.rounded(0.05, 0.09, 0.046, 0.014, { ...strap(), ...hips }, { at: [0.185, 0.035, 0.05], turn: [0, 0.9, 0] });
    bothSides((side) => {
      leg(m, side, { thigh: { ...bottomCloth(0.96), keep: true }, shin: { ...bottomCloth(0.93), keep: true }, hip: 0.121, knee: 0.105, calf: 0.106, ankle: 0.078, ends: 0.84 });
      thighPocket(m, side, bottomCloth(0.82), bottomCloth(0.7), 0.112);
      folds(m, side, 0.086, bottomCloth(0.84));
      const thigh = thighOf(side);
      m.tube(0.1145, 0.1125, 0.02, 12, { ...strap(), ...thigh }, { at: [0, -0.255, 0], turn: [0.06, 0, side * 0.08] });
      m.rounded(0.022, 0.026, 0.03, 0.007, { ...light(1), ...thigh }, { at: [side * 0.02, -0.257, 0.113] });
      const knee = shinOf(side);
      m.rounded(0.11, 0.12, 0.03, 0.012, { ...bottomCloth(0.74), ...knee }, { at: [0, -0.005, 0.088] });
      shoe(m, side, { upper: leather(), sole: rubber(), tall: 1, thick: 0.044, laces: cream(), wide: 1.08 });
    });
  },

  // Shorts: bare knees, striped socks and trainers.
  (m) => {
    pelvis(m, bottomCloth(0.98), 0.004);
    m.tube(0.199, 0.202, 0.04, 22, { ...bottomCloth(0.72), smooth: false, ...hips }, { at: [0, 0.076, 0], size: [1, 1, 0.82] });
    bothSides((side) => {
      m.sweep([[side * 0.012, 0.07, 0.17], [side * 0.026, 0.01, 0.178], [side * 0.02, -0.035, 0.17]], [0.006, 0.006, 0.007], 5, { ...cream(), ...hips });
      const thigh = thighOf(side);
      m.lathe([[0.066, -THIGH], [0.074, -THIGH * 0.7], [0.086, -THIGH * 0.4]], 11, { ...skin(), ...thigh, keep: true });
      m.lathe([[0.09, -THIGH * 0.66], [0.124, -THIGH * 0.68], [0.122, -THIGH * 0.4], [0.114, -0.0], [0.082, 0.055]], 13, { ...bottomCloth(), ...thigh, keep: true });
      m.tube(0.1255, 0.1258, 0.02, 13, { ...light(0.45), ...thigh }, { at: [0, -THIGH * 0.62, 0] });
      const shin = shinOf(side);
      m.ball(0.0665, { ...skin(), ...shin }, {}, 11);
      m.ball(0.036, { ...skin(0.96), ...shin }, { at: [0, 0.002, 0.043], size: [1, 1.1, 0.8] }, 8);
      m.lathe([[0.052, -SHIN * 0.6], [0.071, -SHIN * 0.36], [0.066, 0]], 11, { ...skin(), ...shin, keep: true });
      m.lathe([[0.05, -0.33], [0.055, -0.24], [0.07, -0.15], [0.0735, -0.125], [0.066, -0.12]], 12, { ...cream(), ...shin, keep: true });
      for (const y of [-0.142, -0.166]) m.tube(0.074, 0.0725, 0.012, 12, { ...bottomCloth(), ...shin }, { at: [0, y, 0] });
      shoe(m, side, { upper: { ...cream(), keep: true }, sole: soleWhite(), laces: bottomCloth(), tall: 0.25, thick: 0.036, lit: true });
      m.rounded(0.012, 0.034, 0.07, 0.005, { ...bottomCloth(), ...footOf(side) }, { at: [side * 0.066, -0.018, 0.02], turn: [0.5, 0, 0] });
    });
  },

  // Joggers: tapered, with a stripe down the side.
  (m) => {
    pelvis(m, bottomCloth(0.98), 0.004);
    m.tube(0.199, 0.202, 0.046, 22, { ...bottomCloth(0.76), smooth: false, ...hips }, { at: [0, 0.074, 0], size: [1, 1, 0.82] });
    bothSides((side) => {
      m.sweep([[side * 0.014, 0.07, 0.17], [side * 0.03, 0.0, 0.178], [side * 0.024, -0.05, 0.166]], [0.006, 0.006, 0.0075], 5, { ...cream(), ...hips });
      leg(m, side, { thigh: { ...bottomCloth(), keep: true }, shin: { ...bottomCloth(0.97), keep: true }, hip: 0.119, knee: 0.097, calf: 0.088, ankle: 0.062, ends: 0.76 });
      for (const z of [-0.014, 0.014]) {
        const line: PartStyle = z > 0 ? light(0.4) : cream();
        m.sweep([[side * 0.119, 0.0, z], [side * 0.114, -0.12, z], [side * 0.099, -THIGH + 0.02, z]], [0.0062, 0.0062, 0.0062], 4, { ...line, ...thighOf(side) });
        m.sweep([[side * 0.099, 0.0, z], [side * 0.092, -0.12, z], [side * 0.07, -SHIN * 0.72, z]], [0.0062, 0.0062, 0.0062], 4, { ...line, ...shinOf(side) });
      }
      rib(m, 0.06, 0.052, { ...bottomCloth(0.76), ...shinOf(side) }, { at: [0, -SHIN * 0.79, 0] }, 16);
      m.lathe([[0.047, -0.33], [0.046, -0.25]], 10, { ...skin(), ...shinOf(side) });
      shoe(m, side, { upper: { ...ink(), keep: true }, sole: soleWhite(), toe: bottomCloth(0.9), laces: cream(), tall: 0.4, thick: 0.042, lit: true, wide: 1.04 });
    });
  },

  // Armour: plates over a dark undersuit.
  (m) => {
    const plate = (shade = 1): PartStyle => bottomCloth(shade, { gloss: 0.8 });
    pelvis(m, ink());
    belt(m, plate(0.6), light(1.6));
    m.rounded(0.09, 0.12, 0.032, 0.014, { ...plate(0.86), ...hips }, { at: [0, -0.02, 0.158], turn: [0.16, 0, 0] });
    bothSides((side) => {
      m.rounded(0.036, 0.13, 0.13, 0.015, { ...plate(0.9), ...hips, keep: true }, { at: [side * 0.206, -0.01, 0], turn: [0, 0, side * 0.16] });
      leg(m, side, { thigh: { ...ink(), keep: true }, shin: ink(), hip: 0.1, knee: 0.076, calf: 0.076, ankle: 0.07 });
      const thigh = thighOf(side);
      const shin = shinOf(side);
      m.mould(new LatheGeometry([[0.09, -0.27], [0.104, -0.255], [0.119, -0.1], [0.11, -0.05]].map(([r, y]) => new Vector2(r, y)), m.detail < 1 ? 5 : 10, side > 0 ? -0.75 : -1.65, 2.4), () => {}, { ...plate(), ...thigh, keep: true });
      m.sweep([[side * 0.103, -0.07, 0.03], [side * 0.099, -0.16, 0.03], [side * 0.088, -0.25, 0.028]], [0.0055, 0.0055, 0.0055], 4, { ...light(0.9), ...thigh });
      m.dome(0.093, 0.5, { ...plate(0.8), ...shin }, { at: [0, 0, 0.012], turn: [Math.PI / 2, 0, 0], size: [0.86, 0.9, 1] }, 12);
      m.ball(0.02, { ...light(1.3), ...shin }, { at: [0, 0.0, 0.094], size: [1, 1, 0.5] }, 8);
      m.lathe([[0.074, -0.288], [0.092, -0.275], [0.106, -0.12], [0.1, -0.065], [0.086, -0.055]], 9, { ...plate(0.96), smooth: false, ...shin, keep: true });
      m.rounded(0.04, 0.19, 0.034, 0.012, { ...plate(0.74), ...shin }, { at: [0, -0.165, 0.094], turn: [-0.05, 0, 0] });
      shoe(m, side, { upper: plate(0.82), sole: ink(), toe: plate(1.02), tall: 0.8, thick: 0.04, wide: 1.1 });
    });
  },

  // Skirt: pleats over leggings, with tall lit boots.
  (m) => {
    const pleats = (y: number, r: number): Vector2 => new Vector2(r, y);
    const swing = (inner: number) => (p: { x: number; y: number; z: number }): void => {
      const a = Math.atan2(p.x, p.z);
      const low = Math.max(0, Math.min(1, (0.05 - p.y) / 0.24));
      const fold = 1 + low * 0.075 * Math.cos(a * 14) - inner;
      p.x *= fold;
      p.z *= fold * 0.88;
    };
    const cut: [number, number][] = [[-0.195, 0.322], [-0.19, 0.325], [-0.1, 0.284], [-0.01, 0.237], [0.05, 0.207], [0.08, 0.199]];
    const sides = m.detail < 1 ? 14 : 56;
    m.mould(new LatheGeometry(cut.map(([y, r]) => pleats(y, r)), sides), swing(0), { ...bottomCloth(), ...hips, keep: true });
    m.mould(new LatheGeometry([...cut].reverse().map(([y, r]) => pleats(y, r)), sides), swing(0.03), { ...bottomCloth(0.45), ...hips });
    m.mould(new LatheGeometry([pleats(-0.168, 0.3185), pleats(-0.15, 0.3105)], sides), swing(-0.006), { ...light(0.4), ...hips });
    pelvis(m, ink(), -0.012);
    belt(m, bottomCloth(0.6), metal());
    bothSides((side) => {
      leg(m, side, { thigh: { ...ink(), keep: true }, shin: ink(), hip: 0.094, knee: 0.069, calf: 0.071, ankle: 0.055 });
      const shin = shinOf(side);
      m.lathe([[0.062, -0.3], [0.066, -0.24], [0.083, -0.13], [0.0865, -0.085], [0.075, -0.08]], 12, { ...leather({ color: [0.1, 0.07, 0.06], gloss: 0.5 }), ...shin, keep: true });
      m.tube(0.0885, 0.088, 0.016, 12, { ...light(0.7), ...shin }, { at: [0, -0.098, 0] });
      for (let i = 0; i < 4; i++) m.sweep([[-0.026, -0.14 - i * 0.034, 0.066 - i * 0.004], [0, -0.148 - i * 0.034, 0.081 - i * 0.005], [0.026, -0.14 - i * 0.034, 0.066 - i * 0.004]], [0.0045, 0.005, 0.0045], 4, { ...cream(), ...shin });
      shoe(m, side, { upper: leather({ color: [0.1, 0.07, 0.06], gloss: 0.5 }), sole: soleWhite(), tall: 0.9, thick: 0.05 });
    });
  },

  // Flares: slim to the knee, then wide over platform shoes.
  (m) => {
    pelvis(m, bottomCloth(0.98));
    belt(m, cream(), light(1.2));
    bothSides((side) => {
      const thigh = thighOf(side);
      const shin = shinOf(side);
      m.lathe([[0.083, -THIGH], [0.088, -THIGH * 0.7], [0.111, -THIGH * 0.28], [0.112, 0.0], [0.08, 0.055]], 12, { ...bottomCloth(), ...thigh, keep: true });
      m.ball(0.084, { ...bottomCloth(0.98), ...shin }, {}, 11);
      const bell: [number, number][] = [[0.146, -0.318], [0.147, -0.31], [0.122, -0.23], [0.094, -0.13], [0.083, 0]];
      m.lathe(bell, 16, { ...bottomCloth(0.98), ...shin, keep: true }, { size: [0.94, 1, 1.12] });
      m.lathe([...bell].reverse().map(([r, y]) => [r - 0.008, y] as [number, number]), 16, { ...bottomCloth(0.45), ...shin }, { size: [0.94, 1, 1.12] });
      m.lathe([[0.1505, -0.313], [0.1455, -0.288]], 16, { ...light(0.5), ...shin }, { size: [0.94, 1, 1.12] });
      m.lathe([[0.1405, -0.272], [0.1365, -0.262]], 16, { ...cream(), ...shin }, { size: [0.94, 1, 1.12] });
      const crease: P[] = [[0, -0.02, 0.112], [0, -0.17, 0.106], [0, -0.32, 0.084]];
      m.sweep(crease, [0.005, 0.005, 0.005], 4, { ...bottomCloth(0.72), ...thigh });
      shoe(m, side, { upper: { ...cream({ gloss: 0.4 }), keep: true }, sole: bottomCloth(0.7), tall: 0.4, thick: 0.062 });
    });
  },
];
