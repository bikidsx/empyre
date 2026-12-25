import { flattenForward } from "../math/sphere";
import { copy, distanceSq, dot, length, normalize, scale, vec3, type Vec3 } from "../math/vec3";
import {
  decodeInputs, encodeSnapshot, Flag, type NetInput, type PlayerView, type SelfView, type Snapshot,
} from "../net/codec";
import {
  parseClientMessage, PROTOCOL_VERSION, type ClientMessage, type ErrorCode, type Person, type ServerMessage,
} from "../net/messages";
import type { PlanetSpec } from "../planet/catalog";
import { createClock, readClock, type Clock } from "../planet/clock";
import { World } from "../planet/world";
import { actionIndex, ACTIONS } from "../sim/actions";
import { MAX_HEALTH, MAX_SHIELD, TICK_DT } from "../sim/constants";
import { isExposed } from "../sim/law";
import { createStepResult, stepBody } from "../sim/movement";
import { activeGun, currentSpread, stepArms, weaponIndex } from "../sim/weapons";
import { BotCrew } from "./bots";
import { Fight } from "./fight";
import { cleanName } from "./moderation";
import { Resident, type Link } from "./resident";
import { Social, type Report } from "./social";

export interface RoomOptions {
  spec: PlanetSpec;
  /** Milliseconds, the same clock for everyone. */
  now?: () => number;
  random?: () => number;
  world?: World;
  /** How many the planet feels alive with. Bots fill the gap until people arrive. */
  crowd?: number;
  onReport?: (report: Report) => void;
}

interface Waiting {
  link: Link;
  join: Extract<ClientMessage, { t: "join" }>;
  name: string;
}

/** Steps someone can save up during a network hiccup, then spend at once. */
const MAX_CREDIT = 10;
/** After this many ticks without input, gravity stops waiting for them. */
const STARVED_AFTER = 6;
/** Someone who drops off keeps their place this long. */
const RECONNECT_MS = 12_000;
/** Skip a snapshot rather than queue it on a connection this far behind. */
const MAX_BACKLOG = 48_000;
/** Someone who has wandered off gives up their place: soon if others are waiting, eventually if not. */
export const IDLE_WHEN_FULL_MS = 3 * 60_000;
export const IDLE_MS = 15 * 60_000;
const ORBIT_SNAPSHOT_TICKS = 8;
/** Tokens prove who you are after a dropped connection, so they must be hard to guess. */
const MIN_TOKEN_LENGTH = 16;
/** Highest a camera sits above its owner, when working out what they can see. */
const CAMERA_HEIGHT = 5;

/**
 * One planet and everyone on it. The room decides what really happens: browsers
 * only send which way they're looking and which buttons are down.
 *
 * It knows nothing about sockets or timers, so the same class runs on the
 * server, inside the browser for practice, and in tests.
 */
export class PlanetRoom {
  readonly spec: PlanetSpec;
  readonly world: World;
  readonly clock: Clock = createClock();
  readonly residents = new Map<number, Resident>();
  readonly waiting: Waiting[] = [];
  readonly fight: Fight;
  readonly social: Social;
  readonly bots: BotCrew;
  readonly now: () => number;
  readonly random: () => number;
  tick = 0;

  private readonly byLink = new Map<Link, Resident>();
  private nextId = 1;
  private readonly snapshotEvery: number;
  private readonly result = createStepResult();

  constructor(options: RoomOptions) {
    this.spec = options.spec;
    this.world = options.world ?? new World(options.spec);
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.snapshotEvery = this.spec.recipe.law === "haven" ? 4 : 2;
    readClock(this.clock, this.world.env, this.now());
    this.fight = new Fight(this);
    this.social = new Social(this, options.onReport ?? (() => {}));
    this.bots = new BotCrew(this, options.crowd ?? this.spec.crowd);
    this.bots.balance();
  }

  // --- Who is here ---

  get people(): number {
    let count = 0;
    for (const r of this.residents.values()) if (!r.isBot) count++;
    return count;
  }

  /** True when no person is here or waiting, so the planet can go to sleep. */
  get deserted(): boolean {
    return this.waiting.length === 0 && this.people === 0;
  }

