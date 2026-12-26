import { flattenForward, tangentFrame, tangents } from "../math/sphere";
import {
  addScaled, clamp, copy, cross, distance, dot, length, normalize, scale, set, vec3, type Vec3,
} from "../math/vec3";
import type { Clock } from "../planet/clock";
import { pushOut } from "../planet/colliders";
import type { Support, World } from "../planet/world";
import { BODY_HEIGHT, BODY_RADIUS, Button, SPRINT_SPEED, WALK_SPEED } from "./constants";

/**
 * How a person moves on a round world. The browser runs this the instant a key
 * is pressed and the server runs it again to decide what really happened, so it
 * must give the same answer on both sides.
 */

export interface MoveInput {
  /** Where the person is looking, unit length. */
  aim: Vec3;
  /** Direction of travel compared with the look direction, in radians. Positive is to the right. */
  moveAngle: number;
  /** 0 to 1. How far the stick is pushed. */
  moveAmount: number;
  buttons: number;
}

export interface Body {
  /** The feet, measured from the planet's centre. */
  position: Vec3;
  velocity: Vec3;
  /** Facing direction along the ground. */
  forward: Vec3;
  grounded: boolean;
  jumpHeld: boolean;
  airTime: number;
  /** Seconds of jetpack left. */
  fuel: number;
  /** Teleporting to another person. Off while `hopDuration` is 0. */
  hopTime: number;
  hopDuration: number;
  hopFrom: Vec3;
  hopTo: Vec3;
}

/** What happened during a step, for sound, effects and damage. */
export interface StepResult {
  jumped: boolean;
  jetting: boolean;
  gliding: boolean;
  bounced: boolean;
  /** Speed of a landing this step, or 0. */
  landed: number;
  onIce: boolean;
  /** Metres of liquid the feet are in. */
  depth: number;
  finishedHop: boolean;
}

export const FUEL_SECONDS = 1.1;
export const JUMP_SPEED = 5.2;
/** Highest anyone can fly above average ground. */
export const MAX_ALTITUDE = 45;
/** Slopes steeper than about 50 degrees can't be walked up. */
const WALKABLE = 0.64;

const GROUND_ACCELERATION = 70;
const ICE_ACCELERATION = 13;
const AIR_ACCELERATION = 18;
/** How quickly you coast to a stop in the air with no key pressed. */
const AIR_DRAG = 3;
const JET_DELAY = 0.16;
const JET_LIFT = 11;
const JET_TOP_SPEED = 7;
const FUEL_REFILL = 0.95;
const GLIDE_FALL_SPEED = 1.6;
/** Keeps feet on the ground when walking downhill. */
const SNAP_DISTANCE = 0.38;
const SWIM_DEPTH = 1.15;
const FLOAT_LIFT_SPEED = 1.1;
/** How high mushrooms, slime and Haven lava throw you, in metres. */
const BOUNCE_HEIGHT = 5;

export function createBody(position: Vec3, forward: Vec3): Body {
  const up = normalize(vec3(), position);
  return {
    position: { ...position },
    velocity: vec3(),
    forward: flattenForward(vec3(), forward, up),
    grounded: true, jumpHeld: false, airTime: 0, fuel: FUEL_SECONDS,
    hopTime: 0, hopDuration: 0, hopFrom: vec3(), hopTo: vec3(),
  };
}

export function copyBody(out: Body, from: Body): Body {
  copy(out.position, from.position);
  copy(out.velocity, from.velocity);
  copy(out.forward, from.forward);
  copy(out.hopFrom, from.hopFrom);
  copy(out.hopTo, from.hopTo);
  out.grounded = from.grounded;
  out.jumpHeld = from.jumpHeld;
  out.airTime = from.airTime;
  out.fuel = from.fuel;
  out.hopTime = from.hopTime;
  out.hopDuration = from.hopDuration;
  return out;
}

export const createStepResult = (): StepResult => ({
  jumped: false, jetting: false, gliding: false, bounced: false,
  landed: 0, onIce: false, depth: 0, finishedHop: false,
});

const up = vec3();
const right = vec3();
const flat = vec3();
const wish = vec3();
const next = vec3();
const nextUp = vec3();
const slope = vec3();
const push = vec3();
const frame = tangents();
const support: Support = { radius: 0, collider: null };

