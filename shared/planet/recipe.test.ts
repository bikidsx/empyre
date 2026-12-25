import { describe, expect, test } from "bun:test";
import { OFFICIAL_PLANETS, PLANET_CAPACITY, resolvePlanet } from "./catalog";
import { DIALS, DIAL_IDS, LAWS, nextOption } from "./dials";
import { decodeRecipe, encodeRecipe, planetName, randomRecipe, SEED_LIMIT, type Recipe } from "./recipe";

describe("dials", () => {
  test("there are 12, giving the 97.2 million mixes the plan promises", () => {
    expect(DIAL_IDS).toHaveLength(12);
    expect(DIAL_IDS.reduce((total, id) => total * DIALS[id].length, 1)).toBe(97_200_000);
  });

  test("stepping goes all the way round and back", () => {
    expect(nextOption("gravity", "heavy")).toBe("feather");
    expect(nextOption("gravity", "feather", -1)).toBe("heavy");
  });
});

describe("planet codes", () => {
  test("500 random planets survive a round trip", () => {
    for (let i = 0; i < 500; i++) {
      const recipe = randomRecipe(i, LAWS[i % 3]);
      expect(decodeRecipe(encodeRecipe(recipe))).toEqual(recipe);
    }
  });

  test("the largest possible planet still fits in a safe number", () => {
    const last = {} as Record<string, string>;
    for (const dial of DIAL_IDS) last[dial] = DIALS[dial][DIALS[dial].length - 1].id;
    const recipe = { seed: SEED_LIMIT - 1, law: "warzone", dials: last } as unknown as Recipe;
    expect(decodeRecipe(encodeRecipe(recipe))).toEqual(recipe);
  });

  test("codes look like XXXX-XXXX-XXXX", () => {
    expect(encodeRecipe(randomRecipe(3))).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  test("forgives lower case, missing dashes and look-alike letters", () => {
    const recipe = randomRecipe(99, "wild");
    const code = encodeRecipe(recipe);
    expect(decodeRecipe(code.toLowerCase().replaceAll("-", " "))).toEqual(recipe);
    expect(decodeRecipe(code.replaceAll("0", "O").replaceAll("1", "l"))).toEqual(recipe);
  });

  test("a single wrong character is nearly always caught", () => {
    const code = encodeRecipe(randomRecipe(5)).replaceAll("-", "");
    let caught = 0;
    let tried = 0;
    for (let i = 0; i < code.length; i++) {
      for (const c of "0123456789ABCDEFGHJKMNPQRSTVWXYZ") {
        if (c === code[i]) continue;
        tried++;
        if (!decodeRecipe(code.slice(0, i) + c + code.slice(i + 1))) caught++;
      }
    }
    expect(caught / tried).toBeGreaterThan(0.93);
  });

  test("rubbish never throws", () => {
    for (const bad of ["", "first-light", "ZZZZ-ZZZZ-ZZZZ", "u".repeat(12), "💥".repeat(6), "A".repeat(5000)]) {
      expect(decodeRecipe(bad)).toBeNull();
    }
  });
});

describe("catalogue", () => {
  test("no planet can hold more than 50", () => {
    for (const planet of OFFICIAL_PLANETS) expect(planet.capacity).toBeLessThanOrEqual(PLANET_CAPACITY);
    expect(resolvePlanet(encodeRecipe(randomRecipe(8)))?.capacity).toBe(50);
  });

  test("there is one official planet for each law", () => {
    expect(OFFICIAL_PLANETS.map((p) => p.recipe.law)).toEqual(["haven", "wild", "warzone"]);
  });

  test("a code opens the same planet under the same name every time", () => {
    const recipe = randomRecipe(77, "warzone");
    const planet = resolvePlanet(encodeRecipe(recipe));
    expect(planet?.recipe).toEqual(recipe);
    expect(planet?.name).toBe(planetName(recipe));
    expect(planet?.capacity).toBe(16);
  });

  test("changing the law keeps the planet's name", () => {
    const recipe = randomRecipe(4, "haven");
    expect(planetName({ ...recipe, law: "wild" })).toBe(planetName(recipe));
  });

  test("unknown links are refused", () => {
    expect(resolvePlanet("nope")).toBeNull();
    expect(resolvePlanet("__proto__")).toBeNull();
  });
});
