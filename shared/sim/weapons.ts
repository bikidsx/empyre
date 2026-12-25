import { hash01 } from "../math/rng";
import { addScaled, clamp, cross, normalize, vec3, type Vec3 } from "../math/vec3";
import { Button } from "./constants";

export const WEAPON_IDS = ["sidearm", "buzzer", "scattergun", "ranger", "longshot", "comet"] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface Weapon {
  name: string;
  /** Damage of one pellet or rocket. */
  damage: number;
  pellets: number;
  shotsPerMinute: number;
  magazine: number;
  /** Extra magazines that come with a pickup. The sidearm never runs out. */
  spareMagazines: number;
  reloadSeconds: number;
  /** Half-angle of the cone shots land in, in radians. */
  spread: number;
  /** Spread is multiplied by this while focusing. */
  focus: number;
  /** Full damage up to here, in metres. */
  nearRange: number;
  /** Damage stops falling here. */
  farRange: number;
  /** Share of damage left at far range. */
  farDamage: number;
  headshot: number;
  /** How far the view kicks up, in radians. */
  kick: number;
  /** View zoom while focusing. */
  zoom: number;
}

/** Shots per kill and time to kill follow the table in docs/GAME_PLAN.md. */
export const WEAPONS: Record<WeaponId, Weapon> = {
  sidearm: {
    name: "Sidearm", damage: 25, pellets: 1, shotsPerMinute: 300, magazine: 12, spareMagazines: Infinity, reloadSeconds: 1.1,
    spread: 0.012, focus: 0.4, nearRange: 18, farRange: 36, farDamage: 0.6, headshot: 1.5, kick: 0.012, zoom: 1.25,
  },
  buzzer: {
    name: "Buzzer", damage: 14, pellets: 1, shotsPerMinute: 800, magazine: 32, spareMagazines: 4, reloadSeconds: 1.5,
    spread: 0.032, focus: 0.55, nearRange: 11, farRange: 26, farDamage: 0.45, headshot: 1.5, kick: 0.006, zoom: 1.2,
  },
  scattergun: {
    name: "Scattergun", damage: 11, pellets: 10, shotsPerMinute: 70, magazine: 6, spareMagazines: 4, reloadSeconds: 2,
    spread: 0.07, focus: 0.75, nearRange: 7, farRange: 18, farDamage: 0.2, headshot: 1, kick: 0.045, zoom: 1.15,
  },
  ranger: {
    name: "Ranger", damage: 24, pellets: 1, shotsPerMinute: 480, magazine: 24, spareMagazines: 4, reloadSeconds: 1.7,
    spread: 0.017, focus: 0.35, nearRange: 28, farRange: 55, farDamage: 0.7, headshot: 1.5, kick: 0.011, zoom: 1.5,
  },
  longshot: {
    name: "Longshot", damage: 130, pellets: 1, shotsPerMinute: 40, magazine: 4, spareMagazines: 4, reloadSeconds: 2.2,
    spread: 0.05, focus: 0, nearRange: 200, farRange: 201, farDamage: 1, headshot: 1.5, kick: 0.06, zoom: 3,
  },
  comet: {
    name: "Comet", damage: 120, pellets: 1, shotsPerMinute: 45, magazine: 3, spareMagazines: 2, reloadSeconds: 2.4,
    spread: 0, focus: 1, nearRange: 0, farRange: 0, farDamage: 1, headshot: 1, kick: 0.05, zoom: 1.15,
  },
};

export const weaponIndex = (id: WeaponId): number => WEAPON_IDS.indexOf(id);

export interface Gun {
  id: WeaponId;
  rounds: number;
  spare: number;
}

/** Everything about the guns someone is carrying. Runs in the browser and on the server. */
export interface Arms {
  guns: Gun[];
  active: number;
  /** Seconds until the next shot is allowed. */
  cooldown: number;
  /** The same for the gun that isn't in your hand, so swapping away and back gains nothing. */
  otherCooldown: number;
  /** Seconds of reload left. */
  reload: number;
  /** 0 to 1. Grows with continuous fire and widens the spread. */
  heat: number;
  swapHeld: boolean;
  /** Total shots fired. Seeds the spread, so both sides agree where each bullet went. */
  shots: number;
}

export const MAX_GUNS = 2;
const SWAP_SECONDS = 0.35;

export function freshGun(id: WeaponId): Gun {
  const w = WEAPONS[id];
  return { id, rounds: w.magazine, spare: w.magazine * w.spareMagazines };
}

export const createArms = (): Arms => ({
  guns: [freshGun("sidearm")], active: 0, cooldown: 0, otherCooldown: 0, reload: 0, heat: 0, swapHeld: false, shots: 0,
});

export function copyArms(out: Arms, from: Arms): Arms {
  Object.assign(out, from);
  out.guns = from.guns.map((gun) => ({ ...gun }));
  return out;
}