  /** Handles a message from a connection, whether or not it has joined yet. */
  receive(link: Link, data: string | ArrayBuffer | Uint8Array): void {
    const resident = this.byLink.get(link);
    if (typeof data !== "string") {
      const frame = resident && decodeInputs(data);
      if (frame) resident.receive(frame.viewTick, frame.inputs);
      return;
    }
    const message = parseClientMessage(data);
    if (!message) return;
    if (message.t === "ping") {
      send(link, { t: "pong", at: message.at, time: this.now() });
    } else if (message.t === "join") {
      if (!resident && !this.waiting.some((w) => w.link === link)) this.join(link, message);
    } else if (resident) {
      resident.activeAt = this.now();
      this.social.handle(resident, message);
    }
  }

  private join(link: Link, join: Extract<ClientMessage, { t: "join" }>): void {
    const refuse = (code: ErrorCode, text: string) => {
      send(link, { t: "error", code, text });
      link.close(4000, code);
    };
    if (join.version !== PROTOCOL_VERSION) return refuse("version", "Empyre has been updated. Reload the page to continue.");
    if (!join.adult) return refuse("adult", "Empyre is for people aged 18 or over.");
    const name = cleanName(join.name);
    if (!name) return refuse("name", "Please choose a different name.");

    const returning = join.token.length >= MIN_TOKEN_LENGTH && [...this.residents.values()].find((r) => !r.isBot && r.token === join.token);
    if (returning) {
      this.takeBack(returning, link);
      return;
    }
    this.waiting.push({ link, join, name });
    this.admit();
  }

  /** Same person, new connection: give them their place back. */
  private takeBack(resident: Resident, link: Link): void {
    if (resident.link) {
      this.byLink.delete(resident.link);
      send(resident.link, { t: "error", code: "busy", text: "You opened Empyre somewhere else." });
      resident.link.close(4001, "busy");
    }
    resident.link = link;
    resident.goneSince = 0;
    resident.activeAt = this.now();
    resident.queue.length = 0;
    resident.lastSeq = 0;
    this.byLink.set(link, resident);
    this.welcome(resident);
  }

  /** Lands people from the front of the queue while there is room. Bots make way first. */
  private admit(): void {
    while (this.waiting.length > 0) {
      if (this.residents.size >= this.spec.capacity && !this.bots.makeRoom()) break;
      const { link, join, name } = this.waiting.shift()!;
      const resident = this.add(this.uniqueName(name), join.look, join.token);
      resident.link = link;
      resident.activeAt = this.now();
      this.byLink.set(link, resident);
      this.welcome(resident);
      this.bots.balance();
    }
    this.waiting.forEach((w, i) => {
      send(w.link, {
        t: "orbit", planet: this.spec.id, place: i + 1, time: this.now(), tick: this.tick,
        people: this.listPeople(),
      });
    });
  }

  /** Adds someone to the planet and tells everyone. The caller checks there's room. */
  add(name: string, look: number, token: string): Resident {
    const resident = new Resident(this.freeId(), name, look, token);
    this.residents.set(resident.id, resident);
    this.fight.place(resident);
    resident.remember(this.tick);
    this.broadcast({ t: "joined", person: person(resident) }, resident);
    return resident;
  }

  remove(resident: Resident): void {
    if (!this.residents.delete(resident.id)) return;
    if (resident.link) this.byLink.delete(resident.link);
    this.social.forget(resident);
    this.broadcast({ t: "left", id: resident.id });
  }

  /** The connection closed. People keep their place for a moment in case they come straight back. */
  drop(link: Link): void {
    const queued = this.waiting.findIndex((w) => w.link === link);
    if (queued >= 0) {
      this.waiting.splice(queued, 1);
      this.admit();
      return;
    }
    const resident = this.byLink.get(link);
    if (!resident) return;
    this.byLink.delete(link);
    resident.link = null;
    resident.goneSince = this.now();
  }

  private welcome(r: Resident): void {
    r.tell({
      t: "welcome", id: r.id, planet: this.spec.id, tick: this.tick, time: this.now(),
      people: this.listPeople(), scores: this.fight.scores(), round: this.fight.round,
      takenPickups: this.fight.takenPickups(),
    });
    this.fight.greet(r);
  }

