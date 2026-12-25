import type { QualityLevel } from "../render/stage";

export interface Pace {
  level: QualityLevel;
  /** 0.6 to 1. How sharp the picture is within the level. */
  sharpness: number;
}

const LEVELS: QualityLevel[] = ["low", "medium", "high"];
/** Slower than about 40 frames a second for a while means the picture is too demanding. */
const TOO_SLOW_MS = 25;
/** Comfortably above 55 a second, there may be room to spare. */
const FAST_MS = 18;
const WINDOW_SECONDS = 1.6;
const SLOW_WINDOWS = 2;
const FAST_WINDOWS = 6;
const SHARPNESS_STEP = 0.14;
const LEAST_SHARP = 0.58;

/** A simpler picture must cut frame times by this much to be worth it. */
const WORTHWHILE = 0.92;
/** After giving up on simpler pictures, try again only if things get this much worse. */
const MUCH_WORSE = 1.3;

/**
 * Keeps the game smooth. When frames take too long it softens the picture a
 * little, then drops to a simpler level. It goes back up slowly and never
 * returns to a level that has already struggled, so it can't flicker between two.
 *
 * Sometimes the picture isn't the problem: a phone saving its battery shows 30
 * frames a second whatever is drawn. So if softening didn't help, it tries the
 * simplest picture once, and if that doesn't help either, puts everything back.
 */
export class Pacer {
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private ceiling: number;
  /** What things were like before the last step down. */
  private before: { pace: Pace; ceiling: number; average: number } | null = null;
  private probing = false;
  /** Frame time that no simpler picture could improve. */
  private stuckAt = 0;
  fps = 60;

  constructor(public pace: Pace, private readonly automatic = true) {
    this.ceiling = LEVELS.indexOf(pace.level);
  }

  /** Call every frame. Returns the new pace when it should change, or null. */
  frame(seconds: number): Pace | null {
    // A pause, such as a hidden tab, says nothing about speed.
    if (seconds > 0.4) {
      this.elapsed = this.frames = 0;
      return null;
    }
    this.elapsed += seconds;
    this.frames++;
    if (this.elapsed < WINDOW_SECONDS) return null;
    const average = (this.elapsed / this.frames) * 1000;
    this.fps = Math.round(1000 / average);
    this.elapsed = this.frames = 0;
    if (!this.automatic) return null;

    this.slow = average > TOO_SLOW_MS ? this.slow + 1 : 0;
    this.fast = average < FAST_MS ? this.fast + 1 : 0;
    if (this.slow === 0) {
      this.before = null;
      this.probing = false;
      this.stuckAt = 0;
    }
    if (this.slow >= SLOW_WINDOWS) {
      this.slow = 0;
      return this.struggle(average);
    }
    if (this.fast >= FAST_WINDOWS) {
      this.fast = 0;
      return this.raise();
    }
    return null;
  }

  private struggle(average: number): Pace | null {
    if (this.stuckAt > 0 && average < this.stuckAt * MUCH_WORSE) return null;
    const helped = !this.before || average < this.before.average * WORTHWHILE;
    if (helped) {
      const now = { pace: this.pace, ceiling: this.ceiling, average };
      const next = this.lower();
      this.before = next ? now : null;
      this.probing = false;
      if (!next) this.stuckAt = average;
      return next;
    }
    if (!this.probing) {
      this.probing = true;
      const { level, sharpness } = this.pace;
      if (level !== LEVELS[0] || sharpness > LEAST_SHARP + 0.01) {
        this.ceiling = Math.max(0, LEVELS.indexOf(this.before!.pace.level) - 1);
        return (this.pace = { level: LEVELS[0], sharpness: LEAST_SHARP });
      }
    }
    // Even the simplest picture is no faster, so a nicer one costs nothing.
    const { pace, ceiling } = this.before!;
    this.stuckAt = this.before!.average;
    this.before = null;
    this.probing = false;
    this.ceiling = ceiling;
    return (this.pace = pace);
  }

  private lower(): Pace | null {
    const { level, sharpness } = this.pace;
    if (sharpness > LEAST_SHARP + 0.01) {
      return (this.pace = { level, sharpness: Math.max(LEAST_SHARP, sharpness - SHARPNESS_STEP) });
    }
    const at = LEVELS.indexOf(level);
    if (at === 0) return null;
    this.ceiling = at - 1;
    return (this.pace = { level: LEVELS[at - 1], sharpness: 1 });
  }

  private raise(): Pace | null {
    const { level, sharpness } = this.pace;
    if (sharpness < 1) return (this.pace = { level, sharpness: Math.min(1, sharpness + SHARPNESS_STEP) });
    const at = LEVELS.indexOf(level);
    if (at >= this.ceiling) return null;
    return (this.pace = { level: LEVELS[at + 1], sharpness: 0.86 });
  }
}

/** A starting point. The pacer adjusts it within a few seconds. */
export function guessQuality(device: { touch: boolean; cores: number; memory: number }): QualityLevel {
  if (device.memory <= 3 || device.cores <= 2) return "low";
  return device.touch ? "medium" : "high";
}
