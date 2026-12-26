import { LatheGeometry, Vector2, type Vector3 } from "three";
import { FOREARM } from "./avatar-pose";
import {
  armOf, bareArm, bothSides, chest, cream, forearmOf, hand, ink, leather, light, metal, onTrunk, rib, seam, skin, sleeve, strap, topCloth, trunk,
  trunkFront, wristLight,
} from "./avatar-parts";
import type { ModelBuilder, PartStyle } from "./model-builder";

type P = [number, number, number];

/** A stand-up collar round the neck, on the chest bone. */
function collar(m: ModelBuilder, radius: number, height: number, style: PartStyle, tilt = 0.12): void {
  m.lathe([[radius * 1.06, 0.365], [radius * 1.02, 0.365 + height * 0.5], [radius, 0.365 + height]], 14, { ...style, ...chest }, { size: [1, 1, 0.92], at: [0, 0, 0.012], turn: [tilt, 0, 0] });
  // The inside, so you can't see through it.
  m.lathe([[radius * 0.95, 0.365 + height], [radius * 0.9, 0.365]], 14, { ...style, color: style.color.map((c) => c * 0.6) as [number, number, number], ...chest }, { size: [1, 1, 0.92], at: [0, 0, 0.012], turn: [tilt, 0, 0] });
}

/** The jetpack goes on over everything. */
export function buildJetpack(m: ModelBuilder): void {
  m.rounded(0.27, 0.27, 0.085, 0.03, { ...ink(), ...chest, keep: true }, { at: [0, 0.2, -0.2] });
  m.rounded(0.12, 0.2, 0.05, 0.02, { ...strap(), ...chest }, { at: [0, 0.21, -0.262] });
  m.rounded(0.05, 0.075, 0.02, 0.008, { ...light(1.2), ...chest }, { at: [0, 0.25, -0.288] });
  for (const y of [0.15, 0.17, 0.19]) m.box(0.07, 0.008, 0.012, { ...ink(), ...chest }, { at: [0, y, -0.288] });
  bothSides((side) => {
    const x = side * 0.095;
    m.lathe([[0.001, 0.06], [0.05, 0.062], [0.066, 0.085], [0.068, 0.12], [0.068, 0.31], [0.062, 0.345], [0.04, 0.372], [0.001, 0.38]], 12, { ...metal(), ...chest, keep: true }, { at: [x, 0, -0.252] });
    m.tube(0.0715, 0.0715, 0.022, 12, { ...light(1), ...chest }, { at: [x, 0.285, -0.252] });
    m.tube(0.0715, 0.0715, 0.014, 12, { ...ink(), ...chest }, { at: [x, 0.13, -0.252] });
    m.tube(0.034, 0.058, 0.07, 12, { ...ink({ gloss: 0.5 }), ...chest }, { at: [x, 0.03, -0.252] });
    m.sweep([[x * 0.6, 0.34, -0.225], [x * 0.95, 0.4, -0.235], [x * 1.1, 0.375, -0.25]], [0.011, 0.011, 0.011], 5, { ...strap(), ...chest });
  });
}

/** Shoulder straps for the jetpack, over close-fitting tops. */
function harness(m: ModelBuilder, out = 0.006): void {
  bothSides((side) => {
    const at = (x: number, y: number, back = false): P => onTrunk(side * x, y, out, back);
    m.sweep([at(0.13, 0.1, true), at(0.135, 0.25, true), at(0.13, 0.345, true), [side * 0.125, 0.383, 0], at(0.13, 0.345), at(0.142, 0.25), at(0.155, 0.14), at(0.165, 0.03)], [0.016, 0.018, 0.019, 0.02, 0.019, 0.018, 0.017, 0.015], 5, { ...strap(), ...chest }, {}, 0.4, [0, 0.2, 0]);
    m.rounded(0.046, 0.034, 0.018, 0.007, { ...metal(), ...chest }, { at: at(0.147, 0.22), turn: [0, side * 0.6, 0] });
  });
}

