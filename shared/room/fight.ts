import { addScaled, copy, distanceSq, dot, length, normalize, scale, sub, vec3, type Vec3 } from "../math/vec3";
import type { Hazard, RoundState, Score } from "../net/messages";
import { weatherStrength } from "../planet/clock";
import { offset } from "../planet/layout";
import { launchComet, stepComet, type Comet } from "../sim/comet";
import { blastAt, createVitals, eyeOf, hurt, rayBody, recover, SELF_BLAST, type BodyHit } from "../sim/combat";
import { BODY_HEIGHT, MAX_HEALTH, TICK_DT, TICK_MS, TICK_RATE } from "../sim/constants";
import { isExposed } from "../sim/law";
import { knock } from "../sim/movement";
import { createArms, damageAt, pelletDirection, takeGun, WEAPONS, type WeaponId } from "../sim/weapons";
import type { Resident } from "./resident";
import type { PlanetRoom } from "./room";

export const KILLS_TO_WIN = 25;
export const ROUND_MS = 8 * 60_000;
export const BREAK_MS = 12_000;
export const RESPAWN_SECONDS = 5;
const PROTECTED_SECONDS = 2.5;
/** Shots are judged against where people were at most this long ago. */
const MAX_REWIND_TICKS = 12;
const BULLET_RANGE = 160;
/** Lava after a rocket still counts for whoever fired the rocket. */
const CREDIT_TICKS = 6 * TICK_RATE;
const PICKUP_REACH = 1.5;
const PICKUP_BACK_SECONDS = { weapon: 20, comet: 40, health: 15 } as const;
const MAX_COMETS = 40;
const LIQUID_EVERY = 10;

interface PendingHazard {
  kind: "lightning" | "meteor";
  at: Vec3;
  lands: number;
}

type Cause = { by: Resident | null; how: WeaponId | Hazard; head?: boolean; from: Vec3 | null };

/** Shooting, rockets, hazards, pickups, scores and rounds for one planet. */
export class Fight {
  round: RoundState = { phase: "open" };
  readonly comets: Comet[] = [];
  readonly hazards: PendingHazard[] = [];
  /** Tick each pickup returns, or 0 if it's there now. */
  private readonly pickupBack: number[];
  private nextComet = 1;
  private nextHazard = 0;

  constructor(private readonly room: PlanetRoom) {
    this.pickupBack = room.world.pickups.map(() => 0);
    if (this.isWarzone) this.startRound();
  }

  private get isWarzone(): boolean {
    return this.room.spec.recipe.law === "warzone";
  }

  /** False during the break between rounds. */
  get open(): boolean {
    return this.round.phase !== "break";
  }

  step(): void {
    this.stepComets();
    this.stepHazards();
    this.stepPickups();
    for (const r of this.room.residents.values()) this.stepVitals(r);
    this.stepRound();
  }

  // --- Guns ---

  fire(shooter: Resident, id: WeaponId, spread: number, viewTick: number): void {
    const { room } = this;
    const weapon = WEAPONS[id];
    shooter.firingUntil = room.tick + Math.max(3, Math.ceil((60 / weapon.shotsPerMinute) * TICK_RATE));
    shooter.protectedUntil = 0;
    const eye = eyeOf(vec3(), shooter.body.position, shooter.up);
    if (id === "comet") {
      this.launch(shooter, eye);
      return;
    }

    const when = Math.max(room.tick - MAX_REWIND_TICKS, Math.min(room.tick, viewTick));
    const targets = this.targetsInFront(shooter, eye, when);
    const totals = new Map<Resident, { amount: number; head: boolean }>();
    const direction = vec3();
    for (let pellet = 0; pellet < weapon.pellets; pellet++) {
      pelletDirection(direction, shooter.aim, spread, shooter.id, shooter.arms.shots, pellet);
      let nearest: { target: Resident; hit: BodyHit } | null = null;
      for (const { target, feet, up } of targets) {
        const hit = rayBody(eye, direction, feet, up, nearest?.hit.distance ?? BULLET_RANGE);
        if (hit) nearest = { target, hit };
      }
      if (!nearest) continue;
      const { target, hit } = nearest;
      if (room.world.raycast(eye, direction, hit.distance) < hit.distance - 0.01) continue;
      const sum = totals.get(target) ?? { amount: 0, head: false };
      sum.amount += damageAt(weapon, hit.distance, hit.head);
      sum.head ||= hit.head && weapon.headshot > 1;
      totals.set(target, sum);
    }
    for (const [target, { amount, head }] of totals) {
      this.damage(target, amount, { by: shooter, how: id, head, from: shooter.body.position });
    }
  }

