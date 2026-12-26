import {
  BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry,
  Matrix4, OctahedronGeometry, Path, Quaternion, Shape, SphereGeometry, Vector2, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { hash01 } from "../../shared/math/rng";
import type { Rgb } from "./palette";

/** How a part gives off light. */
export const Glow = {
  None: 0,
  /** Comes on after dark. */
  Night: 1,
  Always: 2,
  /** Pulses in time, for the dance floor. */
  Beat: 3,
} as const;

export interface PartStyle {
  color: Rgb;
  /** Second colour. Each copy of the prop picks somewhere between the two. */
  alt?: Rgb;
  glow?: number;
  /** Brightness of the glow. */
  bright?: number;
  /** 0 to 1. How much the wind moves it. */
  sway?: number;
  /** 0 to 1. How shiny it is, for characters. */
  gloss?: number;
  /** Stays even when seen from far away. */
  keep?: boolean;
  /** Smooth shading instead of facets. */
  smooth?: boolean;
  /** Which bone it moves with, for characters. */
  bone?: number;
  /** Which of the wearer's colours to use, for characters. */
  slot?: number;
}

export interface Placement {
  at?: [number, number, number];
  turn?: [number, number, number];
  size?: [number, number, number] | number;
}

/** Joins simple shapes into one mesh, so a whole prop is a single draw. */
export class ModelBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly alts: number[] = [];
  private readonly extras: number[] = [];

  /** Parts smaller than this are left out, in metres. */
  private readonly smallest: number;

  /** Below 1, round parts use fewer sides and tiny ones are left out. For things seen from further away. */
  constructor(readonly detail = 1) {
    this.smallest = detail >= 1 ? 0 : detail >= 0.5 ? 0.045 : 0.13;
  }

  private sides(wanted: number): number {
    return Math.max(4, Math.round(wanted * this.detail));
  }

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  add(source: BufferGeometry, style: PartStyle, place: Placement = {}): this {
    const { at = [0, 0, 0], turn = [0, 0, 0], size = 1 } = place;
    const scale = typeof size === "number" ? new Vector3(size, size, size) : new Vector3(...size);
    if (this.smallest > 0 && !style.keep) {
      // From a distance nobody can see a nose.
      source.computeBoundingBox();
      const extent = source.boundingBox!.getSize(new Vector3()).multiply(scale);
      if (Math.max(Math.abs(extent.x), Math.abs(extent.y), Math.abs(extent.z)) < this.smallest) return this;
    }
    const geometry = source.index ? source.toNonIndexed() : source;
    geometry.applyMatrix4(new Matrix4().compose(
      new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), scale,
    ));
    if (!style.smooth) {
      geometry.deleteAttribute("normal");
      geometry.computeVertexNormals();
    }
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const [px, nx] = [position.array, normal.array];
    const flipped = scale.x * scale.y * scale.z < 0;
    const alt = style.alt ?? style.color;
    const glow = (style.glow ?? 0) + Math.min(0.99, (style.bright ?? 1) / 8);
    const [r, g, b] = style.color;
    const [ar, ag, ab] = alt.map(encode);
    for (let i = 0; i < position.count; i++) {
      // Mirrored parts need their corners swapped to stay the right way out.
      const v = (flipped ? i - (i % 3) + ((3 - (i % 3)) % 3) : i) * 3;
      this.positions.push(px[v], px[v + 1], px[v + 2]);
      this.normals.push(nx[v], nx[v + 1], nx[v + 2]);
      this.colors.push(r, g, b);
      this.alts.push(ar, ag, ab, 255);
      this.extras.push(glow, style.gloss ?? style.sway ?? 0, style.bone ?? 0, style.slot ?? 0);
    }
    return this;
  }

  box(w: number, h: number, d: number, style: PartStyle, place?: Placement): this {
    return this.add(new BoxGeometry(w, h, d), style, place);
  }

  tube(top: number, bottom: number, height: number, sides: number, style: PartStyle, place?: Placement): this {
    return this.add(new CylinderGeometry(top, bottom, height, this.sides(sides)), style, place);
  }

  cone(radius: number, height: number, sides: number, style: PartStyle, place?: Placement): this {
    return this.add(new ConeGeometry(radius, height, this.detail < 1 ? Math.min(sides, this.sides(sides)) : sides, 1, sides <= 3), style, place);
  }

  gem(radius: number, detail: number, style: PartStyle, place?: Placement): this {
    return this.add(new IcosahedronGeometry(radius, detail), style, place);
  }

  bead(radius: number, style: PartStyle, place?: Placement): this {
    return this.add(new OctahedronGeometry(radius, 0), style, place);
  }

  ball(radius: number, style: PartStyle, place?: Placement, segments = 12): this {
    const across = this.sides(segments);
    return this.add(new SphereGeometry(radius, across, Math.max(3, Math.round(across * 0.62))), { smooth: true, ...style }, place);
  }

  /** The top part of a ball, open underneath. `cover` is how far down it reaches: 0.5 is half. */
  dome(radius: number, cover: number, style: PartStyle, place?: Placement, segments = 12): this {
    const across = this.sides(segments);
    const geometry = new SphereGeometry(radius, across, Math.max(3, Math.round(across * cover * 0.8)), 0, Math.PI * 2, 0, Math.PI * cover);
    return this.add(geometry, { smooth: true, ...style }, place);
  }

  /** An icosahedron pushed about at random, for rocks and leaves. */
  lump(radius: number, detail: number, roughness: number, seed: number, style: PartStyle, place?: Placement): this {
    const geometry = new IcosahedronGeometry(radius, detail);
    const p = geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // Corners shared by several faces must move together.
      const k = (n: number) => Math.round((n / radius) * 512);
      const push = 1 + (hash01(k(p.getX(i)), k(p.getY(i)), k(p.getZ(i)), seed) - 0.5) * 2 * roughness;
      p.setXYZ(i, p.getX(i) * push, p.getY(i) * push, p.getZ(i) * push);
    }
    return this.add(geometry, style, place);
  }

  /** A box with soft edges. */
  rounded(w: number, h: number, d: number, radius: number, style: PartStyle, place?: Placement, segments = 1): this {
    const r = Math.min(radius, w / 2, h / 2, d / 2) * 0.999;
    const geometry = this.detail < 1 ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, segments, r);
    return this.add(geometry, { smooth: this.detail >= 1, ...style }, place);
  }

  /** Spins an outline of [radius, height] pairs round the upright axis. For bodies, sleeves and trouser legs. */
  lathe(outline: [number, number][], sides: number, style: PartStyle, place?: Placement): this {
    // Listed from the bottom up, so the outside faces out.
    const geometry = new LatheGeometry(outline.map(([r, y]) => new Vector2(Math.max(0.0001, r), y)), this.sides(sides));
    return this.add(geometry, { smooth: true, ...style }, place);
  }

  /** Any shape with every point moved by `move`, for faces, shoes and draped cloth. */
  mould(source: BufferGeometry, move: (point: Vector3) => void, style: PartStyle, place?: Placement): this {
    const p = source.getAttribute("position") as BufferAttribute;
    const point = new Vector3();
    for (let i = 0; i < p.count; i++) {
      move(point.fromBufferAttribute(p, i));
      p.setXYZ(i, point.x, point.y, point.z);
    }
    smoothNormals(source);
    return this.add(source, { smooth: true, ...style }, place);
  }

  /** A ball to mould. Uses fewer sides from far away. */
  mouldBall(radius: number, segments: number, move: (point: Vector3) => void, style: PartStyle, place?: Placement): this {
    const across = this.sides(segments);
    return this.mould(new SphereGeometry(radius, across, Math.max(4, Math.round(across * 0.7))), move, style, place);
  }

  /**
   * A tube along a path, as thick as each point says. A thickness of 0 makes a
   * tip. For locks of hair, fingers, straps, seams and cords. With `flat` below
   * 1 it's a ribbon, lying against whatever is around `middle`.
   */
  sweep(
    path: [number, number, number][], thickness: number[], sides: number, style: PartStyle, place?: Placement, flat = 1,
    middle?: [number, number, number],
  ): this {
    const round = this.detail >= 1 ? sides : this.detail >= 0.5 ? Math.min(sides, 5) : 3;
    if (this.detail < 0.5 && path.length > 3) {
      // Every other bend is enough from far away.
      const kept = path.map((_, i) => i).filter((i) => i % 2 === 0 || i === path.length - 1);
      [path, thickness] = [kept.map((i) => path[i]), kept.map((i) => thickness[i])];
    }
    const at = path.map((p) => new Vector3(...p));
    const positions: number[] = [];
    const index: number[] = [];
    const along = new Vector3();
    const side = new Vector3();
    const lift = new Vector3();
    at.forEach((point, i) => {
      along.subVectors(at[Math.min(at.length - 1, i + 1)], at[Math.max(0, i - 1)]).normalize();
      // Carry the last ring's direction along, so the tube never twists.
      if (middle) {
        lift.set(point.x - middle[0], point.y - middle[1], point.z - middle[2]);
        side.crossVectors(lift, along);
      } else if (i === 0) side.set(Math.abs(along.x) < 0.8 ? 1 : 0, 0, Math.abs(along.x) < 0.8 ? 0 : 1);
      side.addScaledVector(along, -side.dot(along)).normalize();
      lift.crossVectors(along, side);
      const r = Math.max(0.0002, thickness[i]);
      for (let k = 0; k < round; k++) {
        const angle = (k / round) * Math.PI * 2;
        const [c, s] = [Math.cos(angle) * r, Math.sin(angle) * r * flat];
        positions.push(point.x + side.x * c + lift.x * s, point.y + side.y * c + lift.y * s, point.z + side.z * c + lift.z * s);
      }
      if (i === 0) return;
      for (let k = 0; k < round; k++) {
        const [a, b] = [(i - 1) * round + k, (i - 1) * round + ((k + 1) % round)];
        index.push(a, b, a + round, b, b + round, a + round);
      }
    });
    // Close the ends that aren't tips.
    for (const [end, flip] of [[0, true], [at.length - 1, false]] as const) {
      if (thickness[end] < 0.002) continue;
      const middle = positions.length / 3;
      positions.push(at[end].x, at[end].y, at[end].z);
      for (let k = 0; k < round; k++) {
        const [a, b] = [end * round + k, end * round + ((k + 1) % round)];
        index.push(middle, ...(flip ? [b, a] : [a, b]));
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return this.add(geometry, { smooth: true, ...style }, place);
  }

  /** A flat outline given thickness and bevelled edges. */
  slab(outline: [number, number][], holes: [number, number][][], depth: number, bevel: number, style: PartStyle, place?: Placement): this {
    const points = (list: [number, number][]) => list.map(([x, y]) => new Vector2(x, y));
    const shape = new Shape(points(outline));
    for (const hole of holes) shape.holes.push(new Path(points(hole)));
    const geometry = new ExtrudeGeometry(shape, {
      depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 1,
    });
    geometry.translate(0, 0, -(depth - bevel * 2) / 2);
    return this.add(geometry, style, place);
  }

  /** The corners as plain lists, for packing characters. */
  get corners(): { positions: readonly number[]; normals: readonly number[]; colors: readonly number[]; extras: readonly number[] } {
    return { positions: this.positions, normals: this.normals, colors: this.colors, extras: this.extras };
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    const colors = new Uint8Array((this.colors.length / 3) * 4).fill(255);
    for (let i = 0; i < this.colors.length; i++) colors[Math.floor(i / 3) * 4 + (i % 3)] = encode(this.colors[i]);
    geometry.setAttribute("aColor", new BufferAttribute(colors, 4, true));
    geometry.setAttribute("aAlt", new BufferAttribute(new Uint8Array(this.alts), 4, true));
    geometry.setAttribute("aExtra", new BufferAttribute(new Float32Array(this.extras), 4));
    return geometry;
  }
}

/**
 * Smooth shading across the seams where a shape's outline meets itself, which
 * three.js would leave as a visible crease.
 */
function smoothNormals(geometry: BufferGeometry): void {
  geometry.computeVertexNormals();
  const p = geometry.getAttribute("position").array;
  const n = geometry.getAttribute("normal").array;
  const seen = new Map<number, number>();
  const twins: [number, number][] = [];
  for (let i = 0; i < p.length; i += 3) {
    // Half a millimetre apart or less counts as the same place.
    const key = ((Math.round(p[i] * 2000) + 8192) * 16384 + Math.round(p[i + 1] * 2000) + 8192) * 16384 + Math.round(p[i + 2] * 2000) + 8192;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else {
      twins.push([first, i]);
      for (let k = 0; k < 3; k++) n[first + k] += n[i + k];
    }
  }
  for (const [first] of twins) {
    const l = Math.hypot(n[first], n[first + 1], n[first + 2]) || 1;
    for (let k = 0; k < 3; k++) n[first + k] /= l;
  }
  for (const [first, twin] of twins) for (let k = 0; k < 3; k++) n[twin + k] = n[first + k];
}

/** Colours are kept as square roots in 8 bits. Shaders square them again. */
const encode = (channel: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, channel))) * 255);
