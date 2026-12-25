import { describe, expect, test } from "bun:test";
import { fbm, noise3, ridge } from "./noise";
import { hash01, hash32, Rng } from "./rng";
import { fibonacciPoint, flattenForward, horizonAngle, tangentFrame, tangents } from "./sphere";
import {
  addScaled, clamp, cross, distance, dot, length, normalize, projectOnPlane, rotateAround, smoothstep, vec3,
} from "./vec3";

describe("vec3", () => {
  test("cross product works when the output is also an input", () => {
    const a = vec3(1, 0, 0);
    cross(a, a, vec3(0, 1, 0));
    expect(a).toEqual({ x: 0, y: 0, z: 1 });
  });

  test("normalising a zero vector gives zero, not NaN", () => {
    expect(normalize(vec3(), vec3())).toEqual({ x: 0, y: 0, z: 0 });
  });

  test("projecting on a plane removes only the part along the normal", () => {
    const n = normalize(vec3(), vec3(1, 2, 3));
    const p = projectOnPlane(vec3(), vec3(4, -5, 6), n);
    expect(dot(p, n)).toBeCloseTo(0, 12);
    const back = addScaled(vec3(), p, n, dot(vec3(4, -5, 6), n));
    expect(distance(back, vec3(4, -5, 6))).toBeCloseTo(0, 12);
  });

  test("rotating a quarter turn keeps length and lands where expected", () => {
    const r = rotateAround(vec3(), vec3(2, 0, 0), vec3(0, 1, 0), 0, 1);
    expect(r.x).toBeCloseTo(0, 12);
    expect(r.z).toBeCloseTo(-2, 12);
    expect(length(r)).toBeCloseTo(2, 12);
  });

  test("clamp and smoothstep hold their ends", () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
  });
});

describe("random", () => {
  test("the same seed gives the same sequence", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  test("known values never change, or every shared planet would change with them", () => {
    expect(hash32(1, 2, 3, 4)).toBe(hash32(1, 2, 3, 4));
    expect([hash32(0), hash32(1, 2, 3, 4), hash32(-7, 9, 11, 123)]).toMatchSnapshot();
    const rng = new Rng(2026);
    expect([rng.next(), rng.next(), rng.next()]).toMatchSnapshot();
  });

  test("hash01 spreads evenly", () => {
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 20000; i++) buckets[Math.floor(hash01(i, i * 7, -i, 5) * 10)]++;
    for (const count of buckets) expect(Math.abs(count - 2000)).toBeLessThan(200);
  });

  test("int includes both ends", () => {
    const rng = new Rng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(rng.int(1, 3));
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });
});

describe("noise", () => {
  test("stays in range and actually varies", () => {
    let min = 9;
    let max = -9;
    for (let i = 0; i < 20000; i++) {
      const n = fbm(i * 0.137, i * 0.071, i * -0.093, 4, 7);
      min = Math.min(min, n);
      max = Math.max(max, n);
    }
    expect(min).toBeGreaterThan(-1.2);
    expect(max).toBeLessThan(1.2);
    expect(max - min).toBeGreaterThan(0.9);
  });

  test("is smooth: a tiny step gives a tiny change, including across cells", () => {
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.01 - 10;
      expect(Math.abs(noise3(x, 0.3, -0.7, 3) - noise3(x + 1e-4, 0.3, -0.7, 3))).toBeLessThan(1e-3);
    }
  });

  test("different seeds give different land", () => {
    expect(noise3(0.4, 0.6, 0.2, 1)).not.toBe(noise3(0.4, 0.6, 0.2, 2));
  });

  test("ridge stays between 0 and 1", () => {
    for (let i = 0; i < 5000; i++) {
      const r = ridge(i * 0.11, i * 0.05, i * 0.03, 3, 9);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
  });
});

describe("sphere", () => {
  test("the ground frame is square to up everywhere, poles included", () => {
    const f = tangents();
    const up = vec3();
    for (let i = 0; i < 500; i++) {
      fibonacciPoint(up, i, 500);
      tangentFrame(f, up);
      expect(Math.abs(dot(f.east, up))).toBeLessThan(1e-9);
      expect(Math.abs(dot(f.north, up))).toBeLessThan(1e-9);
      expect(length(f.east)).toBeCloseTo(1, 9);
      expect(length(f.north)).toBeCloseTo(1, 9);
    }
    tangentFrame(f, vec3(0, 1, 0));
    expect(length(f.east)).toBeCloseTo(1, 9);
  });

  test("forward never becomes NaN when looking straight up", () => {
    const f = flattenForward(vec3(), vec3(0, 1, 0), vec3(0, 1, 0));
    expect(length(f)).toBeCloseTo(1, 9);
  });

  test("the horizon matches the game plan: 34 m on a 60 m planet", () => {
    const metres = Math.tan(horizonAngle(60, 3, 0)) * 60 + Math.tan(horizonAngle(60, 0, 1.8)) * 60;
    expect(metres).toBeGreaterThan(33);
    expect(metres).toBeLessThan(35);
  });
});
