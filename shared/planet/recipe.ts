import { hash32, Rng } from "../math/rng";
import { DIALS, DIAL_IDS, LAWS, optionIndex, type Dials, type Law } from "./dials";

/** Everything needed to rebuild a planet anywhere. */
export interface Recipe {
  seed: number;
  law: Law;
  dials: Dials;
}

export const SEED_LIMIT = 2 ** 24;

/** Part of every checksum, so codes from an older format are refused. */
const CODE_VERSION = 1;

/** No I, L, O or U: they are easily misread or make rude words. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BODY_LENGTH = 11;

/**
 * Turns a recipe into a 12-character code such as `0K3M-Q9TX-2BFH`. All dials,
 * the law and the seed fit in one whole number below 2^53, so no planet needs a
 * database entry. The code is the planet.
 */
export function encodeRecipe(recipe: Recipe): string {
  let value = LAWS.indexOf(recipe.law);
  for (const dial of DIAL_IDS) {
    value = value * DIALS[dial].length + optionIndex(dial, recipe.dials[dial]);
  }
  value = value * SEED_LIMIT + recipe.seed;

  let body = "";
  for (let i = 0; i < BODY_LENGTH; i++) {
    body = ALPHABET[value % 32] + body;
    value = Math.floor(value / 32);
  }
  const code = body + checkCharacter(body);
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/** Returns null for anything that isn't a valid code. Forgives case, spaces and look-alikes. */
export function decodeRecipe(code: string): Recipe | null {
  if (code.length > 40) return null;
  const clean = code.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (clean.length !== BODY_LENGTH + 1) return null;

  let value = 0;
  for (const character of clean.slice(0, BODY_LENGTH)) {
    const digit = ALPHABET.indexOf(character);
    if (digit < 0) return null;
    value = value * 32 + digit;
  }
  if (!Number.isSafeInteger(value)) return null;
  if (checkCharacter(clean.slice(0, BODY_LENGTH)) !== clean[BODY_LENGTH]) return null;

  const seed = value % SEED_LIMIT;
  value = Math.floor(value / SEED_LIMIT);
  const dials = {} as Record<string, string>;
  for (const dial of [...DIAL_IDS].reverse()) {
    const options = DIALS[dial];
    dials[dial] = options[value % options.length].id;
    value = Math.floor(value / options.length);
  }
  if (value >= LAWS.length) return null;
  return { seed, law: LAWS[value], dials: dials as Dials };
}

function checkCharacter(body: string): string {
  let hash = CODE_VERSION;
  for (let i = 0; i < body.length; i++) hash = hash32(body.charCodeAt(i), i, 0, hash);
  return ALPHABET[hash % 32];
}

export function randomRecipe(seed: number, law: Law = "haven"): Recipe {
  const rng = new Rng(seed);
  const dials = {} as Record<string, string>;
  for (const dial of DIAL_IDS) dials[dial] = rng.pick<{ id: string }>(DIALS[dial]).id;
  return { seed: hash32(seed, 77) % SEED_LIMIT, law, dials: dials as Dials };
}

const FIRST = [
  "Old", "Little", "Saint", "Far", "Cold", "Red", "Lost", "Low", "High", "Black", "Pale", "Last", "Deep", "Wild", "Quiet", "Broken",
];
const SECOND = [
  "Marrow", "Tamsin", "Ember", "Corvo", "Juno", "Hollow", "Bishop", "Moth", "Anvil", "Kestrel", "Salt", "Orchard",
  "Lantern", "Bramble", "Tundra", "Velvet", "Cinder", "Harrow", "Mercy", "Pilot", "Saffron", "Thimble", "Wren", "Zephyr",
];

/** A stable name for a player-made planet, taken from its recipe. */
export function planetName(recipe: Recipe): string {
  const code = encodeRecipe({ ...recipe, law: "haven" });
  let hash = 11;
  for (let i = 0; i < code.length; i++) hash = hash32(code.charCodeAt(i), i, 5, hash);
  return `${FIRST[hash % FIRST.length]} ${SECOND[(hash >>> 8) % SECOND.length]}`;
}
