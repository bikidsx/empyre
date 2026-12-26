import { tangentFrame, tangents } from "../math/sphere";
import { addScaled, clamp, dot, normalize, scale, set, vec3, type Vec3 } from "../math/vec3";
import { FUEL_SECONDS, type Body, type MoveInput } from "../sim/movement";
import { WEAPON_IDS, weaponIndex, type Arms } from "../sim/weapons";

/**
 * Binary messages, sent many times a second. Another player costs 12 bytes, so
 * a full planet of 50 is about 48 kbit/s per person while hanging out and
 * 96 kbit/s in a fight.
 */

export const FRAME_INPUT = 1;
export const FRAME_SNAPSHOT = 2;
export const PLAYER_BYTES = 12;
export const MAX_INPUTS_PER_FRAME = 8;

const TAU = Math.PI * 2;
/** Heights are sent in quarter-centimetres, up to 163 m from the centre. */
const RADIUS_STEPS = 400;
/** View times are sent in eighths of a tick. */
export const VIEW_STEPS = 8;

// --- Directions as two numbers ---

/** Folds a unit direction onto a square. 16 bits a side is about 3 mm on a 60 m planet. */
function writeDirection(view: DataView, at: number, d: Vec3): void {
  const sum = Math.abs(d.x) + Math.abs(d.y) + Math.abs(d.z) || 1;
  let u = d.x / sum;
  let v = d.y / sum;
  if (d.z < 0) {
    const fold = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    v = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = fold;
  }
  view.setUint16(at, Math.round((u * 0.5 + 0.5) * 65535));
  view.setUint16(at + 2, Math.round((v * 0.5 + 0.5) * 65535));
}

function readDirection(out: Vec3, view: DataView, at: number): Vec3 {
  const u = (view.getUint16(at) / 65535) * 2 - 1;
  const v = (view.getUint16(at + 2) / 65535) * 2 - 1;
  const z = 1 - Math.abs(u) - Math.abs(v);
  if (z >= 0) return normalize(out, set(out, u, v, z));
  return normalize(out, set(out, (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1), z));
}

// --- Inputs: browser to server ---

export interface NetInput extends MoveInput {
  seq: number;
}

export interface InputFrame {
  /** Moment the player was looking at, in ticks. The server rewinds others to it before judging shots. */
  viewTick: number;
  inputs: NetInput[];
}

const INPUT_BYTES = 7;
const INPUT_HEADER = 10;

export function encodeInputs(viewTick: number, inputs: readonly NetInput[]): ArrayBuffer {
  const count = Math.min(inputs.length, MAX_INPUTS_PER_FRAME);
  const used = inputs.slice(inputs.length - count);
  const buffer = new ArrayBuffer(INPUT_HEADER + count * INPUT_BYTES);
  const view = new DataView(buffer);
  view.setUint8(0, FRAME_INPUT);
  view.setUint8(1, count);
  view.setUint32(2, used[0]?.seq ?? 0);
  view.setUint32(6, Math.max(0, Math.round(viewTick * VIEW_STEPS)) >>> 0);
  used.forEach((input, i) => writeInput(view, INPUT_HEADER + i * INPUT_BYTES, input));
  return buffer;
}

function writeInput(view: DataView, at: number, input: MoveInput): void {
  writeDirection(view, at, input.aim);
  const turns = input.moveAngle / TAU;
  view.setUint8(at + 4, Math.round((turns - Math.floor(turns)) * 256) & 255);
  view.setUint8(at + 5, Math.round(clamp(input.moveAmount, 0, 1) * 255));
  view.setUint8(at + 6, input.buttons & 255);
}

function readInput(view: DataView, at: number, seq: number): NetInput {
  const turns = view.getUint8(at + 4) / 256;
  return {
    seq,
    aim: readDirection(vec3(), view, at),
    moveAngle: (turns > 0.5 ? turns - 1 : turns) * TAU,
    moveAmount: view.getUint8(at + 5) / 255,
    buttons: view.getUint8(at + 6),
  };
}

/** Returns null for a frame that is the wrong size or type. */
export function decodeInputs(data: ArrayBuffer | Uint8Array): InputFrame | null {
  const view = viewOf(data);
  if (view.byteLength < INPUT_HEADER || view.getUint8(0) !== FRAME_INPUT) return null;
  const count = view.getUint8(1);
  if (count < 1 || count > MAX_INPUTS_PER_FRAME || view.byteLength !== INPUT_HEADER + count * INPUT_BYTES) return null;
  const first = view.getUint32(2);
  const inputs: NetInput[] = [];
  for (let i = 0; i < count; i++) inputs.push(readInput(view, INPUT_HEADER + i * INPUT_BYTES, first + i));
  return { viewTick: view.getUint32(6) / VIEW_STEPS, inputs };
}

const inputScratch = new DataView(new ArrayBuffer(INPUT_BYTES));

/**
 * What the server will see after rounding. The browser predicts with this
 * rather than the raw input, so both sides start from the same numbers.
 */
