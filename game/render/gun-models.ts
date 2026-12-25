import { Glow, ModelBuilder, type PartStyle, type Placement } from "./model-builder";
import { rgb, type Rgb } from "./palette";

const STEEL = rgb("#30363d");
const PLATE = rgb("#57616a");
const GRIP = rgb("#2a221e");

/** The colour each gun is known by: its stripe, its tracer and its pickup light. */
export const GUN_COLORS: readonly Rgb[] = [
  rgb("#ffe1a8"), rgb("#ffd23f"), rgb("#ff7a3d"), rgb("#54d6a0"), rgb("#6ec3ff"), rgb("#ff4f7b"),
];

/**
 * Adds one of the six guns, pointing along +Z with the grip at the origin.
 * Used in people's hands and floating over pickup points.
 */
export function addGun(m: ModelBuilder, gun: number, extra: Partial<PartStyle> = {}, scale = 1): void {
  const s = scale;
  const place = (p: Placement): Placement => ({
    ...p,
    at: (p.at ?? [0, 0, 0]).map((v) => v * s) as [number, number, number],
    size: typeof p.size === "object" ? (p.size.map((v) => v * s) as [number, number, number]) : (p.size ?? 1) * s,
  });
  const steel = { color: STEEL, ...extra };
  const plate = { color: PLATE, ...extra };
  const grip = { color: GRIP, ...extra };
  const light = { color: GUN_COLORS[gun], glow: Glow.Always, bright: 1.6, ...extra };
  const barrel = (r: number, long: number, y: number, z: number, style: PartStyle = steel, sides = 7) =>
    m.tube(r, r, long, sides, style, place({ at: [0, y, z], turn: [Math.PI / 2, 0, 0] }));
  const box = (w: number, h: number, d: number, style: PartStyle, at: [number, number, number], turn?: [number, number, number]) =>
    m.box(w, h, d, style, place({ at, turn }));

  box(0.05, 0.14, 0.065, grip, [0, -0.04, -0.01], [0.22, 0, 0]);
  switch (gun) {
    case 0: // Sidearm: small and square.
      box(0.062, 0.085, 0.25, plate, [0, 0.055, 0.075]);
      box(0.066, 0.02, 0.2, light, [0, 0.058, 0.08]);
      barrel(0.02, 0.05, 0.062, 0.215);
      break;
    case 1: // Buzzer: a stubby sprayer with a drum.
      box(0.075, 0.1, 0.3, steel, [0, 0.06, 0.08]);
      m.tube(0.085, 0.085, 0.07, 10, plate, place({ at: [0, -0.02, 0.14], turn: [0, 0, Math.PI / 2] }));
      barrel(0.033, 0.16, 0.065, 0.3, plate);
      box(0.08, 0.016, 0.26, light, [0, 0.095, 0.08]);
      box(0.04, 0.05, 0.14, steel, [0, 0.05, -0.13]);
      break;
    case 2: // Scattergun: two fat barrels.
      for (const x of [-0.03, 0.03]) m.tube(0.031, 0.034, 0.5, 8, steel, place({ at: [x, 0.07, 0.3], turn: [Math.PI / 2, 0, 0] }));
      box(0.12, 0.085, 0.15, { color: rgb("#7a4a30"), ...extra }, [0, 0.035, 0.32]);
      box(0.09, 0.11, 0.2, plate, [0, 0.05, 0.03]);
      box(0.125, 0.022, 0.03, light, [0, 0.105, 0.5]);
      box(0.055, 0.1, 0.26, { color: rgb("#7a4a30"), ...extra }, [0, 0.0, -0.17], [-0.16, 0, 0]);
      break;
    case 3: // Ranger: the all-rounder.
      box(0.07, 0.1, 0.42, plate, [0, 0.06, 0.1]);
      barrel(0.02, 0.26, 0.07, 0.42);
      box(0.045, 0.17, 0.075, steel, [0, -0.06, 0.13], [-0.2, 0, 0]);
      box(0.05, 0.085, 0.22, steel, [0, 0.035, -0.19]);
      box(0.076, 0.018, 0.34, light, [0, 0.075, 0.12]);
      box(0.026, 0.045, 0.1, steel, [0, 0.13, 0.06]);
      break;
    case 4: // Longshot: long barrel, big scope.
      box(0.062, 0.095, 0.42, steel, [0, 0.055, 0.06]);
      barrel(0.019, 0.64, 0.066, 0.56);
      barrel(0.034, 0.08, 0.066, 0.87, plate);
      barrel(0.036, 0.25, 0.148, 0.06, plate, 9);
      barrel(0.03, 0.012, 0.148, 0.19, light, 9);
      box(0.052, 0.1, 0.27, plate, [0, 0.03, -0.23]);
      box(0.068, 0.014, 0.3, light, [0, 0.03, 0.1]);
      break;
    default: // Comet: a shoulder-fired tube with a rocket showing at the front.
      barrel(0.088, 0.78, 0.13, 0.12, steel, 10);
      barrel(0.102, 0.07, 0.13, 0.5, plate, 10);
      barrel(0.102, 0.09, 0.13, -0.26, plate, 10);
      barrel(0.093, 0.03, 0.13, 0.26, light, 10);
      m.cone(0.066, 0.17, 8, { ...light, bright: 2.4 }, place({ at: [0, 0.13, 0.58], turn: [Math.PI / 2, 0, 0] }));
      box(0.03, 0.08, 0.12, steel, [0.09, 0.2, 0.18]);
      break;
  }
}

/** Where the barrel ends, from the grip, in metres. */
export const MUZZLES: readonly [number, number, number][] = [
  [0, 0.062, 0.25], [0, 0.065, 0.39], [0, 0.07, 0.56], [0, 0.07, 0.56], [0, 0.066, 0.92], [0, 0.13, 0.66],
];
