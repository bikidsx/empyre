import type { Law } from "./dials";
import { decodeRecipe, encodeRecipe, planetName, type Recipe } from "./recipe";

export type Landmark = "letters" | "arena" | "lighthouse" | null;

/** A planet you can visit: its recipe plus what stands on it. */
export interface PlanetSpec {
  /** Used in links and to pick the room. */
  id: string;
  name: string;
  recipe: Recipe;
  landmark: Landmark;
  /** How many people the room may hold. Never above 50. */
  capacity: number;
  /** Bots keep the place moving until this many people have arrived. */
  crowd: number;
  /** One line shown before landing. */
  pitch: string;
}

/** Nobody can change this from a planet's settings. */
export const PLANET_CAPACITY = 50;
/** The free-for-all size from the game plan. */
export const DEATHMATCH_CAPACITY = 16;

const LAW_PITCH: Record<Law, string> = {
  haven: "No weapons here. Talk, dance, explore.",
  wild: "Daylight protects you. The dark side doesn't.",
  warzone: "First to 25 kills.",
};

export const OFFICIAL_PLANETS: readonly PlanetSpec[] = [
  {
    id: "first-light",
    name: "First Light",
    landmark: "letters",
    capacity: PLANET_CAPACITY,
    crowd: 14,
    pitch: LAW_PITCH.haven,
    recipe: {
      seed: 1207,
      law: "haven",
      dials: {
        size: "planet", gravity: "light", day: "standard", sun: "yellow", air: "clear", heat: "mild",
        land: "islands", liquid: "water", weather: "calm", wind: "breeze", life: "meadow", sky: "moon",
      },
    },
  },
  {
    id: "halfdark",
    name: "Halfdark",
    landmark: "lighthouse",
    capacity: PLANET_CAPACITY,
    crowd: 14,
    pitch: LAW_PITCH.wild,
    recipe: {
      seed: 40961,
      law: "wild",
      dials: {
        size: "planet", gravity: "normal", day: "short", sun: "red-dwarf", air: "clear", heat: "cold",
        land: "canyons", liquid: "water", weather: "calm", wind: "breeze", life: "crystals", sky: "rings",
      },
    },
  },
  {
    id: "crater-nine",
    name: "Crater Nine",
    landmark: "arena",
    capacity: DEATHMATCH_CAPACITY,
    crowd: 8,
    pitch: LAW_PITCH.warzone,
    recipe: {
      seed: 9009,
      law: "warzone",
      dials: {
        size: "moonlet", gravity: "light", day: "short", sun: "blue-giant", air: "none", heat: "scorched",
        land: "craters", liquid: "lava", weather: "calm", wind: "still", life: "barren", sky: "aurora",
      },
    },
  },
];

/** Finds a planet from a link: an official name or a recipe code. */
export function resolvePlanet(ref: string): PlanetSpec | null {
  const official = OFFICIAL_PLANETS.find((planet) => planet.id === ref);
  if (official) return official;
  const recipe = decodeRecipe(ref);
  return recipe ? customPlanet(recipe) : null;
}

export function customPlanet(recipe: Recipe): PlanetSpec {
  const fight = recipe.law === "warzone";
  return {
    id: encodeRecipe(recipe),
    name: planetName(recipe),
    recipe,
    landmark: fight ? "arena" : recipe.law === "wild" ? "lighthouse" : null,
    capacity: fight ? DEATHMATCH_CAPACITY : PLANET_CAPACITY,
    crowd: 8,
    pitch: LAW_PITCH[recipe.law],
  };
}
