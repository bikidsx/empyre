import { addScaled, distanceSq, dot, length, normalize, vec3, type Vec3 } from "../math/vec3";
import type { PlanetSpec } from "./catalog";
import { isFrozen, TOWN, type Clock } from "./clock";
import { placeSolid, rayCollider, topRadius, type Collider } from "./colliders";
import { createCell, CubeGrid, FACES } from "./cube-grid";
import { deriveEnvironment, type Environment } from "./environment";
import { layOut, planPads, TOWN_SAFE_RADIUS, type PickupSpot, type Prop, type SpawnPoint } from "./layout";
import { CLEAN_AIR_PLANTS, CLEAN_AIR_REACH, PROP_SOLIDS } from "./props";
import { Terrain, type Pad } from "./terrain";

/** How high someone can step up without jumping. */
export const STEP_HEIGHT = 0.5;
/** Colliders are found by looking in one of these cells. */
const BIN_CELLS = 14;
/** Widest body that asks for nearby colliders, plus some slack. */
const BIN_MARGIN = 1.2;

export interface Support {
  radius: number;
  /** Null when standing on bare ground. */
  collider: Collider | null;
}

/**
 * A whole planet, rebuilt from its recipe. Used by the server to run the game
 * and by the browser to draw it and to predict movement.
 */
export class World {
  readonly env: Environment;
  readonly pads: Pad[];
  readonly terrain: Terrain;
  readonly props: Prop[];
  readonly pickups: PickupSpot[];
  readonly spawns: SpawnPoint[];
  readonly colliders: Collider[] = [];

  private readonly binGrid = new CubeGrid(BIN_CELLS);
  private readonly bins: Collider[][] = [];
  private readonly cell = createCell();
  private readonly cleanAir: Vec3[] = [];

  constructor(readonly spec: PlanetSpec) {
    this.env = deriveEnvironment(spec.recipe);
    this.pads = planPads(spec, this.env);
    this.terrain = new Terrain(spec.recipe, this.env, this.pads);
    const layout = layOut(spec, this.env, this.terrain, this.pads);
    this.props = layout.props;
    this.pickups = layout.pickups;
    this.spawns = layout.spawns;
    for (const prop of this.props) {
      for (const solid of PROP_SOLIDS[prop.kind]) this.colliders.push(placeSolid(prop, solid, prop.scale));
      if (CLEAN_AIR_PLANTS.has(prop.kind)) this.cleanAir.push(prop.position);
    }
    this.fillBins();
  }

  private fillBins(): void {
    const centre = vec3();
    const corner = vec3();
    const R = this.env.radius;
    for (let face = 0; face < FACES; face++) {
      for (let j = 0; j < BIN_CELLS; j++) {
        for (let i = 0; i < BIN_CELLS; i++) {
          this.binGrid.vertexDirection(centre, face, i, j);
          this.binGrid.vertexDirection(corner, face, i + 1, j + 1);
          normalize(centre, addScaled(centre, centre, corner, 1));
          const half = Math.sqrt(distanceSq(centre, corner)) * R * 1.35;
          this.bins.push(this.colliders.filter((c) => {
            const l = length(c.position);
            const wide = c.round ? c.halfX : Math.sqrt(c.halfX * c.halfX + c.halfZ * c.halfZ);
            const reach = half + wide + BIN_MARGIN;
            const x = (c.position.x / l - centre.x) * R;
            const y = (c.position.y / l - centre.y) * R;
            const z = (c.position.z / l - centre.z) * R;
            return x * x + y * y + z * z < reach * reach;
          }));
        }
      }
    }
  }

  /** Every collider that a person standing here could touch. */
  collidersNear(d: Vec3): readonly Collider[] {
    const { face, i, j } = this.binGrid.locate(this.cell, d);
    return this.bins[(face * BIN_CELLS + j) * BIN_CELLS + i];
  }

  get seaRadius(): number {
    return this.terrain.seaRadius;
  }

  /**
   * What holds you up at direction `up` (unit length) when your feet are at
   * `feetRadius`: the ground, or the top of something you've climbed on.
   */
  support(out: Support, up: Vec3, feetRadius: number): Support {
    out.radius = this.terrain.radiusAt(up);
    out.collider = null;
    for (const c of this.collidersNear(up)) {
      const top = topRadius(c, up, 0.18);
      if (top > out.radius && top <= feetRadius + STEP_HEIGHT) {
        out.radius = top;
        out.collider = c;
      }
    }
    return out;
  }

  /** Distance to the first solid thing along a ray, or `maxDistance` if nothing is in the way. */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): number {
    let nearest = maxDistance;
    for (const c of this.colliders) {
      const t = rayCollider(c, origin, direction, nearest);
      if (t < nearest) nearest = t;
    }
    const ground = this.terrain.raycast(origin, direction, nearest);
    return ground ? Math.min(ground.distance, nearest) : nearest;
  }

  canSee(from: Vec3, to: Vec3): boolean {
    const x = to.x - from.x;
    const y = to.y - from.y;
    const z = to.z - from.z;
    const gap = Math.sqrt(x * x + y * y + z * z);
    if (gap < 0.05) return true;
    return this.raycast(from, { x: x / gap, y: y / gap, z: z / gap }, gap) >= gap - 0.05;
  }

  /** The lit town square of a Wild planet, where nobody can be hurt. */
  inTownSquare(up: Vec3): boolean {
    const metres = Math.sqrt(distanceSq(up, TOWN)) * this.env.radius;
    return metres < TOWN_SAFE_RADIUS;
  }

  hasCleanAir(position: Vec3): boolean {
    for (const plant of this.cleanAir) {
      if (distanceSq(plant, position) < CLEAN_AIR_REACH * CLEAN_AIR_REACH) return true;
    }
    return false;
  }

  /** True if the sea here can be walked on right now. */
  seaIsSolid(clock: Clock, up: Vec3): boolean {
    return isFrozen(this.env, clock, up);
  }

  /** Metres of liquid above the ground at a spot. 0 on dry land. */
  depthAt(up: Vec3): number {
    return Math.max(0, this.seaRadius - this.terrain.radiusAt(up));
  }

  /** The planet's lowest ground, used to work out who is over the horizon. */
  get horizonRadius(): number {
    return Math.max(this.terrain.minRadius, this.seaRadius);
  }

  /** Steepness at a spot: 1 is flat, 0 is a cliff. */
  flatness(up: Vec3): number {
    return dot(this.terrain.normalAt(vec3(), up), up);
  }
}