  private listPeople(): Person[] {
    return [...this.residents.values()].map(person);
  }

  private freeId(): number {
    for (;;) {
      const id = this.nextId;
      this.nextId = (this.nextId % 250) + 1;
      if (!this.residents.has(id)) return id;
    }
  }

  private uniqueName(name: string): string {
    const taken = new Set([...this.residents.values()].map((r) => r.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  broadcast(message: ServerMessage, except?: Resident): void {
    const text = JSON.stringify(message);
    for (const r of this.residents.values()) if (r !== except) r.link?.send(text);
  }

  // --- Time ---

  /** Moves the planet forward one step of 25 ms. */
  advance(): void {
    this.tick++;
    const now = this.now();
    readClock(this.clock, this.world.env, now);
    this.bots.think();
    for (const r of this.residents.values()) this.drive(r);
    this.fight.step();
    this.social.step();
    for (const r of this.residents.values()) r.remember(this.tick);
    this.sendSnapshots();
    if (this.tick % 40 === 0) this.tidy(now);
  }

  private drive(r: Resident): void {
    r.credit = Math.min(MAX_CREDIT, r.credit + 1);
    if (r.dead) {
      if (r.queue.length) r.lastSeq = r.queue[r.queue.length - 1].seq;
      r.queue.length = 0;
      return;
    }
    let used = 0;
    while (r.queue.length > 0 && r.credit >= 1 && !r.dead) {
      const input = r.queue.shift()!;
      r.credit--;
      r.lastSeq = input.seq;
      used++;
      this.apply(r, input, input.viewTick);
    }
    if (used > 0) {
      r.starved = 0;
    } else if (++r.starved > STARVED_AFTER) {
      this.apply(r, { seq: 0, aim: r.aim, moveAngle: 0, moveAmount: 0, buttons: 0 }, this.tick);
    }
  }

  private apply(r: Resident, input: NetInput, viewTick: number): void {
    if (input.moveAmount > 0 || input.buttons || distanceSq(input.aim, r.aim) > 1e-6) r.activeAt = this.now();
    copy(r.aim, input.aim);
    r.buttons = input.buttons;
    this.social.interrupt(r, input);
    const held = r.action !== null && ACTIONS[r.action.id]?.pair;
    const move = held ? { ...input, moveAmount: 0, buttons: 0 } : input;

    const result = stepBody(r.body, move, this.world, this.clock, TICK_DT, this.result);
    normalize(r.up, r.body.position);
    r.jetting = result.jetting;
    r.depth = result.depth;
    if (result.landed > this.world.env.safeLandingSpeed) this.fight.fell(r, result.landed);
    if (r.dead) return;

    const spread = currentSpread(r.arms, move.buttons);
    const fired = stepArms(r.arms, move.buttons, TICK_DT, this.mayFire(r));
    if (fired) this.fight.fire(r, fired, spread, viewTick);
  }

  mayFire(r: Resident): boolean {
    return !r.dead && r.body.hopDuration === 0 && this.fight.open && isExposed(this.world, this.clock, r.up);
  }

  private tidy(now: number): void {
    for (const r of [...this.residents.values()]) {
      if (r.goneSince && now - r.goneSince > RECONNECT_MS) this.remove(r);
      else if (r.link && now - r.activeAt > (this.waiting.length > 0 ? IDLE_WHEN_FULL_MS : IDLE_MS)) {
        send(r.link, { t: "error", code: "idle", text: "You were away for a while, so your place went to someone else." });
        r.link.close(4002, "idle");
        this.remove(r);
      }
    }
    this.admit();
    this.bots.balance();
  }

  // --- What everyone sees ---

  private sendSnapshots(): void {
    const forOrbit = this.waiting.length > 0 && this.tick % ORBIT_SNAPSHOT_TICKS === 0;
    if (this.tick % this.snapshotEvery !== 0 && !forOrbit) return;

    const base = this.world.horizonRadius;
    const seen = [...this.residents.values()].map((r) => {
      const height = Math.max(0, length(r.body.position) - base);
      return { r, view: this.view(r), asTarget: dip(base, height + 2), asViewer: dip(base, height + CAMERA_HEIGHT) };
    });

    if (this.tick % this.snapshotEvery === 0) {
      for (const viewer of seen) {
        const { link } = viewer.r;
        if (!link || link.backlog() > MAX_BACKLOG) continue;
        const players: PlayerView[] = [];
        for (const target of seen) {
          if (target === viewer) continue;
          // Two people can see each other if the angle between them is smaller
          // than the angles at which each one's horizon drops away.
          const limit = viewer.asViewer.cos * target.asTarget.cos - viewer.asViewer.sin * target.asTarget.sin;
          if (dot(viewer.r.up, target.r.up) >= limit) players.push(target.view);
        }
        link.send(encodeSnapshot({ tick: this.tick, ack: viewer.r.lastSeq, self: this.selfView(viewer.r), players }));
      }
    }
    if (forOrbit) {
      const frame = encodeSnapshot({ tick: this.tick, ack: 0, self: null, players: seen.map((s) => s.view) });
      for (const { link } of this.waiting) if (link.backlog() < MAX_BACKLOG) link.send(frame);
    }
  }

  /** Everyone at once, for watching from outside without joining. */
  watch(): Snapshot {
    return { tick: this.tick, ack: 0, self: null, players: [...this.residents.values()].map((r) => this.view(r)) };
  }

  private view(r: Resident): PlayerView {
    const forward = r.facing ?? r.body.forward;
    return {
      id: r.id,
      position: r.body.position,
      forward: flattenForward(vec3(), forward, r.up),
      pitch: r.facing ? 0 : Math.asin(Math.max(-1, Math.min(1, dot(r.aim, r.up)))),
      flags:
        (r.body.grounded ? Flag.Grounded : 0) | (r.jetting ? Flag.Jetting : 0) |
        (this.tick < r.firingUntil ? Flag.Firing : 0) | (r.dead ? Flag.Dead : 0) |
        (r.buttons & 16 ? Flag.Focus : 0) | (this.tick < r.protectedUntil ? Flag.Protected : 0) |
        (r.arms.reload > 0 ? Flag.Reloading : 0) | (r.depth > 0.3 ? Flag.Wet : 0),
      // 7 means empty hands: guns are put away wherever they can't be used.
      weapon: isExposed(this.world, this.clock, r.up) ? weaponIndex(activeGun(r.arms).id) : 7,
      action: r.action ? actionIndex(r.action.id) : 0,
      condition: r.dead ? 0 : (r.vitals.health + r.vitals.shield) / (MAX_HEALTH + MAX_SHIELD),
    };
  }

  private selfView(r: Resident): SelfView {
    return {
      body: r.body, arms: r.arms, health: r.vitals.health, shield: r.vitals.shield, dead: r.dead,
      protected: this.tick < r.protectedUntil, action: r.action ? actionIndex(r.action.id) : 0,
    };
  }

  // --- Shared helpers ---

  /** Stands someone at a direction from the centre, on whatever is solid there. */
  standAt(r: Resident, direction: Vec3, forward: Vec3): void {
    const d = normalize(vec3(), direction);
    const floor = Math.max(
      this.world.terrain.radiusAt(d),
      this.world.seaIsSolid(this.clock, d) ? this.world.seaRadius : 0,
    );
    r.moveTo(scale(vec3(), d, floor), forward, this.tick + 1);
  }

  nearest(position: Vec3, reach: number, accept: (r: Resident) => boolean): Resident | null {
    let best: Resident | null = null;
    let bestSq = reach * reach;
    for (const r of this.residents.values()) {
      const gap = distanceSq(r.body.position, position);
      if (gap < bestSq && accept(r)) {
        best = r;
        bestSq = gap;
      }
    }
    return best;
  }
}

/** How far around the planet the horizon is from this height, as a cosine and sine. */
function dip(base: number, height: number): { cos: number; sin: number } {
  const cos = base / (base + height);
  return { cos, sin: Math.sqrt(1 - cos * cos) };
}

const person = (r: Resident): Person => ({ id: r.id, name: r.name, look: r.look, bot: r.isBot });

const send = (link: Link, message: ServerMessage): void => link.send(JSON.stringify(message));
