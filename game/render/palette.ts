import type { Dials } from "../../shared/planet/dials";
import type { Recipe } from "../../shared/planet/recipe";

/** Linear red, green, blue. */
export type Rgb = [number, number, number];

/** Everything about a planet's colours, chosen from its dials. */
export interface Palette {
  /** Ground from the shore up to the peaks, then bare cliffs. */
  shore: Rgb;
  ground: Rgb;
  peak: Rgb;
  cliff: Rgb;
  leaf: Rgb;
  leafAlt: Rgb;
  accent: Rgb;
  zenith: Rgb;
  horizon: Rgb;
  dusk: Rgb;
  nightZenith: Rgb;
  nightHorizon: Rgb;
  sun: Rgb;
  sunDisc: Rgb;
  ambientDay: number;
  ambientNight: Rgb;
  moon: Rgb;
  sea: Rgb;
  seaDeep: Rgb;
  /** Light the liquid gives off by itself. */
  seaGlow: Rgb;
  lamp: Rgb;
  /** Stones of the town square. */
  paving: Rgb;
}

/** Turns a familiar #rrggbb colour into the linear light the shaders work in. */
export function rgb(hex: string, gain = 1): Rgb {
  const channel = (at: number) => {
    const s = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * gain;
  };
  return [channel(1), channel(3), channel(5)];
}

export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

type Ground = Record<"shore" | "ground" | "peak" | "cliff", string>;

const GROUND: Record<Dials["heat"], Ground> = {
  frozen: { shore: "#a9c3cf", ground: "#d8e6ec", peak: "#f7fbfd", cliff: "#6d8797" },
  cold: { shore: "#7d8f8d", ground: "#6f8a80", peak: "#d5e0de", cliff: "#4c5b66" },
  mild: { shore: "#ecd3a0", ground: "#86a352", peak: "#5f8a4c", cliff: "#94765a" },
  hot: { shore: "#f1cd86", ground: "#dc9f52", peak: "#c27a3c", cliff: "#97502f" },
  scorched: { shore: "#3a2e30", ground: "#6a5350", peak: "#96705d", cliff: "#3b3036" },
};

/** What grows there changes the colour of the soil, unless it's too hot or cold for plants. */
const SOIL: Partial<Record<Dials["life"], { ground: string; peak: string; strength: number }>> = {
  meadow: { ground: "#7ba24a", peak: "#4f8447", strength: 0.8 },
  jungle: { ground: "#4f7a3c", peak: "#2f5f3c", strength: 0.85 },
  mushrooms: { ground: "#4c7a70", peak: "#355f58", strength: 0.8 },
  crystals: { ground: "#4d6a78", peak: "#7d97a0", strength: 0.6 },
  haunted: { ground: "#5a5f45", peak: "#454936", strength: 0.75 },
};

const LEAF: Record<Dials["life"], [leaf: string, alt: string, accent: string]> = {
  barren: ["#8a8f7a", "#777c68", "#d9b36c"],
  meadow: ["#3f8a45", "#8fae3e", "#ff7a5c"],
  jungle: ["#1f7d43", "#57a63c", "#ffb03a"],
  mushrooms: ["#e2603d", "#f0a13c", "#ffe3b8"],
  crystals: ["#58e0e8", "#ff7dab", "#d8fbff"],
  haunted: ["#4a4038", "#6b5c4c", "#ffa632"],
};

interface Sky {
  zenith: string;
  horizon: string;
  dusk: string;
  sun: string;
  gain: number;
}

const SUN: Record<Dials["sun"], Sky> = {
  yellow: { zenith: "#2c78cf", horizon: "#bfe2f0", dusk: "#ff8436", sun: "#fff1d2", gain: 1.28 },
  "red-dwarf": { zenith: "#6d3a4a", horizon: "#eb9c74", dusk: "#ff4a26", sun: "#ffb48c", gain: 1.25 },
  "blue-giant": { zenith: "#2348b8", horizon: "#c4e6ff", dusk: "#62c8f2", sun: "#e4f1ff", gain: 1.42 },
  twin: { zenith: "#c9803a", horizon: "#ffe2a6", dusk: "#ff6a4a", sun: "#ffe7b8", gain: 0.95 },
  "black-hole": { zenith: "#17131c", horizon: "#5a3527", dusk: "#ff9a4a", sun: "#ffc491", gain: 0.95 },
};

