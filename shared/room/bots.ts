import { flattenForward } from "../math/sphere";
import {
  addScaled, copy, cross, distance, distanceSq, dot, length, normalize, projectOnPlane, scale, sub, vec3, type Vec3,
} from "../math/vec3";
import { offset } from "../planet/layout";
import type { ActionId } from "../sim/actions";
import { orbitSpeed } from "../sim/comet";
import { eyeOf } from "../sim/combat";
import { Button, TICK_DT, TICK_RATE } from "../sim/constants";
import { packLook, randomLook } from "../sim/look";
import { activeGun, WEAPONS } from "../sim/weapons";
import type { Resident } from "./resident";
import type { PlanetRoom } from "./room";

const NAMES = [
  "Vex", "Juno", "Koda", "Pip", "Rook", "Sable", "Tycho", "Wren", "Ziggy", "Moss", "Onyx", "Fable", "Dart", "Echo", "Lumen",
  "Bolt", "Cass", "Nim", "Orla", "Quill", "Rune", "Saffy", "Tamsin", "Umber", "Vale", "Yarrow", "Atlas", "Birch", "Comet", "Dune",
];

/**
 * Keeps a planet from feeling empty. Bots leave as people arrive, and are always
 * labelled as bots.
 */
export class BotCrew {
  private made = 0;

  constructor(private readonly room: PlanetRoom, private readonly crowd: number) {}

  private get bots(): Resident[] {
    return [...this.room.residents.values()].filter((r) => r.isBot);
  }

  balance(): void {
    const wanted = Math.max(0, Math.min(this.crowd, this.room.spec.capacity) - this.room.people);
    const bots = this.bots;
    for (let i = bots.length; i < wanted; i++) this.add();
    for (const extra of bots.slice(wanted)) this.room.remove(extra);
  }

  /** Sends one bot away so a person can land. False if there are none. */
  makeRoom(): boolean {
    const [bot] = this.bots;
    if (!bot) return false;
    this.room.remove(bot);
    return true;
  }

  private add(): void {
    const n = this.made++;
    const taken = new Set([...this.room.residents.values()].map((r) => r.name));
    const name = NAMES.find((candidate, i) => !taken.has(candidate) && i >= n % NAMES.length) ??
      NAMES.find((candidate) => !taken.has(candidate)) ?? `Bot ${n}`;
    const bot = this.room.add(name, packLook(randomLook(this.room.random)), `bot-${n}`, true);
    bot.brain = new Brain(bot, this.room);
  }

  think(): void {
    for (const r of this.room.residents.values()) r.brain?.think();
  }
}

const REACTION_TICKS = 24;
const SIGHT = 42;
/** Fastest a bot can turn, in radians a second. */
const TURN_SPEED = 4.2;
const WAVE_BACK_REACH = 9;

/** Decides which buttons one bot presses. It uses the same inputs as a person, so it can't do anything a person can't. */
export class Brain {
  private seq = 0;
  private readonly look = vec3(1, 0, 0);
  private goal: Vec3 | null = null;
  private goalUntil = 0;
  private restUntil = 0;
  private enemy: Resident | null = null;
  private enemySince = 0;
  private strafe = 1;
  private strafeUntil = 0;
  private jumpUntil = 0;
  private wobble = 0;
  private readonly checkpoint = vec3();
  private checkpointAt = 0;
  private lastWave = 0;
  /** Different for each bot, so they don't all think on the same tick. */
  private readonly beat: number;

  constructor(private readonly me: Resident, private readonly room: PlanetRoom) {
    this.beat = me.id % 10;
    copy(this.look, me.body.forward);
  }

  think(): void {
    const { me, room } = this;
    if (me.dead) {
      this.enemy = this.goal = null;
      copy(this.look, me.body.forward);
      return;
    }
    flattenIfLost(this.look, me.up);
    const decide = (room.tick + this.beat) % 10 === 0;
    const armed = room.mayFire(me);
    if (decide) this.enemy = armed ? this.findEnemy() : null;

    let buttons = 0;
    let amount = 0;
    const heading = vec3();
    if (this.enemy && !this.enemy.dead) {
      buttons |= this.fight(this.enemy, heading);
      amount = 1;
    } else {
      if (decide) this.chooseGoal(armed);
      if (this.goal && room.tick >= this.restUntil) amount = this.travel(heading);
      else if (decide) this.beSociable();
      if (amount > 0) this.turnTowards(this.levelLook(heading));
    }
    if (amount > 0) {
      this.avoidDanger(heading);
      if (this.isStuck()) {
        this.jumpUntil = room.tick + 22;
        this.strafe = -this.strafe;
      }
    } else {
      this.checkpointAt = 0;
    }
    if (room.tick < this.jumpUntil) buttons |= Button.Jump;
    if (amount === 1 && !this.enemy && armed) buttons |= Button.Sprint;

    me.receive(room.tick - 4, [{ seq: ++this.seq, aim: { ...this.look }, moveAngle: this.angleTo(heading), moveAmount: amount, buttons }]);
  }

