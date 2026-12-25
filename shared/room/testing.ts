import { flattenForward, tangentFrame, tangents } from "../math/sphere";
import { addScaled, normalize, rotateAround, scale, sub, vec3, type Vec3 } from "../math/vec3";
import { decodeSnapshot, encodeInputs, type NetInput, type Snapshot } from "../net/codec";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "../net/messages";
import type { PlanetSpec } from "../planet/catalog";
import { Rng } from "../math/rng";
import { eyeOf } from "../sim/combat";
import { TICK_MS } from "../sim/constants";
import type { Link, Resident } from "./resident";
import { PlanetRoom, type RoomOptions } from "./room";

/** Test helpers. Not used by the game. */

export class FakeLink implements Link {
  readonly messages: ServerMessage[] = [];
  readonly snapshots: Snapshot[] = [];
  bytes = 0;
  closed: string | null = null;
  waiting = 0;
  source?: string;

  send(data: string | ArrayBuffer): void {
    if (typeof data === "string") this.messages.push(JSON.parse(data));
    else {
      this.bytes += data.byteLength;
      this.snapshots.push(decodeSnapshot(data)!);
    }
  }

  close(_code: number, reason: string): void {
    this.closed = reason;
  }

  backlog(): number {
    return this.waiting;
  }

  all<T extends ServerMessage["t"]>(type: T): Extract<ServerMessage, { t: T }>[] {
    return this.messages.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === type);
  }

  last<T extends ServerMessage["t"]>(type: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.all(type).at(-1);
  }
}

export class TestRoom {
  time: number;
  readonly room: PlanetRoom;
  private seq = 0;

  constructor(spec: PlanetSpec, options: Partial<RoomOptions> & { startTime?: number } = {}) {
    const { startTime = 1_000_000, ...rest } = options;
    this.time = startTime;
    const rng = new Rng(5);
    this.room = new PlanetRoom({ spec, now: () => this.time, random: () => rng.next(), crowd: 0, ...rest });
  }

  join(name: string, extra: Partial<Extract<ClientMessage, { t: "join" }>> = {}): FakeLink {
    const link = new FakeLink();
    this.say(link, {
      t: "join", version: PROTOCOL_VERSION, planet: this.room.spec.id, name, look: 0, token: `test-token-for-${name}`, adult: true, ...extra,
    });
    return link;
  }

  /** Joins and returns the person on the planet. */
  land(name: string): { link: FakeLink; r: Resident } {
    const link = this.join(name);
    return { link, r: this.room.residents.get(link.last("welcome")!.id)! };
  }

  say(link: FakeLink, message: ClientMessage): void {
    this.room.receive(link, JSON.stringify(message));
  }

  run(ticks: number, each?: (tick: number) => void): void {
    for (let i = 0; i < ticks; i++) {
      this.time += TICK_MS;
      each?.(i);
      this.room.advance();
    }
  }

  /** Sends one input from someone's browser. */
  input(link: FakeLink, input: Partial<NetInput>, viewTick = this.room.tick): void {
    this.room.receive(link, encodeInputs(viewTick, [
      { seq: ++this.seq, aim: vec3(1, 0, 0), moveAngle: 0, moveAmount: 0, buttons: 0, ...input },
    ]));
  }

  /** Puts someone at a spot, facing a point, out of spawn protection. */
  put(r: Resident, direction: Vec3, facing: Vec3 = vec3(1, 0, 0)): void {
    this.room.standAt(r, direction, flattenForward(vec3(), facing, normalize(vec3(), direction)));
    r.protectedUntil = 0;
    for (let i = 60; i >= 0; i--) r.remember(this.room.tick - i);
    r.moveTo(r.body.position, r.body.forward, 0);
  }

  /** Aim from someone's eye at another person's chest. */
  aimAt(from: Resident, to: Resident, height = 1): Vec3 {
    const eye = eyeOf(vec3(), from.body.position, from.up);
    const chest = addScaled(vec3(), to.body.position, to.up, height);
    return normalize(vec3(), sub(vec3(), chest, eye));
  }
}

export const opposite = (d: Vec3): Vec3 => scale(vec3(), d, -1);

/** Walks east around the planet. Unlike `offset`, it works for any distance. */
export function eastOf(d: Vec3, metres: number, radius: number): Vec3 {
  const { north } = tangentFrame(tangents(), normalize(vec3(), d));
  return rotateAround(vec3(), d, north, Math.cos(metres / radius), Math.sin(metres / radius));
}