export function roundInput(input: NetInput): NetInput {
  writeInput(inputScratch, 0, input);
  return readInput(inputScratch, 0, input.seq);
}

// --- Snapshots: server to browser ---

export const Flag = {
  Grounded: 1, Jetting: 2, Firing: 4, Dead: 8, Focus: 16, Protected: 32, Reloading: 64, Wet: 128,
} as const;

/** Another person as they appear in a snapshot. */
export interface PlayerView {
  id: number;
  position: Vec3;
  forward: Vec3;
  /** Look angle above the horizon, in radians. */
  pitch: number;
  flags: number;
  weapon: number;
  action: number;
  /** 0 to 1, shield included. */
  condition: number;
}

/** Your own exact state, for correcting the browser's prediction. */
export interface SelfView {
  body: Body;
  arms: Arms;
  health: number;
  shield: number;
  dead: boolean;
  protected: boolean;
  action: number;
}

export interface Snapshot {
  tick: number;
  /** Last input the server has used. */
  ack: number;
  self: SelfView | null;
  players: PlayerView[];
}

const SNAPSHOT_HEADER = 11;
const SELF_BYTES = 56;
const HOP_BYTES = 32;
const GUN_BYTES = 4;
/** Stands for "never runs out". */
const ENDLESS = 65535;

const frame = tangents();
const up = vec3();

/** How far through a teleport someone is travels in the byte that usually says where they're looking. */
export const phaseToPitch = (phase: number): number => (phase - 0.5) * Math.PI;
export const pitchToPhase = (pitch: number): number => clamp(pitch / Math.PI + 0.5, 0, 1);

export function encodeSnapshot(snapshot: Snapshot): ArrayBuffer {
  const { self, players } = snapshot;
  const hopping = self !== null && self.body.hopDuration > 0;
  const selfBytes = self ? SELF_BYTES + (hopping ? HOP_BYTES : 0) + self.arms.guns.length * GUN_BYTES : 0;
  const buffer = new ArrayBuffer(SNAPSHOT_HEADER + selfBytes + players.length * PLAYER_BYTES);
  const view = new DataView(buffer);
  view.setUint8(0, FRAME_SNAPSHOT);
  view.setUint32(1, snapshot.tick);
  view.setUint32(5, snapshot.ack);
  view.setUint8(9, self ? 1 : 0);
  view.setUint8(10, players.length);
  let at = SNAPSHOT_HEADER;
  if (self) at = writeSelf(view, at, self, hopping);
  for (const player of players) at = writePlayer(view, at, player);
  return buffer;
}

export function decodeSnapshot(data: ArrayBuffer | Uint8Array): Snapshot | null {
  const view = viewOf(data);
  if (view.byteLength < SNAPSHOT_HEADER || view.getUint8(0) !== FRAME_SNAPSHOT) return null;
  try {
    const count = view.getUint8(10);
    const cursor = { at: SNAPSHOT_HEADER };
    const self = view.getUint8(9) ? readSelf(view, cursor) : null;
    if (view.byteLength !== cursor.at + count * PLAYER_BYTES) return null;
    const players: PlayerView[] = [];
    for (let i = 0; i < count; i++) players.push(readPlayer(view, cursor.at + i * PLAYER_BYTES));
    return { tick: view.getUint32(1), ack: view.getUint32(5), self, players };
  } catch {
    return null; // Cut short.
  }
}

function writePlayer(view: DataView, at: number, p: PlayerView): number {
  const radius = Math.sqrt(dot(p.position, p.position));
  scale(up, p.position, 1 / (radius || 1));
  tangentFrame(frame, up);
  const yaw = Math.atan2(dot(p.forward, frame.north), dot(p.forward, frame.east)) / TAU;
  view.setUint8(at, p.id);
  writeDirection(view, at + 1, up);
  view.setUint16(at + 5, clamp(Math.round(radius * RADIUS_STEPS), 0, 65535));
  view.setUint8(at + 7, Math.round((yaw - Math.floor(yaw)) * 256) & 255);
  view.setInt8(at + 8, clamp(Math.round((p.pitch / (Math.PI / 2)) * 127), -127, 127));
  view.setUint8(at + 9, p.flags);
  view.setUint8(at + 10, (p.weapon & 7) | ((p.action & 31) << 3));
  // Never round someone who is barely alive down to empty.
  view.setUint8(at + 11, p.condition <= 0 ? 0 : clamp(Math.round(p.condition * 255), 1, 255));
  return at + PLAYER_BYTES;
}

function readPlayer(view: DataView, at: number): PlayerView {
  const direction = readDirection(vec3(), view, at + 1);
  tangentFrame(frame, direction);
  const yaw = (view.getUint8(at + 7) / 256) * TAU;
  const forward = scale(vec3(), frame.east, Math.cos(yaw));
  addScaled(forward, forward, frame.north, Math.sin(yaw));
  const packed = view.getUint8(at + 10);
  return {
    id: view.getUint8(at),
    position: scale(direction, direction, view.getUint16(at + 5) / RADIUS_STEPS),
    forward,
    pitch: (view.getInt8(at + 8) / 127) * (Math.PI / 2),
    flags: view.getUint8(at + 9),
    weapon: packed & 7,
    action: packed >> 3,
    condition: view.getUint8(at + 11) / 255,
  };
}