  // --- Getting around ---

  private chooseGoal(armed: boolean): void {
    const { me, room } = this;
    if (this.goal && room.tick < this.goalUntil && distance(this.goal, me.up) * room.world.env.radius > 2.2) return;
    const arrived = this.goal !== null && room.tick < this.goalUntil;
    this.goal = null;
    if (arrived && !armed && room.random() < 0.7) {
      this.restUntil = room.tick + Math.round((4 + room.random() * 10) * TICK_RATE);
      return;
    }

    const wantsGun = armed && me.arms.guns.length === 1;
    const wantsHealth = armed && me.vitals.health < 60;
    if (wantsGun || wantsHealth) {
      const taken = new Set(room.fight.takenPickups());
      let best = Infinity;
      room.world.pickups.forEach((spot, index) => {
        if (taken.has(index) || (spot.kind.type === "health") !== wantsHealth) return;
        const gap = distanceSq(spot.direction, me.up);
        if (gap < best) {
          best = gap;
          this.goal = spot.direction;
        }
      });
    }
    if (!this.goal) {
      // Mostly stay near the town in peaceful places, where people arrive.
      const { pads } = room.world;
      const home = !armed && room.random() < 0.55;
      const pad = home ? pads[0] : pads[Math.floor(room.random() * pads.length)];
      const wander = pad === pads[0] ? 11 : 5;
      this.goal = offset(pad.direction, (room.random() * 2 - 1) * wander, (room.random() * 2 - 1) * wander, room.world.env.radius);
    }
    this.goalUntil = room.tick + 45 * TICK_RATE;
  }

  /** Points `heading` at the goal and returns how fast to go. */
  private travel(heading: Vec3): number {
    const { me } = this;
    projectOnPlane(heading, sub(heading, this.goal!, me.up), me.up);
    if (length(heading) < 1e-4) copy(heading, me.body.forward);
    normalize(heading, heading);
    return this.room.mayFire(me) ? 1 : 0.55;
  }

