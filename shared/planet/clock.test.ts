import { describe, expect, test } from "bun:test";
import { fibonacciPoint } from "../math/sphere";
import { dot, length, normalize, vec3 } from "../math/vec3";
import { OFFICIAL_PLANETS } from "./catalog";
import {
  createClock, isFrozen, isLit, localHour, nextLightChange, readClock, sunHeight, temperature, TOWN, weatherStrength,
} from "./clock";
import { DIALS, type Dials } from "./dials";
import { deriveEnvironment, type Environment } from "./environment";
import { randomRecipe } from "./recipe";

const base = OFFICIAL_PLANETS[0].recipe;
const env = (dials: Partial<Dials> = {}, seed = 5): Environment =>
  deriveEnvironment({ ...base, seed, dials: { ...base.dials, ...dials } });

/** A time when the town's clock reads this phase. */
const at = (e: Environment, phase: number, day = 10) => (day + phase - e.dayOffset) * e.dayLength;

describe("day and night", () => {
  test("the town is dark at midnight and bright at noon", () => {
    const e = env();
    expect(isLit(readClock(createClock(), e, at(e, 0)), TOWN)).toBe(false);
    expect(sunHeight(readClock(createClock(), e, at(e, 0.5)), TOWN)).toBeGreaterThan(0.9);
  });

  test("half of the planet is always dark", () => {
    const e = env();
    const p = vec3();
    for (const phase of [0, 0.2, 0.5, 0.9]) {
      const clock = readClock(createClock(), e, at(e, phase));
      let lit = 0;
      for (let i = 0; i < 4000; i++) if (isLit(clock, fibonacciPoint(p, i, 4000))) lit++;
      expect(lit / 4000).toBeCloseTo(0.5, 1);
    }
  });

  test("a standard day lasts 24 real minutes", () => {
    const e = env({ day: "standard" });
    const a = readClock(createClock(), e, 1_000_000);
    const b = readClock(createClock(), e, 1_000_000 + 24 * 60_000);
    expect(b.phase).toBeCloseTo(a.phase, 9);
    expect(b.day).toBe(a.day + 1);
  });

  test("you can outwalk sunset on a standard planet", () => {
    const e = env();
    const metresPerSecond = (2 * Math.PI * e.radius) / (e.dayLength / 1000);
    expect(metresPerSecond).toBeCloseTo(0.26, 2);
  });

  test("endless day and night never change in town", () => {
    for (let phase = 0; phase < 1; phase += 0.1) {
      const day = env({ day: "endless-day" });
      const night = env({ day: "endless-night" });
      expect(isLit(readClock(createClock(), day, at(day, phase)), TOWN)).toBe(true);
      expect(isLit(readClock(createClock(), night, at(night, phase)), TOWN)).toBe(false);
    }
  });

  test("twin suns leave much less of the planet dark", () => {
    const e = env({ sun: "twin" });
    const clock = readClock(createClock(), e, at(e, 0.3));
    const p = vec3();
    let dark = 0;
    for (let i = 0; i < 4000; i++) if (!isLit(clock, fibonacciPoint(p, i, 4000))) dark++;
    expect(dark / 4000).toBeLessThan(0.25);
    expect(dark).toBeGreaterThan(0);
  });

  test("the sun direction is always one unit long", () => {
    const e = env({ sun: "twin" });
    for (let i = 0; i < 50; i++) {
      const clock = readClock(createClock(), e, i * 77_777);
      expect(length(clock.sun)).toBeCloseTo(1, 9);
      expect(length(clock.secondSun)).toBeCloseTo(1, 9);
    }
  });

  test("the local hour is noon under the sun and differs around the planet", () => {
    const e = env();
    const clock = readClock(createClock(), e, at(e, 0.5));
    expect(localHour(e, clock, TOWN)).toBeCloseTo(12, 6);
    expect(localHour(e, clock, normalize(vec3(), vec3(0, 0.2, -1)))).toBeCloseTo(0, 6);
    expect(localHour(e, clock, vec3(1, 0, 0))).toBeCloseTo(6, 6);
  });
});

describe("next sunset", () => {
  test("the predicted moment is when the light really changes", () => {
    const p = vec3();
    for (const sun of ["yellow", "twin"] as const) {
      const e = env({ sun });
      for (let i = 0; i < 200; i++) {
        fibonacciPoint(p, i, 200);
        const now = 5_000_000 + i * 12_345;
        const change = nextLightChange(e, now, p);
        if (!change) continue;
        const before = isLit(readClock(createClock(), e, now + change.inMs - 500), p);
        const after = isLit(readClock(createClock(), e, now + change.inMs + 500), p);
        expect(before).toBe(change.to === "dark");
        expect(after).toBe(change.to === "light");
      }
    }
  });

  test("there is none at the pole or under a fixed sun", () => {
    expect(nextLightChange(env(), 0, vec3(0, 1, 0))).toBeNull();
    expect(nextLightChange(env({ day: "endless-day" }), 0, TOWN)).toBeNull();
  });
});

describe("Blood Moon", () => {
  test("comes every 7th night and lasts from dusk to dawn", () => {
    const e = env();
    const isBlood = (day: number, phase: number) => readClock(createClock(), e, at(e, phase, day)).bloodMoon;
    expect(isBlood(13, 0.8)).toBe(true);
    expect(isBlood(14, 0.1)).toBe(true);
    expect(isBlood(14, 0.3)).toBe(false);
    expect(isBlood(14, 0.8)).toBe(false);
    expect(isBlood(20, 0.8)).toBe(true);
    let nights = 0;
    for (let day = 0; day < 70; day++) if (isBlood(day, 0.9)) nights++;
    expect(nights).toBe(10);
  });
});

