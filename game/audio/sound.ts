import { clamp, distance, dot, normalize, sub, vec3, type Vec3 } from "../../shared/math/vec3";
import type { World } from "../../shared/planet/world";
import { BEATS_PER_SECOND, makeKit, playBeat, SOUNDS, STEPS_PER_BEAT, type Kit, type SoundName } from "./sounds";

/** Beyond this nobody hears it, in metres. */
const HEARING = 46;
const MUSIC_REACH = 24;
/** Most of the same sound at once, so a big fight stays clear. */
const SAME_SOUND_GAP = 0.022;

interface Loop {
  gain: GainNode;
  filter: BiquadFilterNode;
}

/** Plays sounds where they happen: quieter, duller and off to one side with distance. */
export class SoundStage {
  private ctx: AudioContext | null = null;
  private kit: Kit | null = null;
  private master: GainNode | null = null;
  private world: World | null = null;
  private music: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private wind: Loop | null = null;
  private rain: Loop | null = null;
  private jet: Loop | null = null;
  private rocket: Loop | null = null;
  private lava: Loop | null = null;
  private nextStep = 0;
  private nextCricket = 0;
  private readonly lastPlayed = new Map<SoundName, number>();
  private readonly ear = vec3();
  private readonly right = vec3(1, 0, 0);
  private volume = 0.8;

  /** Browsers only allow sound after a tap or key press, so call this from one. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Context = globalThis.AudioContext;
    if (!Context) return;
    const ctx = (this.ctx = new Context({ latencyHint: "interactive" }));
    this.kit = makeKit(ctx);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(limiter).connect(ctx.destination);

    this.wind = this.loop("bandpass", 420, 0.5);
    this.rain = this.loop("highpass", 2600, 0.4);
    this.jet = this.loop("lowpass", 900, 0.8);
    this.rocket = this.loop("bandpass", 700, 0.7);
    this.lava = this.loop("lowpass", 120, 1.2);
    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = "lowpass";
    this.music.connect(this.musicFilter).connect(this.master);
  }

  private loop(type: BiquadFilterType, frequency: number, q: number): Loop {
    const { ctx, kit, master } = this;
    const source = ctx!.createBufferSource();
    source.buffer = kit!.noise;
    source.loop = true;
    const filter = ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx!.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master!);
    source.start();
    return { gain, filter };
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  setWorld(world: World): void {
    this.world = world;
  }

  setPaused(paused: boolean): void {
    if (paused) void this.ctx?.suspend().catch(() => {});
    else this.nudge();
  }

  /** Phones silence a page after a call or a locked screen, and wait for a touch before letting it play again. */
  nudge(): void {
    const { ctx } = this;
    if (ctx && ctx.state !== "running" && ctx.state !== "closed" && !document.hidden) void ctx.resume().catch(() => {});
  }

