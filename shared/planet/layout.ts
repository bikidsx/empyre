import { hash01, Rng } from "../math/rng";
import { noise3 } from "../math/noise";
import { tangentFrame, tangents } from "../math/sphere";
import { addScaled, cross, distanceSq, dot, normalize, projectOnPlane, scale, vec3, type Vec3 } from "../math/vec3";
import type { WeaponId } from "../sim/weapons";
import type { Landmark, PlanetSpec } from "./catalog";
import { TOWN } from "./clock";
import type { Frame } from "./colliders";
import type { Dials } from "./dials";
import type { Environment } from "./environment";
import { PROP_SOLIDS, type PropKind } from "./props";
import { randomDirection, type Pad, type Terrain } from "./terrain";

export interface Prop extends Frame {
  kind: PropKind;
  scale: number;
  /** 0 to 1, for small differences in colour. */
  tint: number;
}

export type PickupKind = { type: "weapon"; weapon: WeaponId } | { type: "health" };

export interface PickupSpot {
  direction: Vec3;
  position: Vec3;
  kind: PickupKind;
}

export interface SpawnPoint {
  direction: Vec3;
  /** True for places in the town square, which is always safe on Wild planets. */
  town: boolean;
}

/** On Wild planets the lit town square protects you even at night. */
export const TOWN_SAFE_RADIUS = 15;

const TOWN_PAD: Record<NonNullable<Landmark> | "none", { flat: number; blend: number }> = {
  letters: { flat: 27, blend: 37 },
  lighthouse: { flat: 17, blend: 27 },
  arena: { flat: 11, blend: 19 },
  none: { flat: 15, blend: 25 },
};

const OUTPOSTS = { moonlet: 4, planet: 7, giant: 13 } as const;
const PLANTS = { moonlet: 46, planet: 110, giant: 230 } as const;
const ROCKS = { moonlet: 20, planet: 34, giant: 70 } as const;
const STREETS = { moonlet: 14, planet: 28, giant: 60 } as const;

/** Level ground, chosen before the terrain is built. The first is always the town. */
export function planPads(spec: PlanetSpec, env: Environment): Pad[] {
  const { flat, blend } = TOWN_PAD[spec.landmark ?? "none"];
  const pads: Pad[] = [{ direction: { ...TOWN }, flat, blend }];
  const rng = new Rng(spec.recipe.seed ^ 0x7f4a7c15);
  for (let n = 0; n < OUTPOSTS[spec.recipe.dials.size]; n++) {
    // Try a handful of places and keep the one furthest from everything else.
    let best = vec3();
    let bestGap = -1;
    for (let attempt = 0; attempt < 24; attempt++) {
      const candidate = randomDirection(vec3(), rng);
      let gap = Infinity;
      for (const pad of pads) {
        gap = Math.min(gap, Math.sqrt(distanceSq(candidate, pad.direction)) * env.radius - pad.blend);
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = candidate;
      }
    }
    pads.push({ direction: best, flat: 7, blend: 13 });
  }
  return pads;
}

/** Moves a direction by metres east and north along the ground. */
export function offset(d: Vec3, east: number, north: number, radius: number): Vec3 {
  const t = tangentFrame(tangents(), d);
  const out = addScaled(vec3(), d, t.east, east / radius);
  addScaled(out, out, t.north, north / radius);
  return normalize(out, out);
}

export interface Layout {
  props: Prop[];
  pickups: PickupSpot[];
  spawns: SpawnPoint[];
}

export function layOut(spec: PlanetSpec, env: Environment, terrain: Terrain, pads: readonly Pad[]): Layout {
  return new LayoutBuilder(spec, env, terrain, pads).build();
}

/** Radius of the circle a prop covers on the ground, at scale 1. */
function footprint(kind: PropKind): number {
  let widest = 0;
  for (const solid of PROP_SOLIDS[kind]) {
    widest = Math.max(widest, solid.shape === "cylinder"
      ? solid.radius
      : Math.sqrt((Math.abs(solid.x) + solid.halfX) ** 2 + (Math.abs(solid.z) + solid.halfZ) ** 2));
  }
  return widest;
}

class LayoutBuilder {
  private readonly rng: Rng;
  private readonly props: Prop[] = [];
  private readonly pickups: PickupSpot[] = [];
  private readonly spawns: SpawnPoint[] = [];
  /** Circles already taken, so nothing overlaps. */
  private readonly taken: { direction: Vec3; radius: number }[] = [];

  constructor(
    private readonly spec: PlanetSpec,
    private readonly env: Environment,
    private readonly terrain: Terrain,
    private readonly pads: readonly Pad[],
  ) {
    this.rng = new Rng(spec.recipe.seed ^ 0x2545f491);
  }

  build(): Layout {
    this.town();
    this.pads.slice(1).forEach((pad, index) => this.outpost(pad.direction, index));
    if (this.spec.recipe.dials.land === "ruins") this.streets();
    this.plants();
    this.rocks();
    return { props: this.props, pickups: this.pickups, spawns: this.spawns };
  }