const SEA: Record<Dials["liquid"], [surface: string, deep: string, glow: string, gain: number]> = {
  dry: ["#000000", "#000000", "#000000", 0],
  water: ["#2aa6b8", "#0c4a72", "#000000", 0],
  lava: ["#ff6a1a", "#b3200a", "#ff5a14", 2.4],
  acid: ["#b6e23a", "#5f9a1c", "#a6e02c", 0.7],
  slime: ["#ff7fb0", "#c93a7e", "#ff6fa6", 0.28],
};

export function choosePalette(recipe: Recipe): Palette {
  const { dials } = recipe;
  const base = GROUND[dials.heat];
  const soil = SOIL[dials.life];
  const fertile = dials.heat === "frozen" ? 0.12 : dials.heat === "scorched" ? 0.3 : 1;
  const [leaf, leafAlt, accent] = LEAF[dials.life];
  const sky = SUN[dials.sun];
  const [sea, seaDeep, seaGlow, glowGain] = SEA[dials.liquid];

  let ground = rgb(base.ground);
  let peak = rgb(base.peak);
  if (soil) {
    ground = mixRgb(ground, rgb(soil.ground), soil.strength * fertile);
    peak = mixRgb(peak, rgb(soil.peak), soil.strength * fertile * 0.8);
  }
  if (dials.land === "ruins") {
    ground = mixRgb(ground, rgb("#6f6d6b"), 0.55);
    peak = mixRgb(peak, rgb("#8a8884"), 0.55);
  }

  let zenith = rgb(sky.zenith);
  let horizon = rgb(sky.horizon);
  let dusk = rgb(sky.dusk, 1.05);
  let ambientDay = 0.5;
  switch (dials.air) {
    case "none":
      zenith = rgb("#020206");
      horizon = rgb("#05060d");
      dusk = mixRgb(horizon, dusk, 0.12);
      ambientDay = 0.2;
      break;
    case "thin":
      zenith = mixRgb(zenith, rgb("#05060f"), 0.6);
      horizon = mixRgb(horizon, rgb("#10162a"), 0.25);
      break;
    case "thick":
      zenith = mixRgb(zenith, horizon, 0.45);
      break;
    case "toxic":
      zenith = mixRgb(zenith, rgb("#6d8a24"), 0.7);
      horizon = mixRgb(horizon, rgb("#d3d462"), 0.75);
      dusk = mixRgb(dusk, rgb("#e6b422"), 0.5);
      break;
  }

  const warmSea = dials.liquid === "water" && (dials.heat === "hot" || dials.heat === "scorched");
  return {
    shore: rgb(base.shore), ground, peak, cliff: rgb(base.cliff),
    leaf: rgb(leaf), leafAlt: rgb(leafAlt), accent: rgb(accent),
    zenith, horizon, dusk,
    // Nights keep a hint of the day's colour, so each planet's dark is its own.
    nightZenith: mixRgb(rgb("#04070f"), zenith, 0.03),
    nightHorizon: mixRgb(rgb("#0d1a2b"), horizon, 0.035),
    sun: rgb(sky.sun, sky.gain),
    sunDisc: rgb(sky.sun, 6),
    ambientDay,
    ambientNight: mixRgb(rgb("#3a5878", dials.air === "none" ? 1.25 : 1), horizon, 0.05),
    moon: dials.liquid === "lava" && dials.day === "endless-night" ? rgb("#6f8fb8", 0.12) : rgb("#8fb2da", 0.6),
    sea: warmSea ? rgb("#35b89c") : rgb(sea),
    seaDeep: warmSea ? rgb("#127a72") : rgb(seaDeep),
    seaGlow: rgb(seaGlow, glowGain),
    lamp: rgb("#ffb45e", 1.5),
    paving: mixRgb(rgb("#c9b89c"), rgb(base.cliff), dials.heat === "scorched" ? 0.7 : 0.25),
  };
}
