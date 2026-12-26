import { describe, expect, test } from "bun:test";
import type { BufferGeometry } from "three";
import { DIALS } from "../../shared/planet/dials";
import { PROP_SOLIDS, type PropKind } from "../../shared/planet/props";
import { randomRecipe } from "../../shared/planet/recipe";
import { CHOICES } from "../../shared/sim/look";
import { FAR, LEVELS, MOST_PIECES, Part, PIECE_CORNERS, PIECE_TRIANGLES, Wardrobe } from "./avatar-model";
import { BONES } from "./avatar-pose";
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
});

describe("characters", () => {
  const wardrobe = new Wardrobe();
  const ready = wardrobe.prepare(Infinity);
  const counts: Record<number, number> = { [Part.Body]: 1, [Part.Head]: CHOICES.head, [Part.Face]: CHOICES.face, [Part.Top]: CHOICES.top, [Part.Bottom]: CHOICES.bottom, [Part.Gun]: 6 };
  const sizes = (level: number, part: number) => Array.from({ length: counts[part] }, (_, i) => wardrobe.find(level, part, i).count);
  const parts = Object.values(Part);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  test("every garment fits in the wardrobe at every level of detail", () => {
    expect(ready).toBe(true);
    expect(wardrobe.used).toBeLessThanOrEqual(1);
    for (const level of LEVELS.keys()) for (const part of parts) for (const size of sizes(level, part)) expect(size).toBeGreaterThan(0);
  });

  test("nobody can be made of more pieces than there's room to draw", () => {
    expect(sum(parts.map((part) => Math.max(...sizes(0, part))))).toBeLessThanOrEqual(MOST_PIECES);
  });

  test("they get much lighter in the distance, so a full planet stays quick", () => {
    const typical = LEVELS.map((_, level) => sum(parts.filter((part) => part !== Part.Gun).map((part) => sum(sizes(level, part)) / counts[part])) * PIECE_TRIANGLES);
    expect(typical[0]).toBeLessThan(13_000);
    expect(typical[1]).toBeLessThan(5_000);
    expect(typical[2]).toBeLessThan(2_200);
    // Five people close by, 18 across the square and 27 further off.
    expect(typical[0] * 5 + typical[1] * 18 + typical[2] * 27).toBeLessThan(210_000);
  });

  test("clothes are sound: finite, the right size, and moved by a real bone", () => {
    const data = wardrobe.texture.image.data as Uint32Array;
    for (const part of parts) {
      for (let i = 0; i < counts[part]; i++) {
        const { from, count } = wardrobe.find(0, part, i);
        for (let corner = from * PIECE_CORNERS; corner < (from + count) * PIECE_CORNERS; corner++) {
          const [a, b] = [data[corner * 4], data[corner * 4 + 1]];
          if (a === 0 && b === 0) continue; // Padding.
          const place = [a & 0xffff, a >>> 16, b & 0xffff].map((v) => (v / 65535 - 0.5) * 4);
          expect(Math.hypot(...place)).toBeLessThan(1.2);
          expect((b >>> 16) & 15).toBeLessThan(BONES);
          expect((b >>> 20) & 15).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  test("with no time to spare, a simpler version stands in until there is", () => {
    const busy = new Wardrobe();
    busy.begin(0);
    const simple = busy.find(0, Part.Top, 3);
    expect(busy.find(FAR, Part.Top, 3)).toEqual(simple);
    busy.begin(50);
    const good = busy.find(0, Part.Top, 3);
    expect(good.count).toBeGreaterThan(simple.count);
    busy.begin(0);
    expect(busy.find(0, Part.Top, 3)).toEqual(good);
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
