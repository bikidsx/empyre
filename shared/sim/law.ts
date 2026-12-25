import type { Vec3 } from "../math/vec3";
import { isLit, type Clock } from "../planet/clock";
import type { World } from "../planet/world";

/**
 * Whether someone standing here can hurt and be hurt.
 *
 * - Haven: never.
 * - Warzone: always.
 * - Wild: only on the dark side. The town square stays lit and safe, and a
 *   Blood Moon removes the protection of daylight everywhere else.
 *
 * Both people must be exposed, so nobody can snipe from the safety of the sun.
 */
export function isExposed(world: World, clock: Clock, up: Vec3): boolean {
  switch (world.spec.recipe.law) {
    case "haven": return false;
    case "warzone": return true;
    case "wild": return !world.inTownSquare(up) && (clock.bloodMoon || !isLit(clock, up));
  }
}
