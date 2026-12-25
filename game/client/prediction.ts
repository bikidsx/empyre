import { flattenForward } from "../../shared/math/sphere";
import { addScaled, copy, distance, length, normalize, sub, vec3, type Vec3 } from "../../shared/math/vec3";
import { roundInput, type NetInput, type SelfView } from "../../shared/net/codec";
import type { Clock } from "../../shared/planet/clock";
import type { World } from "../../shared/planet/world";
import { ACTION_IDS, ACTIONS } from "../../shared/sim/actions";
import { TICK_DT } from "../../shared/sim/constants";
import { copyBody, createBody, createStepResult, stepBody, type Body, type StepResult } from "../../shared/sim/movement";
import { copyArms, createArms, currentSpread, stepArms, type Arms, type WeaponId } from "../../shared/sim/weapons";

interface Pending {
  input: NetInput;
  /** Where we ended up, to compare with what the server says. */
  position: Vec3;
}

export interface Fired {
  weapon: WeaponId;
  spread: number;
  shot: number;
}

/** Differences smaller than this are rounding, not a disagreement. */
const CLOSE_ENOUGH = 0.03;
/** Corrections bigger than this are a respawn or teleport. Don't slide there. */
const SNAP = 5;
const MOST_PENDING = 120;

/**
 * Moves you the instant you press a key, without waiting for the server. When
 * the server's answer arrives, this checks it. If they disagree, it starts again
 * from the server's position, replays the inputs since then, and hides the
 * difference by easing the picture across.
 */
export class Prediction {
  body: Body = createBody(vec3(0, 60, 0), vec3(1, 0, 0));
  arms: Arms = createArms();
  ready = false;
  action = 0;
  corrections = 0;
  /** Added to the drawn position, shrinking to nothing. */
  readonly offset = vec3();
  readonly result: StepResult = createStepResult();
  private readonly pending: Pending[] = [];
  /** The last input the server confirmed, and where it left us. */
  private confirmed = { seq: -1, position: vec3() };
  private seq = 0;
  private readonly partial = createBody(vec3(0, 60, 0), vec3(1, 0, 0));
  private readonly partialResult = createStepResult();
  private lastInput: NetInput | null = null;

  constructor(private readonly world: World) {}

  /** Runs one step with what's being pressed now. Returns the input to send, and any shot fired. */
  step(raw: Omit<NetInput, "seq">, clock: Clock, mayFire: boolean): { input: NetInput; fired: Fired | null } {
    const input = roundInput({ ...raw, seq: ++this.seq });
    const fired = this.apply(input, clock, mayFire, this.result);
    this.pending.push({ input, position: { ...this.body.position } });
    if (this.pending.length > MOST_PENDING) this.pending.shift();
    this.lastInput = input;
    return { input, fired };
  }

  private apply(input: NetInput, clock: Clock, mayFire: boolean, result: StepResult): Fired | null {
    const held = ACTIONS[ACTION_IDS[this.action]]?.pair === true;
    const move = held ? { ...input, moveAmount: 0, buttons: 0 } : input;
    stepBody(this.body, move, this.world, clock, TICK_DT, result);
    const spread = currentSpread(this.arms, move.buttons);
    const weapon = stepArms(this.arms, move.buttons, TICK_DT, mayFire && this.body.hopDuration === 0);
    return weapon ? { weapon, spread, shot: this.arms.shots } : null;
  }

  /** Checks a server update against what we predicted for the same input. */
  reconcile(self: SelfView, ack: number, clock: Clock, mayFire: boolean): void {
    this.action = self.action;
    while (this.pending.length > 0 && this.pending[0].input.seq < ack) this.pending.shift();
    if (this.pending[0]?.input.seq === ack) {
      this.confirmed = { seq: ack, position: this.pending.shift()!.position };
    }
    const before = { ...this.body.position };

    if (self.dead) {
      this.adopt(self);
      this.pending.length = 0;
      return;
    }
    const agrees = this.ready && this.confirmed.seq === ack && distance(this.confirmed.position, self.body.position) < CLOSE_ENOUGH &&
      this.body.hopDuration > 0 === self.body.hopDuration > 0;
    // Guns are cheap to replay and matter a lot, so always take the server's.
    copyArms(this.arms, self.arms);
    if (agrees) {
      this.replayArms(mayFire);
      return;
    }

    if (this.ready) this.corrections++;
    this.adopt(self);
    this.confirmed = { seq: ack, position: { ...self.body.position } };
    for (const step of this.pending) {
      this.apply(step.input, clock, mayFire, this.partialResult);
      copy(step.position, this.body.position);
    }
    sub(before, before, this.body.position);
    addScaled(this.offset, this.offset, before, 1);
    if (!this.ready || length(this.offset) > SNAP) copy(this.offset, vec3());
    this.ready = true;
  }

  private replayArms(mayFire: boolean): void {
    for (const { input } of this.pending) stepArms(this.arms, input.buttons, TICK_DT, mayFire && this.body.hopDuration === 0);
  }

  private adopt(self: SelfView): void {
    const { forward } = this.body;
    copyBody(this.body, self.body);
    flattenForward(this.body.forward, length(forward) > 0.1 ? forward : vec3(1, 0, 0), normalize(vec3(), this.body.position));
    copyArms(this.arms, self.arms);
  }

  /**
   * Where to draw yourself between steps. Runs a part-step ahead with the latest
   * input, so movement is smooth at any frame rate with no added delay.
   */
  drawn(out: Vec3, sinceStep: number, clock: Clock, frameSeconds: number): Vec3 {
    const fade = Math.exp(-frameSeconds * 11);
    this.offset.x *= fade;
    this.offset.y *= fade;
    this.offset.z *= fade;
    copyBody(this.partial, this.body);
    if (this.lastInput && sinceStep > 0) {
      const held = ACTIONS[ACTION_IDS[this.action]]?.pair === true;
      const input = held ? { ...this.lastInput, moveAmount: 0, buttons: 0 } : this.lastInput;
      stepBody(this.partial, input, this.world, clock, Math.min(sinceStep, TICK_DT), this.partialResult);
    }
    return addScaled(out, this.partial.position, this.offset, 1);
  }

  /** After a reconnect the server has forgotten our numbering. */
  restart(): void {
    this.pending.length = 0;
    this.seq = 0;
    this.confirmed.seq = -1;
    this.ready = false;
  }
}