export const activeGun = (arms: Arms): Gun => arms.guns[arms.active];

/** Advances the guns one step. Returns the weapon fired this step, if any. */
export function stepArms(arms: Arms, buttons: number, dt: number, mayFire: boolean): WeaponId | null {
  arms.cooldown = Math.max(-dt, arms.cooldown - dt);
  arms.otherCooldown = Math.max(0, arms.otherCooldown - dt);
  arms.heat = Math.max(0, arms.heat - dt * 1.6);

  const swap = (buttons & Button.Swap) !== 0;
  if (swap && !arms.swapHeld && arms.guns.length > 1) {
    arms.active = (arms.active + 1) % arms.guns.length;
    arms.reload = 0;
    const waiting = Math.max(0, arms.cooldown);
    arms.cooldown = Math.max(SWAP_SECONDS, arms.otherCooldown);
    arms.otherCooldown = waiting;
  }
  arms.swapHeld = swap;

  const gun = activeGun(arms);
  const weapon = WEAPONS[gun.id];
  if (arms.reload > 0) {
    arms.reload -= dt;
    if (arms.reload > 1e-9) return null;
    arms.reload = 0;
    const loaded = Math.min(weapon.magazine - gun.rounds, gun.spare);
    gun.rounds += loaded;
    gun.spare -= loaded;
  }

  const wantsReload = (buttons & Button.Reload) !== 0 && gun.rounds < weapon.magazine;
  if ((gun.rounds === 0 || wantsReload) && gun.spare > 0) {
    arms.reload = weapon.reloadSeconds;
    return null;
  }
  if (gun.rounds === 0) {
    dropEmptyGun(arms);
    return null;
  }
  if (!(buttons & Button.Fire) || !mayFire || arms.cooldown > 1e-9) return null;

  gun.rounds--;
  arms.shots = (arms.shots + 1) & 0xffff;
  // Keep the leftover fraction, so fast guns fire at their true rate.
  arms.cooldown = Math.min(0, arms.cooldown) + 60 / weapon.shotsPerMinute;
  arms.heat = Math.min(1, arms.heat + 4 / weapon.magazine);
  return gun.id;
}

/** Out of ammunition for good: drop it and go back to the other gun. */
function dropEmptyGun(arms: Arms): void {
  if (arms.guns.length > 1) arms.guns.splice(arms.active, 1);
  else arms.guns[0] = freshGun("sidearm");
  arms.active = 0;
  arms.reload = 0;
  arms.cooldown = Math.max(SWAP_SECONDS, arms.otherCooldown);
  arms.otherCooldown = 0;
}

/**
 * Picks up a gun. Refills it if you already carry one, otherwise fills an empty
 * slot, otherwise replaces the gun in your hand. Returns false if there was
 * nothing to gain.
 */
export function takeGun(arms: Arms, id: WeaponId): boolean {
  const fresh = freshGun(id);
  const same = arms.guns.find((gun) => gun.id === id);
  if (same) {
    if (same.spare >= fresh.spare && same.rounds >= fresh.rounds) return false;
    same.spare = fresh.spare;
    same.rounds = fresh.rounds;
    if (activeGun(arms) === same) arms.reload = 0;
    return true;
  }
  if (arms.guns.length < MAX_GUNS) {
    arms.guns.push(fresh);
    arms.active = arms.guns.length - 1;
    arms.otherCooldown = Math.max(0, arms.cooldown);
  } else {
    arms.guns[arms.active] = fresh;
  }
  arms.reload = 0;
  arms.cooldown = SWAP_SECONDS;
  return true;
}

export function currentSpread(arms: Arms, buttons: number): number {
  const weapon = WEAPONS[activeGun(arms).id];
  const focus = buttons & Button.Focus ? weapon.focus : 1;
  return weapon.spread * focus * (1 + arms.heat * 0.9);
}

const sideways = vec3();
const upwards = vec3();

/** Direction of one pellet. The same shot number always gives the same spread. */
export function pelletDirection(out: Vec3, aim: Vec3, spread: number, shooter: number, shot: number, pellet: number): Vec3 {
  cross(sideways, aim, Math.abs(aim.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 });
  normalize(sideways, sideways);
  cross(upwards, sideways, aim);
  const angle = hash01(shooter, shot, pellet, 1) * Math.PI * 2;
  const away = Math.sqrt(hash01(shooter, shot, pellet, 2)) * spread;
  addScaled(out, aim, sideways, Math.cos(angle) * away);
  addScaled(out, out, upwards, Math.sin(angle) * away);
  return normalize(out, out);
}

export function damageAt(weapon: Weapon, metres: number, head: boolean): number {
  const fade = clamp((metres - weapon.nearRange) / (weapon.farRange - weapon.nearRange || 1), 0, 1);
  return weapon.damage * (1 - fade * (1 - weapon.farDamage)) * (head ? weapon.headshot : 1);
}
