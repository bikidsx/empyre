import { addScaled, dot, sub, vec3, type Vec3 } from "../math/vec3";
import { BODY_HEIGHT, EYE_HEIGHT, MAX_HEALTH, MAX_SHIELD } from "./constants";

export interface Vitals {
  health: number;
  shield: number;
  /** Seconds since last hurt. */
  calm: number;
}

const SHIELD_DELAY = 5;
const SHIELD_PER_SECOND = 14;
const HEALTH_DELAY = 9;
const HEALTH_PER_SECOND = 6;

export const createVitals = (): Vitals => ({ health: MAX_HEALTH, shield: MAX_SHIELD, calm: 99 });

/** Takes shield first, then health. Returns true if this killed them. */
export function hurt(vitals: Vitals, amount: number): boolean {
  if (vitals.health <= 0 || amount <= 0) return false;
  vitals.calm = 0;
  const absorbed = Math.min(vitals.shield, amount);
  vitals.shield -= absorbed;
  vitals.health = Math.max(0, vitals.health - (amount - absorbed));
  // Leftovers smaller than half a point would show as 0 while still alive.
  if (vitals.health < 0.5) vitals.health = 0;
  return vitals.health === 0;
}

export function recover(vitals: Vitals, dt: number, shieldRecharges: boolean): void {
  if (vitals.health <= 0) return;
  vitals.calm += dt;
  if (shieldRecharges && vitals.calm > SHIELD_DELAY) {
    vitals.shield = Math.min(MAX_SHIELD, vitals.shield + SHIELD_PER_SECOND * dt);
  }
  if (vitals.calm > HEALTH_DELAY) vitals.health = Math.min(MAX_HEALTH, vitals.health + HEALTH_PER_SECOND * dt);
}

/** Where shots leave from. */
export const eyeOf = (out: Vec3, feet: Vec3, up: Vec3): Vec3 => addScaled(out, feet, up, EYE_HEIGHT);

export interface BodyHit {
  distance: number;
  head: boolean;
}

const TORSO_RADIUS = 0.42;
const TORSO_TOP = 1.32;
const HEAD_CENTRE = 1.52;
const HEAD_RADIUS = 0.33;

const rel = vec3();

/** Where a ray hits a standing person, or null. `up` is their own up direction. */
export function rayBody(origin: Vec3, direction: Vec3, feet: Vec3, up: Vec3, maxDistance: number): BodyHit | null {
  const torso = rayTorso(origin, direction, feet, up);
  addScaled(rel, feet, up, HEAD_CENTRE);
  sub(rel, origin, rel);
  const head = raySphere(rel, direction, HEAD_RADIUS);
  const distance = Math.min(torso, head);
  return distance <= maxDistance ? { distance, head: head <= torso } : null;
}

function raySphere(fromCentre: Vec3, direction: Vec3, radius: number): number {
  const b = dot(fromCentre, direction);
  const c = dot(fromCentre, fromCentre) - radius * radius;
  if (c > 0 && b > 0) return Infinity;
  const root = b * b - c;
  return root < 0 ? Infinity : Math.max(0, -b - Math.sqrt(root));
}

function rayTorso(origin: Vec3, direction: Vec3, feet: Vec3, up: Vec3): number {
  sub(rel, origin, feet);
  const oy = dot(rel, up);
  const dy = dot(direction, up);
  // Drop the vertical part to get a circle test on the ground plane.
  const a = 1 - dy * dy;
  const b = dot(rel, direction) - oy * dy;
  const c = dot(rel, rel) - oy * oy - TORSO_RADIUS * TORSO_RADIUS;
  let enter = 0;
  let leave = Infinity;
  if (a < 1e-9) {
    if (c > 0) return Infinity;
  } else {
    const root = b * b - a * c;
    if (root < 0) return Infinity;
    const s = Math.sqrt(root);
    enter = Math.max(0, (-b - s) / a);
    leave = (-b + s) / a;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < 0 || oy > TORSO_TOP) return Infinity;
  } else {
    const t0 = -oy / dy;
    const t1 = (TORSO_TOP - oy) / dy;
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
  }
  return enter <= leave && leave >= 0 ? enter : Infinity;
}

export const BLAST_RADIUS = 4.6;
/** You take less from your own rocket, so rocket jumps are possible. */
export const SELF_BLAST = 0.45;

export interface Blast {
  damage: number;
  /** Speed added to the person's body. */
  push: Vec3;
}

/** Effect of an explosion on someone, before checking for cover. Null if they're out of reach. */
export function blastAt(centre: Vec3, feet: Vec3, up: Vec3, power: number, radius = BLAST_RADIUS): Blast | null {
  const middle = addScaled(vec3(), feet, up, BODY_HEIGHT / 2);
  const away = sub(vec3(), middle, centre);
  // Measure to the nearest part of the body rather than its middle.
  const height = Math.max(-0.8, Math.min(0.8, -dot(away, up)));
  addScaled(away, away, up, height);
  const gap = Math.max(0, Math.sqrt(dot(away, away)) - 0.4);
  if (gap >= radius) return null;
  const strength = 1 - gap / radius;
  const l = Math.sqrt(dot(away, away)) || 1;
  const push = vec3((away.x / l) * 9 * strength, (away.y / l) * 9 * strength, (away.z / l) * 9 * strength);
  addScaled(push, push, up, 3 + 4 * strength);
  return { damage: power * (0.2 + 0.8 * strength), push };
}