export function stepBody(
  body: Body,
  input: MoveInput,
  world: World,
  clock: Clock,
  dt: number,
  result: StepResult,
): StepResult {
  result.jumped = result.jetting = result.gliding = result.bounced = result.onIce = result.finishedHop = false;
  result.landed = result.depth = 0;

  normalize(up, body.position);
  flattenForward(body.forward, input.aim, up);
  if (body.hopDuration > 0) {
    stepHop(body, world, dt, result);
    body.jumpHeld = (input.buttons & Button.Jump) !== 0;
    return result;
  }

  const { env } = world;
  const gravity = env.gravity * clock.gravityScale;
  const oldRadius = length(body.position);
  const wasGrounded = body.grounded;
  const seaHere = world.seaRadius;
  const iceHere = seaHere > 0 && oldRadius <= seaHere + 0.05 && world.seaIsSolid(clock, up);
  const wet = seaHere > 0 && !iceHere && oldRadius < seaHere - 0.05;

  // --- Sideways speed ---
  let rise = dot(body.velocity, up);
  addScaled(flat, body.velocity, up, -rise);
  cross(right, body.forward, up);
  const forwards = Math.cos(input.moveAngle);
  const sideways = Math.sin(input.moveAngle);
  const sprinting = (input.buttons & Button.Sprint) !== 0 && forwards > -0.2 && !(input.buttons & Button.Focus);
  let speed = clamp(input.moveAmount, 0, 1) * (sprinting ? SPRINT_SPEED : WALK_SPEED);
  if (input.buttons & Button.Focus) speed *= 0.6;
  if (wet) speed *= 0.6;
  set(
    wish,
    (body.forward.x * forwards + right.x * sideways) * speed,
    (body.forward.y * forwards + right.y * sideways) * speed,
    (body.forward.z * forwards + right.z * sideways) * speed,
  );
  const grip = wasGrounded
    ? (iceHere ? ICE_ACCELERATION : GROUND_ACCELERATION)
    : speed > 0 ? AIR_ACCELERATION : AIR_DRAG;
  approach(flat, wish, grip * dt);

  // --- Up and down ---
  const jumpHeld = (input.buttons & Button.Jump) !== 0;
  const jumpPressed = jumpHeld && !body.jumpHeld;
  body.jumpHeld = jumpHeld;
  let leaving = false;
  const swimming = wet && seaHere - oldRadius > SWIM_DEPTH - 0.35;
  if (jumpPressed && (wasGrounded || swimming)) {
    rise = JUMP_SPEED;
    leaving = true;
    result.jumped = true;
    body.airTime = 0;
  } else if (jumpHeld && !wasGrounded && body.airTime > JET_DELAY && body.fuel > 0) {
    if (rise < JET_TOP_SPEED) rise = Math.min(JET_TOP_SPEED, rise + (gravity + JET_LIFT) * dt);
    body.fuel = Math.max(0, body.fuel - dt);
    result.jetting = true;
  } else if (jumpHeld && !wasGrounded && env.canGlide && rise < -GLIDE_FALL_SPEED) {
    rise = Math.min(-GLIDE_FALL_SPEED, rise + 30 * dt);
    result.gliding = true;
  }

  if (!wasGrounded && env.windForce > 0) {
    tangentFrame(frame, up);
    addScaled(flat, flat, frame.east, env.windForce * dt * (result.gliding ? 2.2 : 1));
  }

  if (gravity === 0) {
    // A black hole overhead cancels gravity, so everyone drifts gently upwards.
    leaving = true;
    rise += (FLOAT_LIFT_SPEED - rise) * Math.min(1, dt * 2.5);
  } else if (!wasGrounded || leaving) {
    rise -= gravity * dt;
  } else {
    rise = 0;
  }

  if (wet && seaHere - oldRadius > SWIM_DEPTH && !leaving) {
    // Float with your head above the surface.
    rise = Math.min(rise + (gravity + 14) * dt, 2.4);
    rise *= 1 - Math.min(1, 3 * dt);
  }
  if (oldRadius > env.radius + MAX_ALTITUDE && rise > 0) rise = 0;

  // --- Move, then sort out what we ran into ---
  step(next, body.position, flat, rise, dt);
  normalize(nextUp, next);
  for (let pass = 0; pass < 2; pass++) {
    let touched = false;
    for (const c of world.collidersNear(nextUp)) {
      if (!pushOut(c, next, BODY_RADIUS, BODY_HEIGHT, wasGrounded ? 0.5 : 0.2, push)) continue;
      touched = true;
      const into = dot(flat, push);
      if (into < 0) addScaled(flat, flat, push, -into);
    }
    if (!touched) break;
    normalize(nextUp, next);
  }

  let radius = length(next);
  world.support(support, nextUp, Math.max(oldRadius, radius));
  let floor = support.radius;

  // Too steep to climb: slide along or down the slope instead of up it.
  let steep = false;
  if (!support.collider && radius <= floor + 0.02) {
    world.terrain.normalAt(slope, nextUp);
    if (dot(slope, nextUp) < WALKABLE) {
      steep = true;
      addScaled(slope, slope, nextUp, -dot(slope, nextUp));
      normalize(slope, slope);
      const into = dot(flat, slope);
      if (into < 0) addScaled(flat, flat, slope, -into);
      addScaled(flat, flat, slope, gravity * 1.1 * dt);
      step(next, body.position, flat, Math.min(rise, 0), dt);
      normalize(nextUp, next);
      radius = length(next);
      world.support(support, nextUp, Math.max(oldRadius, radius));
      floor = support.radius;
    }
  }

  // --- Sea, ice, lava, slime ---
  let onIce = false;
  const sea = world.seaRadius;
  if (sea > floor) {
    if (world.seaIsSolid(clock, nextUp)) {
      floor = sea;
      onIce = true;
      support.collider = null;
      steep = false;
    } else {
      result.depth = Math.max(0, sea - radius);
      const throwsYou = env.liquid === "slime" ||
        (world.spec.recipe.law === "haven" && (env.liquid === "lava" || env.liquid === "acid"));
      if (throwsYou && radius < sea - 0.1 && rise <= 0.5) {
        rise = throwSpeed(gravity, env.liquid === "slime" && env.gravity <= 6 ? BOUNCE_HEIGHT * 1.6 : BOUNCE_HEIGHT);
        radius = Math.max(radius, sea - 0.1);
        leaving = true;
        result.bounced = true;
      }
    }
  }

  // --- Land, stay down, or keep flying ---
  const snap = wasGrounded && !leaving && !steep ? SNAP_DISTANCE : 0;
  if (radius <= floor + snap && (rise <= 0.01 || radius < floor)) {
    if (!wasGrounded && rise < -0.5) result.landed = -rise;
    radius = floor;
    if (support.collider?.bounce && !onIce) {
      rise = throwSpeed(gravity, BOUNCE_HEIGHT);
      body.grounded = false;
      result.bounced = true;
      result.landed = 0;
    } else {
      if (rise < 0) rise = 0;
      body.grounded = !steep && !leaving;
    }
  } else {
    body.grounded = false;
  }
  result.onIce = onIce && body.grounded;

  if (body.grounded) {
    body.airTime = 0;
    body.fuel = Math.min(FUEL_SECONDS, body.fuel + FUEL_REFILL * dt);
  } else {
    body.airTime += dt;
  }

  // Carry speed over the curve: level stays level as "up" turns under us.
  scale(body.position, nextUp, radius);
  const before = length(flat);
  addScaled(flat, flat, nextUp, -dot(flat, nextUp));
  const after = length(flat);
  if (after > 1e-6) scale(flat, flat, before / after);
  addScaled(body.velocity, flat, nextUp, rise);
  flattenForward(body.forward, input.aim, nextUp);
  return result;
}

