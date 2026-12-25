import { OFFICIAL_PLANETS, resolvePlanet, type PlanetSpec } from "../shared/planet/catalog";
import { World } from "../shared/planet/world";
import { PlanetRoom } from "../shared/room/room";
import type { Report } from "../shared/room/social";
import { TICK_MS } from "../shared/sim/constants";

export interface PlanetStatus {
  id: string;
  name: string;
  people: number;
  waiting: number;
  capacity: number;
}

interface Awake {
  room: PlanetRoom;
  emptySince: number | null;
}

/** An empty planet goes to sleep after this. Waking it takes a few hundredths of a second. */
const SLEEP_AFTER_MS = 30_000;
/** If the machine stalls, catch up by at most this many steps, then let the rest go. */
const MAX_CATCH_UP = 12;
const WORLDS_KEPT = 30;

/** Every planet that is awake. Planets wake when someone visits and sleep when they're empty. */
export class Galaxy {
  private readonly awake = new Map<string, Awake>();
  /** Recently built worlds, so a planet that wakes again doesn't need rebuilding. */
  private readonly worlds = new Map<string, World>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private due = 0;
  /** Milliseconds each recent round of steps took, for the health page. */
  readonly stepTimes: number[] = [];

  constructor(
    private readonly options: {
      maxPlanets: number;
      now?: () => number;
      onReport?: (report: Report) => void;
    },
  ) {}

  private get now(): number {
    return (this.options.now ?? Date.now)();
  }

  get size(): number {
    return this.awake.size;
  }

  /** Finds a planet by name or code, waking it if needed. Null if it doesn't exist or there's no space. */
  visit(ref: string): PlanetRoom | null {
    const spec = resolvePlanet(ref);
    if (!spec) return null;
    const known = this.awake.get(spec.id);
    if (known) {
      known.emptySince = null;
      return known.room;
    }
    if (this.awake.size >= this.options.maxPlanets) return null;
    const room = new PlanetRoom({ spec, world: this.world(spec), now: this.options.now, onReport: this.options.onReport });
    this.awake.set(spec.id, { room, emptySince: this.now });
    return room;
  }

  private world(spec: PlanetSpec): World {
    const world = this.worlds.get(spec.id) ?? new World(spec);
    this.worlds.delete(spec.id);
    this.worlds.set(spec.id, world);
    if (this.worlds.size > WORLDS_KEPT) this.worlds.delete(this.worlds.keys().next().value!);
    return world;
  }

  start(): void {
    this.due = performance.now();
    this.timer = setInterval(() => this.catchUp(), TICK_MS / 2);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private catchUp(): void {
    const now = performance.now();
    if (now - this.due > MAX_CATCH_UP * TICK_MS) this.due = now - MAX_CATCH_UP * TICK_MS;
    while (now >= this.due) {
      this.due += TICK_MS;
      this.step();
    }
  }

  step(): void {
    const started = performance.now();
    for (const [id, planet] of this.awake) {
      try {
        planet.room.advance();
      } catch (error) {
        // One broken planet must not stop the others.
        console.error(`Planet ${id} failed and was closed:`, error);
        this.close(planet.room);
        this.awake.delete(id);
        continue;
      }
      if (!planet.room.deserted) planet.emptySince = null;
      else planet.emptySince ??= this.now;
      if (planet.emptySince !== null && this.now - planet.emptySince > SLEEP_AFTER_MS) this.awake.delete(id);
    }
    this.stepTimes.push(performance.now() - started);
    if (this.stepTimes.length > 400) this.stepTimes.shift();
  }

  private close(room: PlanetRoom): void {
    for (const r of room.residents.values()) r.link?.close(1011, "planet failed");
    for (const { link } of room.waiting) link.close(1011, "planet failed");
  }

  /** Real head counts for the menu. Bots are never included. */
  directory(): PlanetStatus[] {
    return OFFICIAL_PLANETS.map((spec) => {
      const room = this.awake.get(spec.id)?.room;
      return {
        id: spec.id, name: spec.name, capacity: spec.capacity,
        people: room?.people ?? 0, waiting: room?.waiting.length ?? 0,
      };
    });
  }

  get people(): number {
    let total = 0;
    for (const { room } of this.awake.values()) total += room.people;
    return total;
  }
}
