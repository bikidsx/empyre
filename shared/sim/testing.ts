import { flattenForward } from "../math/sphere";
import { addScaled, copy, normalize, scale, vec3, type Vec3 } from "../math/vec3";
import { customPlanet, type PlanetSpec } from "../planet/catalog";
import { createClock, readClock, TOWN, type Clock } from "../planet/clock";
import type { Dials, Law } from "../planet/dials";
import { World } from "../planet/world";
import { TICK_DT } from "./constants";
import { createBody, createStepResult, stepBody, type Body, type StepResult } from "./movement";

/** Helpers shared by the tests. Not used by the game. */

const PLAIN: Dials = {
  size: "planet", gravity: "normal", day: "standard", sun: "yellow", air: "clear", heat: "mild",
  land: "plains", liquid: "dry", weather: "calm", wind: "still", life: "barren", sky: "empty",
};

export function testSpec(dials: Partial<Dials> = {}, law: Law = "haven", seed = 21): PlanetSpec {
  return customPlanet({ seed, law, dials: { ...PLAIN, ...dials } });
}

export function testWorld(dials: Partial<Dials> = {}, law: Law = "haven", seed = 21, props = true): World {
  const world = new World(testSpec(dials, law, seed));
  if (!props) world.collidersNear = () => [];
  return world;
}

export function clockAt(world: World, phase: number, day = 3): Clock {
  return readClock(createClock(), world.env, (day + phase - world.env.dayOffset) * world.env.dayLength);
}

export const timeAt = (world: World, phase: number, day = 3): number =>
  (day + phase - world.env.dayOffset) * world.env.dayLength;

export function standAt(world: World, direction: Vec3 = TOWN, forward: Vec3 = vec3(1, 0, 0)): Body {
  const d = normalize(vec3(), direction);
  return createBody(scale(vec3(), d, world.terrain.radiusAt(d)), forward);
}

export interface WalkOptions {
  buttons?: number;
  amount?: number;
  angle?: number;
  pitch?: number;
  each?: (body: Body, result: StepResult, seconds: number) => void | boolean;
}

/** Walks straight ahead, keeping the look direction level as the planet curves. */
export function walk(world: World, body: Body, clock: Clock, seconds: number, options: WalkOptions = {}): StepResult {
  const { buttons = 0, amount = 1, angle = 0, pitch = 0 } = options;
  const result = createStepResult();
  const aim = vec3();
  const up = vec3();
  const steps = Math.round(seconds / TICK_DT);
  for (let i = 0; i < steps; i++) {
    normalize(up, body.position);
    flattenForward(aim, copy(aim, body.forward), up);
    if (pitch) normalize(aim, addScaled(aim, aim, up, pitch));
    stepBody(body, { aim, moveAngle: angle, moveAmount: amount, buttons }, world, clock, TICK_DT, result);
    if (options.each?.(body, result, (i + 1) * TICK_DT) === false) break;
  }
  return result;
}
