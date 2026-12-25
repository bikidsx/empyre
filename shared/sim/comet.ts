import { addScaled, clamp, copy, dot, length, normalize, projectOnPlane, scale, sub, vec3, type Vec3 } from "../math/vec3";
import type { Clock } from "../planet/clock";
import type { Environment } from "../planet/environment";
import type { World } from "../planet/world";

/**
 * The signature rocket. Fired roughly level, it settles into orbit just above
 * the ground and flies all the way round the planet, so a miss comes back.
 * Fired up or down, it flies like anything else you throw.
 */
export interface Comet {
  id: number;
  owner: number;
  position: Vec3;
  velocity: Vec3;
  /** Seconds since launch. */
  age: number;
  orbiting: boolean;
}

/** How high an orbiting comet flies above the ground. Chest height, so it hits people. */
const ORBIT_HEIGHT = 1.15;
const LAPS = 1.3;
const MAX_AGE = 26;
const CLIMB_SPEED = 13;
const DIVE_SPEED = 8;

/** The speed at which falling and the planet's curve cancel out. */
export const orbitSpeed = (env: Environment): number => Math.sqrt(Math.max(env.gravity, 1) * env.radius);

const dropsShort = (env: Environment): boolean => Number.isFinite(env.safeLandingSpeed);

/**
 * How far below level you can aim and still get an orbit. Aiming at the horizon
 * already means aiming down, and further down the smaller the planet is.
 */
const steepestOrbit = (env: Environment): number => -(Math.sin(Math.acos(env.radius / (env.radius + 1.5))) + 0.09);

export function launchComet(id: number, owner: number, from: Vec3, aim: Vec3, env: Environment): Comet {
  const climb = dot(aim, normalize(vec3(), from));
  const speed = orbitSpeed(env) * (dropsShort(env) ? 0.6 : 1);
  return {
    id, owner, age: 0,
    position: { ...from },
    velocity: scale(vec3(), aim, speed),
    orbiting: !dropsShort(env) && climb > steepestOrbit(env) && climb < 0.3,
  };
}

export const cometLifetime = (env: Environment): number =>
  Math.min(MAX_AGE, (LAPS * 2 * Math.PI * env.radius) / orbitSpeed(env));

const up = vec3();
const ahead = vec3();
const next = vec3();
const heading = vec3();
const travel = vec3();

/** Moves a comet one step. Returns true when it should explode. */
export function stepComet(comet: Comet, world: World, clock: Clock, dt: number): boolean {
  const { env } = world;
  comet.age += dt;
  if (comet.age > cometLifetime(env)) return true;

  normalize(up, comet.position);
  if (comet.orbiting) {
    const speed = orbitSpeed(env);
    normalize(heading, projectOnPlane(heading, comet.velocity, up));
    const radius = length(comet.position);
    // Look ahead to climb hills. Cliffs come too fast and still stop it.
    let floor = Math.max(world.terrain.radiusAt(up), world.seaRadius);
    for (const metres of [2.5, 5]) {
      normalize(ahead, addScaled(ahead, comet.position, heading, metres));
      floor = Math.max(floor, world.terrain.radiusAt(ahead));
    }
    const rise = clamp((floor + ORBIT_HEIGHT - radius) / dt, -DIVE_SPEED, CLIMB_SPEED);
    addScaled(next, comet.position, heading, speed * dt);
    normalize(next, next);
    scale(next, next, radius + rise * dt);
    sub(comet.velocity, next, comet.position);
    scale(comet.velocity, comet.velocity, 1 / dt);
  } else {
    addScaled(comet.velocity, comet.velocity, up, -env.gravity * clock.gravityScale * dt);
    addScaled(next, comet.position, comet.velocity, dt);
  }

  sub(travel, next, comet.position);
  const distance = length(travel);
  scale(travel, travel, 1 / (distance || 1));
  const free = world.raycast(comet.position, travel, distance);
  addScaled(comet.position, comet.position, travel, free);
  if (free < distance - 1e-6) return true;
  copy(comet.position, next);
  return length(next) > env.radius * 2.5 || (world.seaRadius > 0 && length(next) < world.seaRadius && !world.seaIsSolid(clock, up));
}
