import { normalize, vec3 } from "../../shared/math/vec3";
import { decodeSnapshot, encodeInputs, type NetInput, type SelfView, type Snapshot } from "../../shared/net/codec";
import {
  encodeMessage, parseServerMessage, PROTOCOL_VERSION, type ClientMessage, type ErrorCode, type Person, type RoundState, type Score,
  type ServerMessage,
} from "../../shared/net/messages";
import type { PlanetSpec } from "../../shared/planet/catalog";
import { createClock, readClock, type Clock } from "../../shared/planet/clock";
import type { World } from "../../shared/planet/world";
import { Button } from "../../shared/sim/constants";
import { isExposed } from "../../shared/sim/law";
import { Interpolator } from "./interpolation";
import { Prediction, type Fired } from "./prediction";
import { TimeSync } from "./time-sync";
import type { Transport } from "./transport";

export interface Profile {
  name: string;
  /** Packed look. See shared/sim/look.ts. */
  look: number;
  /** Random and private. Proves you're the same person after a dropped connection. */
  token: string;
}

export type Status =
  | { is: "connecting" }
  | { is: "orbit"; place: number }
  | { is: "playing" }
  | { is: "reconnecting"; attempt: number }
  | { is: "ended"; code: ErrorCode | "lost"; text: string };

export interface SessionOptions {
  spec: PlanetSpec;
  world: World;
  profile: Profile;
  connect: () => Transport;
  onStatus?: (status: Status) => void;
  /** Everything the server says, after the session has updated itself. */
  onMessage?: (message: ServerMessage) => void;
  now?: () => number;
  /** Tests pass their own, so nothing waits in real time. */
  wait?: (run: () => void, ms: number) => void;
}

const PING_EVERY_MS = 2_000;
const RETRY_MS = [400, 1_000, 2_000, 4_000, 8_000];
/** The server talks many times a second, so this much silence means the connection has died without saying so. */
const SILENCE_SECONDS = 5;
const CONNECT_SECONDS = 8;

/** Your connection to one planet, and everything the browser knows about it. */
export class Session {
  status: Status = { is: "connecting" };
  id = 0;
  self: SelfView | null = null;
  round: RoundState = { phase: "open" };
  readonly people = new Map<number, Person>();
  readonly scores = new Map<number, Score>();
  readonly taken = new Set<number>();
  readonly prediction: Prediction;
  readonly others = new Interpolator();
  readonly time: TimeSync;
  readonly clock: Clock = createClock();
  /** Newest update from the server, for turning server ticks into times. */
  private latest: { tick: number; at: number } = { tick: 0, at: 0 };

  private transport: Transport | null = null;
  private outbox: NetInput[] = [];
  private lastButtons = 0;
  private lastPing = -Infinity;
  private closed = false;
  private attempt = 0;
  /** Seconds on screen since the server last said anything. Time with the page hidden doesn't count. */
  private silence = 0;
  private readonly now: () => number;

  constructor(private readonly options: SessionOptions) {
    this.now = options.now ?? Date.now;
    this.time = new TimeSync(this.now);
    this.prediction = new Prediction(options.world);
    readClock(this.clock, options.world.env, this.time.serverTime());
    this.open(0);
  }

  get playing(): boolean {
    return this.status.is === "playing" && this.prediction.ready;
  }

  get dead(): boolean {
    return this.self?.dead ?? false;
  }

  // --- Connection ---

  private open(attempt: number): void {
    const transport = this.options.connect();
    this.transport = transport;
    this.attempt = attempt;
    this.silence = 0;
    transport.onOpen = () => {
      const { spec, profile } = this.options;
      this.say({
        t: "join", version: PROTOCOL_VERSION, planet: spec.id, name: profile.name, look: profile.look, token: profile.token, adult: true,
      });
      this.ping();
    };
    transport.onMessage = (data) => this.receive(data);
    transport.onClose = (code) => this.dropped(code);
  }

  private dropped(code: number): void {
    const { attempt } = this;
    this.transport?.close();
    this.transport = null;
    if (this.closed || this.status.is === "ended") return;
    // The server gave a reason, so trying again won't help.
    if (code >= 4000) {
      this.setStatus({ is: "ended", code: "lost", text: "The connection was closed." });
      return;
    }
    const next = this.status.is === "playing" || this.status.is === "orbit" ? 0 : attempt;
    if (next >= RETRY_MS.length) {
      this.setStatus({ is: "ended", code: "lost", text: "We couldn’t reach the planet. Check your connection and try again." });
      return;
    }
    this.setStatus({ is: "reconnecting", attempt: next + 1 });
    const wait = this.options.wait ?? ((run, ms) => void setTimeout(run, ms));
    wait(() => {
      if (!this.closed) this.open(next + 1);
    }, RETRY_MS[next]);
  }