const SelfFlag = { Grounded: 1, JumpHeld: 2, Hopping: 4, Dead: 8, SwapHeld: 16, Protected: 32 } as const;

function writeSelf(view: DataView, at: number, self: SelfView, hopping: boolean): number {
  const { body, arms } = self;
  view.setUint8(at,
    (body.grounded ? SelfFlag.Grounded : 0) | (body.jumpHeld ? SelfFlag.JumpHeld : 0) |
    (hopping ? SelfFlag.Hopping : 0) | (self.dead ? SelfFlag.Dead : 0) |
    (arms.swapHeld ? SelfFlag.SwapHeld : 0) | (self.protected ? SelfFlag.Protected : 0));
  writeVec(view, at + 1, body.position);
  writeVec(view, at + 13, body.velocity);
  view.setFloat32(at + 25, body.airTime);
  view.setFloat32(at + 29, body.fuel);
  view.setUint8(at + 33, Math.ceil(clamp(self.health, 0, 255)));
  view.setUint8(at + 34, Math.ceil(clamp(self.shield, 0, 255)));
  view.setUint8(at + 35, self.action);
  view.setFloat32(at + 36, arms.cooldown);
  view.setFloat32(at + 40, arms.reload);
  view.setFloat32(at + 44, arms.heat);
  view.setUint16(at + 48, arms.shots);
  view.setUint8(at + 50, arms.active);
  view.setUint8(at + 51, arms.guns.length);
  view.setFloat32(at + 52, arms.otherCooldown);
  at += SELF_BYTES;
  if (hopping) {
    view.setFloat32(at, body.hopTime);
    view.setFloat32(at + 4, body.hopDuration);
    writeVec(view, at + 8, body.hopFrom);
    writeVec(view, at + 20, body.hopTo);
    at += HOP_BYTES;
  }
  for (const gun of arms.guns) {
    view.setUint8(at, weaponIndex(gun.id));
    view.setUint8(at + 1, gun.rounds);
    view.setUint16(at + 2, Number.isFinite(gun.spare) ? Math.min(gun.spare, ENDLESS - 1) : ENDLESS);
    at += GUN_BYTES;
  }
  return at;
}

function readSelf(view: DataView, cursor: { at: number }): SelfView {
  let { at } = cursor;
  const flags = view.getUint8(at);
  const hopping = (flags & SelfFlag.Hopping) !== 0;
  const gunCount = view.getUint8(at + 51);
  const self: SelfView = {
    body: {
      position: readVec(view, at + 1),
      velocity: readVec(view, at + 13),
      forward: vec3(),
      grounded: (flags & SelfFlag.Grounded) !== 0,
      jumpHeld: (flags & SelfFlag.JumpHeld) !== 0,
      airTime: view.getFloat32(at + 25),
      fuel: clamp(view.getFloat32(at + 29), 0, FUEL_SECONDS),
      hopTime: 0, hopDuration: 0, hopFrom: vec3(), hopTo: vec3(),
    },
    arms: {
      guns: [],
      active: view.getUint8(at + 50),
      cooldown: view.getFloat32(at + 36),
      otherCooldown: view.getFloat32(at + 52),
      reload: view.getFloat32(at + 40),
      heat: view.getFloat32(at + 44),
      swapHeld: (flags & SelfFlag.SwapHeld) !== 0,
      shots: view.getUint16(at + 48),
    },
    health: view.getUint8(at + 33),
    shield: view.getUint8(at + 34),
    action: view.getUint8(at + 35),
    dead: (flags & SelfFlag.Dead) !== 0,
    protected: (flags & SelfFlag.Protected) !== 0,
  };
  at += SELF_BYTES;
  if (hopping) {
    self.body.hopTime = view.getFloat32(at);
    self.body.hopDuration = view.getFloat32(at + 4);
    self.body.hopFrom = readVec(view, at + 8);
    self.body.hopTo = readVec(view, at + 20);
    at += HOP_BYTES;
  }
  for (let i = 0; i < gunCount; i++) {
    const spare = view.getUint16(at + 2);
    self.arms.guns.push({
      id: WEAPON_IDS[view.getUint8(at)] ?? "sidearm",
      rounds: view.getUint8(at + 1),
      spare: spare === ENDLESS ? Infinity : spare,
    });
    at += GUN_BYTES;
  }
  cursor.at = at;
  return self;
}

function writeVec(view: DataView, at: number, v: Vec3): void {
  view.setFloat32(at, v.x);
  view.setFloat32(at + 4, v.y);
  view.setFloat32(at + 8, v.z);
}

const readVec = (view: DataView, at: number): Vec3 =>
  vec3(view.getFloat32(at), view.getFloat32(at + 4), view.getFloat32(at + 8));

const viewOf = (data: ArrayBuffer | Uint8Array): DataView =>
  data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);
