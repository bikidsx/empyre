import { Vector3 } from "three";
import { flattenForward } from "../../shared/math/sphere";
import { addScaled, copy, cross, distance, dot, length, normalize, scale, sub, vec3, type Vec3 } from "../../shared/math/vec3";
import { Flag, phaseToPitch } from "../../shared/net/codec";
import type { Person, ReportReason, ServerMessage } from "../../shared/net/messages";
import { OFFICIAL_PLANETS, type PlanetSpec } from "../../shared/planet/catalog";
import { createClock, localHour, nextLightChange, readClock, sunHeight, TOWN, weatherStrength, type Clock } from "../../shared/planet/clock";
import { offset } from "../../shared/planet/layout";
import { World } from "../../shared/planet/world";
import { PlanetRoom } from "../../shared/room/room";
import { ACTION_IDS, actionIndex, ACTIONS, actionLine, ACTION_REACH, type ActionId } from "../../shared/sim/actions";
import { stepComet, type Comet } from "../../shared/sim/comet";
import { eyeOf, rayBody } from "../../shared/sim/combat";
import { CHOICES, unpackLook } from "../../shared/sim/look";
import { Button, MAX_HEALTH, MAX_SHIELD, TICK_DT } from "../../shared/sim/constants";
import { FUEL_SECONDS, hopPhase } from "../../shared/sim/movement";
import { activeGun, currentSpread, pelletDirection, WEAPON_IDS, weaponIndex, WEAPONS } from "../../shared/sim/weapons";
import { SoundStage } from "../audio/sound";
import { CLOTHES, GLOWS, Wardrobe } from "../render/avatar-model";
import { AvatarView, type AvatarState } from "../render/avatar-view";
import { Effects } from "../render/effects";
import { MUZZLES } from "../render/gun-models";
import { FRAMINGS, Mirror } from "../render/mirror";
import type { Rgb } from "../render/palette";
import { HEALTH_COLOR, pickupColor, PickupView } from "../render/pickup-view";
import { QUALITY, Stage, type QualityLevel } from "../render/stage";
import { Controls, type Press } from "./controls";
import { Director, orbitShot, portraitShot, titleShot, type Cover } from "./director";
import { createHud, type ChatLine, type Dressing, type Hud, type Screen } from "./hud";
import { Interpolator, type Seen } from "./interpolation";
import { Labels, type LabelInput } from "./labels";
import { guessQuality, Pacer, type Pace } from "./pacer";
import { Rig, type Sighting } from "./people";
import type { Fired } from "./prediction";
import { Session, type Profile, type Status } from "./session";
import type { Store } from "./store";
import { LocalTransport, SocketTransport } from "./transport";
import { aimFrom, aimHelp, restingPitch, travelAngle, turnTowards, View, type AimHelp, type CameraPlacement } from "./view";

export interface GameParts {
  canvas: HTMLCanvasElement;
  /** Names and speech bubbles go here, over the picture. */
  labels: HTMLElement;
  /** Receives touches and clicks meant for the world. */
  surface: HTMLElement;
}

export interface GameSettings {
  quality: QualityLevel | "auto";
  volume: number;
  lookSpeed: number;
  invertY: boolean;
  autoFire: boolean;
}

const ME = -1;
const TELEPORT = actionIndex("teleport");
/** Seconds someone takes to vanish after leaving. */
const DEPART_SECONDS = 0.85;
/** When you land, the camera is still on its way down. Appear as it gets there. */
const LANDING_DELAY = 0.75;
/** Milliseconds a frame may spend making clothes nobody was wearing before. */
const SEWING_MS = 3;
const CHAT_KEPT = 60;
const FEED_KEPT = 5;
const FEED_SECONDS = 7;
/** The title screen runs a whole day in this many seconds. */
const TITLE_DAY_SECONDS = 52;
const HUD_EVERY = 0.08;
/** After a long stall, let the rest go. The server allows about this much at once. */
const MOST_CATCH_UP = 0.25;
/** How fast your body turns to face where you're running, in radians a second. */
const TURN_SPEED = 13;

/**
 * The whole game on one canvas: the title, the planet you're looking at, and the
 * planet you're on. React only draws buttons over the top and calls the methods
 * at the end of this class.
 */
export class Game {
  readonly hud: Store<Hud> = createHud();
  readonly controls: Controls;
  private readonly stage: Stage;
  private readonly sound = new SoundStage();
  private readonly labels: Labels;
  private readonly view = new View();
  private readonly director = new Director();
  private pacer: Pacer;

  private spec: PlanetSpec = OFFICIAL_PLANETS[0];
  private world: World;
  private readonly wardrobe = new Wardrobe();
  private mirror: Mirror | null = null;
  private effects!: Effects;
  private avatars!: AvatarView;
  private pickups!: PickupView;
  private session: Session | null = null;
  /** Bots strolling about behind the title. */
  private backdrop: { room: PlanetRoom; people: Interpolator; due: number } | null = null;

  private readonly rigs = new Map<number, Rig>();
  private readonly comets = new Map<number, Comet>();
  private seenNow = new Map<number, Seen>();
  private readonly clock: Clock = createClock();
  private titleTime = 0;
  private seconds = 100;
  private lastFrame = 0;
  private sinceStep = 0;
  private sinceHud = 0;
  private frameHandle = 0;
  private running = false;
  private orbitTurn = 0;
  private lastScreen: Screen | null = null;
  private away = 0;
  private nextSpec: PlanetSpec | null = null;
  private myLook = 0;
  private readonly drawn = vec3();
  private readonly facing = vec3(1, 0, 0);
  private readonly aim = vec3(1, 0, 0);
  private readonly camera: CameraPlacement = { position: vec3(), look: vec3(1, 0, 0), up: vec3(0, 1, 0) };
  private readonly focus = new Vector3(0, 0, 60);
  private help: AimHelp = { slow: 1, pullX: 0, pullY: 0 };
  private onTargetFor = 0;
  private myRow = -1;
  /** What's being pressed this step. */
  private buttons = 0;
  private cometTime = 0;
  private readonly blocked = new Set<number>();
  /** People who left a little while ago, so they can still be blocked or reported. */
  private readonly departed = new Map<number, Person>();
  /** A new picture quality, put in place just before the next frame is drawn. */
  private nextPace: Pace | null = null;
  private readonly rows = new Map<number, number>();
  private landed = false;
  private respawnAt = 0;
  private wasReloading = false;
  private wasDead = false;
  private sewn = false;
  private lineKey = 0;
  private readonly feedTimes = new Map<number, number>();
  private bloodMoon = false;
  private demoAction: { id: ActionId; until: number } | null = null;
  /** People who have just left, coming apart where they stood. */
  private ghosts: { id: number; state: AvatarState; since: number }[] = [];
  /** People who landed a moment ago and haven't been drawn yet. */
  private readonly newcomers = new Set<number>();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  /** How far you've turned your character round on its own screen, in radians. */
  private spin = 0;
  /** How much of the picture the character screen's panel hides. */
  private cover: Cover = { right: 0, bottom: 0 };
  private spinDrag: { id: number; x: number; y: number; from: number; moved: boolean } | null = null;
  private readonly watchVisibility = () => this.sound.setPaused(document.hidden);
  private readonly touched = () => this.sound.nudge();

