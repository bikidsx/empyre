/** Simulation steps per second. Snapshots go out every 2nd step in fights and every 4th elsewhere. */
export const TICK_RATE = 40;
export const TICK_DT = 1 / TICK_RATE;
export const TICK_MS = 1000 / TICK_RATE;

export const BODY_RADIUS = 0.4;
export const BODY_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.55;

export const WALK_SPEED = 5;
export const SPRINT_SPEED = 8;

export const MAX_HEALTH = 100;
export const MAX_SHIELD = 50;

export const Button = {
  Jump: 1,
  Sprint: 2,
  Fire: 4,
  Reload: 8,
  /** Zooms in and tightens aim. */
  Focus: 16,
  /** Swap to the other gun. Acts once per press. */
  Swap: 32,
} as const;
