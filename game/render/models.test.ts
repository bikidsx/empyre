import { describe, expect, test } from "bun:test";
import type { BufferGeometry } from "three";
import { DIALS } from "../../shared/planet/dials";
import { PROP_SOLIDS, type PropKind } from "../../shared/planet/props";
import { randomRecipe } from "../../shared/planet/recipe";
import { buildAvatar } from "./avatar-model";
import { choosePalette, rgb } from "./palette";
import { buildProp } from "./prop-models";

const triangles = (g: BufferGeometry) => g.getAttribute("position").count / 3;
const palette = choosePalette(randomRecipe(3));

describe("models", () => {
  for (const kind of Object.keys(PROP_SOLIDS) as PropKind[]) {
    test(`${kind} is sound, light, and matches what you bump into`, () => {
      const g = buildProp(kind, palette);
      const position = g.getAttribute("position");
      const normal = g.getAttribute("normal");
      expect(triangles(g)).toBeGreaterThan(8);
      expect(triangles(g)).toBeLessThan(1700);
      for (let i = 0; i < position.count; i++) {
        expect(Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))).toBe(true);
        expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1, 1);
      }
      // The picture should be at least as tall as the solid you can stand on.
      g.computeBoundingBox();
      const top = Math.max(...PROP_SOLIDS[kind].map((s) => s.top));
      expect(g.boundingBox!.max.y).toBeGreaterThan(top - 0.45);
    });
  }

  test("characters get much lighter in the distance", () => {
    const near = triangles(buildAvatar(1));
    const far = triangles(buildAvatar(0.4));
    expect(near).toBeLessThan(6000);
    // Counts every hairstyle and gun. Only about 900 are visible on any one person.
    expect(far).toBeLessThan(2300);
  });
});

describe("colours", () => {
  test("every mix of dials gives usable colours", () => {
    for (let i = 0; i < 300; i++) {
      for (const value of Object.values(choosePalette(randomRecipe(i)))) {
        for (const channel of Array.isArray(value) ? value : [value]) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(channel)).toBe(true);
        }
      }
    }
    expect(Object.keys(DIALS)).toHaveLength(12);
  });

  test("hex colours convert to linear light", () => {
    expect(rgb("#ffffff")).toEqual([1, 1, 1]);
    expect(rgb("#000000")).toEqual([0, 0, 0]);
    expect(rgb("#808080")[0]).toBeCloseTo(0.216, 2);
  });
});
