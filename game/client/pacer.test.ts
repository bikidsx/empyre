import { describe, expect, test } from "bun:test";
import { guessQuality, Pacer, type Pace } from "./pacer";

/** Runs at a steady speed and returns every change of pace. */
const run = (pacer: Pacer, fps: number, seconds: number) => play(pacer, () => 1000 / fps, seconds);

/** Runs on a pretend device, where each picture takes its own time to draw. */
function play(pacer: Pacer, frameMs: (pace: Pace) => number, seconds: number): Pace[] {
  const changes: Pace[] = [];
  for (let t = 0; t < seconds; ) {
    const frame = frameMs(pacer.pace) / 1000;
    t += frame;
    const pace = pacer.frame(frame);
    if (pace) changes.push({ ...pace });
  }
  return changes;
}

const COST = { low: 0.35, medium: 0.7, high: 1 };
/** Time depends on how many pixels are drawn and how much work each one is. */
const device = (msAtBest: number, floor = 16.7) => ({ level, sharpness }: Pace) => Math.max(floor, msAtBest * COST[level] * sharpness ** 2);

describe("keeping the game smooth", () => {
  test("a comfortable device is left alone", () => {
    expect(run(new Pacer({ level: "high", sharpness: 1 }), 60, 30)).toEqual([]);
  });

  test("a struggling one softens the picture first, and stops once it's smooth", () => {
    const pacer = new Pacer({ level: "high", sharpness: 1 });
    const phone = device(40);
    const changes = play(pacer, phone, 60);
    expect(changes[0].level).toBe("high");
    expect(changes[0].sharpness).toBeLessThan(1);
    expect(phone(pacer.pace)).toBeLessThan(25);
    expect(changes.length).toBeLessThan(6);
  });

  test("a weak one ends up on the simplest level", () => {
    const pacer = new Pacer({ level: "high", sharpness: 1 });
    const phone = device(110);
    play(pacer, phone, 90);
    expect(pacer.pace.level).toBe("low");
    expect(phone(pacer.pace)).toBeLessThan(25);
  });

  test("it settles: no flickering between two pictures", () => {
    for (const ms of [30, 45, 60, 80, 110, 200, 400]) {
      const pacer = new Pacer({ level: "high", sharpness: 1 });
      play(pacer, device(ms), 150);
      expect(play(pacer, device(ms), 120).length).toBeLessThanOrEqual(4);
    }
  });

  test("a phone saving its battery at 30 frames a second keeps its nice picture", () => {
    for (const level of ["low", "medium", "high"] as const) {
      const pacer = new Pacer({ level, sharpness: 1 });
      play(pacer, device(20, 33.3), 16);
      expect(pacer.pace).toEqual({ level, sharpness: 1 });
      expect(play(pacer, device(20, 33.3), 120)).toEqual([]);
      // Battery saver off again.
      play(pacer, device(20), 30);
      expect(pacer.pace).toEqual({ level, sharpness: 1 });
    }
  });

  test("if things then get much worse, it tries again", () => {
    const pacer = new Pacer({ level: "medium", sharpness: 1 });
    play(pacer, device(20, 33.3), 20);
    play(pacer, device(90, 33.3), 60);
    expect(device(90, 33.3)(pacer.pace)).toBeLessThan(device(90, 33.3)({ level: "medium", sharpness: 1 }));
  });

  test("it recovers sharpness, but never returns to a level that struggled", () => {
    const pacer = new Pacer({ level: "high", sharpness: 1 });
    play(pacer, ({ level }) => (level === "high" ? 40 : 22), 40);
    expect(pacer.pace.level).not.toBe("high");
    run(pacer, 60, 120);
    expect(pacer.pace).toEqual({ level: "medium", sharpness: 1 });
  });

  test("a hidden tab doesn't count as a slow device", () => {
    const pacer = new Pacer({ level: "medium", sharpness: 1 });
    for (let i = 0; i < 20; i++) expect(pacer.frame(5)).toBeNull();
  });

  test("someone who chose a quality keeps it", () => {
    expect(run(new Pacer({ level: "high", sharpness: 1 }, false), 15, 60)).toEqual([]);
  });

  test("first guesses suit the device", () => {
    expect(guessQuality({ touch: false, cores: 8, memory: 16 })).toBe("high");
    expect(guessQuality({ touch: true, cores: 8, memory: 6 })).toBe("medium");
    expect(guessQuality({ touch: true, cores: 8, memory: 2 })).toBe("low");
  });
});
