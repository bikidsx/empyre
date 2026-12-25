import { flattenForward } from "../../shared/math/sphere";
import {
  addScaled, clamp, copy, cross, dot, length, normalize, projectOnPlane, rotateAround, scale, sub, vec3, type Vec3,
} from "../../shared/math/vec3";
import type { World } from "../../shared/planet/world";

/** Steepest you can look up or down, in radians. */
const PITCH_LIMIT = 1.35;
const CAMERA_CLEARANCE = 0.28;
/**
 * The ground curves away so quickly that looking level means looking at the sky.
 * This rests the view just under the horizon, which is lower on small planets.
 */
export const restingPitch = (planetRadius: number): number => -0.74 * Math.acos(planetRadius / (planetRadius + 2.4));

export interface CameraPlacement {
  position: Vec3;
  look: Vec3;
  up: Vec3;
}

/**
 * Where you're looking. On a planet there's no fixed north, so the view keeps a
 * direction along the ground and carries it round the curve as you walk.
 */
export class View {
  /** Direction you face along the ground. */
  readonly forward = vec3(1, 0, 0);
  readonly up = vec3(0, 1, 0);
  pitch = 0;
  /** Metres from your shoulder to the camera, easing towards what's wanted. */
  private distance = 4;
  private shoulder = 0.4;
  private pivotRadius = 0;

  /** Follows you to a new spot, keeping the same heading. */
  moveTo(position: Vec3): void {
    normalize(this.up, position);
    flattenForward(this.forward, this.forward, this.up);
  }

  face(direction: Vec3): void {
    flattenForward(this.forward, direction, this.up);
  }

  /** Turns the view. Positive x looks right, positive y looks up. In radians. */
  turn(x: number, y: number): void {
    rotateAround(this.forward, this.forward, this.up, Math.cos(-x), Math.sin(-x));
    flattenForward(this.forward, this.forward, this.up);
    this.pitch = clamp(this.pitch + y, -PITCH_LIMIT, PITCH_LIMIT);
  }

  look(out: Vec3): Vec3 {
    scale(out, this.forward, Math.cos(this.pitch));
    return addScaled(out, out, this.up, Math.sin(this.pitch));
  }

  right(out: Vec3): Vec3 {
    return cross(out, this.forward, this.up);
  }

  /** Turns a stick or key direction (x right, y forward) into a direction along the ground. */
  heading(out: Vec3, x: number, y: number): Vec3 {
    this.right(out);
    scale(out, out, x);
    addScaled(out, out, this.forward, y);
    return normalize(out, out);
  }

  /**
   * Places the camera behind your shoulder, pulling in when something is in the
   * way so it never sees through walls or the ground.
   */
  place(out: CameraPlacement, feet: Vec3, world: World, dt: number, close: boolean, focus: number): CameraPlacement {
    const ease = 1 - Math.exp(-dt * 10);
    const wanted = focus > 1 ? 1.7 : close ? 3.1 : 4.3;
    this.shoulder += ((close ? 0.62 : 0.35) - this.shoulder) * ease;

    // Smooth out steps and bumps, but keep up with jumps.
    const radius = length(feet);
    if (Math.abs(radius - this.pivotRadius) > 3) this.pivotRadius = radius;
    this.pivotRadius += (radius - this.pivotRadius) * (1 - Math.exp(-dt * 24));

    const look = this.look(out.look);
    const side = this.right(vec3());
    const pivot = scale(vec3(), this.up, this.pivotRadius + (close ? 1.62 : 1.72));
    // The shoulder itself may be inside a wall.
    const room = world.raycast(pivot, side, this.shoulder + 0.2) - 0.2;
    addScaled(pivot, pivot, side, Math.max(0, Math.min(this.shoulder, room)));

    const back = scale(vec3(), look, -1);
    const free = world.raycast(pivot, back, wanted + CAMERA_CLEARANCE) - CAMERA_CLEARANCE;
    const target = clamp(free, 0.35, wanted);
    // Pull in at once, ease back out.
    this.distance = target < this.distance ? target : this.distance + (target - this.distance) * (1 - Math.exp(-dt * 6));
    addScaled(out.position, pivot, back, this.distance);

    const here = length(out.position);
    const floor = Math.max(world.terrain.radiusAt(out.position), world.seaRadius) + CAMERA_CLEARANCE;
    if (here < floor) scale(out.position, out.position, floor / here);
    copy(out.up, this.up);
    return out;
  }
}

/** Someone the crosshair might be near. */
export interface AimTarget {
  /** The middle of their chest. */
  chest: Vec3;
}

/**
 * The direction to fire so the shot goes where the crosshair points. The camera
 * sits beside your head, so the two aren't quite the same line.
 */
export function aimFrom(out: Vec3, eye: Vec3, camera: Vec3, look: Vec3, reach: number): Vec3 {
  const point = addScaled(vec3(), camera, look, reach);
  sub(out, point, eye);
  // Something right in front of the camera would make the aim swing wildly.
  if (dot(out, look) < 1.2) return copy(out, look);
  return normalize(out, out);
}

/** Angle to travel in, compared with the aim, for sending to the server. */
export function travelAngle(heading: Vec3, aim: Vec3, up: Vec3): number {
  const ahead = flattenForward(vec3(), aim, up);
  const right = cross(vec3(), ahead, up);
  return Math.atan2(dot(heading, right), dot(heading, ahead));
}

/** Turns one ground direction towards another by at most `most` radians. */
export function turnTowards(out: Vec3, from: Vec3, to: Vec3, up: Vec3, most: number): Vec3 {
  const right = cross(vec3(), from, up);
  const angle = Math.atan2(dot(to, right), dot(to, from));
  const turn = clamp(angle, -most, most);
  rotateAround(out, from, up, Math.cos(-turn), Math.sin(-turn));
  return normalize(out, projectOnPlane(out, out, up));
}

export interface AimHelp {
  /** Multiply look speed by this. */
  slow: number;
  /** Gentle pull towards the target, in radians a second. */
  pullX: number;
  pullY: number;
}

const NO_HELP: AimHelp = { slow: 1, pullX: 0, pullY: 0 };
/** How near the crosshair a target must be, in radians at 10 m. */
const HELP_CONE = 0.13;

/**
 * Light aim help for thumbs. The view slows as the crosshair crosses someone,
 * with a small pull to stay on them. It never turns to a new target by itself.
 */
export function aimHelp(view: View, camera: Vec3, targets: readonly AimTarget[]): AimHelp {
  const look = view.look(vec3());
  let best: Vec3 | null = null;
  let bestScore = 1;
  for (const { chest } of targets) {
    const to = sub(vec3(), chest, camera);
    const metres = length(to);
    if (metres < 1.5 || metres > 45) continue;
    scale(to, to, 1 / metres);
    const off = Math.acos(clamp(dot(to, look), -1, 1));
    const cone = HELP_CONE * clamp(10 / metres, 0.35, 1.6);
    const score = off / cone;
    if (score < bestScore) {
      bestScore = score;
      best = to;
    }
  }
  if (!best) return NO_HELP;
  const near = 1 - bestScore;
  const right = view.right(vec3());
  const above = cross(vec3(), right, look);
  return { slow: 1 - 0.5 * near, pullX: dot(best, right) * 3.2 * near, pullY: dot(best, above) * 2.2 * near };
}