  /** Turns away from water, lava and acid just ahead. */
  private avoidDanger(heading: Vec3): void {
    const { me, room } = this;
    const { world } = room;
    if (world.seaRadius === 0 || !me.body.grounded) return;
    const turned = vec3();
    const side = cross(vec3(), heading, me.up);
    for (const angle of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, 3]) {
      scale(turned, heading, Math.cos(angle));
      addScaled(turned, turned, side, Math.sin(angle) * this.strafe);
      const ahead = normalize(vec3(), addScaled(vec3(), me.up, turned, 2.4 / world.env.radius));
      const deadly = world.env.liquid !== "water";
      if (world.depthAt(ahead) <= (deadly ? 0 : 1) || world.seaIsSolid(room.clock, ahead)) {
        copy(heading, turned);
        return;
      }
    }
  }

  private isStuck(): boolean {
    const { me, room } = this;
    if (this.checkpointAt === 0 || room.tick - this.checkpointAt > 40) {
      this.checkpointAt = room.tick;
      copy(this.checkpoint, me.body.position);
      return false;
    }
    if (room.tick - this.checkpointAt < 30) return false;
    const moved = distance(this.checkpoint, me.body.position);
    this.checkpointAt = 0;
    return moved < 0.8;
  }

  // --- Company ---

  private beSociable(): void {
    const { me, room } = this;
    const near = room.nearest(me.body.position, WAVE_BACK_REACH, (r) => r !== me && !r.isBot && !r.dead);
    if (near) {
      const toThem = sub(vec3(), near.body.position, me.body.position);
      this.turnTowards(this.levelLook(normalize(toThem, projectOnPlane(toThem, toThem, me.up))));
      const theyWaved = near.action?.id === "wave" || near.action?.id === "salute";
      const wait = theyWaved ? 5 : 40;
      if (room.tick - this.lastWave > wait * TICK_RATE) {
        this.lastWave = room.tick;
        this.do("wave");
      }
      return;
    }
    if (!me.action && room.random() < 0.03) this.do(room.random() < 0.6 ? "sit" : "dance");
  }

  private do(action: ActionId): void {
    this.room.social.act(this.me, action);
  }

  // --- Fighting ---

  private findEnemy(): Resident | null {
    const { me, room } = this;
    const eye = eyeOf(vec3(), me.body.position, me.up);
    let best: Resident | null = null;
    let bestScore = Infinity;
    for (const r of room.residents.values()) {
      if (r === me || !room.fight.canBeHurt(r)) continue;
      const gap = distance(r.body.position, me.body.position);
      if (gap > SIGHT) continue;
      // Stick with the current target, and answer whoever shot last.
      const score = gap * (r === this.enemy ? 0.6 : 1) * (me.lastHurtBy?.id === r.id ? 0.6 : 1);
      if (score >= bestScore || !room.world.canSee(eye, eyeOf(vec3(), r.body.position, r.up))) continue;
      best = r;
      bestScore = score;
    }
    if (best !== this.enemy) this.enemySince = room.tick;
    return best;
  }

  private fight(enemy: Resident, heading: Vec3): number {
    const { me, room } = this;
    const gun = activeGun(me.arms);
    const eye = eyeOf(vec3(), me.body.position, me.up);
    const target = addScaled(vec3(), enemy.body.position, enemy.up, 1.05);
    const gap = distance(eye, target);
    if (gun.id === "comet") addScaled(target, target, enemy.body.velocity, gap / orbitSpeed(room.world.env));

    // Aim drifts slowly around the target, a little more at long range.
    this.wobble += TICK_DT;
    const drift = 0.05 + gap * 0.0008;
    const aim = normalize(vec3(), sub(vec3(), target, eye));
    const side = normalize(vec3(), cross(vec3(), aim, me.up));
    addScaled(aim, aim, side, Math.sin(this.wobble * 2.3 + this.beat) * drift);
    addScaled(aim, aim, me.up, Math.sin(this.wobble * 1.7 + this.beat * 2) * drift * 0.8);
    normalize(aim, aim);
    this.turnTowards(aim);

    if (room.tick >= this.strafeUntil) {
      this.strafe = room.random() < 0.5 ? -1 : 1;
      this.strafeUntil = room.tick + Math.round((0.5 + room.random() * 1.2) * TICK_RATE);
      if (room.random() < 0.2) this.jumpUntil = room.tick + 4;
    }
    const ideal = gun.id === "scattergun" ? 5 : gun.id === "longshot" ? 24 : gun.id === "comet" ? 15 : 13;
    projectOnPlane(heading, aim, me.up);
    scale(heading, heading, gap > ideal * 1.3 ? 1 : gap < ideal * 0.6 ? -1 : 0);
    addScaled(heading, heading, side, this.strafe * 0.9);
    normalize(heading, projectOnPlane(heading, heading, me.up));

    const ready = room.tick - this.enemySince > REACTION_TICKS;
    const onTarget = dot(this.look, aim) > Math.cos(0.05 + 0.5 / Math.max(gap, 4));
    const safe = gun.id !== "comet" || gap > 6;
    // Short bursts, so a fight has gaps to move in.
    const burst = (room.tick + this.beat * 7) % 48 < 22;
    const inRange = gap < WEAPONS[gun.id].farRange * 1.4 || gun.id === "comet";
    return ready && onTarget && safe && burst && inRange ? Button.Fire : 0;
  }

  // --- Turning ---

  private levelLook(heading: Vec3): Vec3 {
    return normalize(vec3(), addScaled(vec3(), heading, this.me.up, -0.05));
  }

  private turnTowards(wanted: Vec3): void {
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(this.look, wanted))));
    if (angle < 1e-4) return;
    const t = Math.min(1, (TURN_SPEED * TICK_DT) / angle);
    addScaled(this.look, scale(this.look, this.look, 1 - t), wanted, t);
    if (length(this.look) < 1e-3) copy(this.look, wanted);
    normalize(this.look, this.look);
  }

  /** Angle from where we're looking to where we want to go. Positive is to the right. */
  private angleTo(heading: Vec3): number {
    if (dot(heading, heading) < 0.01) return 0;
    const { up } = this.me;
    const forward = flattenForward(vec3(), this.look, up);
    const right = cross(vec3(), forward, up);
    return Math.atan2(dot(heading, right), dot(heading, forward));
  }
}

/** Walking around the planet slowly tips an old look direction into the sky or the ground. */
function flattenIfLost(look: Vec3, up: Vec3): void {
  if (Math.abs(dot(look, up)) > 0.9) flattenForward(look, look, up);
}

