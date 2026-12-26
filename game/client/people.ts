import { flattenForward } from "../../shared/math/sphere";
import { addScaled, cross, dot, length, normalize, vec3, type Vec3 } from "../../shared/math/vec3";
import { Flag, pitchToPhase } from "../../shared/net/codec";
import type { Clock } from "../../shared/planet/clock";
import type { Support, World } from "../../shared/planet/world";
import { unpackLook, type Look } from "../../shared/sim/look";
import { WEAPON_IDS, WEAPONS } from "../../shared/sim/weapons";
import { actionFromIndex, restingInput, strideLength, type PoseInput } from "../render/avatar-pose";
import { Part } from "../render/avatar-model";
import type { AvatarState } from "../render/avatar-view";

/** What we know about someone this frame, whether they're us or not. */
export interface Sighting {
  id: number;
  look: number;
  position: Vec3;
  velocity: Vec3;
  forward: Vec3;
  pitch: number;
  flags: number;
  weapon: number;
  action: number;
}

const support: Support = { radius: 0, collider: null };

/** Seconds it takes to appear, and to change one piece of clothing. */
const ARRIVE_SECONDS = 1;
const CHANGE_SECONDS = 0.42;

/**
 * Turns bare facts about a person (where, how fast, which way) into a moving
 * body: feet in step with the ground, recoil when they fire, dust when they land.
 */
export class Rig {
  readonly state: AvatarState;
  look: Look;
  recoil = 0;
  hurt = 0;
  /** True on the frame a foot touches down. */
  stepped = false;
  /** Speed of a landing this frame, or 0. */
  landed = 0;
  splashed = false;
  /** Shots this person fired this frame, worked out from their firing flag. */
  shots = 0;
  seenAt = 0;
  /** Behind a hill or wall from where the camera is. */
  hidden = false;
  /** Set on the frame they start to appear or vanish. */
  beam: "in" | "out" | null = null;
  /** Light on its way across the planet. */
  streaking = false;
  /** They were dead last time we looked, so they'll reappear somewhere new. */
  wasDead = false;
  talkUntil = 0;

  private stride = 0;
  private actionSince = 0;
  private action = 0;
  private airborne = false;
  private fallSpeed = 0;
  private wasWet = false;
  private untilShot = 0;
  private arriving: { from: number; seconds: number; begun: boolean } | null = null;
  private changing: { part: number; from: number } | null = null;
  private phase = 0;

  constructor(readonly id: number, packedLook: number) {
    this.look = unpackLook(packedLook);
    this.state = {
      look: this.look, position: vec3(), forward: vec3(1, 0, 0), pose: restingInput(), hurt: 0, shielded: false, height: 0,
    };
  }

  /** Puts them together out of light, starting at a moment that may still be to come. */
  arrive(from: number, seconds = ARRIVE_SECONDS): void {
    this.arriving = { from, seconds, begun: false };
  }

  /** Changes clothes. One new piece forms on its own. More than one, and they appear afresh. */
  dress(packedLook: number, seconds: number): void {
    const old = this.look;
    const look = (this.look = this.state.look = unpackLook(packedLook));
    const parts = [
      ...(look.head !== old.head ? [Part.Head] : []), ...(look.face !== old.face ? [Part.Face] : []),
      ...(look.top !== old.top ? [Part.Top] : []), ...(look.bottom !== old.bottom ? [Part.Bottom] : []),
    ];
    if (parts.length === 1) this.changing = { part: parts[0], from: seconds };
    else if (parts.length > 1) this.arrive(seconds, 0.75);
  }

  /** Works out how much of them is here right now. */
  private appear(action: string, pitch: number, seconds: number): void {
    const { state } = this;
    this.beam = null;
    this.streaking = false;
    let gone = 0;
    if (action === "teleport") {
      const phase = pitchToPhase(pitch);
      if (this.phase === 0) this.beam = "out";
      else if (this.phase <= 0.505 && phase > 0.505) this.beam = "in";
      this.phase = Math.max(phase, 0.001);
      gone = 1 - Math.abs(phase * 2 - 1);
      state.arriving = phase > 0.5;
      this.streaking = gone > 0.97;
    } else {
      this.phase = 0;
      const { arriving } = this;
      if (arriving) {
        const t = (seconds - arriving.from) / arriving.seconds;
        if (t >= 0 && !arriving.begun) {
          arriving.begun = true;
          this.beam = "in";
        }
        if (t >= 1) this.arriving = null;
        else gone = t < 0 ? 1 : (1 - t) ** 1.4;
        state.arriving = true;
      }
    }
    state.gone = gone;
    if (this.changing) {
      const t = (seconds - this.changing.from) / CHANGE_SECONDS;
      if (t >= 1) this.changing = null;
      state.change = this.changing ? { part: this.changing.part, gone: 1 - t } : undefined;
    }
  }

