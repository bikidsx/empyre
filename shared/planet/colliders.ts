import { dot, set, sub, vec3, type Vec3 } from "../math/vec3";

/** A place on the ground with its own axes. `forward` is `right` × `up`. */
export interface Frame {
  position: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** Part of a prop's solid shape, in the prop's own axes and before scaling. */
export type Solid =
  | { shape: "cylinder"; radius: number; bottom: number; top: number; bounce?: boolean }
  | { shape: "box"; x: number; z: number; halfX: number; halfZ: number; bottom: number; top: number };

/** A solid placed in the world. Everything is an upright cylinder or box with a flat top you can stand on. */
export interface Collider extends Frame {
  round: boolean;
  /** Radius when round, otherwise half the width. */
  halfX: number;
  halfZ: number;
  bottom: number;
  top: number;
  bounce: boolean;
  /** Radius of a ball around `position` that contains the whole shape. */
  reach: number;
}

export function placeSolid(frame: Frame, solid: Solid, scale: number): Collider {
  const position = { ...frame.position };
  if (solid.shape === "box") {
    position.x += (frame.right.x * solid.x + frame.forward.x * solid.z) * scale;
    position.y += (frame.right.y * solid.x + frame.forward.y * solid.z) * scale;
    position.z += (frame.right.z * solid.x + frame.forward.z * solid.z) * scale;
  }
  const halfX = (solid.shape === "box" ? solid.halfX : solid.radius) * scale;
  const halfZ = (solid.shape === "box" ? solid.halfZ : solid.radius) * scale;
  const bottom = solid.bottom * scale;
  const top = solid.top * scale;
  const tall = Math.max(Math.abs(bottom), Math.abs(top));
  const wide = solid.shape === "box" ? Math.sqrt(halfX * halfX + halfZ * halfZ) : halfX;
  return {
    position, right: frame.right, up: frame.up, forward: frame.forward,
    round: solid.shape === "cylinder",
    halfX, halfZ, bottom, top,
    bounce: solid.shape === "cylinder" && solid.bounce === true,
    reach: Math.sqrt(tall * tall + wide * wide),
  };
}

const rel = vec3();

/** Radius of the collider's top along direction `d`, or 0 if `d` misses it. `d` must be unit length. */
export function topRadius(c: Collider, d: Vec3, margin: number): number {
  const lift = dot(d, c.up);
  if (lift < 0.5) return 0;
  const r = (dot(c.position, c.up) + c.top) / lift;
  set(rel, d.x * r - c.position.x, d.y * r - c.position.y, d.z * r - c.position.z);
  const x = dot(rel, c.right);
  const z = dot(rel, c.forward);
  if (c.round) {
    const reach = c.halfX + margin;
    return x * x + z * z <= reach * reach ? r : 0;
  }
  return Math.abs(x) <= c.halfX + margin && Math.abs(z) <= c.halfZ + margin ? r : 0;
}

/**
 * Pushes an upright body out of a collider. Moves `feet` and returns true if
 * they overlapped. Does nothing if the body can step onto the top.
 */
export function pushOut(c: Collider, feet: Vec3, radius: number, height: number, step: number, normalOut: Vec3): boolean {
  sub(rel, feet, c.position);
  const y = dot(rel, c.up);
  if (y >= c.top - step || y + height <= c.bottom) return false;
  const x = dot(rel, c.right);
  const z = dot(rel, c.forward);
  let nx: number;
  let nz: number;
  let push: number;

  if (c.round) {
    const gap = Math.sqrt(x * x + z * z);
    push = radius + c.halfX - gap;
    if (push <= 0) return false;
    nx = gap > 1e-6 ? x / gap : 1;
    nz = gap > 1e-6 ? z / gap : 0;
  } else {
    const cx = x < -c.halfX ? -c.halfX : x > c.halfX ? c.halfX : x;
    const cz = z < -c.halfZ ? -c.halfZ : z > c.halfZ ? c.halfZ : z;
    const dx = x - cx;
    const dz = z - cz;
    const gap = Math.sqrt(dx * dx + dz * dz);
    if (gap > 1e-6) {
      push = radius - gap;
      if (push <= 0) return false;
      nx = dx / gap;
      nz = dz / gap;
    } else {
      // Inside the box: leave by the nearest side.
      const outX = c.halfX - Math.abs(x);
      const outZ = c.halfZ - Math.abs(z);
      if (outX < outZ) {
        nx = x < 0 ? -1 : 1;
        nz = 0;
        push = outX + radius;
      } else {
        nx = 0;
        nz = z < 0 ? -1 : 1;
        push = outZ + radius;
      }
    }
  }
  set(
    normalOut,
    c.right.x * nx + c.forward.x * nz,
    c.right.y * nx + c.forward.y * nz,
    c.right.z * nx + c.forward.z * nz,
  );
  feet.x += normalOut.x * push;
  feet.y += normalOut.y * push;
  feet.z += normalOut.z * push;
  return true;
}

/** Distance along a ray to the collider, or Infinity. `direction` must be unit length. */
export function rayCollider(c: Collider, origin: Vec3, direction: Vec3, maxDistance: number): number {
  sub(rel, origin, c.position);
  // Quick refusal: does the ray pass anywhere near?
  const along = -dot(rel, direction);
  const closestSq = dot(rel, rel) - along * along;
  if (closestSq > c.reach * c.reach || along < -c.reach || along - c.reach > maxDistance) return Infinity;

  const ox = dot(rel, c.right);
  const oy = dot(rel, c.up);
  const oz = dot(rel, c.forward);
  const dx = dot(direction, c.right);
  const dy = dot(direction, c.up);
  const dz = dot(direction, c.forward);

  let enter = 0;
  let leave = maxDistance;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    const a = (lo - o) / d;
    const b = (hi - o) / d;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    return enter <= leave;
  };

  if (!slab(oy, dy, c.bottom, c.top)) return Infinity;
  if (!c.round) {
    return slab(ox, dx, -c.halfX, c.halfX) && slab(oz, dz, -c.halfZ, c.halfZ) ? enter : Infinity;
  }
  const a = dx * dx + dz * dz;
  const b = ox * dx + oz * dz;
  const k = ox * ox + oz * oz - c.halfX * c.halfX;
  if (a < 1e-12) return k <= 0 ? enter : Infinity;
  const root = b * b - a * k;
  if (root < 0) return Infinity;
  const s = Math.sqrt(root);
  enter = Math.max(enter, (-b - s) / a);
  leave = Math.min(leave, (-b + s) / a);
  return enter <= leave ? enter : Infinity;
}