/** A knitted band of ribs round the waist. */
const waist = (m: ModelBuilder, style: PartStyle): void => rib(m, 0.196, 0.062, { ...style, ...chest }, { at: [0, -0.045, 0], size: [1, 1, 0.8] }, 26);

export const TOPS: readonly ((m: ModelBuilder) => void)[] = [
  // Flight suit: a chest display, piping, patches and gloves.
  (m) => {
    trunk(m, { ...topCloth(), keep: true });
    collar(m, 0.112, 0.052, ink());
    harness(m);
    m.rounded(0.16, 0.112, 0.036, 0.014, { ...topCloth(0.55), ...chest }, { at: onTrunk(0, 0.2, -0.004), turn: [-0.09, 0, 0] });
    m.rounded(0.128, 0.05, 0.014, 0.006, { ...ink({ gloss: 0.9 }), ...chest }, { at: onTrunk(0, 0.219, 0.016), turn: [-0.09, 0, 0] });
    m.rounded(0.104, 0.017, 0.012, 0.004, { ...light(1.4), ...chest, keep: true }, { at: onTrunk(0, 0.219, 0.022), turn: [-0.09, 0, 0] });
    for (const x of [-0.042, -0.014, 0.014, 0.042]) m.ball(0.0085, { ...(x > 0.04 ? light(1.2) : metal()), ...chest }, { at: onTrunk(x, 0.17, 0.015) }, 6);
    seam(m, [[0, 0.13], [0, 0.05], [0, -0.05]], 0.0075, metal());
    bothSides((side) => {
      seam(m, [[side * 0.175, 0.2], [side * 0.15, 0.08], [side * 0.13, -0.05]], 0.005, topCloth(0.5));
      sleeve(m, side, { upper: { ...topCloth(0.97), keep: true }, fore: topCloth(0.93), shoulder: 0.094, elbow: 0.068, wrist: 0.054, loose: 0.007 });
      m.rounded(0.018, 0.07, 0.066, 0.008, { ...cream(), ...armOf(side) }, { at: [side * 0.084, -0.052, 0], turn: [0, 0, side * 0.1] });
      m.rounded(0.012, 0.022, 0.05, 0.005, { ...light(0.8), ...armOf(side) }, { at: [side * 0.094, -0.052, 0], turn: [0, 0, side * 0.1] });
      for (const y of [-0.03, 0.0, 0.03]) m.tube(0.071, 0.071, 0.012, 10, { ...topCloth(0.6), ...forearmOf(side) }, { at: [0, y - 0.004, 0] });
      m.lathe([[0.048, -0.235], [0.06, -0.215], [0.062, -0.18], [0.057, -0.168]], 11, { ...ink(), ...forearmOf(side) });
      wristLight(m, side, 0.066, 0.7);
      hand(m, side, ink());
    });
  },

  // Bomber: open over a tee, with ribbed cuffs, waist and collar.
  (m) => {
    trunk(m, { ...cream(), keep: true }, -0.008);
    collar(m, 0.1, 0.026, cream());
    // The jacket wraps round the back and sides, leaving the front open.
    const wrap = new LatheGeometry([[0.198, -0.03], [0.21, 0.0], [0.214, 0.08], [0.234, 0.19], [0.252, 0.285], [0.25, 0.34], [0.188, 0.397], [0.118, 0.424]].map(([r, y]) => new Vector2(r, y)), m.detail < 1 ? 8 : 20, 0.34, Math.PI * 2 - 0.68);
    m.mould(wrap, (p) => {
      p.z *= 0.8;
      // The fronts hang slightly open at the bottom.
      if (p.z > 0) p.x *= 1 + (0.4 - p.y) * 0.06;
    }, { ...topCloth(), ...chest, keep: true });
    rib(m, 0.206, 0.066, { ...topCloth(0.62), ...chest }, { at: [0, -0.04, -0.004], size: [1, 1, 0.8] }, 28);
    bothSides((side) => {
      const edge = (y: number): P => [side * (0.079 + (0.4 - y) * 0.028), y, trunkFront(y, 0.016) * 0.955];
      m.sweep([edge(0.36), edge(0.28), edge(0.16), edge(0.04), edge(-0.05)], [0.01, 0.0115, 0.0115, 0.0115, 0.011], 5, { ...metal(), ...chest });
      m.sweep([[side * 0.03, 0.408, -0.112], [side * 0.105, 0.418, -0.06], [side * 0.124, 0.408, 0.03], [side * 0.092, 0.375, 0.118]], [0.027, 0.029, 0.027, 0.018], 6, { ...topCloth(0.62), ...chest });
      m.sweep([onTrunk(side * 0.175, 0.105, 0.017), onTrunk(side * 0.135, 0.045, 0.018)], [0.0095, 0.0095], 5, { ...topCloth(0.45), ...chest });
      sleeve(m, side, { upper: { ...topCloth(), keep: true }, fore: topCloth(0.97), shoulder: 0.105, elbow: 0.08, wrist: 0.058, loose: 0.017, ends: 0.86 });
      rib(m, 0.054, 0.05, { ...topCloth(0.62), ...forearmOf(side) }, { at: [0, -0.2, 0] }, 16);
      hand(m, side, skin());
    });
    // A utility pocket on the left arm, with a lit tab.
    m.rounded(0.026, 0.09, 0.07, 0.01, { ...topCloth(0.86), ...armOf(1) }, { at: [0.09, -0.1, 0], turn: [0, 0, 0.12] });
    m.rounded(0.012, 0.014, 0.05, 0.005, { ...light(1.1), ...armOf(1) }, { at: [0.104, -0.073, 0], turn: [0, 0, 0.12] });
    m.rounded(0.052, 0.026, 0.01, 0.004, { ...light(0.8), ...chest }, { at: onTrunk(0.15, 0.235, 0.018), turn: [-0.05, 0.62, 0] });
    harnessBack(m);
  },

  // Hoodie: a heavy hood, drawstrings and a front pocket.
  (m) => {
    trunk(m, { ...topCloth(), keep: true }, 0.012);
    waist(m, topCloth(0.74));
    m.mouldBall(0.17, 16, (p) => {
      p.y *= 0.62;
      p.z *= p.z < 0 ? 0.66 : 0.4;
    }, { ...topCloth(0.94), ...chest, keep: true }, { at: [0, 0.375, -0.115], turn: [0.35, 0, 0] });
    m.sweep([[-0.075, 0.372, 0.125], [-0.128, 0.408, 0.06], [-0.138, 0.43, -0.045], [0, 0.44, -0.15], [0.138, 0.43, -0.045], [0.128, 0.408, 0.06], [0.075, 0.372, 0.125]], [0.024, 0.036, 0.043, 0.05, 0.043, 0.036, 0.024], 8, { ...topCloth(1.04), ...chest });
    m.mould(new LatheGeometry([new Vector2(0.223, 0.0), new Vector2(0.229, 0.035), new Vector2(0.236, 0.105)], 10, -0.68, 1.36), (p) => {
      // Corners cut away for your hands.
      const cut = Math.max(0, Math.abs(p.x) - 0.075) * (p.y > 0.06 ? 0.75 : 0);
      p.y -= cut;
      p.z *= 0.8;
    }, { ...topCloth(0.84), ...chest });
    bothSides((side) => {
      m.sweep([[side * 0.052, 0.352, 0.152], onTrunk(side * 0.056, 0.28, 0.022), onTrunk(side * 0.052, 0.19 + side * 0.02, 0.022)], [0.0075, 0.0075, 0.0075], 5, { ...cream(), ...chest });
      m.sweep([onTrunk(side * 0.052, 0.19 + side * 0.02, 0.022), onTrunk(side * 0.052, 0.163 + side * 0.02, 0.022)], [0.0095, 0.0095], 6, { ...light(1.1), ...chest });
      sleeve(m, side, { upper: { ...topCloth(0.98), keep: true }, fore: topCloth(0.95), shoulder: 0.102, elbow: 0.08, wrist: 0.06, loose: 0.014, ends: 0.88 });
      rib(m, 0.054, 0.05, { ...topCloth(0.74), ...forearmOf(side) }, { at: [0, -0.2, 0] }, 16);
      hand(m, side, skin());
    });
  },

  // Puffer: a quilted gilet over a knitted jumper.
  (m) => {
    for (let i = 0; i < 5; i++) {
      const y = -0.045 + i * 0.088;
      const r = [0.206, 0.218, 0.232, 0.244, 0.206][i];
      m.lathe([[r * 0.9, y - 0.046], [r, y - 0.028], [r * 1.035, y], [r, y + 0.028], [r * (i === 4 ? 0.62 : 0.9), y + 0.046]], 16, { ...topCloth(1 - (i % 2) * 0.05, { gloss: 0.32 }), ...chest, keep: true }, { size: [1, 1, 0.83] });
    }
    collar(m, 0.124, 0.074, topCloth(0.95, { gloss: 0.32 }));
    const zip: [number, number][] = [[0, 0.39], [0, 0.3], [0, 0.18], [0, 0.06], [0, -0.07]];
    m.sweep(zip.map(([x, y]) => [x, y, trunkFront(y, 0.03) + 0.006] as P), zip.map(() => 0.0095), 5, { ...light(0.9), ...chest });
    m.rounded(0.018, 0.04, 0.012, 0.005, { ...metal(), ...chest }, { at: [0, 0.335, trunkFront(0.335, 0.03) + 0.018] });
    m.rounded(0.06, 0.04, 0.014, 0.005, { ...cream(), ...chest }, { at: [0.115, 0.245, trunkFront(0.245, 0.03) - 0.012], turn: [-0.05, 0.5, 0] });
    bothSides((side) => {
      sleeve(m, side, { upper: { ...cream(), keep: true }, fore: cream(), shoulder: 0.09, elbow: 0.072, wrist: 0.054, loose: 0.01, ends: 0.88 });
      for (let i = 0; i < 4; i++) m.tube(0.0765 - i * 0.003, 0.0765 - i * 0.003, 0.012, 12, { color: [0.72, 0.68, 0.6], smooth: true, ...armOf(side) }, { at: [0, -0.075 - i * 0.042, 0] });
      rib(m, 0.05, 0.05, { color: [0.72, 0.68, 0.6], ...forearmOf(side) }, { at: [0, -0.2, 0] }, 16);
      hand(m, side, ink(), skin());
    });
  },

  // T-shirt: short sleeves, a lit emblem and a watch.
  (m) => {
    trunk(m, { ...topCloth(), keep: true }, 0.006);
    m.lathe([[0.112, 0.385], [0.104, 0.405], [0.092, 0.412]], 14, { ...topCloth(0.7), ...chest }, { size: [1, 1, 0.92], at: [0, 0, 0.004] });
    m.lathe([[0.2, -0.085], [0.203, -0.055], [0.198, -0.03]], 16, { ...topCloth(0.94), ...chest }, { size: [1, 1, 0.8] });
    // A ringed planet.
    const c = onTrunk(0, 0.215, 0.004);
    m.ball(0.046, { ...cream(), ...chest, keep: true }, { at: c, size: [1, 1, 0.28] }, 14);
    const ring: P[] = Array.from({ length: 15 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2;
      const x = Math.cos(a) * 0.082;
      const y = Math.sin(a) * 0.021 + x * 0.32;
      return [x, c[1] + y, trunkFront(c[1] + y, 0.008) * Math.sqrt(1 - (x / 0.24) ** 2) + (Math.sin(a) < 0 ? 0.011 : -0.004)];
    });
    m.sweep(ring, ring.map(() => 0.0062), 5, { ...light(1), ...chest });
    bothSides((side) => {
      const arm = armOf(side);
      bareArm(m, side);
      m.ball(0.092, { ...topCloth(0.98), ...arm, keep: true }, { size: [1, 0.96, 0.98] }, 11);
      m.lathe([[0.076, -0.128], [0.093, -0.13], [0.096, -0.085], [0.091, -0.005]], 11, { ...topCloth(0.96), ...arm, keep: true });
      m.tube(0.0945, 0.0945, 0.014, 11, { ...topCloth(0.7), ...arm }, { at: [0, -0.123, 0] });
      hand(m, side, skin());
    });
    m.tube(0.049, 0.049, 0.026, 12, { ...ink(), ...forearmOf(1) }, { at: [0, -0.18, 0] });
    m.rounded(0.016, 0.042, 0.042, 0.007, { ...ink({ gloss: 0.8 }), ...forearmOf(1) }, { at: [0.05, -0.18, 0] });
    m.rounded(0.008, 0.028, 0.028, 0.004, { ...light(1.3), ...forearmOf(1) }, { at: [0.058, -0.18, 0] });
    for (const y of [0.7, 0.8]) m.tube(0.0455, 0.0455, 0.009, 10, { ...(y < 0.75 ? leather() : light(0.6)), ...forearmOf(-1) }, { at: [0, -FOREARM * y, 0] });
    harness(m, 0.012);
  },

  // Armour: hard plates over a dark undersuit, with a lit core.
  (m) => {
    const plate = (shade = 1): PartStyle => topCloth(shade, { gloss: 0.8 });
    trunk(m, { ...ink(), keep: true }, -0.006);
    collar(m, 0.118, 0.06, plate(0.8));
    // Chest plate, split down the middle and cut to a point.
    bothSides((side) => {
      m.mould(new LatheGeometry([[0.2, 0.12], [0.232, 0.15], [0.248, 0.22], [0.256, 0.29], [0.25, 0.346], [0.196, 0.386]].map(([r, y]) => new Vector2(r, y)), m.detail < 1 ? 4 : 9, side > 0 ? 0.045 : -1.5, 1.455), (p) => {
        p.z *= 0.86;
        if (p.y < 0.16) p.y += Math.abs(p.x) * 0.24 - 0.03;
      }, { ...plate(), ...chest, keep: true });
      m.sweep([onTrunk(side * 0.2, 0.17, 0.03), onTrunk(side * 0.13, 0.135, 0.034), onTrunk(side * 0.04, 0.108, 0.034)], [0.0055, 0.0055, 0.0055], 4, { ...light(0.8), ...chest });
      for (let i = 0; i < 3; i++) {
        m.rounded(0.082 - i * 0.008, 0.042, 0.03, 0.012, { ...plate(0.82 - i * 0.06), ...chest }, { at: onTrunk(side * (0.05 - i * 0.004), 0.082 - i * 0.05, 0.0), turn: [0.04, side * 0.24, 0] });
      }
      // Shoulders: two overlapping shells.
      const arm = armOf(side);
      sleeve(m, side, { upper: ink(), fore: ink(), shoulder: 0.084, elbow: 0.064, wrist: 0.05, loose: 0.004 });
      m.dome(0.132, 0.52, { ...plate(), ...arm, keep: true }, { at: [side * 0.014, -0.022, 0], size: [1, 0.92, 1.02], turn: [0, 0, side * -0.34] }, 14);
      m.dome(0.126, 0.6, { ...plate(0.78), ...arm }, { at: [side * 0.01, -0.062, 0], size: [0.96, 0.86, 0.96], turn: [0, 0, side * -0.26] }, 14);
      m.rounded(0.02, 0.016, 0.1, 0.006, { ...light(1.1), ...arm }, { at: [side * 0.108, 0.03, 0], turn: [0, 0, side * -0.95] });
      // Gauntlets.
      const fore = forearmOf(side);
      m.lathe([[0.056, -0.222], [0.071, -0.212], [0.084, -0.12], [0.088, -0.05], [0.074, -0.03]], 9, { ...plate(0.95), smooth: false, ...fore, keep: true });
      m.rounded(0.03, 0.11, 0.056, 0.012, { ...plate(0.7), ...fore }, { at: [side * -0.004, -0.13, 0.08], turn: [0.1, 0, 0] });
      wristLight(m, side, 0.0755, 0.76);
      hand(m, side, ink());
      m.rounded(0.026, 0.05, 0.082, 0.01, { ...plate(0.88), ...fore }, { at: [side * -0.034, -0.262, 0.002] });
    });
    m.tube(0.04, 0.046, 0.03, 6, { ...ink({ gloss: 0.6 }), ...chest }, { at: onTrunk(0, 0.225, 0.042), turn: [Math.PI / 2, 0, 0] });
    m.tube(0.029, 0.029, 0.034, 6, { ...light(2), ...chest, keep: true }, { at: onTrunk(0, 0.225, 0.044), turn: [Math.PI / 2, 0, 0] });
  },

  // Poncho: long in front and behind, short at the sides, with woven bands.
  (m) => {
    trunk(m, ink());
    // Pulls the hem into points front and back, and clear of the arms.
    const drape = (p: Vector3): void => {
      const low = Math.max(0, Math.min(1, (0.36 - p.y) / 0.42));
      const across = Math.abs(p.x) / Math.max(0.001, Math.hypot(p.x, p.z));
      p.y += low * (across ** 1.5 * 0.2 - 0.03) + low * 0.012 * Math.sin(Math.atan2(p.x, p.z) * 9);
      p.z *= 0.86;
    };
    const cloth: [number, number][] = [[0.352, -0.08], [0.345, -0.06], [0.33, 0.06], [0.314, 0.18], [0.29, 0.28], [0.262, 0.342], [0.196, 0.396], [0.112, 0.424]];
    const sides = m.detail < 1 ? 10 : 30;
    m.mould(new LatheGeometry(cloth.map(([r, y]) => new Vector2(r, y)), sides), drape, { ...topCloth(), ...chest, keep: true });
    m.mould(new LatheGeometry([...cloth].reverse().map(([r, y]) => new Vector2(r - 0.012, y)), sides), drape, { ...topCloth(0.5), ...chest });
    const band = (y0: number, y1: number, style: PartStyle): void => {
      const radius = (y: number): number => {
        for (let i = 1; i < cloth.length; i++) if (y <= cloth[i][1]) return cloth[i - 1][0] + ((cloth[i][0] - cloth[i - 1][0]) * (y - cloth[i - 1][1])) / (cloth[i][1] - cloth[i - 1][1]);
        return 0.11;
      };
      m.mould(new LatheGeometry([y0, (y0 + y1) / 2, y1].map((y) => new Vector2(radius(y) + 0.0045, y)), sides), drape, { ...style, ...chest });
    };
    band(-0.045, -0.012, cream());
    band(0.02, 0.034, light(0.4));
    band(0.075, 0.13, topCloth(0.55));
    band(0.155, 0.168, cream());
    m.lathe([[0.118, 0.395], [0.13, 0.42], [0.122, 0.448], [0.1, 0.455]], 14, { ...topCloth(0.8), ...chest }, { size: [1, 1, 0.94] });
    m.sweep([[-0.03, 0.37, 0.158], [-0.014, 0.3, 0.232], [0.012, 0.22, 0.262]], [0.0085, 0.0085, 0.0085], 5, { ...leather(), ...chest });
    m.bead(0.024, { ...light(1.4), ...chest }, { at: [0.014, 0.206, 0.266] });
    bothSides((side) => {
      sleeve(m, side, { upper: ink(), fore: ink(), shoulder: 0.08, elbow: 0.064, wrist: 0.05, loose: 0.005 });
      for (let i = 0; i < 4; i++) {
        const y = -0.1 - i * 0.03;
        m.tube(0.0595 - i * 0.0015, 0.0595 - i * 0.0015, 0.016, 10, { ...leather(), ...forearmOf(side) }, { at: [0, y, 0], turn: [0.1 * (i % 2 ? 1 : -1), 0, 0.08] });
      }
      hand(m, side, leather(), skin());
    });
  },

  // Racer: a biker jacket with a slanted zip, lapels and a stripe down each arm.
  (m) => {
    const hide = (shade = 1): PartStyle => topCloth(shade, { gloss: 0.42 });
    trunk(m, { ...hide(), keep: true }, 0.01);
    collar(m, 0.122, 0.052, hide(0.8), 0.2);
    m.tube(0.207, 0.207, 0.04, 18, { ...hide(0.62), ...chest }, { at: [0, -0.055, 0], size: [1, 1, 0.8] });
    m.rounded(0.05, 0.05, 0.016, 0.006, { ...metal(), ...chest }, { at: onTrunk(0.03, -0.055, 0.03) });
    seam(m, [[0.085, 0.35], [0.075, 0.24], [0.045, 0.1], [0.028, -0.04]], 0.0095, metal(), 0.014);
    // Lapels folded open.
    bothSides((side) => {
      const flip = (points: [number, number][]) => points.map(([x, y]) => onTrunk(x, y, 0.022));
      const wide = side > 0 ? 1.16 : 0.8;
      m.sweep(flip([[side * 0.075, 0.362], [side * 0.105 * wide, 0.3], [side * 0.1 * wide, 0.235], [side * 0.055 * wide, 0.19]]), [0.02, 0.037, 0.03, 0.001], 6, { ...hide(0.82), ...chest }, {}, 0.3, [0, 0.24, -0.2]);
      m.ball(0.0085, { ...metal(), ...chest }, { at: onTrunk(side * 0.112 * wide, 0.268, 0.036) }, 6);
      sleeve(m, side, { upper: { ...hide(), keep: true }, fore: hide(0.97), shoulder: 0.1, elbow: 0.074, wrist: 0.058, loose: 0.008, ends: 0.98 });
      const arm = armOf(side);
      const fore = forearmOf(side);
      m.sweep([[side * 0.035, 0.09, 0], [side * 0.1, 0.022, 0], [side * 0.099, -0.08, 0], [side * 0.081, -0.19, 0], [side * 0.075, -0.255, 0]], [0.02, 0.022, 0.022, 0.02, 0.018], 6, { ...cream(), ...arm }, {}, 0.4, [side * -0.4, -0.1, 0]);
      m.sweep([[side * 0.1055, 0.022, 0.0], [side * 0.105, -0.08, 0.0], [side * 0.087, -0.19, 0.0]], [0.005, 0.005, 0.005], 4, { ...light(0.9), ...arm });
      m.rounded(0.05, 0.1, 0.026, 0.011, { ...hide(0.75), ...fore }, { at: [0, -0.02, 0.07], turn: [0.05, 0, 0] });
      m.sweep([[side * 0.04, -0.14, 0.05], [side * 0.046, -0.2, 0.036]], [0.006, 0.006], 4, { ...metal(), ...fore });
      hand(m, side, ink(), skin());
    });
    m.sweep([onTrunk(-0.165, 0.09, 0.013), onTrunk(-0.115, 0.055, 0.015)], [0.0075, 0.0075], 4, { ...metal(), ...chest });
    m.sweep([onTrunk(0.12, 0.27, 0.013), onTrunk(0.172, 0.29, 0.013)], [0.0075, 0.0075], 4, { ...metal(), ...chest });
  },
];

/** Where the straps show on tops that hide them in front. */
function harnessBack(m: ModelBuilder): void {
  bothSides((side) => {
    m.sweep([onTrunk(side * 0.13, 0.12, 0.02, true), onTrunk(side * 0.135, 0.27, 0.022, true), onTrunk(side * 0.126, 0.35, 0.022, true)], [0.016, 0.018, 0.018], 5, { ...strap(), ...chest }, {}, 0.4, [0, 0.2, 0]);
  });
}