const throwSpeed = (gravity: number, height: number): number => Math.sqrt(2 * Math.max(gravity, 1) * height);

function step(out: Vec3, from: Vec3, along: Vec3, rise: number, dt: number): void {
  out.x = from.x + (along.x + up.x * rise) * dt;
  out.y = from.y + (along.y + up.y * rise) * dt;
  out.z = from.z + (along.z + up.z * rise) * dt;
}

/** Moves `value` towards `target` by at most `most`. */
function approach(value: Vec3, target: Vec3, most: number): void {
  const gap = distance(value, target);
  if (gap <= most || gap < 1e-9) copy(value, target);
  else addScaled(value, value, { x: target.x - value.x, y: target.y - value.y, z: target.z - value.z }, most / gap);
}

/** Seconds spent coming apart before you travel, and coming together after. You stand still for both. */
export const DISSOLVE_SECONDS = 0.5;

/** Starts a teleport to `target` (a direction from the planet's centre). */
export function startHop(body: Body, target: Vec3, planetRadius: number): void {
  copy(body.hopFrom, body.position);
  normalize(body.hopTo, target);
  const angle = Math.acos(clamp(dot(normalize(vec3(), body.position), body.hopTo), -1, 1));
  body.hopTime = 0;
  body.hopDuration = DISSOLVE_SECONDS * 2 + clamp((angle * planetRadius) / 90, 0.35, 1.5);
  body.grounded = false;
  set(body.velocity, 0, 0, 0);
}