  /** Leaves on purpose, so your place is free at once. */
  close(): void {
    if (!this.closed) this.say({ t: "leave" });
    this.closed = true;
    this.transport?.close();
    this.transport = null;
  }

  say(message: ClientMessage): void {
    this.transport?.send(encodeMessage(message));
  }

  private ping(): void {
    this.lastPing = this.now();
    this.say({ t: "ping", at: this.lastPing });
  }

  private setStatus(status: Status): void {
    this.status = status;
    this.options.onStatus?.(status);
  }

  // --- What the server tells us ---

  private receive(data: string | ArrayBuffer): void {
    this.silence = 0;
    if (typeof data !== "string") {
      const snapshot = decodeSnapshot(data);
      if (snapshot) this.applySnapshot(snapshot);
      return;
    }
    const message = parseServerMessage(data);
    if (!message) return;
    this.applyMessage(message);
    this.options.onMessage?.(message);
  }

  private applySnapshot(snapshot: Snapshot): void {
    this.latest = { tick: snapshot.tick, at: this.now() };
    this.others.add(snapshot, this.now());
    if (snapshot.self) {
      this.self = snapshot.self;
      this.prediction.reconcile(snapshot.self, snapshot.ack, this.clock, this.mayFire());
    }
  }

  private applyMessage(message: ServerMessage): void {
    switch (message.t) {
      case "welcome":
        this.id = message.id;
        this.time.guess(message.time);
        this.setPeople(message.people);
        this.setScores(message.scores);
        this.round = message.round;
        this.taken.clear();
        for (const index of message.takenPickups) this.taken.add(index);
        this.latest = { tick: message.tick, at: this.now() };
        this.prediction.restart();
        this.others.reset();
        this.outbox = [];
        this.setStatus({ is: "playing" });
        break;
      case "orbit":
        this.time.guess(message.time);
        this.setPeople(message.people);
        this.latest = { tick: message.tick, at: this.now() };
        this.setStatus({ is: "orbit", place: message.place });
        break;
      case "joined":
        this.people.set(message.person.id, message.person);
        this.scores.set(message.person.id, { id: message.person.id, kills: 0, deaths: 0 });
        break;
      case "left":
        this.scores.delete(message.id);
        // Keep the name a little longer: a kill or chat line may still mention it.
        break;
      case "score":
        this.setScores(message.scores);
        break;
      case "round":
        this.round = message.round;
        this.setScores(message.scores);
        break;
      case "pickup":
        if (message.back) this.taken.delete(message.index);
        else this.taken.add(message.index);
        break;
      case "pong":
        this.time.pong(message.at, message.time);
        break;
      case "error":
        this.closed = true;
        this.setStatus({ is: "ended", code: message.code, text: message.text });
        break;
    }
  }

  private setPeople(people: readonly Person[]): void {
    this.people.clear();
    for (const person of people) this.people.set(person.id, person);
  }

  private setScores(scores: readonly Score[]): void {
    this.scores.clear();
    for (const score of scores) this.scores.set(score.id, score);
  }

  /** Seconds from now until a server tick. Negative if it has passed. */
  secondsUntil(tick: number): number {
    return (tick - this.latest.tick) / 40 - (this.now() - this.latest.at) / 1000;
  }

  // --- Time ---

  private readonly up = vec3();

  /** True where you can shoot and be shot. */
  exposed(): boolean {
    return isExposed(this.options.world, this.clock, normalize(this.up, this.prediction.body.position));
  }

  private mayFire(): boolean {
    return !this.dead && this.round.phase !== "break" && this.exposed();
  }

  /** Call once a frame, before anything else. */
  update(dt: number): void {
    readClock(this.clock, this.options.world.env, this.time.serverTime());
    this.others.advance(dt, this.now());
    if (this.now() - this.lastPing > PING_EVERY_MS) this.ping();
    if (!this.transport) return;
    this.silence += dt;
    if (this.silence > (this.status.is === "playing" || this.status.is === "orbit" ? SILENCE_SECONDS : CONNECT_SECONDS)) this.dropped(1006);
  }

  /** Call 40 times a second with what's being pressed. Returns a shot if one was fired. */
  step(raw: Omit<NetInput, "seq">): Fired | null {
    if (!this.playing || this.dead) return null;
    const { input, fired } = this.prediction.step(raw, this.clock, this.mayFire());
    this.outbox.push(input);
    // Two steps to a message, except when a press should get there right away.
    const urgent = (input.buttons ^ this.lastButtons) & (Button.Fire | Button.Jump);
    this.lastButtons = input.buttons;
    if (this.outbox.length >= 2 || urgent || fired) {
      this.transport?.send(encodeInputs(this.others.viewTick, this.outbox));
      this.outbox = [];
    }
    return fired;
  }
}
