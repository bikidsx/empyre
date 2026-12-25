/**
 * The 12 dials that make a planet. `word` is how the option reads inside the
 * Mixer's sentence. Never reorder or remove options: shared planet codes store
 * their position. Adding to the end of a list also changes codes, so that needs
 * a new code version.
 */
export const DIALS = {
  size: [
    { id: "moonlet", word: "tiny" },
    { id: "planet", word: "round" },
    { id: "giant", word: "giant" },
  ],
  gravity: [
    { id: "feather", word: "feather" },
    { id: "light", word: "light" },
    { id: "normal", word: "normal" },
    { id: "heavy", word: "heavy" },
  ],
  day: [
    { id: "short", word: "a 12-minute day" },
    { id: "standard", word: "a 24-minute day" },
    { id: "long", word: "a 48-minute day" },
    { id: "endless-day", word: "endless day" },
    { id: "endless-night", word: "endless night" },
  ],
  sun: [
    { id: "yellow", word: "a yellow sun" },
    { id: "red-dwarf", word: "a red dwarf" },
    { id: "blue-giant", word: "a blue giant" },
    { id: "twin", word: "twin suns" },
    { id: "black-hole", word: "a black hole" },
  ],
  air: [
    { id: "none", word: "no" },
    { id: "thin", word: "thin" },
    { id: "clear", word: "clear" },
    { id: "thick", word: "thick" },
    { id: "toxic", word: "toxic" },
  ],
  heat: [
    { id: "frozen", word: "frozen" },
    { id: "cold", word: "cold" },
    { id: "mild", word: "mild" },
    { id: "hot", word: "hot" },
    { id: "scorched", word: "scorched" },
  ],
  land: [
    { id: "plains", word: "plains" },
    { id: "dunes", word: "dunes" },
    { id: "canyons", word: "canyons" },
    { id: "craters", word: "craters" },
    { id: "islands", word: "islands" },
    { id: "ruins", word: "ruined streets" },
  ],
  liquid: [
    { id: "dry", word: "dry seabeds" },
    { id: "water", word: "water" },
    { id: "lava", word: "lava" },
    { id: "acid", word: "acid" },
    { id: "slime", word: "slime" },
  ],
  weather: [
    { id: "calm", word: "calm skies" },
    { id: "rain", word: "rain" },
    { id: "fog", word: "fog" },
    { id: "lightning", word: "lightning" },
    { id: "sandstorm", word: "sandstorms" },
    { id: "meteors", word: "meteors" },
  ],
  wind: [
    { id: "still", word: "no wind" },
    { id: "breeze", word: "a breeze" },
    { id: "gale", word: "gales" },
  ],
  life: [
    { id: "barren", word: "bare rock" },
    { id: "meadow", word: "meadows" },
    { id: "jungle", word: "jungle" },
    { id: "mushrooms", word: "giant mushrooms" },
    { id: "crystals", word: "crystals" },
    { id: "haunted", word: "dead woods" },
  ],
  sky: [
    { id: "empty", word: "an empty sky" },
    { id: "moon", word: "one moon" },
    { id: "rings", word: "great rings" },
    { id: "aurora", word: "an aurora" },
  ],
} as const;

export type DialId = keyof typeof DIALS;
export type DialOption<K extends DialId> = (typeof DIALS)[K][number]["id"];
export type Dials = { [K in DialId]: DialOption<K> };

export const DIAL_IDS = Object.keys(DIALS) as DialId[];

export const LAWS = ["haven", "wild", "warzone"] as const;
export type Law = (typeof LAWS)[number];

export function optionIndex(dial: DialId, option: string): number {
  return DIALS[dial].findIndex((entry) => entry.id === option);
}

export function dialWord(dial: DialId, option: string): string {
  return DIALS[dial].find((entry) => entry.id === option)?.word ?? "";
}

/** The next option round, used when someone taps a word in the Mixer. */
export function nextOption<K extends DialId>(dial: K, current: DialOption<K>, step = 1): DialOption<K> {
  const options = DIALS[dial];
  const at = optionIndex(dial, current);
  return options[(at + step + options.length) % options.length].id as DialOption<K>;
}
