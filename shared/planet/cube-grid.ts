import { normalize, set, vec3, type Vec3 } from "../math/vec3";

/**
 * Wraps a square grid around a ball by inflating a cube. Two properties make it
 * worth the trouble:
 *
 * - Every grid line, diagonals included, is a straight line seen from the
 *   planet's centre. So we can say exactly which triangle is under someone's
 *   feet, and collision matches the drawn ground perfectly.
 * - Finding that triangle takes a few divisions and one square root, with no
 *   searching.
 */

export const FACES = 6;

/** Spreads grid lines so cells are nearly the same size all over. */
function warp(s: number): number {
  return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3;
}

function unwarp(u: number): number {
  return u >= 0 ? 0.5 * Math.sqrt(1 + 3 * u) : 1 - 0.5 * Math.sqrt(1 - 3 * u);
}

function faceDirection(out: Vec3, face: number, u: number, v: number): Vec3 {
  switch (face) {
    case 0: return set(out, 1, u, v);
    case 1: return set(out, -u, 1, v);
    case 2: return set(out, -u, -v, 1);
    case 3: return set(out, -1, -v, -u);
    case 4: return set(out, v, -1, -u);
    default: return set(out, v, u, -1);
  }
}

export interface Cell {
  face: number;
  i: number;
  j: number;
  /** Position inside the cell, 0 to 1. */
  a: number;
  b: number;
}

export const createCell = (): Cell => ({ face: 0, i: 0, j: 0, a: 0, b: 0 });

export class CubeGrid {
  /** Where each grid line sits on the cube's face, -1 to 1. */
  private readonly lines: Float64Array;
  readonly vertexCount: number;

  constructor(readonly cells: number) {
    this.lines = new Float64Array(cells + 1);
    for (let i = 0; i <= cells; i++) this.lines[i] = warp(i / cells);
    this.vertexCount = FACES * (cells + 1) * (cells + 1);
  }

  vertex(face: number, i: number, j: number): number {
    const row = this.cells + 1;
    return (face * row + j) * row + i;
  }

  vertexDirection(out: Vec3, face: number, i: number, j: number): Vec3 {
    return normalize(out, faceDirection(out, face, this.lines[i], this.lines[j]));
  }

  /** Finds the cell in a direction from the centre. The direction needn't be unit length. */
  locate(out: Cell, d: Vec3): Cell {
    const ax = d.x < 0 ? -d.x : d.x;
    const ay = d.y < 0 ? -d.y : d.y;
    const az = d.z < 0 ? -d.z : d.z;
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      out.face = d.x > 0 ? 0 : 3;
      u = d.x > 0 ? d.y / d.x : d.z / d.x;
      v = d.x > 0 ? d.z / d.x : d.y / d.x;
    } else if (ay >= az) {
      out.face = d.y > 0 ? 1 : 4;
      u = d.y > 0 ? -d.x / d.y : d.z / d.y;
      v = d.y > 0 ? d.z / d.y : -d.x / d.y;
    } else {
      out.face = d.z > 0 ? 2 : 5;
      u = d.z > 0 ? -d.x / d.z : -d.y / d.z;
      v = d.z > 0 ? -d.y / d.z : -d.x / d.z;
    }
    out.i = this.line(u);
    out.j = this.line(v);
    out.a = (u - this.lines[out.i]) / (this.lines[out.i + 1] - this.lines[out.i]);
    out.b = (v - this.lines[out.j]) / (this.lines[out.j + 1] - this.lines[out.j]);
    return out;
  }

  private line(u: number): number {
    const at = Math.floor(unwarp(u) * this.cells);
    return at < 0 ? 0 : at >= this.cells ? this.cells - 1 : at;
  }

  /** Two triangles for each cell, wound to face outwards. */
  triangles(): Uint32Array {
    const out = new Uint32Array(FACES * this.cells * this.cells * 6);
    let at = 0;
    for (let face = 0; face < FACES; face++) {
      for (let j = 0; j < this.cells; j++) {
        for (let i = 0; i < this.cells; i++) {
          const v00 = this.vertex(face, i, j);
          const v10 = v00 + 1;
          const v01 = this.vertex(face, i, j + 1);
          const v11 = v01 + 1;
          out[at++] = v00;
          out[at++] = v10;
          out[at++] = v11;
          out[at++] = v00;
          out[at++] = v11;
          out[at++] = v01;
        }
      }
    }
    return out;
  }

  /** Calls back with a unit direction for every vertex. The vector is reused. */
  forEachVertex(visit: (index: number, direction: Vec3) => void): void {
    const d = vec3();
    let index = 0;
    for (let face = 0; face < FACES; face++) {
      for (let j = 0; j <= this.cells; j++) {
        for (let i = 0; i <= this.cells; i++) visit(index++, this.vertexDirection(d, face, i, j));
      }
    }
  }
}
