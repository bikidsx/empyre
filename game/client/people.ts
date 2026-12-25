import { flattenForward } from "../../shared/math/sphere";
import { addScaled, cross, dot, length, normalize, vec3, type Vec3 } from "../../shared/math/vec3";
import { Flag } from "../../shared/net/codec";
import type { Clock } from "../../shared/planet/clock";
import type { Support, World } from "../../shared/planet/world";
import { unpackLook, type Look } from "../../shared/sim/look";
import { WEAPON_IDS, WEAPONS } from "../../shared/sim/weapons";
import { actionFromIndex, restingInput, strideLength, type PoseInput } from "../render/avatar-pose";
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

/**
 * Turns bare facts about a person (where, how fast, which way) into a moving
 * body: feet in step with the ground, recoil when they fire, dust when they land.
 */
export class Rig {
  readonly state: AvatarState;
  readonly look: Look;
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

  private stride = 0;
  private actionSince = 0;
  private action = 0;
  private airborne = false;
  private fallSpeed = 0;
  private wasWet = false;
  private untilShot = 0;

  constructor(readonly id: number, packedLook: number) {
    this.look = unpackLook(packedLook);
    this.state = {
      look: this.look, position: vec3(), forward: vec3(1, 0, 0), pose: restingInput(), hurt: 0, shielded: false, height: 0,
    };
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