  private get armed(): boolean {
    return this.spec.recipe.law !== "haven";
  }

  /** Puts a prop on the ground. `yaw` is in radians, turning from east towards north. */
  private place(kind: PropKind, direction: Vec3, yaw: number, scaleBy = 1, sink = 0): Prop {
    const t = tangentFrame(tangents(), direction);
    const right = scale(vec3(), t.east, Math.cos(yaw));
    addScaled(right, right, t.north, Math.sin(yaw));
    return this.placeFacing(kind, direction, right, scaleBy, sink);
  }

  private placeFacing(kind: PropKind, direction: Vec3, rightish: Vec3, scaleBy = 1, sink = 0): Prop {
    const up = { ...direction };
    const right = normalize(vec3(), projectOnPlane(vec3(), rightish, up));
    const prop: Prop = {
      kind, up, right,
      forward: cross(vec3(), right, up),
      position: scale(vec3(), up, this.terrain.radiusAt(up) - sink),
      scale: scaleBy,
      tint: hash01(this.props.length, 3, 0, this.spec.recipe.seed),
    };
    this.props.push(prop);
    return prop;
  }

  /** Evenly around a circle, all facing the middle. */
  private ring(kind: PropKind, centre: Vec3, metres: number, count: number, turn = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = turn + (i / count) * Math.PI * 2;
      const at = offset(centre, Math.cos(angle) * metres, Math.sin(angle) * metres, this.env.radius);
      this.place(kind, at, angle + Math.PI / 2);
    }
  }

  private addPickup(direction: Vec3, kind: PickupKind, lift = 0): void {
    this.pickups.push({
      direction,
      position: scale(vec3(), direction, this.terrain.radiusAt(direction) + lift),
      kind,
    });
  }

  /** Adds up to `count` spawn points on circles around a place, skipping spots a prop is using. */
  private addSpawns(centre: Vec3, circles: readonly number[], count: number, town: boolean): void {
    const spots: Vec3[] = [];
    const around = 12;
    for (const metres of circles) {
      for (let i = 0; i < around; i++) {
        const angle = (i / around) * Math.PI * 2 + 0.2;
        const at = offset(centre, Math.cos(angle) * metres, Math.sin(angle) * metres, this.env.radius);
        if (this.hasRoom(at)) spots.push(at);
      }
    }
    const step = Math.max(1, spots.length / count);
    for (let i = 0; i < spots.length && this.spawns.length < 200; i += step) {
      this.spawns.push({ direction: spots[Math.floor(i)], town });
    }
  }

  private hasRoom(d: Vec3): boolean {
    for (const prop of this.props) {
      const away = Math.sqrt(distanceSq(d, prop.up)) * this.env.radius;
      if (away < footprint(prop.kind) * prop.scale + 0.6) return false;
    }
    return true;
  }

  private town(): void {
    const at = this.pads[0].direction;
    const R = this.env.radius;
    switch (this.spec.landmark) {
      case "letters": {
        this.place("dance-floor", at, 0);
        this.ring("lamp", at, 11, 8, Math.PI / 8);
        this.ring("bench", at, 8, 6, Math.PI / 6);
        const fire = offset(at, -17, 4, R);
        this.place("campfire", fire, 0);
        this.ring("bench", fire, 2.6, 4, 0.4);
        // The letters stand on the sunset side and read from the town square.
        const north = tangentFrame(tangents(), at).north;
        [..."EMPYRE"].forEach((character, i) => {
          const spot = offset(at, 18, (2.5 - i) * 6.9, R);
          this.placeFacing(`letter-${character}` as PropKind, spot, scale(vec3(), north, -1), 1, 0.15);
        });
        break;
      }
      case "lighthouse":
        this.place("lighthouse", offset(at, 0, 10, R), 0);
        this.place("campfire", at, 0);
        this.ring("bench", at, 2.8, 5, 0.3);
        this.ring("lamp", at, TOWN_SAFE_RADIUS, 10);
        break;
      case "arena":
        this.place("arena-core", at, 0);
        this.ring("wall", at, 8.5, 4, Math.PI / 4);
        this.ring("crate", at, 10, 4);
        break;
      default:
        this.place("dance-floor", at, 0);
        this.ring("lamp", at, 10, 6);
        this.ring("bench", at, 7, 6, Math.PI / 6);
    }

    if (this.spec.recipe.law === "warzone") {
      this.addPickup(offset(at, 0, 6, R), { type: "weapon", weapon: "comet" });
      this.addPickup(offset(at, 0, -6, R), { type: "health" });
    } else {
      this.addSpawns(at, [6, 9.4, 12.4], 16, true);
    }
    this.taken.push({ direction: at, radius: this.pads[0].flat + 2 });
  }

  private outpost(at: Vec3, index: number): void {
    const R = this.env.radius;
    const turn = this.rng.range(0, Math.PI * 2);
    const spin = (metres: number, angle: number) =>
      offset(at, Math.cos(turn + angle) * metres, Math.sin(turn + angle) * metres, R);

    if (this.armed) {
      switch (index % 3) {
        case 0:
          this.ring("wall", at, 5, 3, turn);
          this.place("crate", spin(2.6, 0.5), turn);
          this.place("crate", spin(3.2, 0.95), turn + 0.6);
          break;
        case 1:
          this.place("house", at, turn);
          this.place("crate", spin(6, 0.8), turn);
          this.place("pillar", spin(6.6, 3.9), turn);
          break;
        default:
          this.place("tower", spin(1.5, 2), turn);
          this.place("wall", spin(6, 0.3), turn + 1.8);
          this.place("crate", spin(5.4, 4.4), turn + 0.4);
      }
      this.place("lamp", spin(7, 1.5), turn);
      const guns: WeaponId[] = ["ranger", "scattergun", "buzzer", "longshot"];
      const weapon = this.spec.recipe.law === "wild" && index === 0 ? "comet" : guns[index % guns.length];
      this.addPickup(spin(index % 3 === 1 ? 5 : 4.2, index % 3 === 1 ? 2.4 : 5.4), { type: "weapon", weapon });
      this.addPickup(spin(6.4, 3), { type: "health" });
      if (this.spec.recipe.law === "warzone") this.addSpawns(at, [8.2], 4, false);
    } else {
      switch (index % 3) {
        case 0:
          this.place("campfire", at, 0);
          this.ring("bench", at, 2.7, 4, turn);
          this.place("lamp", spin(5.5, 0.4), turn);
          break;
        case 1:
          this.ring("pillar", at, 5, 6, turn);
          this.place("bench", at, turn);
          break;
        default:
          this.place("boulder", spin(2, 1), turn, 1.1);
          this.place("rock", spin(4.2, 2.6), turn, 1.2);
          this.place("lamp", spin(3.6, 4.8), turn);
          this.place("bench", spin(4, 5.8), turn);
      }
    }
    this.taken.push({ direction: at, radius: 9 });
  }

  /** Broken buildings in rough rows, for ruined streets. */
  private streets(): void {
    this.scatter(STREETS[this.spec.recipe.dials.size], 6.5, 0.9, (d, i) => {
      const yaw = (Math.round(this.rng.range(0, 3)) * Math.PI) / 2;
      this.place(i % 3 === 0 ? "tower" : "house", d, yaw, this.rng.range(0.85, 1.15), 0.3);
    });
  }

  private plants(): void {
    const kinds: Record<Dials["life"], { kind: PropKind; gap: number; min: number; max: number } | null> = {
      barren: null,
      meadow: { kind: "tree", gap: 2.6, min: 0.8, max: 1.45 },
      jungle: { kind: "jungle-tree", gap: 2.6, min: 0.75, max: 1.25 },
      mushrooms: { kind: "mushroom", gap: 3.2, min: 0.6, max: 1.5 },
      crystals: { kind: "crystal", gap: 2.4, min: 0.6, max: 1.7 },
      haunted: { kind: "dead-tree", gap: 2.6, min: 0.8, max: 1.5 },
    };
    const plant = kinds[this.spec.recipe.dials.life];
    if (!plant) return;
    const seed = this.spec.recipe.seed + 900;
    const f = this.env.radius / 16;
    this.scatter(PLANTS[this.spec.recipe.dials.size], plant.gap, 0.82, (d) => {
      this.place(plant.kind, d, this.rng.range(0, 6.28), this.rng.range(plant.min, plant.max), 0.1);
    }, (d) => noise3(d.x * f, d.y * f, d.z * f, seed) > -0.12); // Grow in groves, with clearings between.
  }

  private rocks(): void {
    this.scatter(ROCKS[this.spec.recipe.dials.size], 2.6, 0.75, (d) => {
      const kind = this.rng.chance(0.3) ? "boulder" : "rock";
      this.place(kind, d, this.rng.range(0, 6.28), this.rng.range(0.6, 1.4), 0.15);
    });
  }

  /** Finds free, dry and fairly level places. Gives up quietly if the planet is full. */
  private scatter(
    count: number,
    gap: number,
    minFlatness: number,
    placeAt: (d: Vec3, index: number) => void,
    allowed: (d: Vec3) => boolean = () => true,
  ): void {
    const normal = vec3();
    let placed = 0;
    for (let attempt = 0; attempt < count * 14 && placed < count; attempt++) {
      const d = randomDirection(vec3(), this.rng);
      if (!allowed(d)) continue;
      if (this.terrain.radiusAt(d) < this.terrain.seaRadius + 0.6) continue;
      if (dot(this.terrain.normalAt(normal, d), d) < minFlatness) continue;
      if (this.isTaken(d, gap)) continue;
      placeAt(d, placed++);
      this.taken.push({ direction: d, radius: gap * 0.6 });
    }
  }

  private isTaken(d: Vec3, radius: number): boolean {
    for (const circle of this.taken) {
      const reach = (circle.radius + radius) / this.env.radius;
      if (distanceSq(d, circle.direction) < reach * reach) return true;
    }
    return false;
  }
}
