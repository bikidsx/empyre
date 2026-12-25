import {
  BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, IcosahedronGeometry,
  Matrix4, OctahedronGeometry, Path, Quaternion, Shape, SphereGeometry, Vector2, Vector3,
} from "three";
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
  /** Smooth shading instead of facets. */
  smooth?: boolean;
  /** Which bone it moves with, for characters. */
  bone?: number;
  /** Which choice it belongs to, for characters. 0 is always shown. */
  variant?: number;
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

  /** Below 1, round parts use fewer sides. For things seen from far away. */
  constructor(private readonly detail = 1) {}

  private sides(wanted: number): number {
    return Math.max(4, Math.round(wanted * this.detail));
  }

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  add(source: BufferGeometry, style: PartStyle, place: Placement = {}): this {
    const geometry = source.index ? source.toNonIndexed() : source;
    const { at = [0, 0, 0], turn = [0, 0, 0], size = 1 } = place;
    const scale = typeof size === "number" ? new Vector3(size, size, size) : new Vector3(...size);
    if (this.detail < 1) {
      // From a distance nobody can see a nose. Leave out the tiny parts.
      geometry.computeBoundingBox();
      const extent = geometry.boundingBox!.getSize(new Vector3()).multiply(scale);
      if (Math.max(Math.abs(extent.x), Math.abs(extent.y), Math.abs(extent.z)) < 0.1) return this;
    }
    geometry.applyMatrix4(new Matrix4().compose(
      new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), scale,
    ));
    if (!style.smooth) {
      geometry.deleteAttribute("normal");
      geometry.computeVertexNormals();
    }
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const flipped = scale.x * scale.y * scale.z < 0;
    const alt = style.alt ?? style.color;
    const glow = (style.glow ?? 0) + Math.min(0.99, (style.bright ?? 1) / 8);
    for (let i = 0; i < position.count; i++) {
      // Mirrored parts need their corners swapped to stay the right way out.
      const v = flipped ? i - (i % 3) + [0, 2, 1][i % 3] : i;
      this.positions.push(position.getX(v), position.getY(v), position.getZ(v));
      this.normals.push(normal.getX(v), normal.getY(v), normal.getZ(v));
      this.colors.push(...style.color.map(encode), 255);
      this.alts.push(...alt.map(encode), 255);
      this.extras.push(glow, style.sway ?? 0, (style.bone ?? 0) + (style.variant ?? 0) * 32, style.slot ?? 0);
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

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute("aColor", new BufferAttribute(new Uint8Array(this.colors), 4, true));
    geometry.setAttribute("aAlt", new BufferAttribute(new Uint8Array(this.alts), 4, true));
    geometry.setAttribute("aExtra", new BufferAttribute(new Float32Array(this.extras), 4));
    return geometry;
  }
}

/** Colours are kept as square roots in 8 bits. Shaders square them again. */
const encode = (channel: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, channel))) * 255);
