import { lerp, normalize, scale, length, vec3, type Vec3 } from "../../shared/math/vec3";
import type { PlayerView, Snapshot } from "../../shared/net/codec";
import { TICK_RATE } from "../../shared/sim/constants";

/** Someone else, at the moment being drawn. */
export interface Seen extends PlayerView {
  /** Metres a second, for the walk animation. */
  velocity: Vec3;
}

interface Frame {
  tick: number;
  players: Map<number, PlayerView>;
}

const KEPT = 40;
/** A jump this big between updates is a respawn or teleport, not a run. */
const TELEPORT = 6;
/** Keep someone moving this long after their last update, in ticks. */
const COAST_TICKS = 5;

/**
 * Draws other people slightly in the past, so there is always an update on
 * either side to blend between. The delay adapts: short on a good connection,
 * longer when updates arrive unevenly.
 */
export class Interpolator {
  private readonly frames: Frame[] = [];
  /** The tick being drawn. */
  private view = -1;
  private jitter = 0;
  private lastArrival = -1;
  private gapTicks = 4;

  add(snapshot: Snapshot, nowMs: number): void {
    const last = this.frames[this.frames.length - 1];
    if (last && snapshot.tick <= last.tick) return;
    if (last) {
      this.gapTicks += (snapshot.tick - last.tick - this.gapTicks) * 0.2;
      const late = Math.abs(nowMs - this.lastArrival - ((snapshot.tick - last.tick) * 1000) / TICK_RATE);
      this.jitter += (Math.min(late, 200) - this.jitter) * (late > this.jitter ? 0.25 : 0.03);
    }
    this.lastArrival = nowMs;
    this.frames.push({ tick: snapshot.tick, players: new Map(snapshot.players.map((p) => [p.id, p])) });
    if (this.frames.length > KEPT) this.frames.shift();
  }

  /** How far behind the newest update we draw, in ticks. */
  get delay(): number {
    return Math.min(16, this.gapTicks * 1.25 + (this.jitter / 1000) * TICK_RATE * 1.6 + 0.6);
  }

  /** The tick on screen, sent with every shot so the server can judge it fairly. */
  get viewTick(): number {
    return Math.max(0, this.view);
  }

  advance(dt: number, nowMs: number): void {
    const newest = this.frames[this.frames.length - 1];
    if (!newest) return;
    const sinceNewest = ((nowMs - this.lastArrival) / 1000) * TICK_RATE;
    const target = newest.tick + Math.min(sinceNewest, 20) - this.delay;
    if (this.view < 0 || Math.abs(target - this.view) > 30) {
      this.view = target;
      return;
    }
    // Run slightly fast or slow to stay on target, rather than jumping.
    const error = target - this.view;
    const rate = 1 + Math.max(-0.12, Math.min(0.12, error * 0.06));
    this.view += dt * TICK_RATE * rate;
  }

  /** Everyone at the moment being drawn. */
  sample(): Map<number, Seen> {
    const seen = new Map<number, Seen>();
    const { frames, view } = this;
    if (frames.length === 0) return seen;
    let after = frames.findIndex((frame) => frame.tick >= view);
    if (after < 0) after = frames.length - 1;
    const a = frames[Math.max(0, after - 1)];
    const b = frames[after];
    const span = Math.max(1, b.tick - a.tick);
    const t = Math.max(0, Math.min(1 + COAST_TICKS / span, (view - a.tick) / span));

    for (const [id, to] of b.players) {
      const from = a.players.get(id);
      if (!from || a === b || gap(from.position, to.position) > TELEPORT) {
        seen.set(id, { ...to, velocity: vec3() });
        continue;
      }
      // Blend along the curve, so people don't dip into the ground between updates.
      const position = lerp(vec3(), from.position, to.position, t);
      const radius = length(from.position) + (length(to.position) - length(from.position)) * t;
      scale(position, normalize(position, position), radius);
      const forward = lerp(vec3(), from.forward, to.forward, Math.min(1, t));
      const seconds = span / TICK_RATE;
      seen.set(id, {
        ...(t < 0.5 ? from : to), id, position,
        forward: length(forward) < 0.05 ? to.forward : normalize(forward, forward),
        pitch: from.pitch + (to.pitch - from.pitch) * Math.min(1, t),
        condition: to.condition,
        velocity: vec3(
          (to.position.x - from.position.x) / seconds, (to.position.y - from.position.y) / seconds, (to.position.z - from.position.z) / seconds,
        ),
      });
    }
    return seen;
  }

  reset(): void {
    this.frames.length = 0;
    this.view = -1;
  }
}

const gap = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