  /** Everyone a shot could hit, placed where the shooter saw them. */
  private targetsInFront(shooter: Resident, eye: Vec3, when: number): { target: Resident; feet: Vec3; up: Vec3 }[] {
    const found: { target: Resident; feet: Vec3; up: Vec3 }[] = [];
    for (const target of this.room.residents.values()) {
      if (target === shooter || !this.canBeHurt(target)) continue;
      const feet = target.positionAt(vec3(), when);
      const away = sub(vec3(), feet, eye);
      const along = dot(away, shooter.aim);
      const aside = dot(away, away) - along * along;
      const allowed = 2.5 + Math.max(0, along) * 0.2;
      if (along < -2 || aside > allowed * allowed) continue;
      found.push({ target, feet, up: normalize(vec3(), feet) });
    }
    return found;
  }

  private launch(shooter: Resident, eye: Vec3): void {
    const { room } = this;
    const muzzle = addScaled(vec3(), eye, shooter.up, -0.3);
    const clear = room.world.raycast(muzzle, shooter.aim, 0.9);
    addScaled(muzzle, muzzle, shooter.aim, clear);
    const comet = launchComet(this.nextComet, shooter.id, muzzle, shooter.aim, room.world.env);
    this.nextComet = (this.nextComet % 65_000) + 1;
    if (clear < 0.9 || this.comets.length >= MAX_COMETS) {
      this.explode(muzzle, shooter, "comet", comet.id);
      return;
    }
    this.comets.push(comet);
    this.announce(comet);
  }

  private announce(comet: Comet, to?: Resident): void {
    const message = {
      t: "comet", id: comet.id, owner: comet.owner, position: comet.position, velocity: comet.velocity,
      age: comet.age, orbiting: comet.orbiting, tick: this.room.tick,
    } as const;
    if (to) to.tell(message);
    else this.room.broadcast(message);
  }

  private stepComets(): void {
    const { room } = this;
    const before = vec3();
    const path = vec3();
    const nearestPoint = vec3();
    for (let i = this.comets.length - 1; i >= 0; i--) {
      const comet = this.comets[i];
      copy(before, comet.position);
      let bang = stepComet(comet, room.world, room.clock, TICK_DT);
      sub(path, comet.position, before);
      const travelled = length(path) || 1;
      for (const r of room.residents.values()) {
        if (r.dead || !this.canBeHurt(r) || (r.id === comet.owner && comet.age < 0.7)) continue;
        // Closest the comet came to this person's middle during the step.
        const chest = addScaled(vec3(), r.body.position, r.up, BODY_HEIGHT / 2);
        const along = Math.max(0, Math.min(1, (dot(chest, path) - dot(before, path)) / (travelled * travelled)));
        addScaled(nearestPoint, before, path, along);
        if (distanceSq(nearestPoint, chest) > 1.05 * 1.05) continue;
        copy(comet.position, nearestPoint);
        bang = true;
        break;
      }
      if (!bang) continue;
      this.comets.splice(i, 1);
      this.explode(comet.position, room.residents.get(comet.owner) ?? null, "comet", comet.id);
    }
  }

  private explode(at: Vec3, by: Resident | null, how: "comet" | "meteor", comet: number | null): void {
    const { room } = this;
    const big = how === "meteor";
    room.broadcast({ t: "boom", comet, at: { ...at }, big });
    const power = big ? 90 : WEAPONS.comet.damage;
    // Look from just above the ground, or the ground itself would block the blast.
    const centre = addScaled(vec3(), at, normalize(vec3(), at), 0.5);
    for (const r of room.residents.values()) {
      if (r.dead) continue;
      const blast = blastAt(at, r.body.position, r.up, power, big ? 6 : undefined);
      if (!blast) continue;
      if (!room.world.canSee(centre, addScaled(vec3(), r.body.position, r.up, 1.2))) continue;
      const harmless = !this.canBeHurt(r);
      if (harmless && room.spec.recipe.law !== "haven") continue;
      knock(r.body, blast.push);
      if (!harmless) this.damage(r, blast.damage * (r === by ? SELF_BLAST : 1), { by, how, from: at });
    }
  }

  // --- Damage and death ---

  canBeHurt(r: Resident): boolean {
    const { room } = this;
    return !r.dead && this.open && r.body.hopDuration === 0 && room.tick >= r.protectedUntil &&
      isExposed(room.world, room.clock, r.up);
  }