/**
 * How far through a teleport someone is, from 0 to 1. Up to 0.5 they're coming
 * apart, at 0.5 they're light on the move, and after it they're coming together.
 */
export function hopPhase(body: Pick<Body, "hopTime" | "hopDuration">): number {
  const { hopTime, hopDuration } = body;
  if (hopTime < DISSOLVE_SECONDS) return (hopTime / DISSOLVE_SECONDS) * 0.5;
  return 1 - Math.min(1, (hopDuration - hopTime) / DISSOLVE_SECONDS) * 0.5;
}

const hopStart = vec3();
const hopAxis = vec3();

function stepHop(body: Body, world: World, dt: number, result: StepResult): void {
  body.hopTime = Math.min(body.hopDuration, body.hopTime + dt);
  const t = clamp((body.hopTime - DISSOLVE_SECONDS) / (body.hopDuration - DISSOLVE_SECONDS * 2), 0, 1);
  const eased = t * t * (3 - 2 * t);
  normalize(hopStart, body.hopFrom);
  const angle = Math.acos(clamp(dot(hopStart, body.hopTo), -1, 1));
  cross(hopAxis, hopStart, body.hopTo);
  if (dot(hopAxis, hopAxis) < 1e-10) cross(hopAxis, hopStart, Math.abs(hopStart.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 });
  normalize(hopAxis, hopAxis);

  // Rotate from the start towards the target, rising over an arc.
  const cos = Math.cos(angle * eased);
  const sin = Math.sin(angle * eased);
  cross(right, hopAxis, hopStart);
  set(nextUp, hopStart.x * cos + right.x * sin, hopStart.y * cos + right.y * sin, hopStart.z * cos + right.z * sin);
  normalize(nextUp, nextUp);

  world.support(support, body.hopTo, world.terrain.radiusAt(body.hopTo) + BODY_HEIGHT);
  const from = length(body.hopFrom);
  const to = Math.max(support.radius, world.seaRadius);
  const arc = 1.5 + angle * world.env.radius * 0.14;
  const radius = Math.max(from + (to - from) * eased + arc * 4 * t * (1 - t), world.terrain.radiusAt(nextUp));
  scale(next, nextUp, radius);
  set(
    body.velocity,
    (next.x - body.position.x) / dt, (next.y - body.position.y) / dt, (next.z - body.position.z) / dt,
  );
  copy(body.position, next);

  if (body.hopTime >= body.hopDuration) {
    body.hopDuration = body.hopTime = 0;
    set(body.velocity, 0, 0, 0);
    body.grounded = true;
    body.airTime = 0;
    result.finishedHop = true;
  }
}

/** Adds a shove, such as from an explosion or a slap. */
export function knock(body: Body, velocity: Vec3): void {
  addScaled(body.velocity, body.velocity, velocity, 1);
  normalize(up, body.position);
  if (dot(velocity, up) > 0.5) {
    // Lift the feet clear, so the next step doesn't snap them back down.
    body.grounded = false;
    addScaled(body.position, body.position, up, 0.05);
  }
}
