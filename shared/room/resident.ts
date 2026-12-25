import { copy, lerp, normalize, set, vec3, type Vec3 } from "../math/vec3";
import type { NetInput } from "../net/codec";
import type { ServerMessage } from "../net/messages";
import type { ActionId } from "../sim/actions";
import { createVitals, type Vitals } from "../sim/combat";
import { createBody, type Body } from "../sim/movement";
import { createArms, type Arms } from "../sim/weapons";
import type { Brain } from "./bots";
import { RateLimit, RepeatGuard } from "./moderation";

/** The room's side of a connection. A socket on the server, a plain function in practice mode. */
export interface Link {
  send(data: string | ArrayBuffer): void;
  close(code: number, reason: string): void;
  /** Bytes waiting to go out. A phone in a tunnel builds these up. */
  backlog(): number;
}

/** One second of past positions, for judging shots by what the shooter saw. */
const HISTORY = 48;
const MAX_QUEUE = 24;

export interface CurrentAction {
  id: ActionId;
  since: number;
  /** Tick it finishes, or Infinity until they move. */
  until: number;
  partner: number | null;
}

/** Someone on the planet, whether a person or a bot. */
export class Resident {
  link: Link | null = null;
  brain: Brain | null = null;

  body: Body = createBody(vec3(0, 1, 0), vec3(1, 0, 0));
  arms: Arms = createArms();
  vitals: Vitals = createVitals();
  readonly up = vec3(0, 1, 0);

  // Inputs
  readonly queue: (NetInput & { viewTick: number })[] = [];
  lastSeq = 0;
  /** Steps they may still take. Stops a hacked client from moving faster than time. */
  credit = 0;
  starved = 0;
  readonly aim = vec3(1, 0, 0);
  buttons = 0;

  // State others can see
  jetting = false;
  depth = 0;
  firingUntil = 0;
  action: CurrentAction | null = null;
  /** Overrides where they look during a shared action. */
  facing: Vec3 | null = null;

  // Fighting
  dead = false;
  respawnAt = 0;
  protectedUntil = 0;
  kills = 0;
  deaths = 0;
  lastHurtBy: { id: number; tick: number } | null = null;

  // Social
  /** Tokens, not ids, because ids are reused after someone leaves. */
  readonly blocked = new Set<string>();
  readonly chatLimit = new RateLimit(5, 8_000);
  readonly actLimit = new RateLimit(6, 6_000);
  readonly slapLimit = new RateLimit(2, 8_000);
  readonly hopLimit = new RateLimit(1, 2_500);
  readonly reportLimit = new RateLimit(5, 600_000);
  readonly repeats = new RepeatGuard();
  mutedUntil = 0;
  /** Last time they moved, looked round, pressed something or spoke. */
  activeAt = 0;

  /** When the connection dropped, so a quick reconnect gets the same place back. */
  goneSince = 0;

  private readonly history = new Float64Array(HISTORY * 3);
  /** Positions before this tick belong to somewhere else, such as before a respawn. */
  private historyFrom = 0;
  private lastRemembered = 0;

  constructor(
    readonly id: number,
    public name: string,
    public look: number,
    readonly token: string,
  ) {}

  get isBot(): boolean {
    return this.brain !== null;
  }

  tell(message: ServerMessage): void {
    this.link?.send(JSON.stringify(message));
  }

  receive(viewTick: number, inputs: readonly NetInput[]): void {
    for (const input of inputs) {
      if (input.seq <= this.lastSeq) continue;
      const newest = this.queue[this.queue.length - 1];
      if (newest && input.seq <= newest.seq) continue;
      this.queue.push({ ...input, viewTick });
    }
    // Too far behind to catch up. Skip ahead rather than lag for ever.
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
  }

  /** Puts them somewhere new, forgetting where they were. */
  moveTo(position: Vec3, forward: Vec3, tick: number): void {
    this.body = createBody(position, forward);
    normalize(this.up, position);
    copy(this.aim, this.body.forward);
    this.historyFrom = tick;
  }

  forgetPath(tick: number): void {
    this.historyFrom = tick;
  }

  remember(tick: number): void {
    normalize(this.up, this.body.position);
    const at = (tick % HISTORY) * 3;
    this.history[at] = this.body.position.x;
    this.history[at + 1] = this.body.position.y;
    this.history[at + 2] = this.body.position.z;
    this.lastRemembered = tick;
  }

  /** Where they were at a past moment, which can fall between two ticks. */
  positionAt(out: Vec3, tick: number): Vec3 {
    const oldest = Math.max(this.historyFrom, this.lastRemembered - HISTORY + 1);
    const wanted = Math.min(this.lastRemembered, Math.max(oldest, tick));
    if (this.lastRemembered < oldest) return copy(out, this.body.position);
    const from = Math.floor(wanted);
    this.read(out, from);
    if (wanted === from) return out;
    return lerp(out, out, this.read(scratch, from + 1), wanted - from);
  }

  private read(out: Vec3, tick: number): Vec3 {
    const at = (tick % HISTORY) * 3;
    return set(out, this.history[at], this.history[at + 1], this.history[at + 2]);
  }
}

const scratch = vec3();