  damage(victim: Resident, amount: number, cause: Cause): void {
    if (!this.canBeHurt(victim) || amount <= 0) return;
    const { by } = cause;
    if (by && by !== victim) victim.lastHurtBy = { id: by.id, tick: this.room.tick };
    const killed = hurt(victim.vitals, amount);
    victim.tell({ t: "hurt", amount, from: cause.from && { ...cause.from }, by: by?.id ?? null });
    if (by && by !== victim) by.tell({ t: "hit", target: victim.id, amount, head: cause.head === true, killed });
    if (killed) this.kill(victim, cause);
  }

  fell(r: Resident, speed: number): void {
    const over = speed - this.room.world.env.safeLandingSpeed;
    this.damage(r, 12 + over * 9, { by: null, how: "fall", from: null });
  }

  private kill(victim: Resident, cause: Cause): void {
    const { room } = this;
    victim.dead = true;
    victim.deaths++;
    victim.queue.length = 0;
    victim.respawnAt = room.tick + RESPAWN_SECONDS * TICK_RATE;
    room.social.stopAction(victim);

    // If nature finished them off, credit whoever put them in trouble.
    let killer = cause.by;
    const last = victim.lastHurtBy;
    if (!killer && last && room.tick - last.tick < CREDIT_TICKS) killer = room.residents.get(last.id) ?? null;
    if (killer === victim) killer = null;
    if (killer) killer.kills++;
    victim.lastHurtBy = null;

    room.broadcast({ t: "kill", killer: killer?.id ?? null, victim: victim.id, how: cause.how, head: cause.head === true });
    room.broadcast({ t: "score", scores: this.scores() });
    victim.tell({ t: "respawn", at: room.now() + RESPAWN_SECONDS * 1000 });
    if (killer && this.round.phase === "playing" && killer.kills >= KILLS_TO_WIN) this.endRound();
  }

  private stepVitals(r: Resident): void {
    const { room } = this;
    if (r.dead) {
      if (room.tick >= r.respawnAt && this.open) this.place(r);
      return;
    }
    const { env } = room.world;
    const shields = env.shieldRecharges && (!env.plantsCleanAir || room.world.hasCleanAir(r.body.position));
    recover(r.vitals, TICK_DT, shields);
    if (env.liquidDamage > 0 && r.depth > 0.15 && room.tick % LIQUID_EVERY === 0) {
      this.damage(r, env.liquidDamage * LIQUID_EVERY * TICK_DT, { by: null, how: env.liquid as "lava" | "acid", from: null });
    }
  }

  /** Lands someone at a good spawn point with full health and a sidearm. */
  place(r: Resident): void {
    const { room } = this;
    const spot = this.chooseSpawn(r);
    // Face the middle of the action rather than out to sea.
    const forward = sub(vec3(), room.world.pads[0].direction, spot);
    room.standAt(r, spot, dot(forward, forward) > 1e-6 ? forward : vec3(1, 0, 0));
    r.arms = createArms();
    r.vitals = createVitals();
    r.dead = false;
    r.depth = 0;
    // Nobody needs protecting where nothing can hurt them.
    r.protectedUntil = room.spec.recipe.law === "haven" ? 0 : room.tick + Math.round(PROTECTED_SECONDS * TICK_RATE);
  }

  /** Far from enemies in a Warzone, and out of everyone's way elsewhere. */
  private chooseSpawn(r: Resident): Vec3 {
    const { room } = this;
    let best = room.world.spawns[0].direction;
    let bestGap = -1;
    for (let i = 0; i < 10; i++) {
      const { direction } = room.world.spawns[Math.floor(room.random() * room.world.spawns.length)];
      let gap = 4;
      for (const other of room.residents.values()) {
        if (other !== r && !other.dead) gap = Math.min(gap, distanceSq(other.up, direction));
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = direction;
      }
    }
    return best;
  }

  // --- Pickups ---

  takenPickups(): number[] {
    return this.pickupBack.flatMap((back, index) => (back > 0 ? [index] : []));
  }

  private stepPickups(): void {
    const { room } = this;
    if (room.tick % 4 !== 0) return;
    room.world.pickups.forEach((spot, index) => {
      if (this.pickupBack[index] > 0) {
        if (room.tick >= this.pickupBack[index]) {
          this.pickupBack[index] = 0;
          room.broadcast({ t: "pickup", index, by: null, back: true });
        }
        return;
      }
      for (const r of room.residents.values()) {
        if (r.dead || distanceSq(r.body.position, spot.position) > PICKUP_REACH * PICKUP_REACH) continue;
        if (!this.take(r, index)) continue;
        const { kind } = spot;
        const seconds = PICKUP_BACK_SECONDS[kind.type === "health" ? "health" : kind.weapon === "comet" ? "comet" : "weapon"];
        this.pickupBack[index] = room.tick + seconds * TICK_RATE;
        room.broadcast({ t: "pickup", index, by: r.id, back: false });
        break;
      }
    });
  }

