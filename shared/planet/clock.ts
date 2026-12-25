import { dot, set, vec3, type Vec3 } from "../math/vec3";
import type { Environment } from "./environment";

/**
 * Time on a planet. Everything is worked out from the wall clock, so it costs
 * no network traffic, and a planet that has been asleep for a week wakes up at
 * the right hour.
 *
 * The planet stays still and the sun travels around it. Half the ground is
 * always dark, and the dark half keeps moving.
 */

const TAU = Math.PI * 2;

/** The town square on every planet. Noon here is noon on the planet's clock. */
export const TOWN: Readonly<Vec3> = Object.freeze(set(vec3(), 0, 0.2, Math.sqrt(1 - 0.04)));

/** The second of the twin suns trails the first by this much. */
const TWIN_ANGLE = 1.9;

export const BLOOD_MOON_EVERY = 7;
export const GRAVITY_PULSE_MS = 10_000;

export interface Clock {
  /** 0 = midnight in town, 0.5 = noon. */
  phase: number;
  /** Whole days since the clock began. */
  day: number;
  sun: Vec3;
  /** Same as `sun` unless the planet has twin suns. */
  secondSun: Vec3;
  /** During a Blood Moon daylight protects nobody. */
  bloodMoon: boolean;
  /** 1 normally, 0 while a black hole cancels gravity. */
  gravityScale: number;
}

export const createClock = (): Clock => ({
  phase: 0, day: 0, sun: vec3(), secondSun: vec3(), bloodMoon: false, gravityScale: 1,
});

export function readClock(out: Clock, env: Environment, timeMs: number): Clock {
  const days = timeMs / env.dayLength + env.dayOffset;
  out.day = Math.floor(days);
  out.phase = days - out.day;

  const angle = sunAngle(env, out.phase);
  sunAt(out.sun, env, angle);
  if (env.twinSuns) sunAt(out.secondSun, env, angle - TWIN_ANGLE);
  else set(out.secondSun, out.sun.x, out.sun.y, out.sun.z);

  // Nights run from a quarter to midnight's far side, so count them from dusk.
  const nights = days + 0.25;
  const night = Math.floor(nights);
  out.bloodMoon = night % BLOOD_MOON_EVERY === 0 && nights - night < 0.5;

  const sinceNoon = (out.phase - 0.5) * env.dayLength;
  out.gravityScale = env.blackHole && sinceNoon >= 0 && sinceNoon < GRAVITY_PULSE_MS ? 0 : 1;
  return out;
}

function sunAngle(env: Environment, phase: number): number {
  // Fixed suns sit a little off-centre, so shadows still have a direction.
  if (env.fixedSun === "day") return -0.7;
  if (env.fixedSun === "night") return Math.PI + 0.5;
  return (phase - 0.5) * TAU;
}

function sunAt(out: Vec3, env: Environment, angle: number): Vec3 {
  return set(out, env.tiltCos * Math.sin(angle), env.tiltSin, env.tiltCos * Math.cos(angle));
}

/** Height of the brightest sun seen from a spot: 1 overhead, 0 on the horizon, below 0 is night. */
export function sunHeight(clock: Clock, up: Vec3): number {
  return Math.max(dot(up, clock.sun), dot(up, clock.secondSun));
}

export const isLit = (clock: Clock, up: Vec3): boolean => sunHeight(clock, up) > 0;

/** Hour of the day at a spot, 0 to 24. Places around the planet have different hours. */
export function localHour(env: Environment, clock: Clock, up: Vec3): number {
  const place = Math.atan2(up.x, up.z);
  const turns = 0.5 + (sunAngle(env, clock.phase) - place) / TAU;
  return (turns - Math.floor(turns)) * 24;
}

/**
 * Milliseconds until a spot goes from light to dark or back, and which way.
 * Null if it never changes, such as on an endless night or at the poles.
 */
export function nextLightChange(
  env: Environment,
  timeMs: number,
  up: Vec3,
): { inMs: number; to: "light" | "dark" } | null {
  if (env.fixedSun) return null;
  // Sun height here is tiltSin * up.y + tiltCos * across * cos(angle - place).
  const across = Math.sqrt(up.x * up.x + up.z * up.z) * env.tiltCos;
  const ratio = across > 1e-6 ? (-env.tiltSin * up.y) / across : 2;
  if (ratio <= -1 || ratio >= 1) return null;

  const place = Math.atan2(up.x, up.z);
  const halfDay = Math.acos(ratio);
  const now = (timeMs / env.dayLength + env.dayOffset - 0.5) * TAU;
  const suns = env.twinSuns ? [0, TWIN_ANGLE] : [0];

  const heightAt = (angle: number) => Math.max(...suns.map((lag) => Math.cos(angle - lag - place) - ratio));
  const litNow = heightAt(now) > 0;
  let best = Infinity;
  for (const lag of suns) {
    for (const edge of [-halfDay, halfDay]) {
      const ahead = wrap(place + lag + edge - now);
      if (ahead < best && heightAt(now + ahead + 1e-4) > 0 !== litNow) best = ahead;
    }
  }
  if (best === Infinity) return null;
  return { inMs: (best / TAU) * env.dayLength, to: litNow ? "dark" : "light" };
}

const wrap = (angle: number): number => angle - Math.floor(angle / TAU) * TAU;

export function temperature(env: Environment, clock: Clock, up: Vec3): number {
  return env.baseTemperature + env.temperatureSwing * sunHeight(clock, up);
}

/** Ice follows the dark side around the planet. */
export function isFrozen(env: Environment, clock: Clock, up: Vec3): boolean {
  return env.liquid === "water" && temperature(env, clock, up) < 0;
}

/** Weather comes and goes in slow waves. 0.3 to 1. */
export function weatherStrength(timeMs: number): number {
  const minutes = timeMs / 60_000;
  return 0.65 + 0.2 * Math.sin(minutes * 1.7) + 0.15 * Math.sin(minutes * 4.1 + 1);
}