  constructor(private readonly parts: GameParts, private settings: GameSettings) {
    this.stage = new Stage(parts.canvas);
    this.labels = new Labels(parts.labels);
    this.controls = new Controls(parts.surface);
    this.controls.onPress = (press) => this.pressed(press);
    this.controls.onTap = (x, y) => this.tapped(x, y);
    this.hud.set({ touch: matchMedia("(pointer: coarse)").matches });
    this.pacer = this.makePacer();
    this.applySettings(settings);
    this.world = new World(this.spec);
    this.showWorld(this.spec, this.world);
    this.startBackdrop();
    // Open just before sunset, so the lights are about to come on.
    this.titleTime = (3 + 0.69 - this.world.env.dayOffset) * this.world.env.dayLength;
    document.addEventListener("visibilitychange", this.watchVisibility);
    for (const type of ["pointerdown", "pointerup", "keydown"]) addEventListener(type, this.touched, true);
    parts.surface.addEventListener("pointerdown", this.turnStart);
    addEventListener("pointermove", this.turnMove);
    addEventListener("pointerup", this.turnEnd);
    addEventListener("pointercancel", this.turnEnd);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frameHandle = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.frameHandle = requestAnimationFrame(loop);
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.frameHandle);
    document.removeEventListener("visibilitychange", this.watchVisibility);
    for (const type of ["pointerdown", "pointerup", "keydown"]) removeEventListener(type, this.touched, true);
    this.parts.surface.removeEventListener("pointerdown", this.turnStart);
    removeEventListener("pointermove", this.turnMove);
    removeEventListener("pointerup", this.turnEnd);
    removeEventListener("pointercancel", this.turnEnd);
    this.session?.close();
    this.controls.dispose();
    this.labels.clear();
    this.sound.dispose();
    this.clearWorld();
    this.wardrobe.dispose();
    this.stage.dispose();
  }

  // --- Settings ---

  private makePacer(): Pacer {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const automatic = this.settings.quality === "auto";
    const level = this.settings.quality === "auto"
      ? guessQuality({ touch: matchMedia("(pointer: coarse)").matches, cores: nav.hardwareConcurrency || 4, memory: nav.deviceMemory ?? 8 })
      : this.settings.quality;
    this.nextPace = { level, sharpness: 1 };
    return new Pacer({ level, sharpness: 1 }, automatic);
  }

  applySettings(settings: GameSettings): void {
    const changed = settings.quality !== this.settings.quality;
    this.settings = settings;
    this.controls.settings = { lookSpeed: settings.lookSpeed, invertY: settings.invertY, autoFire: settings.autoFire };
    this.sound.setVolume(settings.volume);
    if (changed) this.pacer = this.makePacer();
  }

  // --- Loading planets ---

  /** Forgets everyone, so nobody turns up on the next planet as a ghost or in someone else's clothes. */
  private forgetPeople(): void {
    for (const id of this.rigs.keys()) this.avatars?.forget(id);
    this.labels.clear();
    this.rigs.clear();
    this.comets.clear();
    this.departed.clear();
    this.newcomers.clear();
    this.ghosts = [];
    this.blocked.clear();
    this.seenNow = new Map();
    this.onTargetFor = 0;
  }

  private clearWorld(): void {
    this.forgetPeople();
    if (!this.effects) return;
    this.stage.scene.remove(this.effects.group, this.avatars.group, this.pickups.group);
    this.stage.shadowScene.remove(this.avatars.casters);
    this.stage.retire(this.effects, this.avatars, this.pickups, ...(this.mirror ? [this.mirror] : []));
    this.mirror = null;
  }

  private showWorld(spec: PlanetSpec, world: World): void {
    this.clearWorld();
    this.spec = spec;
    this.world = world;
    const { env } = this.stage.setPlanet(world);
    env.values.uTime.value = this.seconds;
    this.effects = new Effects(world, env);
    this.avatars = new AvatarView(env, this.wardrobe);
    this.avatars.setDetail(QUALITY[this.stage.quality].detail);
    this.avatars.setCalm(this.calm.matches);
    this.pickups = new PickupView(world, env);
    this.stage.scene.add(this.effects.group, this.avatars.group, this.pickups.group);
    this.stage.shadowScene.add(this.avatars.casters);
    this.sound.setWorld(world);
    this.hud.set({ planet: { id: spec.id, name: spec.name, law: spec.recipe.law } });
  }

  private startBackdrop(): void {
    const room = new PlanetRoom({ spec: this.spec, world: this.world, crowd: 9, now: () => this.titleTime });
    this.backdrop = { room, people: new Interpolator(), due: 0 };
  }

  // --- Every frame ---

  private frame(now: number): void {
    const real = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = Math.min(0.1, Math.max(0.0001, real));
    this.seconds += dt;
    const { clientWidth, clientHeight } = this.parts.canvas;
    this.applyPace();
    this.wardrobe.begin(SEWING_MS);
    this.stage.resize(clientWidth, clientHeight);

    const { screen } = this.hud.get();
    if (screen === "play" && this.session) this.playFrame(this.session, dt, Math.min(MOST_CATCH_UP, Math.max(0, real)));
    else this.menuFrame(screen, dt);
    // Get ahead with the clothes while there's nothing else to do.
    if (screen !== "play" && !this.sewn) this.sewn = this.wardrobe.prepare(SEWING_MS);

    this.nextPace = this.pacer.frame(real) ?? this.nextPace;
  }

  /** Changing the canvas clears it, so this happens right before drawing, never after. */
  private applyPace(): void {
    const { nextPace: pace, stage } = this;
    if (!pace) return;
    this.nextPace = null;
    if (pace.level !== stage.quality) {
      stage.setQuality(pace.level);
      this.avatars.setDetail(QUALITY[pace.level].detail);
    }
    if (pace.sharpness !== stage.sharpness) stage.setSharpness(pace.sharpness);
  }

  private get aspect(): number {
    return this.parts.canvas.clientWidth / Math.max(1, this.parts.canvas.clientHeight);
  }

  private menuFrame(screen: Screen, dt: number): void {
    const { stage, world } = this;
    const { env } = world;
    const { camera } = stage;
    if (screen === "title" || screen === "look") {
      this.runTitleClock(screen, dt);
      readClock(this.clock, env, this.titleTime);
      this.stepBackdrop(dt);
      this.avatars.begin();
      const feet = this.standingSpot();
      const forward = normalize(vec3(), sub(vec3(), offset(TOWN, -40, -9, env.radius), TOWN));
      if (screen === "look") {
        this.drawMyself(feet, this.turned(forward, feet), dt);
        // Passers-by keep out of your portrait.
        for (const [id, seen] of this.seenNow) if (distance(seen.position, feet) < 3.4) this.seenNow.delete(id);
      }
      this.drawPeople(this.seenNow, dt, false);
      this.avatars.end();
      const shot = screen === "title"
        ? titleShot(world, this.aspect, this.seconds)
        : portraitShot(world, new Vector3(feet.x, feet.y, feet.z), new Vector3(forward.x, forward.y, forward.z), this.aspect, this.hud.get().dressing, this.cover);
      const fresh = this.lastScreen !== screen;
      this.director.apply(camera, shot, screen === "title" ? screen : `look-${this.hud.get().dressing}`, fresh ? 1.5 : 0.55, dt);
      this.focus.set(feet.x, feet.y, feet.z);
    } else {
      this.changePlanet(dt);
      readClock(this.clock, env, Date.now());
      // Keep to the sunny side, a little round from noon, so night is always in view.
      const sunside = Math.atan2(this.clock.sun.x, this.clock.sun.z) + 0.85;
      this.orbitTurn += dt * 0.05;
      this.avatars.begin();
      this.drawGhosts(dt);
      this.avatars.end();
      this.director.apply(camera, orbitShot(world, this.aspect, sunside + Math.sin(this.orbitTurn) * 0.5, this.away, screen === "mixer"), screen === "mixer" ? "mixer" : "orbit", 1.4, dt);
      this.focus.copy(camera.position).setLength(env.radius);
    }
    this.lastScreen = screen;
    this.labels.update([], camera, 1, 1, this.seconds);
    this.finishFrame(this.clock, dt, screen === "title" || screen === "look" ? this.titleTime : Date.now());
  }

  /** A day passes quickly behind the title. On the character screen it rolls to mid-morning, when the sun is on your face. */
  private runTitleClock(screen: Screen, dt: number): void {
    const { env } = this.world;
    const speed = env.dayLength / TITLE_DAY_SECONDS;
    const { phase } = this.clock;
    if (screen === "title") {
      this.titleTime += dt * speed;
      return;
    }
    // Forwards or back, whichever is nearer.
    const ahead = ((0.37 - phase + 1.5) % 1) - 0.5;
    this.titleTime += Math.max(-speed * 18 * dt, Math.min(speed * 18 * dt, ahead * env.dayLength * Math.min(1, dt * 5)));
  }

  private stepBackdrop(dt: number): void {
    const { backdrop } = this;
    if (!backdrop) return;
    backdrop.due += dt;
    while (backdrop.due >= TICK_DT) {
      backdrop.due -= TICK_DT;
      backdrop.room.advance();
      if (backdrop.room.tick % 4 === 0) backdrop.people.add(backdrop.room.watch(), this.seconds * 1000);
      for (const r of backdrop.room.residents.values()) if (!this.rigs.has(r.id)) this.rigs.set(r.id, new Rig(r.id, r.look));
    }
    backdrop.people.advance(dt, this.seconds * 1000);
    this.seenNow = backdrop.people.sample();
  }

  /** Where your character stands on the character screen. */
  private standingSpot(): Vec3 {
    const d = offset(TOWN, -5.6, -1.4, this.world.env.radius);
    return scale(vec3(), d, this.world.terrain.radiusAt(d));
  }

  private drawMyself(feet: Vec3, forward: Vec3, dt: number): void {
    if (this.demoAction && this.seconds > this.demoAction.until) this.demoAction = null;
    const rig = this.rigFor(ME, this.myLook);
    rig.update({
      id: ME, look: this.myLook, position: feet, velocity: vec3(), forward, pitch: 0, flags: Flag.Grounded, weapon: 7,
      action: this.demoAction ? ACTION_IDS.indexOf(this.demoAction.id) : 0,
    }, this.world, this.clock, this.seconds, dt, true);
    this.showBeam(rig);
    if ((rig.state.gone ?? 0) < 1) this.avatars.add(ME, rig.state, dt, 1);
  }

  /** Sparks and sound as someone starts to appear or vanish, and their trail in between. */
  private showBeam(rig: Rig): void {
    const { look, state } = rig;
    if (!rig.beam && !rig.streaking) return;
    const colors = [CLOTHES[look.topColour], CLOTHES[look.bottomColour], GLOWS[look.glow]];
    if (rig.streaking) this.effects.streak(state.position, colors);
    if (!rig.beam) return;
    this.effects.teleport(state.position, colors, rig.beam);
    this.sound.play(rig.beam === "in" ? "beam-in" : "beam-out", state.position, 0.9);
  }

  /** People who left come apart where they were standing. */
  private drawGhosts(dt: number): void {
    this.ghosts = this.ghosts.filter((ghost) => {
      const gone = (this.seconds - ghost.since) / DEPART_SECONDS;
      if (gone < 1) {
        ghost.state.gone = Math.max(ghost.state.gone ?? 0, gone);
        ghost.state.arriving = false;
        this.avatars.add(ghost.id, ghost.state, dt, distance(ghost.state.position, this.stage.camera.position));
        return true;
      }
      this.avatars.forget(ghost.id);
      return false;
    });
  }

  /** Leaves someone behind to vanish on their own. */
  private vanish(id: number, rig: Rig): void {
    rig.beam = "out";
    rig.streaking = false;
    this.showBeam(rig);
    this.ghosts.push({ id, state: rig.state, since: this.seconds });
  }

  private rigFor(id: number, look: number): Rig {
    let rig = this.rigs.get(id);
    if (!rig) this.rigs.set(id, (rig = new Rig(id, look)));
    return rig;
  }

  /** Sends the old planet into the distance, swaps it, and brings the new one in. */
  private changePlanet(dt: number): void {
    if (this.nextSpec) {
      this.away = Math.min(1, this.away + dt * 4.2);
      if (this.away >= 1) {
        const spec = this.nextSpec;
        this.nextSpec = null;
        this.showWorld(spec, new World(spec));
      }
    } else {
      this.away = Math.max(0, this.away - dt * (0.5 + this.away * 3.4));
    }
  }

  // --- Playing ---

  /** `passed` is real time, so a slow frame still sends every step to the server. */
  private playFrame(session: Session, dt: number, passed: number): void {
    const { world, view } = this;
    session.update(dt);
    const { clock } = session;
    this.seenNow = session.others.sample();
    const ready = session.playing;

    if (!ready) {
      this.waitFrame(session, dt);
      return;
    }
    if (!this.landed) this.touchDown(session);

    const armed = session.exposed() && !session.dead;
    this.look(dt);
    this.sinceStep += passed;
    while (this.sinceStep >= TICK_DT) {
      this.sinceStep -= TICK_DT;
      this.playStep(session, armed);
    }

    const { prediction } = session;
    if (!session.dead) prediction.drawn(this.drawn, this.sinceStep, clock, dt);
    if (this.wasDead && !session.dead) {
      this.faceTown();
      this.rigFor(ME, this.myLook).arrive(this.seconds);
    }
    this.wasDead = session.dead;
    view.moveTo(this.drawn);
    const zoom = armed && this.buttons & Button.Focus ? WEAPONS[activeGun(prediction.arms).id].zoom : 1;
    view.place(this.camera, this.drawn, world, dt, armed, zoom);
    this.aimCamera(dt, zoom);

    this.avatars.begin();
    this.drawPeople(this.seenNow, dt, true);
    this.drawGhosts(dt);
    this.drawSelf(session, dt, armed);
    this.avatars.end();
    this.updateRows();
    this.flyComets(clock, dt);
    this.drawLabels(session);
    this.watchTarget(session, armed, dt);
    this.focus.set(this.drawn.x, this.drawn.y, this.drawn.z);
    this.finishFrame(clock, dt, session.time.serverTime());
    this.updateHud(session, armed, dt);
  }

  /** Waiting in orbit, or for the first message: watch the planet from above. */
  private waitFrame(session: Session, dt: number): void {
    this.changePlanet(dt);
    const { clock } = session;
    this.orbitTurn += dt * 0.05;
    this.avatars.begin();
    this.drawPeople(this.seenNow, dt, false);
    this.avatars.end();
    const sunside = Math.atan2(clock.sun.x, clock.sun.z) + 0.85;
    this.director.apply(this.stage.camera, orbitShot(this.world, this.aspect, sunside + Math.sin(this.orbitTurn) * 0.5, 0, false), "orbit", 1.2, dt);
    this.focus.copy(this.stage.camera.position).setLength(this.world.env.radius);
    this.labels.update([], this.stage.camera, 1, 1, this.seconds);
    this.finishFrame(clock, dt, session.time.serverTime());
    this.updateHud(session, false, dt);
  }

  private touchDown(session: Session): void {
    this.landed = true;
    const { body } = session.prediction;
    copy(this.drawn, body.position);
    this.view.moveTo(body.position);
    this.view.face(sub(vec3(), offset(TOWN, 18, 0, this.world.env.radius), normalize(vec3(), body.position)));
    this.view.pitch = restingPitch(this.world.env.radius);
    copy(this.facing, this.view.forward);
    this.rigFor(ME, this.myLook).arrive(this.seconds + LANDING_DELAY);
    this.giveControl();
  }

  /** After a respawn, look into the action again. */
  private faceTown(): void {
    this.view.moveTo(this.drawn);
    this.view.face(sub(vec3(), offset(TOWN, 4, 0, this.world.env.radius), this.view.up));
    this.view.pitch = restingPitch(this.world.env.radius);
  }

  private look(dt: number): void {
    const { view, controls } = this;
    const turn = controls.takeTurn();
    const { slow, pullX, pullY } = this.help;
    const { fov } = this.stage.camera;
    // Zoomed in, the same thumb movement turns less.
    const zoomed = fov / 68;
    view.turn(turn.x * slow * zoomed + pullX * dt, turn.y * slow * zoomed + pullY * dt);
  }

  /** One simulation step: read the controls, move, shoot. */
  private playStep(session: Session, armed: boolean): void {
    const { view, controls } = this;
    const { prediction } = session;
    const { body } = prediction;
    const { moveX, moveY, amount } = controls;
    let buttons = controls.takeButtons();
    if (controls.touch && controls.enabled && controls.settings.autoFire && armed && this.onTargetFor > 0.09) buttons |= Button.Fire;
    if (!armed) buttons &= ~(Button.Fire | Button.Focus);
    this.buttons = buttons;
    if (session.dead) return;

    const up = normalize(vec3(), body.position);
    const heading = view.heading(vec3(), moveX, moveY);
    if (armed) {
      const eye = eyeOf(vec3(), body.position, up);
      aimFrom(this.aim, eye, this.camera.position, this.camera.look, this.reach(eye));
      flattenForward(this.facing, this.aim, up);
    } else {
      // Unarmed, your body turns to face where you're going and the camera roams free.
      flattenForward(this.facing, this.facing, up);
      if (amount > 0.05) turnTowards(this.facing, this.facing, flattenForward(vec3(), heading, up), up, TURN_SPEED * TICK_DT);
      scale(this.aim, this.facing, Math.cos(view.pitch * 0.6));
      addScaled(this.aim, this.aim, up, Math.sin(view.pitch * 0.6));
    }
    const angle = amount > 0.02 ? travelAngle(heading, this.aim, up) : 0;
    const fired = session.step({ aim: this.aim, moveAngle: angle, moveAmount: amount, buttons });

    const { result } = prediction;
    if (result.jumped) this.sound.play("jump");
    if (result.bounced) {
      this.sound.play("bounce");
      this.effects.dust(body.position, 0.6);
    }
    if (fired) this.showMyShot(session, fired);
    const reloading = prediction.arms.reload > 0;
    if (reloading && !this.wasReloading) this.sound.play("reload");
    this.wasReloading = reloading;
  }

  /** How far away the thing under the crosshair is, measured from the camera. */
  private reach(eye: Vec3): number {
    const { position, look } = this.camera;
    let reach = this.world.raycast(position, look, 140);
    // Ignore anything between the camera and your own head.
    if (reach < distance(position, eye) + 0.6) reach = 140;
    for (const seen of this.seenNow.values()) {
      if (seen.flags & Flag.Dead) continue;
      const hit = rayBody(position, look, seen.position, normalize(vec3(), seen.position), reach);
      if (hit && hit.distance > distance(position, eye)) reach = hit.distance;
    }
    return reach;
  }

  private showMyShot(session: Session, fired: Fired): void {
    const gun = weaponIndex(fired.weapon);
    const weapon = WEAPONS[fired.weapon];
    const { body } = session.prediction;
    const up = normalize(vec3(), body.position);
    const eye = eyeOf(vec3(), body.position, up);
    const muzzle = this.myRow >= 0 ? this.avatars.muzzle(vec3(), this.myRow, MUZZLES[gun]) : eye;
    this.effects.muzzleFlash(muzzle, this.aim, gun);
    this.sound.play(fired.weapon);
    this.rigFor(ME, this.myLook).recoil = 1;
    this.view.turn((Math.random() - 0.5) * weapon.kick * 0.5, weapon.kick);
    if (fired.weapon === "comet") {
      this.effects.shake = Math.min(1, this.effects.shake + 0.25);
      return;
    }
    const direction = vec3();
    for (let pellet = 0; pellet < weapon.pellets; pellet++) {
      pelletDirection(direction, this.aim, fired.spread, session.id, fired.shot, pellet);
      this.showBullet(eye, muzzle, direction, gun, ME);
    }
  }

  /** Draws one bullet's streak and what it hits. */
  private showBullet(eye: Vec3, muzzle: Vec3, direction: Vec3, gun: number, shooter: number): void {
    let reach = this.world.raycast(eye, direction, 130);
    let person = false;
    for (const seen of this.seenNow.values()) {
      if (seen.id === shooter || seen.flags & Flag.Dead) continue;
      const hit = rayBody(eye, direction, seen.position, normalize(vec3(), seen.position), reach);
      if (hit) {
        reach = hit.distance;
        person = true;
      }
    }
    const end = addScaled(vec3(), eye, direction, reach);
    this.effects.tracer(muzzle, end, gun);
    if (reach < 129 && !person) this.effects.impact(end, direction);
  }

  private aimCamera(dt: number, zoom: number): void {
    const { camera } = this.stage;
    const { position, look, up } = this.camera;
    // The world stretches past as you cross it.
    const rushing = !this.calm.matches && this.rigs.get(ME)?.streaking === true;
    const base = (this.aspect < 1 ? 76 : 66) * (rushing ? 1.3 : 1);
    const wanted = (Math.atan(Math.tan((base * Math.PI) / 360) / zoom) * 360) / Math.PI;
    const shake = this.effects.shake ** 2 * 0.05;
    const wobble = (n: number) => (Math.sin(this.seconds * 47 * n) + Math.sin(this.seconds * 31 * n + 1.3)) * shake * 0.5;
    const target = new Vector3(position.x + look.x, position.y + look.y, position.z + look.z);
    const helper = new Vector3(position.x, position.y, position.z);
    camera.up.set(up.x, up.y, up.z);
    const before = camera.quaternion.clone();
    camera.position.copy(helper);
    camera.lookAt(target);
    camera.rotateX(wobble(1));
    camera.rotateY(wobble(1.13));
    const rotation = camera.quaternion.clone();
    camera.quaternion.copy(before);
    const fov = this.director.flying ? wanted : camera.fov + (wanted - camera.fov) * (1 - Math.exp(-dt * 16));
    this.director.apply(camera, { position: helper, rotation, fov }, "play", 1.9, dt);
  }

  // --- Drawing people ---

  private drawPeople(seen: Map<number, Seen>, dt: number, sounds: boolean): void {
    this.rows.clear();
    const eye = this.stage.camera.position;
    for (const person of seen.values()) {
      if (person.flags & Flag.Dead) {
        const rig = this.rigs.get(person.id);
        if (rig) rig.wasDead = true;
        continue;
      }
      const known = this.session?.people.get(person.id);
      if (this.session && !known) continue;
      const rig = this.rigs.get(person.id) ?? this.rigFor(person.id, known?.look ?? 0);
      if (this.newcomers.delete(person.id) || rig.wasDead) rig.arrive(this.seconds);
      rig.wasDead = false;
      const state = rig.update({ ...person, look: 0 } as Sighting, this.world, this.session?.clock ?? this.clock, this.seconds, dt, false);
      rig.setLeads(person.id > (this.session?.id ?? 0));
      rig.seenAt = this.seconds;
      const metres = distance(person.position, eye);
      this.showBeam(rig);
      const row = (state.gone ?? 0) < 1 ? this.avatars.add(person.id, state, dt, metres) : -1;
      if (row >= 0) this.rows.set(person.id, row);
      if (!sounds) continue;
      this.liveliness(rig, person, metres);
      if (rig.shots > 0) this.showTheirShot(person, row);
    }
    for (const [id, rig] of this.rigs) {
      if (id !== ME && this.seconds - rig.seenAt > 30 && !this.session?.people.has(id) && !this.backdrop) {
        this.rigs.delete(id);
        this.avatars.forget(id);
        this.labels.remove(id);
      }
    }
  }

  /** Footsteps, landings, splashes and jet flames. */
  private liveliness(rig: Rig, person: { position: Vec3; flags: number }, metres: number): void {
    if (metres > 40) return;
    const { position } = person;
    const loud = metres < 1 ? 0.7 : 0.55;
    if (rig.stepped && metres < 22) {
      const icy = this.world.seaRadius > 0 && Math.abs(length(position) - this.world.seaRadius) < 0.05;
      this.sound.play(icy ? "step-ice" : "step", position, loud);
      if (rig.state.pose.speed > 6 && metres < 14) this.effects.dust(position, 0);
    }
    if (rig.landed > 3) {
      this.sound.play("land", position, Math.min(1, rig.landed / 12));
      this.effects.dust(position, Math.min(1, rig.landed / 14));
    }
    if (rig.splashed) {
      this.sound.play("splash", position, 0.8);
      this.effects.splash(position);
    }
  }

  private updateRows(): void {
    // Flames come out of the jetpacks, so they need this frame's poses.
    const nozzle = vec3();
    const emit = (row: number, feet: Vec3) => {
      const up = normalize(vec3(), feet);
      for (const side of [-1, 1] as const) this.effects.jetFlame(this.avatars.nozzle(nozzle, row, side), up);
    };
    for (const [id, row] of this.rows) {
      const rig = this.rigs.get(id);
      if (rig?.state.pose.jetting) emit(row, rig.state.position);
    }
    const mine = this.rigs.get(ME);
    if (mine?.state.pose.jetting && this.myRow >= 0) emit(this.myRow, mine.state.position);
  }

  private showTheirShot(person: Seen, row: number): void {
    const up = normalize(vec3(), person.position);
    const eye = eyeOf(vec3(), person.position, up);
    const aim = scale(vec3(), flattenForward(vec3(), person.forward, up), Math.cos(person.pitch));
    addScaled(aim, aim, up, Math.sin(person.pitch));
    const id = WEAPON_IDS[person.weapon];
    const weapon = WEAPONS[id];
    const muzzle = row >= 0 ? this.avatars.muzzle(vec3(), row, MUZZLES[person.weapon]) : eye;
    this.effects.muzzleFlash(muzzle, aim, person.weapon);
    this.sound.play(id, person.position);
    const direction = vec3();
    for (let pellet = 0; pellet < weapon.pellets; pellet++) {
      pelletDirection(direction, aim, weapon.spread, person.id, Math.floor(this.seconds * 100), pellet);
      this.showBullet(eye, muzzle, direction, person.weapon, person.id);
    }
  }

  private drawSelf(session: Session, dt: number, armed: boolean): void {
    this.myRow = -1;
    if (session.dead) return;
    const { body, result, arms, action } = session.prediction;
    const rig = this.rigFor(ME, this.myLook);
    const flags = (body.grounded ? Flag.Grounded : 0) | (result.jetting ? Flag.Jetting : 0) | (this.buttons & Button.Focus ? Flag.Focus : 0) |
      (session.self?.protected ? Flag.Protected : 0) | (arms.reload > 0 ? Flag.Reloading : 0) | (result.depth > 0.3 ? Flag.Wet : 0);
    const teleporting = body.hopDuration > 0;
    const sighting: Sighting = {
      id: ME, look: this.myLook, position: this.drawn, velocity: body.velocity, forward: this.facing,
      pitch: teleporting ? phaseToPitch(hopPhase(body)) : Math.asin(Math.max(-1, Math.min(1, dot(this.aim, normalize(vec3(), body.position))))),
      flags, weapon: armed ? weaponIndex(activeGun(arms).id) : 7, action: teleporting ? TELEPORT : action,
    };
    const state = rig.update(sighting, this.world, session.clock, this.seconds, dt, true);
    const partner = action ? [...this.seenNow.values()].find((p) => p.action === action && distance(p.position, this.drawn) < 1.6) : undefined;
    if (partner) {
      // Sharing a moment: face each other, wherever the camera is looking.
      state.forward = flattenForward(vec3(), sub(vec3(), partner.position, this.drawn), normalize(vec3(), this.drawn));
      copy(this.facing, state.forward);
      rig.setLeads(session.id > partner.id);
    }
    this.showBeam(rig);
    if ((state.gone ?? 0) >= 1) return;
    this.liveliness(rig, sighting, 0.5);
    // Hide yourself when the camera is squeezed right up behind your head.
    if (distance(this.stage.camera.position, eyeOf(vec3(), this.drawn, normalize(vec3(), this.drawn))) < 0.75) return;
    this.myRow = this.avatars.add(ME, state, dt, 1);
  }

  private drawLabels(session: Session): void {
    const people: LabelInput[] = [];
    const eye = this.camera.position;
    const armed = session.exposed();
    const turn = Math.floor(this.seconds * 6);
    for (const seen of this.seenNow.values()) {
      const person = session.people.get(seen.id);
      if (!person) continue;
      const rig = this.rigs.get(seen.id);
      // Check what's hidden behind hills a few times a second, not every frame.
      if (rig && (turn + seen.id) % 6 === 0) {
        rig.hidden = !this.world.canSee(eye, addScaled(vec3(), seen.position, normalize(vec3(), seen.position), 1.6));
      }
      people.push({
        id: seen.id, name: person.name, bot: person.bot, feet: seen.position,
        condition: armed && seen.weapon !== 7 ? seen.condition : null,
        visible: !(seen.flags & Flag.Dead) && !rig?.hidden && (rig?.state.gone ?? 0) < 0.4,
      });
    }
    this.labels.update(people, this.stage.camera, this.parts.canvas.clientWidth, this.parts.canvas.clientHeight, this.seconds);
  }

  /** Is the crosshair on someone? Drives aim help, automatic fire and the crosshair's colour. */
  private watchTarget(session: Session, armed: boolean, dt: number): void {
    const { controls } = this;
    if (!armed) {
      this.help = { slow: 1, pullX: 0, pullY: 0 };
      this.onTargetFor = 0;
      return;
    }
    const targets = [...this.seenNow.values()].filter((p) => p.weapon !== 7 && !(p.flags & (Flag.Dead | Flag.Protected)) && !this.rigs.get(p.id)?.hidden);
    const chests = targets.map((p) => ({ chest: addScaled(vec3(), p.position, normalize(vec3(), p.position), 1.05) }));
    this.help = controls.touch ? aimHelp(this.view, this.camera.position, chests) : { slow: 1, pullX: 0, pullY: 0 };

    const { body, arms } = session.prediction;
    const eye = eyeOf(vec3(), body.position, normalize(vec3(), body.position));
    const gun = activeGun(arms);
    const range = gun.id === "comet" ? 0 : Math.min(70, WEAPONS[gun.id].farRange * 1.15);
    let on = false;
    for (const p of targets) {
      const hit = rayBody(eye, this.aim, p.position, normalize(vec3(), p.position), range);
      if (hit && this.world.raycast(eye, this.aim, hit.distance) >= hit.distance - 0.05) on = true;
    }
    this.onTargetFor = on ? this.onTargetFor + dt : 0;
  }

  // --- Rockets and the rest of the picture ---

  private flyComets(clock: Clock, dt: number): void {
    this.cometTime += dt;
    while (this.cometTime >= TICK_DT) {
      this.cometTime -= TICK_DT;
      for (const [id, comet] of this.comets) if (stepComet(comet, this.world, clock, TICK_DT)) this.comets.delete(id);
    }
  }

  private finishFrame(clock: Clock, dt: number, timeMs: number): void {
    const { stage, effects, world } = this;
    const { camera } = stage;
    const comets = [...this.comets.values()];
    effects.drawComets(comets);
    this.pickups.update(this.seconds);
    effects.update(this.seconds, dt, clock, camera, timeMs);
    stage.render(clock, this.seconds, dt, this.focus);

    if (clock.bloodMoon && !this.bloodMoon && this.session) {
      this.sound.play("blood-moon");
      if (this.spec.recipe.law === "wild") this.news("The Blood Moon is up. Daylight won’t protect you until dawn.");
    }
    this.bloodMoon = clock.bloodMoon;

    const ear = camera.position;
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const altitude = length(ear) - world.env.radius;
    let nearest: number | null = null;
    for (const comet of comets) nearest = Math.min(nearest ?? Infinity, distance(comet.position, ear));
    const floor = world.props.find((prop) => prop.kind === "dance-floor");
    const inWorld = altitude < 60;
    this.sound.update({
      ear, right, seconds: this.seconds, sunHeight: sunHeight(clock, normalize(vec3(), ear)),
      jetting: this.session?.prediction.result.jetting === true && !this.session.dead,
      rocket: nearest === null ? null : { metres: nearest },
      danceFloor: floor && inWorld ? distance(floor.position, ear) : Infinity,
      rainStrength: this.isWet && inWorld ? weatherStrength(timeMs) : 0,
      sandstorm: world.env.weather === "sandstorm",
      lavaMetres: world.env.liquid === "lava" && inWorld ? Math.max(0, length(ear) - world.seaRadius) + world.depthAt(normalize(vec3(), ear)) * -0.5 : Infinity,
      altitude: inWorld ? Math.max(0, altitude) : 0,
    });
  }

  private get isWet(): boolean {
    const { weather } = this.world.env;
    return weather === "rain" || weather === "lightning" || weather === "sandstorm";
  }

  // --- What the server says ---

  private heard(session: Session, message: ServerMessage): void {
    const { effects, sound, hud } = this;
    const name = (id: number | null) => (id === session.id ? "You" : (id !== null && session.people.get(id)?.name) || "Someone");
    switch (message.t) {
      case "chat":
        this.labels.say(message.from, message.text, this.seconds);
        this.rigFor(message.from === session.id ? ME : message.from, session.people.get(message.from)?.look ?? 0).talkUntil = this.seconds + Math.min(4, 0.5 + message.text.length * 0.055);
        this.addLine({ kind: "say", from: message.from, text: message.text });
        if (message.from !== session.id) sound.play("chat");
        break;
      case "acted": {
        const action = ACTIONS[message.action]!;
        const line = actionLine(action, name(message.from), message.to === session.id ? "you" : name(message.to));
        const mine = message.from === session.id || message.to === session.id;
        // Bots amusing themselves aren't news.
        const talkedAbout = mine || session.people.get(message.from)?.bot === false;
        if (talkedAbout) this.addLine({ kind: "act", from: message.from, text: message.from === session.id ? line.replace(/^You (\S+)/, (_, verb: string) => `You ${plain(verb)}`) : line, mine });
        this.showAction(session, message.from, message.to, message.action);
        break;
      }
      case "ask":
        hud.set({ ask: { from: message.from, name: name(message.from), action: message.action, question: ACTIONS[message.action]!.question ?? "" } });
        sound.play("ask");
        break;
      case "notice":
        this.addLine({ kind: "notice", from: null, text: message.text });
        break;
      case "hurt": {
        const { hurts } = hud.get();
        let angle: number | null = null;
        if (message.from) {
          const up = this.view.up;
          const toward = flattenForward(vec3(), sub(vec3(), message.from, this.drawn), up);
          const right = this.view.right(vec3());
          angle = Math.atan2(dot(toward, right), dot(toward, this.view.forward));
        }
        hud.set({ hurts: hurts + 1, hurtAngle: angle });
        this.rigFor(ME, this.myLook).hurt = 1;
        effects.shake = Math.min(1, effects.shake + Math.min(0.5, message.amount / 90));
        sound.play("hurt");
        break;
      }
      case "hit": {
        hud.set({ hits: hud.get().hits + 1, lastHit: message.killed ? "kill" : message.head ? "head" : "body" });
        sound.play(message.head ? "headshot" : "hit");
        const rig = this.rigs.get(message.target);
        const seen = this.seenNow.get(message.target);
        if (rig && seen) {
          rig.hurt = 1;
          effects.hit(addScaled(vec3(), seen.position, normalize(vec3(), seen.position), message.head ? 1.55 : 1.05), GLOWS[rig.look.glow]);
        }
        break;
      }
      case "kill":
        this.showKill(session, message);
        break;
      case "respawn":
        this.respawnAt = message.at;
        break;
      case "comet": {
        const comet: Comet = { ...message, position: { ...message.position }, velocity: { ...message.velocity } };
        // Catch up on the time the message spent travelling.
        const late = Math.max(0, Math.min(20, Math.round((session.time.ping / 2000) / TICK_DT)));
        for (let i = 0; i < late; i++) stepComet(comet, this.world, session.clock, TICK_DT);
        this.comets.set(message.id, comet);
        if (message.owner !== session.id) sound.play("comet", message.position);
        break;
      }
      case "boom":
        if (message.comet !== null) this.comets.delete(message.comet);
        effects.explode(message.at, message.big);
        effects.shakeFrom(message.at, this.drawn, message.big ? 1.2 : 0.9);
        sound.play("boom", message.at, 1.4);
        break;
      case "pickup":
        this.pickups.setTaken(message.index, !message.back);
        if (message.by !== null) this.showPickup(message.index, message.by === session.id);
        break;
      case "hazard": {
        const seconds = Math.max(0.1, session.secondsUntil(message.lands));
        effects.warn(message.kind, message.at, seconds);
        if (message.kind === "lightning") {
          setTimeout(() => {
            if (this.session !== session) return;
            sound.play("thunder", message.at, 1.5);
            effects.shakeFrom(message.at, this.drawn, 0.8);
          }, seconds * 1000);
        }
        break;
      }
      case "round":
        sound.play(message.round.phase === "break" ? "round-end" : "round-start");
        hud.set({ showScores: message.round.phase === "break" });
        // The server clears the sky between rounds.
        if (message.round.phase === "playing") this.comets.clear();
        break;
      case "blocked": {
        this.blocked.clear();
        for (const id of message.ids) this.blocked.add(id);
        const card = hud.get().person;
        if (card) hud.set({ person: { ...card, blocked: this.blocked.has(card.id) } });
        break;
      }
      case "joined":
        this.renumbered(message.person.id);
        this.newcomers.add(message.person.id);
        if (!message.person.bot && message.person.id !== session.id) this.news(`${message.person.name} landed`);
        break;
      case "left": {
        const person = session.people.get(message.id);
        if (person && !person.bot) {
          this.news(`${person.name} left`);
          this.departed.set(message.id, person);
        }
        session.people.delete(message.id);
        const card = hud.get().person;
        if (card?.id === message.id) {
          if (card.bot) this.closePerson();
          else hud.set({ person: { ...card, gone: true, close: false, canFly: false } });
        }
        if (hud.get().ask?.from === message.id) hud.set({ ask: null });
        this.labels.remove(message.id);
        this.newcomers.delete(message.id);
        const rig = this.rigs.get(message.id);
        const seen = this.seenNow.get(message.id);
        this.rigs.delete(message.id);
        if (rig && seen && !(seen.flags & Flag.Dead)) this.vanish(message.id, rig);
        else this.avatars.forget(message.id);
        break;
      }
      case "welcome":
        // After a reconnection the server may have restarted, and numbers may belong to other people now.
        this.forgetPeople();
        hud.set({ ask: null, chat: hud.get().chat.map((line) => ({ ...line, from: null })) });
        this.closePerson();
        for (const index of this.world.pickups.keys()) this.pickups.setTaken(index, session.taken.has(index));
        break;
    }
  }

  /** Someone new has this number. Nothing said by the last person may point at them. */
  private renumbered(id: number): void {
    const { hud } = this;
    this.departed.delete(id);
    this.blocked.delete(id);
    if (hud.get().person?.id === id) this.closePerson();
    if (hud.get().chat.some((line) => line.from === id)) hud.set({ chat: hud.get().chat.map((line) => (line.from === id ? { ...line, from: null } : line)) });
  }

  private showAction(session: Session, from: number, to: number | null, action: ActionId): void {
    const at = (id: number) => (id === session.id ? this.drawn : this.seenNow.get(id)?.position);
    const place = at(from);
    if (!place) return;
    const chest = addScaled(vec3(), place, normalize(vec3(), place), 1.4);
    if (action === "slap") this.sound.play("slap", chest);
    if (action === "high-five") setTimeout(() => this.sound.play("slap", chest, 0.6), 480);
    if ((action === "hug" || action === "kiss") && to !== null) {
      this.effects.sparkle(chest, action === "kiss" ? [1, 0.42, 0.5] : [1, 0.8, 0.45]);
      this.sound.play("sparkle", chest);
    }
  }

  private showPickup(index: number, mine: boolean): void {
    const { position, direction, kind } = this.world.pickups[index];
    const at = addScaled(vec3(), position, direction, 0.8);
    this.effects.sparkle(at, kind.type === "health" ? HEALTH_COLOR : pickupColor(this.pickups.types[index]));
    this.sound.play(kind.type === "health" ? "heal" : "pickup", mine ? undefined : at);
  }

  private showKill(session: Session, message: Extract<ServerMessage, { t: "kill" }>): void {
    const { killer, victim } = message;
    const mine = killer === session.id || victim === session.id;
    const look = this.rigs.get(victim === session.id ? ME : victim)?.look;
    const place = victim === session.id ? this.drawn : this.seenNow.get(victim)?.position;
    if (place && look) {
      this.effects.stardust(place, [CLOTHES[look.topColour], CLOTHES[look.bottomColour], GLOWS[look.glow]]);
      this.sound.play("death", place, victim === session.id ? 0.9 : 0.7);
    }
    if (killer === session.id) this.sound.play("kill");
    const key = ++this.lineKey;
    const title = (id: number | null, me = "You") => (id === null ? null : id === session.id ? me : session.people.get(id)?.name ?? "Someone");
    this.feedTimes.set(key, this.seconds);
    this.hud.set({
      feed: [...this.hud.get().feed, { key, killer: title(killer), victim: title(victim, killer === null ? "You" : "you") ?? "Someone", how: message.how, head: message.head, mine }].slice(-FEED_KEPT),
      ...(victim === session.id ? { killedBy: killer === null ? null : title(killer) } : {}),
    });
  }

  private news(text: string): void {
    this.addLine({ kind: "news", from: null, text });
  }

  private addLine(line: { kind: ChatLine["kind"]; from: number | null; text: string; mine?: boolean }): void {
    const { session } = this;
    const mine = line.mine ?? (line.from !== null && line.from === session?.id);
    const rig = line.from === null ? undefined : this.rigs.get(line.from === session?.id ? ME : line.from);
    const look = rig?.look ?? null;
    const full: ChatLine = {
      key: ++this.lineKey, kind: line.kind, from: line.from, text: line.text, mine,
      name: line.from === null ? "" : line.from === session?.id ? "You" : session?.people.get(line.from)?.name ?? "Someone",
      color: look ? cssColor(CLOTHES[look.topColour]) : "",
    };
    this.hud.set({ chat: [...this.hud.get().chat, full].slice(-CHAT_KEPT) });
  }

  // --- The numbers on screen ---

  private updateHud(session: Session, armed: boolean, dt: number): void {
    this.sinceHud += dt;
    const { controls, hud } = this;
    // The thumbstick follows the thumb, so it can't wait.
    hud.set({ stick: controls.stick, touch: controls.touch, mouse: controls.mouse, onTarget: this.onTargetFor > 0 });
    if (this.sinceHud < HUD_EVERY) return;
    this.sinceHud = 0;

    const { self, prediction, round } = session;
    const { env } = this.world;
    const up = normalize(vec3(), prediction.body.position);
    const now = session.time.serverTime();
    const change = nextLightChange(env, now, up);
    const gun = activeGun(prediction.arms);
    const second = prediction.arms.guns.find((g) => g !== gun);
    const law = this.spec.recipe.law;
    let people = 0;
    let bots = 0;
    for (const person of session.scores.keys()) {
      if (session.people.get(person)?.bot) bots++;
      else people++;
    }
    const scores = [...session.scores.values()]
      .filter((s) => session.people.has(s.id))
      .map((s) => ({ ...s, name: session.people.get(s.id)!.name, bot: session.people.get(s.id)!.bot, me: s.id === session.id }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
    const state = hud.get();
    const feed = state.feed.filter((line) => this.seconds - (this.feedTimes.get(line.key) ?? 0) < FEED_SECONDS);
    const card = state.person;
    const cardSeen = card && this.seenNow.get(card.id);
    const canFly = law !== "warzone" && !armed && !session.dead;

    hud.set({
      myId: session.id,
      health: Math.ceil(self?.health ?? MAX_HEALTH), shield: Math.ceil(self?.shield ?? MAX_SHIELD), dead: session.dead,
      respawnIn: session.dead ? Math.max(0, Math.ceil((this.respawnAt - now) / 1000)) : 0,
      ...(self ? sameGun(state.gun, {
        id: gun.id, name: WEAPONS[gun.id].name, rounds: gun.rounds, spare: gun.spare, reloading: prediction.arms.reload > 0,
        second: second ? WEAPONS[second.id].name : null,
      }) : {}),
      fuel: Math.round((prediction.body.fuel / FUEL_SECONDS) * 40) / 40,
      safety: law === "haven" ? "haven" : armed || session.dead ? "exposed" : this.world.inTownSquare(up) ? "town" : law === "wild" ? "light" : "exposed",
      lightIn: change ? Math.round(change.inMs / 1000) : null, lightTo: change?.to ?? "dark",
      hour: Math.round(localHour(env, session.clock, up) * 12) / 12,
      bloodMoon: session.clock.bloodMoon,
      people, bots, round,
      roundLeft: round.phase === "open" ? 0 : Math.max(0, Math.ceil((round.endsAt - now) / 1000)),
      ...(sameScores(state.scores, scores) ? {} : { scores }),
      ...(feed.length === state.feed.length ? {} : { feed }),
      ...(card && cardSeen ? { person: samePerson(card, { ...card, close: distance(cardSeen.position, this.drawn) < ACTION_REACH, canFly }) } : {}),
      spread: Math.round(currentSpread(prediction.arms, this.buttons) * 400) / 400,
      zoomed: armed && (this.buttons & Button.Focus) !== 0,
      ping: Math.round(session.time.ping), fps: this.pacer.fps,
    });
  }

  // --- Controls that aren't movement ---

  private pressed(press: Press): void {
    const { hud } = this;
    if (hud.get().screen !== "play") return;
    switch (press) {
      case "chat": return this.setTyping(true);
      case "actions": return this.openActions(!hud.get().actionsOpen);
      case "scores-on": return hud.set({ showScores: true });
      case "scores-off": return hud.set({ showScores: hud.get().round.phase === "break" });
      case "menu": return this.openMenu(true);
      case "wave": return this.act("wave");
      case "dismiss": return this.dismiss();
      case "person": {
        const id = this.pick(0, 0, 12);
        if (id !== null) this.openPerson(id);
        return;
      }
    }
  }

  /** The world was touched while something was open over it. */
  private dismiss(): void {
    const { typing, actionsOpen, person } = this.hud.get();
    if (typing) this.setTyping(false);
    else if (actionsOpen) this.openActions(false);
    else if (person) this.closePerson();
  }

  private tapped(x: number, y: number): void {
    const { clientWidth, clientHeight } = this.parts.canvas;
    const { screen, actionsOpen, person } = this.hud.get();
    if (screen !== "play") return;
    if (actionsOpen || person) return this.dismiss();
    // In a fight, thumbs are for aiming. Names in the chat and the list of people still work.
    if (this.session?.exposed()) return;
    const id = this.pick((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2, 26);
    if (id !== null) this.openPerson(id);
  }

  /** Who is under a point on screen? Forgiving, because thumbs are. */
  private pick(x: number, y: number, reach: number): number | null {
    const { camera } = this.stage;
    const ray = new Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    let best: number | null = null;
    let bestScore = 0.09;
    for (const seen of this.seenNow.values()) {
      const chest = addScaled(vec3(), seen.position, normalize(vec3(), seen.position), 1);
      const to = sub(vec3(), chest, camera.position);
      const metres = length(to);
      if (metres > reach || this.rigs.get(seen.id)?.hidden) continue;
      const aside = length(cross(vec3(), to, ray)) / metres;
      const score = aside - 0.45 / metres;
      if (dot(to, ray) > 0 && score < bestScore) {
        bestScore = score;
        best = seen.id;
      }
    }
    return best;
  }

  // --- For the interface ---

  /** Call from a tap or key press, so the browser allows sound. */
  wakeSound(): void {
    this.sound.start();
  }

  tick(name: "tap" | "sparkle" = "tap"): void {
    this.sound.play(name);
  }

  show(screen: Screen): void {
    this.hud.set({ screen });
    if (screen !== "look") return;
    this.spin = 0;
    this.rigFor(ME, this.myLook).arrive(this.seconds + 0.45);
  }

  /** Changes your character. The new part forms on them if they're on screen. */
  setLook(look: number, greet = false): void {
    this.myLook = look;
    this.rigs.get(ME)?.dress(look, this.seconds);
    if (greet) this.demoAction = { id: "wave", until: this.seconds + 2.2 };
  }

  /**
   * Pictures of you with every choice for one part, side by side in one canvas.
   * The rest of the outfit is what you're wearing now.
   */
  pictures(part: Dressing, look: number, size: number): HTMLCanvasElement | null {
    const { planet } = this.stage;
    if (!planet) return null;
    this.mirror ??= new Mirror(planet.env, this.wardrobe);
    const now = unpackLook(look);
    const looks = Array.from({ length: CHOICES[part] }, (_, i) => ({ ...now, [part]: i }));
    return this.mirror.take(this.stage.renderer, looks, FRAMINGS[part], size);
  }

  coverPicture(cover: Cover): void {
    this.cover = cover;
  }

  dressing(part: Dressing): void {
    this.hud.set({ dressing: part });
  }

  // --- Your character's own screen: drag to turn them round, tap a part to change it ---

  private turned(forward: Vec3, feet: Vec3): Vec3 {
    const up = normalize(vec3(), feet);
    const side = cross(vec3(), up, forward);
    const front = scale(vec3(), forward, Math.cos(this.spin));
    return addScaled(front, front, side, Math.sin(this.spin));
  }

  private readonly turnStart = (event: PointerEvent): void => {
    if (this.hud.get().screen !== "look") return;
    this.spinDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: this.spin, moved: false };
  };

  private readonly turnMove = (event: PointerEvent): void => {
    const drag = this.spinDrag;
    if (!drag || drag.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) drag.moved = true;
    if (drag.moved) this.spin = drag.from + (event.clientX - drag.x) * 0.012;
  };

  private readonly turnEnd = (event: PointerEvent): void => {
    const drag = this.spinDrag;
    if (!drag || drag.id !== event.pointerId) return;
    this.spinDrag = null;
    if (drag.moved || event.type !== "pointerup" || this.hud.get().screen !== "look") return;
    const { clientWidth, clientHeight } = this.parts.canvas;
    const feet = this.standingSpot();
    const up = normalize(vec3(), feet);
    const onScreen = (height: number) => {
      const p = addScaled(vec3(), feet, up, height);
      const v = new Vector3(p.x, p.y, p.z).project(this.stage.camera);
      return { x: (v.x * 0.5 + 0.5) * clientWidth, y: (0.5 - v.y * 0.5) * clientHeight };
    };
    const [crown, sole] = [onScreen(1.9), onScreen(0)];
    const tall = sole.y - crown.y;
    if (Math.abs(event.clientX - crown.x) > tall * 0.3) return;
    const height = 1.9 * (1 - (event.clientY - crown.y) / tall);
    if (height > 2.1 || height < -0.1) return;
    this.tick();
    this.dressing(height > 1.56 ? "head" : height > 1.27 ? "face" : height > 0.8 ? "top" : "bottom");
  };

  /** Shows a planet from space, on the galaxy and Mixer screens. */
  preview(spec: PlanetSpec, atOnce = false): void {
    if (spec.id !== (this.nextSpec ?? this.spec).id) {
      this.backdrop = null;
      this.nextSpec = atOnce ? null : spec;
      if (atOnce) this.showWorld(spec, new World(spec));
    }
    // Shown at once means someone is about to stand there, so give them company.
    if (atOnce && !this.backdrop) this.startBackdrop();
  }

  /** Goes to a planet. Without a server address, it runs here with bots. */
  land(spec: PlanetSpec, profile: Profile, server: string | null): void {
    this.session?.close();
    this.backdrop = null;
    this.nextSpec = null;
    this.forgetPeople();
    if (spec.id !== this.spec.id) this.showWorld(spec, spec.id === this.spec.id ? this.world : new World(spec));
    this.landed = false;
    this.myLook = profile.look;
    this.sinceStep = 0;
    this.feedTimes.clear();
    this.hud.set({
      screen: "play", practice: server === null, status: { is: "connecting" }, chat: [], feed: [], ask: null, person: null, killedBy: null,
      typing: false, actionsOpen: false, menuOpen: false, showScores: false, dead: false, scores: [], hits: 0, hurts: 0,
    });
    const world = this.world;
    const session: Session = new Session({
      spec, world, profile,
      connect: () => (server === null ? new LocalTransport(new PlanetRoom({ spec, world, idleLimits: false })) : new SocketTransport(server)),
      onStatus: (status) => this.statusChanged(status),
      onMessage: (message) => {
        if (this.session === session || this.session === null) this.heard(session, message);
      },
    });
    this.session = session;
    this.hud.set({ status: session.status });
  }

  private statusChanged(status: Status): void {
    this.hud.set({ status });
    if (status.is === "ended") this.controls.setEnabled(false);
  }

  /** Back to space. */
  leave(to: Screen = "galaxy"): void {
    const me = this.landed && !this.session?.dead ? this.rigs.get(ME) : undefined;
    this.session?.close();
    this.session = null;
    this.controls.setEnabled(false);
    this.forgetPeople();
    // The camera pulls away as you come apart below it.
    if (me) this.vanish(ME, me);
    this.landed = false;
    this.away = 0;
    this.hud.set({ screen: to, status: null, menuOpen: false, typing: false, actionsOpen: false, person: null, ask: null, showScores: false });
  }

  setTyping(typing: boolean): void {
    this.hud.set({ typing, actionsOpen: false, person: null });
    this.giveControl();
  }

  openActions(open: boolean): void {
    this.hud.set({ actionsOpen: open, person: null });
    this.giveControl();
  }

  openMenu(open: boolean): void {
    this.hud.set({ menuOpen: open, person: null, actionsOpen: false, ...(open ? { typing: false } : {}) });
    this.giveControl();
  }

  /** You steer unless something is open. On a phone you can still walk with a card open, because it leaves the stick free. */
  private giveControl(): void {
    const { typing, menuOpen, actionsOpen, person } = this.hud.get();
    const busy = typing || menuOpen || (!this.controls.touch && (actionsOpen || person !== null));
    this.controls.setEnabled(this.landed && this.session !== null && this.session.status.is !== "ended" && !busy);
  }

  showEveryone(show: boolean): void {
    this.hud.set({ showScores: show });
  }

  openPerson(id: number): void {
    const { session } = this;
    if (!session || id === session.id) return;
    const here = session.people.get(id);
    const person = here ?? this.departed.get(id);
    if (!person) return;
    const seen = this.seenNow.get(id);
    this.hud.set({
      actionsOpen: false, typing: false, showScores: this.hud.get().round.phase === "break",
      person: {
        id, name: person.name, bot: person.bot, blocked: this.blocked.has(id), gone: !here,
        close: seen ? distance(seen.position, this.drawn) < ACTION_REACH : false,
        canFly: here !== undefined && this.spec.recipe.law !== "warzone" && !session.exposed(),
      },
    });
    this.giveControl();
  }

  closePerson(): void {
    this.hud.set({ person: null });
    this.giveControl();
  }

  say(text: string): void {
    if (text.trim()) this.session?.say({ t: "chat", text });
  }

  act(action: ActionId, target?: number): void {
    this.session?.say(target === undefined ? { t: "act", action } : { t: "act", action, target });
  }

  answer(yes: boolean): void {
    const { ask } = this.hud.get();
    if (ask) this.session?.say({ t: "reply", from: ask.from, action: ask.action, yes });
    this.hud.set({ ask: null });
  }

  flyTo(id: number): void {
    this.session?.say({ t: "hop", target: id });
  }

  block(id: number, on: boolean): void {
    if (on) this.blocked.add(id);
    else this.blocked.delete(id);
    this.session?.say({ t: "block", target: id, on });
    const card = this.hud.get().person;
    if (card?.id === id) this.hud.set({ person: { ...card, blocked: on } });
  }

  report(id: number, reason: ReportReason): void {
    this.blocked.add(id);
    this.session?.say({ t: "report", target: id, reason });
  }
}

/** "waves" becomes "wave", for lines about you. */
function plain(verb: string): string {
  const special: Record<string, string> = { "high-fives": "high-five", kisses: "kiss" };
  return special[verb] ?? verb.replace(/s$/, "");
}

function cssColor(c: Rgb): string {
  const channel = (v: number) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
  return `rgb(${channel(c[0])} ${channel(c[1])} ${channel(c[2])})`;
}

const sameGun = (old: Hud["gun"], next: NonNullable<Hud["gun"]>): Partial<Hud> =>
  old && old.id === next.id && old.rounds === next.rounds && old.spare === next.spare && old.reloading === next.reloading && old.second === next.second
    ? {} : { gun: next };

const sameScores = (a: Hud["scores"], b: Hud["scores"]): boolean =>
  a.length === b.length && a.every((row, i) => row.id === b[i].id && row.kills === b[i].kills && row.deaths === b[i].deaths);

const samePerson = (a: NonNullable<Hud["person"]>, b: NonNullable<Hud["person"]>): NonNullable<Hud["person"]> =>
  a.close === b.close && a.canFly === b.canFly ? a : b;
