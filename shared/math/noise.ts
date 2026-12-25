import { hash32 } from "./rng";

/**
 * Terrain noise built only from + - * / and integer hashing. Browsers may round
 * Math.sin differently, and a one-millimetre difference between browser and
 * server would make players jitter, so trig functions are not used here.
 */

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Gradient noise, roughly -1 to 1, smooth in every direction. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);

  const x00 = blend(corner(xi, yi, zi, xf, yf, zf, seed), corner(xi + 1, yi, zi, xf - 1, yf, zf, seed), u);
  const x10 = blend(corner(xi, yi + 1, zi, xf, yf - 1, zf, seed), corner(xi + 1, yi + 1, zi, xf - 1, yf - 1, zf, seed), u);
  const x01 = blend(corner(xi, yi, zi + 1, xf, yf, zf - 1, seed), corner(xi + 1, yi, zi + 1, xf - 1, yf, zf - 1, seed), u);
  const x11 = blend(corner(xi, yi + 1, zi + 1, xf, yf - 1, zf - 1, seed), corner(xi + 1, yi + 1, zi + 1, xf - 1, yf - 1, zf - 1, seed), u);

  return blend(blend(x00, x10, v), blend(x01, x11, v), w);
}

const blend = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Dot product with one of 12 edge directions, chosen by the corner's hash. */
function corner(xi: number, yi: number, zi: number, x: number, y: number, z: number, seed: number): number {
  switch (hash32(xi, yi, zi, seed) % 12) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x + z;
    case 5: return -x + z;
    case 6: return x - z;
    case 7: return -x - z;
    case 8: return y + z;
    case 9: return -y + z;
    case 10: return y - z;
    default: return -y - z;
  }
}

/** Several sizes of noise stacked together. Roughly -1 to 1. */
export function fbm(x: number, y: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amplitude = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise3(x, y, z, seed + i * 101) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    x *= 2.03;
    y *= 2.03;
    z *= 2.03;
  }
  return sum / total;
}

/** Sharp crests where the noise crosses zero. 0 to 1, with 1 on the crest. */
export function ridge(x: number, y: number, z: number, octaves: number, seed: number): number {
  const n = fbm(x, y, z, octaves, seed) * 1.6;
  const r = 1 - (n < 0 ? -n : n);
  return r < 0 ? 0 : r;
}
