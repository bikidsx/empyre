import { hash01 } from "../math/rng";
import type { Dials } from "./dials";
import type { Recipe } from "./recipe";

/**
 * Turns the dials into the numbers the game runs on, and works out what happens
 * when two dials meet. The browser and the server both read this, so a rule
 * added here is true for everyone.
 */

export type Liquid = Dials["liquid"];
export type Weather = Dials["weather"];

export type TraitId =
  | "night-ice" | "noon-steam" | "gliding" | "hard-falls" | "lava-light" | "trampolines"
  | "tall-target" | "silence" | "gravity-pulse" | "jungle-air" | "toxic-air" | "deadly-sea" | "slime-bounce";

export interface Trait {
  id: TraitId;
  text: string;
}

export interface Environment {
  /** Metres from the centre to average ground. */
  radius: number;
  /** Terrain grid cells along each of the six faces. */
  grid: number;
  /** m/s², always towards the centre. */
  gravity: number;
  /** Real milliseconds in one day. Endless day and night still count time for the Blood Moon. */
  dayLength: number;
  fixedSun: "day" | "night" | null;
  twinSuns: boolean;
  blackHole: boolean;
  /** Tilt of the sun's path, as sine and cosine. */
  tiltSin: number;
  tiltCos: number;
  /** Shifts the clock so planets aren't all at the same hour. 0 to 1. */
  dayOffset: number;
  /** °C at sunset, and how far noon and midnight move away from it. */
  baseTemperature: number;
  temperatureSwing: number;
  liquid: Liquid;
  weather: Weather;
  hasAir: boolean;
  /** Sideways push on anyone in the air, m/s². */
  windForce: number;
  canGlide: boolean;
  /** Landing faster than this hurts. Infinity when falls are harmless. */
  safeLandingSpeed: number;
  /** Damage each second while touching the liquid, where weapons are allowed. */
  liquidDamage: number;
  shieldRecharges: boolean;
  /** With toxic air, shields still recharge near jungle plants. */
  plantsCleanAir: boolean;
  /** Lightning looks for whoever is highest instead of striking at random. */
  lightningHuntsHighest: boolean;
  /** 0 = clear, 1 = can't see your hand. */
  fog: number;
  steamAtNoon: boolean;
  /** 0 to 1. How well sound carries. */
  soundCarry: number;
  traits: Trait[];
}

const MINUTE = 60_000;

const SIZE = {
  moonlet: { radius: 40, grid: 40 },
  planet: { radius: 60, grid: 56 },
  giant: { radius: 100, grid: 80 },
} as const;

const GRAVITY = { feather: 3, light: 6, normal: 10, heavy: 16 } as const;

const DAY_LENGTH = {
  short: 12 * MINUTE,
  standard: 24 * MINUTE,
  long: 48 * MINUTE,
  "endless-day": 24 * MINUTE,
  "endless-night": 24 * MINUTE,
} as const;

const HEAT = { frozen: -30, cold: -3, mild: 16, hot: 34, scorched: 62 } as const;

/** Thin air can't hold heat, so nights there are far colder. */
const SWING = { none: 45, thin: 22, clear: 12, thick: 6, toxic: 10 } as const;

const FOG = { none: 0, thin: 0.06, clear: 0.14, thick: 0.4, toxic: 0.34 } as const;

const LIQUID_DAMAGE = { dry: 0, water: 0, lava: 45, acid: 18, slime: 0 } as const;

const WIND = { still: 0, breeze: 0.8, gale: 5 } as const;

export function deriveEnvironment(recipe: Recipe): Environment {
  const { dials, seed } = recipe;
  const hasAir = dials.air !== "none";
  // Weather and wind need air to happen in. Meteors fall from space, so they don't.
  const weather: Weather = hasAir || dials.weather === "meteors" ? dials.weather : "calm";
  const wind = hasAir ? dials.wind : "still";
  const gravity = GRAVITY[dials.gravity];
  const tilt = 0.08 + hash01(seed, 1) * 0.22;
  const isWater = dials.liquid === "water";
  const baseTemperature = HEAT[dials.heat];
  const temperatureSwing = SWING[dials.air];

  const canGlide = dials.gravity === "feather" && wind === "gale";
  const hardFalls = dials.gravity === "heavy" && dials.land === "canyons";
  const steamAtNoon = isWater && hasAir && (dials.heat === "hot" || dials.heat === "scorched");
  const freezesAtNight = isWater && baseTemperature - temperatureSwing < 0;
  const thawsByDay = baseTemperature + temperatureSwing > 0;
  const lowGravity = dials.gravity === "feather" || dials.gravity === "light";
  const plantsCleanAir = dials.air === "toxic" && dials.life === "jungle";
  const lightningHuntsHighest = weather === "lightning" && dials.air === "thick";

  const traits: Trait[] = [];
  const add = (when: boolean, id: TraitId, text: string) => {
    if (when) traits.push({ id, text });
  };
  add(freezesAtNight && thawsByDay, "night-ice", "The sea freezes in the dark and melts under you at sunrise.");
  add(freezesAtNight && !thawsByDay, "night-ice", "The sea is frozen solid, day and night.");
  add(steamAtNoon, "noon-steam", "The sea boils off into thick steam around noon.");
  add(canGlide, "gliding", "Hold jump to ride the wind.");
  add(hardFalls, "hard-falls", "Falls hurt, and rockets drop short.");
  add(dials.liquid === "lava" && dials.day === "endless-night", "lava-light", "Lava is the only light. Stand near it and you're seen.");
  add(dials.liquid === "slime" && lowGravity, "trampolines", "Every pool is a trampoline.");
  add(dials.liquid === "slime" && !lowGravity, "slime-bounce", "Slime bounces you back out.");
  add(lightningHuntsHighest, "tall-target", "Lightning strikes whoever stands highest.");
  add(!hasAir, "silence", "No air, so there's no weather and barely any sound.");
  add(dials.sun === "black-hole", "gravity-pulse", "Gravity cuts out for 10 seconds every noon.");
  add(plantsCleanAir, "jungle-air", "Shields only recharge near jungle plants.");
  add(dials.air === "toxic" && !plantsCleanAir, "toxic-air", "Toxic air stops shields recharging.");
  add(dials.liquid === "lava" || dials.liquid === "acid", "deadly-sea", `Stay out of the ${dials.liquid}.`);

  return {
    ...SIZE[dials.size],
    gravity,
    dayLength: DAY_LENGTH[dials.day],
    fixedSun: dials.day === "endless-day" ? "day" : dials.day === "endless-night" ? "night" : null,
    twinSuns: dials.sun === "twin",
    blackHole: dials.sun === "black-hole",
    tiltSin: tilt,
    tiltCos: Math.sqrt(1 - tilt * tilt),
    dayOffset: hash01(seed, 2),
    baseTemperature,
    temperatureSwing,
    liquid: dials.liquid,
    weather,
    hasAir,
    windForce: WIND[wind],
    canGlide,
    safeLandingSpeed: hardFalls ? 13 : Infinity,
    liquidDamage: LIQUID_DAMAGE[dials.liquid],
    shieldRecharges: dials.air !== "toxic" || plantsCleanAir,
    plantsCleanAir,
    lightningHuntsHighest,
    fog: Math.min(1, FOG[dials.air] + (weather === "fog" ? 0.5 : weather === "sandstorm" ? 0.35 : 0)),
    steamAtNoon,
    soundCarry: hasAir ? (dials.air === "thin" ? 0.7 : 1) : 0.12,
    traits,
  };
}
