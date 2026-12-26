import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { tangentFrame, tangents } from "../../shared/math/sphere";
import { TOWN } from "../../shared/planet/clock";
import { offset } from "../../shared/planet/layout";
import type { World } from "../../shared/planet/world";
import type { Dressing } from "./hud";

export interface Shot {
  position: Vector3;
  rotation: Quaternion;
  fov: number;
}

/** Half the width of the word EMPYRE with a little margin, in metres. */
const WORD_HALF_WIDTH = 23.5;
/** Where the letters stand: this far east of the middle of town. */
const LETTERS_EAST = 18;

const toVector = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);

function aimed(position: Vector3, target: Vector3, up: Vector3, fov: number, lift = 0): Shot {
  const look = target.clone().sub(position).normalize();
  const right = look.clone().cross(up).normalize();
  const above = right.clone().cross(look);
  // Tip the camera so the target sits above or below the middle of the picture.
  look.applyAxisAngle(right, -lift);
  above.applyAxisAngle(right, -lift);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, above, look.negate()));
  return { position, rotation, fov };
}

/**
 * The title picture: EMPYRE standing on the curve of the planet. On a wide
 * screen the camera is at head height in the square. On a tall phone it backs
 * off and climbs until the whole word fits, which brings the planet's curve
 * into view.
 */
export function titleShot(world: World, aspect: number, seconds: number): Shot {
  const R = world.env.radius;
  const fov = aspect < 1 ? 50 : 48;
  const halfWidth = Math.tan((fov * Math.PI) / 360) * aspect;
  const distance = Math.max(24, WORD_HALF_WIDTH / halfWidth);
  const climb = Math.min(0.5, 0.045 + Math.max(0, distance - 27) * 0.0075);
  const drift = Math.sin(seconds * 0.08) * 0.05;

  const base = offset(TOWN, LETTERS_EAST, 0, R);
  const ground = world.terrain.radiusAt(base);
  const up = toVector(base);
  const target = up.clone().multiplyScalar(ground + 3.6);
  const { east, north } = tangentFrame(tangents(), base);
  const back = toVector(east).multiplyScalar(-Math.cos(drift)).addScaledVector(toVector(north), Math.sin(drift));
  const position = target.clone()
    .addScaledVector(back, distance * Math.cos(climb))
    .addScaledVector(up, distance * Math.sin(climb));
  const here = position.clone().normalize();
  const floor = world.terrain.radiusAt(here) + 1.1;
  if (position.length() < floor) position.setLength(floor);
  // Leave the lower part of the picture for the buttons.
  return aimed(position, target, up, fov, aspect < 1 ? 0.16 : 0.1);
}

/** Which part of a character to show while changing each one: its middle, and how much around it, in metres. */
const FRAMES: Record<Dressing, { middle: number; tall: number; wide: number }> = {
  head: { middle: 1.42, tall: 1.2, wide: 1.1 }, face: { middle: 1.42, tall: 0.92, wide: 0.9 },
  top: { middle: 1.14, tall: 1.6, wide: 1.25 }, bottom: { middle: 0.56, tall: 1.3, wide: 1.15 },
};

/** Shares of the picture hidden behind a panel, from 0 to 1. */
export interface Cover {
  right: number;
  bottom: number;
}

/** Close on your character, in the middle of whatever part of the picture is free. */
export function portraitShot(world: World, feet: Vector3, forward: Vector3, aspect: number, dressing: Dressing, cover: Cover): Shot {
  const up = feet.clone().normalize();
  const frame = FRAMES[dressing];
  const distance = 5.4;
  const free = { tall: Math.max(0.25, 1 - cover.bottom), wide: Math.max(0.25, 1 - cover.right) };
  // Zoom until the frame fills the free part, whichever way is tighter.
  const half = Math.max(frame.tall / free.tall, frame.wide / free.wide / aspect) / 2 / distance;
  const fov = (Math.atan(half) * 360) / Math.PI;
  const side = forward.clone().cross(up).normalize();
  const position = feet.clone().addScaledVector(up, 1.45).addScaledVector(forward, distance).addScaledVector(side, -0.5);
  const target = feet.clone().addScaledVector(up, frame.middle);
  const shot = aimed(position, target, up, fov, Math.atan(cover.bottom * half));
  shot.rotation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan(cover.right * half * aspect)));
  return shot;
}

/** The whole planet, turning slowly. `away` pushes it into the distance for changing planets. */
export function orbitShot(world: World, aspect: number, turn: number, away: number, withPanel: boolean): Shot {
  const R = world.env.radius;
  const fov = 36;
  const tall = aspect < 1;
  const half = Math.tan((fov * Math.PI) / 360) * Math.min(1, aspect);
  // A phone's Mixer panel leaves only the top third free, so the planet shrinks to fit it.
  const room = tall ? (withPanel ? 1.75 : 1.22) : 1.62;
  const distance = ((R * room) / half) * (1 + away * 5);
  const position = new Vector3(Math.sin(turn), 0.42, Math.cos(turn)).normalize().multiplyScalar(distance);
  const shot = aimed(position, new Vector3(), new Vector3(0, 1, 0), fov, tall ? (withPanel ? 0.215 : 0.115) : 0);
  // On a wide screen the planet sits to the right, with words on the left.
  if (!tall) shot.rotation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.17));
  return shot;
}

/** Follows whatever shot is wanted, flying smoothly when it changes. */
export class Director {
  private from: Shot | null = null;
  private current: Shot | null = null;
  private key = "";
  private t = 1;
  private seconds = 1;

  /** Moves the camera towards a shot. A new `key` starts a flight lasting `seconds`. */
  apply(camera: PerspectiveCamera, shot: Shot, key: string, seconds: number, dt: number): void {
    if (key !== this.key) {
      this.from = this.current && this.key ? { ...this.current } : null;
      this.key = key;
      this.t = 0;
      this.seconds = seconds;
    }
    this.t = Math.min(1, this.t + dt / Math.max(0.001, this.seconds));
    let result = shot;
    if (this.from && this.t < 1) {
      const s = this.t * this.t * this.t * (this.t * (this.t * 6 - 15) + 10);
      const position = blendAround(this.from.position, shot.position, s);
      result = { position, rotation: this.from.rotation.clone().slerp(shot.rotation, s), fov: this.from.fov + (shot.fov - this.from.fov) * s };
    }
    this.current = { position: result.position.clone(), rotation: result.rotation.clone(), fov: result.fov };
    camera.position.copy(result.position);
    camera.quaternion.copy(result.rotation);
    if (Math.abs(camera.fov - result.fov) > 0.01) {
      camera.fov = result.fov;
      camera.updateProjectionMatrix();
    }
  }

  get flying(): boolean {
    return this.t < 1;
  }

  /** Next shot starts at once instead of flying there. */
  cut(): void {
    this.current = null;
    this.from = null;
    this.key = "";
  }
}

/** Travels around the planet rather than through it. */
function blendAround(a: Vector3, b: Vector3, t: number): Vector3 {
  const ra = a.length();
  const rb = b.length();
  const turn = new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  const direction = a.clone().normalize().applyQuaternion(new Quaternion().slerp(turn, t));
  return direction.multiplyScalar(ra + (rb - ra) * t);
}
