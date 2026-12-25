import { cross, dot, normalize, projectOnPlane, set, vec3, type Vec3 } from "./vec3";

/**
 * Helpers for living on a ball. "Up" is always the direction away from the
 * planet's centre, so there is no global north to rely on.
 */

/** Two directions at right angles, lying flat on the ground. */
export interface Tangents {
  east: Vec3;
  north: Vec3;
}

export const tangents = (): Tangents => ({ east: vec3(), north: vec3() });

const POLE = vec3(0, 1, 0);
const FALLBACK = vec3(0, 0, 1);

/**
 * A repeatable ground frame for any point on the planet. Browser and server
 * both use it to turn a single angle into a facing direction. It jumps near the
 * poles, so callers decode to a vector before blending two facings.
 */
export function tangentFrame(out: Tangents, up: Vec3): Tangents {
  const pole = up.y > 0.999 || up.y < -0.999 ? FALLBACK : POLE;
  normalize(out.east, cross(out.east, pole, up));
  cross(out.north, up, out.east);
  return out;
}

/** Points on the unit sphere, spread evenly. */
export function fibonacciPoint(out: Vec3, index: number, count: number): Vec3 {
  const y = 1 - ((index + 0.5) * 2) / count;
  const r = Math.sqrt(1 - y * y);
  const a = index * 2.399963229728653;
  return set(out, Math.cos(a) * r, y, Math.sin(a) * r);
}

/**
 * Keeps `forward` flat on the ground after `up` has changed. Falls back to any
 * ground direction if forward has become vertical.
 */
export function flattenForward(out: Vec3, forward: Vec3, up: Vec3): Vec3 {
  projectOnPlane(out, forward, up);
  if (dot(out, out) < 1e-8) {
    tangentFrame(scratch, up);
    return set(out, scratch.north.x, scratch.north.y, scratch.north.z);
  }
  return normalize(out, out);
}

const scratch = tangents();

/**
 * How far around the planet (in radians) two points can see each other, given
 * how high each one is above the lowest ground.
 */
export function horizonAngle(baseRadius: number, heightA: number, heightB: number): number {
  const a = baseRadius / (baseRadius + Math.max(0, heightA));
  const b = baseRadius / (baseRadius + Math.max(0, heightB));
  return Math.acos(a) + Math.acos(b);
}
