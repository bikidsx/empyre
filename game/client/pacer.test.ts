import { describe, expect, test } from "bun:test";
import { guessQuality, Pacer } from "./pacer";

/** Runs at a steady speed and returns every change of pace. */
const run = (pacer: Pacer, fps: number, seconds: number) => {
  const changes = [];
  for (let t = 0; t < seconds; t += 1 / fps) {
    const pace = pacer.frame(1 / fps);
    if (pace) changes.push({ ...pace });
  }
  return changes;
};

describe("keeping the game smooth", () => {
  test("a comfortable device is left alone", () => {
    expect(run(new Pacer({ level: "high", sharpness: 1 }), 60, 30)).toEqual([]);
  });

  test("a struggling one softens the picture first, then drops a level", () => {
    const changes = run(new Pacer({ level: "high", sharpness: 1 }), 24, 40);
    expect(changes[0]).toMatchObject({ level: "high" });
    expect(changes[0].sharpness).toBeLessThan(1);
    expect(changes.at(-1)!.level).toBe("low");
  });

  test("it recovers sharpness, but never returns to a level that struggled", () => {
    const pacer = new Pacer({ level: "high", sharpness: 1 });
    while (pacer.pace.level === "high") run(pacer, 24, 2);
    expect(pacer.pace.level).toBe("medium");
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