  /** Plays a sound at a place on the planet, or right by your ear if `at` is left out. */
  play(name: SoundName, at?: Vec3, loudness = 1): void {
    const { ctx, kit, master } = this;
    if (!ctx || !kit || !master || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < SAME_SOUND_GAP) return;

    let gain = loudness;
    let pan = 0;
    let bright = 20_000;
    if (at) {
      const metres = distance(at, this.ear);
      if (metres > HEARING) return;
      const near = 1 - metres / HEARING;
      gain *= near * near * (this.world?.env.soundCarry ?? 1);
      bright = 900 + 15_000 * near * near;
      pan = metres > 0.5 ? dot(normalize(vec3(), sub(vec3(), at, this.ear)), this.right) * 0.75 : 0;
      // With no air you only feel things through the ground.
      if (this.world && !this.world.env.hasAir) bright = Math.min(bright, 420);
    }
    if (gain < 0.004) return;
    this.lastPlayed.set(name, now);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = bright;
    const level = ctx.createGain();
    level.gain.value = gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);
    filter.connect(level).connect(panner).connect(master);
    SOUNDS[name](kit, filter, now + 0.004, Math.random());
    // Let go of the parts once the sound is over.
    setTimeout(() => panner.disconnect(), 4_800);
  }

  /** Call every frame with where the camera is and what's going on around it. */
  update(state: {
    ear: Vec3;
    right: Vec3;
    seconds: number;
    sunHeight: number;
    jetting: boolean;
    rocket: { metres: number } | null;
    danceFloor: number;
    rainStrength: number;
    sandstorm: boolean;
    lavaMetres: number;
    altitude: number;
  }): void {
    Object.assign(this.ear, state.ear);
    Object.assign(this.right, state.right);
    const { ctx, kit, world } = this;
    if (!ctx || !kit || !world || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const { env } = world;
    const air = env.hasAir ? 1 : 0;
    const set = (loop: Loop | null, gain: number, frequency?: number, ease = 0.25) => {
      if (!loop) return;
      loop.gain.gain.setTargetAtTime(gain, now, ease);
      if (frequency) loop.filter.frequency.setTargetAtTime(frequency, now, ease);
    };
    const gusts = 0.6 + 0.4 * Math.sin(state.seconds * 0.43) * Math.sin(state.seconds * 0.27 + 1);
    const blow = 0.02 + env.windForce * 0.02 + (state.sandstorm ? 0.14 * state.rainStrength : 0) + Math.min(0.08, state.altitude * 0.003);
    set(this.wind, air * blow * gusts, 260 + gusts * 340 + state.altitude * 8, 0.4);
    set(this.rain, state.sandstorm ? 0 : 0.055 * state.rainStrength * air);
    set(this.jet, state.jetting ? 0.2 : 0, state.jetting ? 1300 : 500, 0.03);
    const whoosh = state.rocket ? clamp(1 - state.rocket.metres / 30, 0, 1) : 0;
    set(this.rocket, whoosh * whoosh * 0.4 * env.soundCarry, 380 + whoosh * 900, 0.05);
    set(this.lava, clamp(1 - state.lavaMetres / 14, 0, 1) * 0.3, 90, 0.4);

    this.playMusic(state.danceFloor, state.seconds, now);
    // Crickets come out after dark, where there's anything green for them.
    const { life } = world.spec.recipe.dials;
    if (air && state.sunHeight < -0.05 && (life === "meadow" || life === "jungle") && now > this.nextCricket) {
      this.nextCricket = now + 0.35 + Math.random() * 1.4;
      this.cricket(now);
    }
  }

  private playMusic(metres: number, seconds: number, now: number): void {
    const near = clamp(1 - metres / MUSIC_REACH, 0, 1);
    this.music!.gain.setTargetAtTime(near * near * 0.42, now, 0.2);
    this.musicFilter!.frequency.setTargetAtTime(300 + near * near * 9_000, now, 0.2);
    if (near <= 0) {
      this.nextStep = 0;
      return;
    }
    // The beat follows the game's clock, so dancers and music stay together.
    const perStep = 1 / (BEATS_PER_SECOND * STEPS_PER_BEAT);
    const ahead = 0.14;
    let step = Math.max(this.nextStep, Math.ceil(seconds / perStep));
    if (step * perStep > seconds + 1) step = Math.ceil(seconds / perStep);
    for (; step * perStep < seconds + ahead; step++) playBeat(this.kit!, this.music!, now + step * perStep - seconds + 0.01, step);
    this.nextStep = step;
  }

  private cricket(now: number): void {
    const { ctx, master } = this;
    const level = ctx!.createGain();
    const panner = ctx!.createStereoPanner();
    panner.pan.value = Math.random() * 1.8 - 0.9;
    level.gain.value = 0;
    const oscillator = ctx!.createOscillator();
    oscillator.frequency.value = 4100 + Math.random() * 700;
    const loud = 0.004 + Math.random() * 0.008;
    for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) {
      level.gain.setTargetAtTime(loud, now + i * 0.06, 0.006);
      level.gain.setTargetAtTime(0, now + i * 0.06 + 0.026, 0.008);
    }
    oscillator.connect(level).connect(panner).connect(master!);
    oscillator.start(now);
    oscillator.stop(now + 0.6);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