  private take(r: Resident, index: number): boolean {
    const { kind } = this.room.world.pickups[index];
    if (kind.type === "weapon") return takeGun(r.arms, kind.weapon);
    if (r.vitals.health >= MAX_HEALTH) return false;
    r.vitals.health = Math.min(MAX_HEALTH, r.vitals.health + 60);
    return true;
  }

  // --- Weather that hits back ---

  private stepHazards(): void {
    const { room } = this;
    const { env } = room.world;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      if (room.tick < this.hazards[i].lands) continue;
      const [hazard] = this.hazards.splice(i, 1);
      if (hazard.kind === "meteor") this.explode(hazard.at, null, "meteor", null);
      else this.strike(hazard.at);
    }

    if (env.weather !== "lightning" && env.weather !== "meteors") return;
    if (room.tick < this.nextHazard) return;
    const meteor = env.weather === "meteors";
    const strength = weatherStrength(room.now());
    const wait = (meteor ? 3 : 4) + room.random() * (meteor ? 5 : 7);
    this.nextHazard = room.tick + Math.round((wait / strength) * TICK_RATE);

    const alive = [...room.residents.values()].filter((r) => !r.dead);
    if (alive.length === 0) return;
    let target = alive[Math.floor(room.random() * alive.length)];
    let spread = 16;
    if (!meteor && env.lightningHuntsHighest) {
      target = alive.reduce((a, b) => (length(b.body.position) > length(a.body.position) ? b : a));
      spread = 1.5;
    }
    const d = offset(target.up, (room.random() * 2 - 1) * spread, (room.random() * 2 - 1) * spread, env.radius);
    const ground = Math.max(room.world.terrain.radiusAt(d), room.world.seaRadius);
    const hazard: PendingHazard = {
      kind: meteor ? "meteor" : "lightning",
      at: scale(vec3(), d, ground),
      lands: room.tick + Math.round((meteor ? 2.4 : 1.1) * TICK_RATE),
    };
    this.hazards.push(hazard);
    room.broadcast({ t: "hazard", kind: hazard.kind, at: hazard.at, lands: hazard.lands });
  }

  private strike(at: Vec3): void {
    const { room } = this;
    for (const r of room.residents.values()) {
      if (r.dead) continue;
      // A bolt comes straight down, so height above the strike doesn't save you.
      const flat = distanceSq(r.up, normalize(vec3(), at)) * room.world.env.radius ** 2;
      if (flat > 2.4 * 2.4) continue;
      knock(r.body, scale(vec3(), r.up, 5));
      this.damage(r, 70, { by: null, how: "lightning", from: at });
    }
  }

  // --- Rounds ---

  scores(): Score[] {
    return [...this.room.residents.values()].map(({ id, kills, deaths }) => ({ id, kills, deaths }));
  }

  /** Catches a newcomer up on rockets already in flight. */
  greet(r: Resident): void {
    for (const comet of this.comets) this.announce(comet, r);
  }

  private stepRound(): void {
    if (this.round.phase === "open" || this.room.now() < this.round.endsAt) return;
    if (this.round.phase === "playing") this.endRound();
    else this.startRound();
  }

  private startRound(): void {
    const { room } = this;
    this.round = { phase: "playing", endsAt: room.now() + ROUND_MS, target: KILLS_TO_WIN };
    this.comets.length = 0;
    this.pickupBack.fill(0);
    for (const r of room.residents.values()) {
      r.kills = r.deaths = 0;
      this.place(r);
    }
    room.broadcast({ t: "round", round: this.round, scores: this.scores() });
    room.world.pickups.forEach((_, index) => room.broadcast({ t: "pickup", index, by: null, back: true }));
  }

  private endRound(): void {
    const { room } = this;
    const ranked = [...room.residents.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const [first, second] = ranked;
    const drawn = second && first.kills === second.kills && first.deaths === second.deaths;
    const winner = first && first.kills > 0 && !drawn ? first.id : null;
    this.round = { phase: "break", endsAt: room.now() + BREAK_MS, winner };
    room.broadcast({ t: "round", round: this.round, scores: this.scores() });
  }
}

/** Round and respawn times are sent in milliseconds. Ticks are for the simulation only. */
export const ticksToMs = (ticks: number): number => ticks * TICK_MS;