describe("temperature and ice", () => {
  test("on a cold planet the sea freezes on the dark side and thaws in the sun", () => {
    const e = env({ heat: "cold" });
    expect(isFrozen(e, readClock(createClock(), e, at(e, 0)), TOWN)).toBe(true);
    expect(isFrozen(e, readClock(createClock(), e, at(e, 0.5)), TOWN)).toBe(false);
  });

  test("only water freezes", () => {
    const e = env({ heat: "frozen", liquid: "lava" });
    expect(isFrozen(e, readClock(createClock(), e, at(e, 0)), TOWN)).toBe(false);
  });

  test("noon is warmer than midnight, most of all with no air", () => {
    const swing = (air: Dials["air"]) => {
      const e = env({ air });
      return temperature(e, readClock(createClock(), e, at(e, 0.5)), TOWN) -
        temperature(e, readClock(createClock(), e, at(e, 0)), TOWN);
    };
    expect(swing("clear")).toBeGreaterThan(10);
    expect(swing("none")).toBeGreaterThan(swing("clear"));
  });
});

describe("the ten special mixes", () => {
  const has = (dials: Partial<Dials>, id: string) => env(dials).traits.some((trait) => trait.id === id);

  test("1. cold + water: the sea freezes at night", () => {
    expect(has({ heat: "cold", liquid: "water" }, "night-ice")).toBe(true);
    expect(has({ heat: "hot", liquid: "water" }, "night-ice")).toBe(false);
  });
  test("2. hot + water: steam at noon", () => {
    expect(env({ heat: "hot", liquid: "water" }).steamAtNoon).toBe(true);
    expect(env({ heat: "mild", liquid: "water" }).steamAtNoon).toBe(false);
  });
  test("3. feather gravity + gale: gliding", () => {
    expect(env({ gravity: "feather", wind: "gale" }).canGlide).toBe(true);
    expect(env({ gravity: "feather", wind: "breeze" }).canGlide).toBe(false);
  });
  test("4. heavy gravity + canyons: falls hurt", () => {
    expect(env({ gravity: "heavy", land: "canyons" }).safeLandingSpeed).toBeLessThan(20);
    expect(env({ gravity: "heavy", land: "plains" }).safeLandingSpeed).toBe(Infinity);
  });
  test("5. lava + endless night: lava is the light", () => {
    expect(has({ liquid: "lava", day: "endless-night" }, "lava-light")).toBe(true);
  });
  test("6. slime + light gravity: trampolines", () => {
    expect(has({ liquid: "slime", gravity: "light" }, "trampolines")).toBe(true);
    expect(has({ liquid: "slime", gravity: "heavy" }, "trampolines")).toBe(false);
  });
  test("7. lightning + thick air: strikes the highest person", () => {
    expect(env({ weather: "lightning", air: "thick" }).lightningHuntsHighest).toBe(true);
    expect(env({ weather: "lightning", air: "clear" }).lightningHuntsHighest).toBe(false);
  });
  test("8. no air: no weather, no wind, almost no sound", () => {
    const e = env({ air: "none", weather: "rain", wind: "gale" });
    expect(e.weather).toBe("calm");
    expect(e.windForce).toBe(0);
    expect(e.soundCarry).toBeLessThan(0.2);
    expect(env({ air: "none", weather: "meteors" }).weather).toBe("meteors");
  });
  test("9. black hole: gravity cuts out for 10 seconds at noon", () => {
    const e = env({ sun: "black-hole" });
    const noon = at(e, 0.5);
    const scale = (ms: number) => readClock(createClock(), e, ms).gravityScale;
    expect(scale(noon - 100)).toBe(1);
    expect(scale(noon + 5_000)).toBe(0);
    expect(scale(noon + 10_100)).toBe(1);
  });
  test("10. toxic air + jungle: plants clean the air", () => {
    expect(env({ air: "toxic", life: "jungle" }).plantsCleanAir).toBe(true);
    expect(env({ air: "toxic", life: "jungle" }).shieldRecharges).toBe(true);
    expect(env({ air: "toxic", life: "barren" }).shieldRecharges).toBe(false);
  });
});

test("every option of every dial gives usable numbers", () => {
  for (const [dial, options] of Object.entries(DIALS)) {
    for (const option of options) {
      const e = env({ [dial]: option.id });
      expect(e.radius).toBeGreaterThan(0);
      expect(e.gravity).toBeGreaterThan(0);
      expect(e.fog).toBeLessThanOrEqual(1);
    }
  }
  for (let i = 0; i < 300; i++) {
    const e = deriveEnvironment(randomRecipe(i));
    const clock = readClock(createClock(), e, i * 98_765);
    expect(Number.isFinite(dot(clock.sun, TOWN))).toBe(true);
  }
});

test("weather strength stays between 0.3 and 1", () => {
  for (let i = 0; i < 2000; i++) {
    const s = weatherStrength(i * 3_333);
    expect(s).toBeGreaterThanOrEqual(0.29);
    expect(s).toBeLessThanOrEqual(1.001);
  }
});