  update(s: Sighting, world: World, clock: Clock, seconds: number, dt: number, firesForReal: boolean): AvatarState {
    const { state } = this;
    const pose: PoseInput = state.pose;
    const up = normalize(vec3(), s.position);
    const forward = flattenForward(vec3(), s.forward, up);
    const rising = dot(s.velocity, up);
    const flat = addScaled(vec3(), s.velocity, up, -rising);
    const speed = length(flat);
    const radius = length(s.position);

    world.support(support, up, radius);
    let floor = support.radius;
    if (world.seaRadius > floor && world.seaIsSolid(clock, up)) floor = world.seaRadius;
    const grounded = (s.flags & Flag.Grounded) !== 0;
    const wet = (s.flags & Flag.Wet) !== 0;

    // Feet: advance the walk by distance covered, and notice each footfall.
    const before = this.stride;
    this.stride += (speed * dt * Math.PI * 2) / strideLength(speed);
    this.stepped = grounded && speed > 1 && Math.floor(before / Math.PI) !== Math.floor(this.stride / Math.PI);
    this.landed = grounded && this.airborne ? this.fallSpeed : 0;
    this.splashed = wet && !this.wasWet;
    this.wasWet = wet;
    this.airborne = !grounded;
    this.fallSpeed = grounded ? 0 : Math.max(0, -rising);

    if (s.action !== this.action) {
      this.action = s.action;
      this.actionSince = seconds;
    }

    this.shots = 0;
    if (s.flags & Flag.Firing && s.weapon < 5 && !firesForReal) {
      // Their exact shots aren't sent. The rate of fire is known, so replay it.
      this.untilShot -= dt;
      if (this.untilShot <= 0) {
        this.shots = 1;
        this.untilShot = Math.max(0, this.untilShot + 60 / WEAPONS[WEAPON_IDS[s.weapon]].shotsPerMinute);
        this.recoil = 1;
      }
    } else {
      this.untilShot = Math.max(0, this.untilShot - dt);
    }
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.hurt = Math.max(0, this.hurt - dt * 5);

    const left = cross(vec3(), up, forward);
    pose.time = seconds + this.id * 1.7;
    pose.stride = this.stride;
    pose.speed = speed;
    pose.travelZ = speed > 0.3 ? dot(flat, forward) / speed : 1;
    pose.travelX = speed > 0.3 ? dot(flat, left) / speed : 0;
    pose.grounded = grounded;
    pose.rising = rising;
    pose.jetting = (s.flags & Flag.Jetting) !== 0;
    pose.wet = wet && !grounded;
    pose.weapon = s.weapon;
    pose.pitch = s.pitch;
    pose.focus = (s.flags & Flag.Focus) !== 0;
    pose.reloading = (s.flags & Flag.Reloading) !== 0;
    pose.recoil = this.recoil;
    pose.action = actionFromIndex(s.action);
    pose.actionTime = seconds - this.actionSince;
    pose.talking = seconds < this.talkUntil;
    pose.wince = this.hurt;
    this.appear(pose.action, s.pitch, seconds);
    if (pose.action === "teleport") pose.pitch = 0;
    // Everyone dances to the same beat.
    if (pose.action === "dance") pose.time = seconds;

    state.position.x = s.position.x;
    state.position.y = s.position.y;
    state.position.z = s.position.z;
    state.forward = forward;
    state.hurt = this.hurt;
    state.shielded = (s.flags & Flag.Protected) !== 0;
    state.height = Math.max(0, radius - floor);
    return state;
  }

  /** For two-person actions, one stands a little taller. */
  setLeads(leads: boolean): void {
    this.state.pose.leads = leads;
  }
}
