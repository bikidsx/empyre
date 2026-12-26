/**
 * Every sound in the game, built from noise and simple tones. Nothing is
 * downloaded. Each recipe adds its parts to `out` starting at time `t`, so the
 * same code can also be rendered offline to check its loudness.
 */

export interface Kit {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
}

export type SoundName =
  | "sidearm" | "buzzer" | "scattergun" | "ranger" | "longshot" | "comet"
  | "step" | "step-ice" | "jump" | "land" | "bounce" | "splash" | "reload" | "swap" | "empty" | "pickup" | "heal"
  | "hit" | "headshot" | "kill" | "hurt" | "death" | "beam-in" | "beam-out" | "boom" | "thunder"
  | "chat" | "ask" | "tap" | "slap" | "sparkle" | "round-start" | "round-end" | "blood-moon";

export function makeKit(ctx: BaseAudioContext): Kit {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  // A fixed pattern, so every device sounds the same.
  let seed = 22695477;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    data[i] = seed / 2147483648;
  }
  return { ctx, noise };
}

interface NoiseShape {
  gain: number;
  /** Seconds to rise and to fade. */
  attack?: number;
  decay: number;
  type?: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  delay?: number;
}

function hiss({ ctx, noise }: Kit, out: AudioNode, t: number, s: NoiseShape): void {
  const start = t + (s.delay ?? 0);
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = s.type ?? "lowpass";
  filter.Q.value = s.q ?? 0.7;
  filter.frequency.setValueAtTime(s.from, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, s.to ?? s.from), start + s.decay);
  const level = envelope(ctx, start, s.gain, s.attack ?? 0.001, s.decay);
  source.connect(filter).connect(level).connect(out);
  source.start(start, (start * 7.13) % 1.5);
  source.stop(start + (s.attack ?? 0.001) + s.decay + 0.05);
}

interface ToneShape {
  gain: number;
  attack?: number;
  decay: number;
  type?: OscillatorType;
  from: number;
  to?: number;
  /** Seconds the pitch takes to slide. */
  slide?: number;
  delay?: number;
}

function tone({ ctx }: Kit, out: AudioNode, t: number, s: ToneShape): void {
  const start = t + (s.delay ?? 0);
  const oscillator = ctx.createOscillator();
  oscillator.type = s.type ?? "sine";
  oscillator.frequency.setValueAtTime(s.from, start);
  if (s.to) oscillator.frequency.exponentialRampToValueAtTime(s.to, start + (s.slide ?? s.decay));
  const level = envelope(ctx, start, s.gain, s.attack ?? 0.002, s.decay);
  oscillator.connect(level).connect(out);
  oscillator.start(start);
  oscillator.stop(start + (s.attack ?? 0.002) + s.decay + 0.05);
}

function envelope(ctx: BaseAudioContext, start: number, peak: number, attack: number, decay: number): GainNode {
  const level = ctx.createGain();
  level.gain.setValueAtTime(0.0001, start);
  level.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
  level.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
  return level;
}

type Recipe = (kit: Kit, out: AudioNode, t: number, vary: number) => void;

/** `vary` is a random number from 0 to 1, so repeated sounds aren't identical. */
export const SOUNDS: Record<SoundName, Recipe> = {
  sidearm: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.5, decay: 0.09, from: 5200 + v * 600, to: 700 });
    tone(k, o, t, { gain: 0.45, decay: 0.09, from: 210, to: 62 });
    hiss(k, o, t, { gain: 0.09, decay: 0.24, type: "bandpass", from: 900, to: 400, delay: 0.03 });
  },
  buzzer: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.32, decay: 0.05, type: "bandpass", from: 2600 + v * 500, to: 1300, q: 0.9 });
    tone(k, o, t, { gain: 0.28, decay: 0.05, type: "square", from: 170 + v * 20, to: 80 });
  },
  scattergun: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.75, decay: 0.2, from: 4200, to: 260 });
    tone(k, o, t, { gain: 0.75, decay: 0.2, from: 150, to: 38 });
    hiss(k, o, t, { gain: 0.16, decay: 0.45, from: 1200 + v * 200, to: 200, delay: 0.05 });
    hiss(k, o, t, { gain: 0.1, decay: 0.04, type: "highpass", from: 2500, delay: 0.42 });
    hiss(k, o, t, { gain: 0.12, decay: 0.05, type: "highpass", from: 1800, delay: 0.54 });
  },
  ranger: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.5, decay: 0.08, from: 6400 + v * 800, to: 900 });
    tone(k, o, t, { gain: 0.42, decay: 0.075, type: "triangle", from: 190, to: 58 });
    hiss(k, o, t, { gain: 0.1, decay: 0.3, type: "bandpass", from: 1400, to: 380, delay: 0.02 });
  },
  longshot: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.8, decay: 0.13, from: 9000, to: 600 });
    tone(k, o, t, { gain: 0.7, decay: 0.28, from: 230, to: 34 });
    hiss(k, o, t, { gain: 0.2, decay: 0.95, type: "bandpass", from: 1000 + v * 200, to: 220, q: 0.5, delay: 0.05 });
  },
  comet: (k, o, t) => {
    hiss(k, o, t, { gain: 0.55, attack: 0.02, decay: 0.5, from: 500, to: 2600 });
    tone(k, o, t, { gain: 0.6, decay: 0.3, from: 105, to: 40 });
    tone(k, o, t, { gain: 0.09, decay: 0.45, type: "sawtooth", from: 180, to: 640 });
  },
  step: (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.16, decay: 0.055, type: "bandpass", from: 620 + v * 380, to: 240, q: 0.8 });
    tone(k, o, t, { gain: 0.1, decay: 0.05, from: 105 + v * 20, to: 58 });
  },
  "step-ice": (k, o, t, v) => {
    hiss(k, o, t, { gain: 0.11, decay: 0.06, type: "highpass", from: 2800 + v * 900 });
    tone(k, o, t, { gain: 0.045, decay: 0.09, from: 1500 + v * 600, to: 900 });
  },
  jump: (k, o, t) => {
    hiss(k, o, t, { gain: 0.1, decay: 0.12, type: "bandpass", from: 500, to: 1500 });
    tone(k, o, t, { gain: 0.08, decay: 0.12, from: 170, to: 330 });
  },
  land: (k, o, t) => {
    hiss(k, o, t, { gain: 0.25, decay: 0.11, from: 900, to: 150 });
    tone(k, o, t, { gain: 0.32, decay: 0.12, from: 115, to: 42 });
  },
  bounce: (k, o, t) => {
    tone(k, o, t, { gain: 0.34, decay: 0.3, from: 120, to: 520, slide: 0.16 });
    tone(k, o, t, { gain: 0.12, decay: 0.22, type: "triangle", from: 240, to: 1040, slide: 0.16 });
  },
  splash: (k, o, t) => {
    hiss(k, o, t, { gain: 0.3, attack: 0.01, decay: 0.38, type: "bandpass", from: 900, to: 2400, q: 0.5 });
    hiss(k, o, t, { gain: 0.14, attack: 0.05, decay: 0.5, type: "highpass", from: 3200, delay: 0.08 });
  },
  reload: (k, o, t) => {
    hiss(k, o, t, { gain: 0.16, decay: 0.035, type: "bandpass", from: 2400, q: 2 });
    hiss(k, o, t, { gain: 0.2, decay: 0.045, type: "bandpass", from: 1500, q: 2, delay: 0.24 });
    tone(k, o, t, { gain: 0.09, decay: 0.05, from: 420, to: 260, delay: 0.24 });
  },
  swap: (k, o, t) => {
    hiss(k, o, t, { gain: 0.11, decay: 0.05, type: "bandpass", from: 1900, to: 3200, q: 1.5 });
    hiss(k, o, t, { gain: 0.1, decay: 0.04, type: "bandpass", from: 1300, q: 2, delay: 0.09 });
  },
  empty: (k, o, t) => hiss(k, o, t, { gain: 0.14, decay: 0.03, type: "bandpass", from: 3000, q: 3 }),
  pickup: (k, o, t) => {
    tone(k, o, t, { gain: 0.16, decay: 0.12, type: "triangle", from: 392 });
    tone(k, o, t, { gain: 0.18, decay: 0.24, type: "triangle", from: 587, delay: 0.08 });
    hiss(k, o, t, { gain: 0.1, decay: 0.05, type: "bandpass", from: 2000, q: 2 });
  },
  heal: (k, o, t) => {
    for (const [i, f] of [523, 659, 784].entries()) tone(k, o, t, { gain: 0.12, attack: 0.01, decay: 0.35, from: f, delay: i * 0.07 });
  },
  hit: (k, o, t) => {
    hiss(k, o, t, { gain: 0.24, decay: 0.028, type: "bandpass", from: 3600, q: 1.6 });
    tone(k, o, t, { gain: 0.14, decay: 0.04, from: 1250, to: 900 });
  },
  headshot: (k, o, t) => {
    hiss(k, o, t, { gain: 0.24, decay: 0.03, type: "bandpass", from: 4600, q: 1.6 });
    tone(k, o, t, { gain: 0.24, decay: 0.16, from: 1960 });
    tone(k, o, t, { gain: 0.1, decay: 0.2, from: 2940 });
  },
  kill: (k, o, t) => {
    tone(k, o, t, { gain: 0.24, decay: 0.11, type: "triangle", from: 440 });
    tone(k, o, t, { gain: 0.28, decay: 0.3, type: "triangle", from: 660, delay: 0.09 });
    tone(k, o, t, { gain: 0.12, decay: 0.4, from: 1320, delay: 0.09 });
  },
  hurt: (k, o, t) => {
    tone(k, o, t, { gain: 0.4, decay: 0.13, from: 170, to: 62 });
    hiss(k, o, t, { gain: 0.22, decay: 0.08, from: 1500, to: 300 });
  },
  death: (k, o, t) => {
    tone(k, o, t, { gain: 0.3, decay: 0.75, type: "triangle", from: 520, to: 65 });
    for (let i = 0; i < 7; i++) tone(k, o, t, { gain: 0.07, decay: 0.32, from: 2600 - i * 260 + (i % 2) * 400, delay: 0.05 + i * 0.06 });
    hiss(k, o, t, { gain: 0.16, attack: 0.04, decay: 0.7, type: "highpass", from: 3000 });
  },
  // Falling glints that land on a warm chord.
  "beam-in": (k, o, t) => {
    hiss(k, o, t, { gain: 0.13, attack: 0.32, decay: 0.4, type: "bandpass", from: 5200, to: 700 });
    for (const [i, f] of [2093, 1760, 1397, 1175, 880].entries()) tone(k, o, t, { gain: 0.05, attack: 0.004, decay: 0.24, from: f, delay: i * 0.085 });
    for (const f of [174.6, 261.6, 349.2]) tone(k, o, t, { gain: 0.085, attack: 0.05, decay: 0.75, type: "triangle", from: f, delay: 0.46 });
    tone(k, o, t, { gain: 0.24, decay: 0.24, from: 130, to: 58, delay: 0.5 });
  },
  // The same thing upwards, breaking up as it goes.
  "beam-out": (k, o, t) => {
    tone(k, o, t, { gain: 0.15, attack: 0.03, decay: 0.55, type: "triangle", from: 175, to: 700 });
    hiss(k, o, t, { gain: 0.12, attack: 0.22, decay: 0.42, type: "bandpass", from: 600, to: 6200 });
    for (const [i, f] of [784, 988, 1319, 1760, 2349].entries()) tone(k, o, t, { gain: 0.05, attack: 0.004, decay: 0.2, from: f, delay: 0.06 + i * 0.075 });
  },
  boom: (k, o, t, v) => {
    tone(k, o, t, { gain: 0.95, decay: 0.7, from: 125, to: 26 });
    hiss(k, o, t, { gain: 0.8, decay: 0.42, from: 3600, to: 130 });
    hiss(k, o, t, { gain: 0.5, attack: 0.03, decay: 2, from: 640 + v * 160, to: 70, delay: 0.05 });
  },
  thunder: (k, o, t) => {
    hiss(k, o, t, { gain: 0.9, decay: 0.12, type: "highpass", from: 1400 });
    hiss(k, o, t, { gain: 0.6, decay: 3, from: 900, to: 55, delay: 0.03 });
    tone(k, o, t, { gain: 0.5, decay: 1.1, from: 78, to: 26, delay: 0.05 });
  },
  chat: (k, o, t, v) => tone(k, o, t, { gain: 0.09, decay: 0.07, from: 620 + v * 60, to: 820 }),
  ask: (k, o, t) => {
    tone(k, o, t, { gain: 0.16, attack: 0.01, decay: 0.3, from: 587 });
    tone(k, o, t, { gain: 0.16, attack: 0.01, decay: 0.45, from: 880, delay: 0.14 });
  },
  tap: (k, o, t) => tone(k, o, t, { gain: 0.08, decay: 0.035, type: "triangle", from: 480, to: 360 }),
  slap: (k, o, t) => {
    hiss(k, o, t, { gain: 0.7, decay: 0.06, type: "bandpass", from: 1900, to: 900, q: 0.6 });
    hiss(k, o, t, { gain: 0.2, decay: 0.12, type: "highpass", from: 3000, delay: 0.004 });
  },
  sparkle: (k, o, t) => {
    for (const [i, f] of [1047, 1319, 1568, 2093].entries()) tone(k, o, t, { gain: 0.07, attack: 0.005, decay: 0.3, from: f, delay: i * 0.055 });
  },
  "round-start": (k, o, t) => {
    for (const [i, f] of [196, 196, 294].entries()) {
      tone(k, o, t, { gain: 0.24, attack: 0.02, decay: i === 2 ? 0.8 : 0.18, type: "sawtooth", from: f, delay: i * 0.22 });
    }
  },
  "round-end": (k, o, t) => {
    for (const [i, f] of [392, 330, 262, 196].entries()) tone(k, o, t, { gain: 0.2, attack: 0.02, decay: 0.5, type: "triangle", from: f, delay: i * 0.19 });
  },
  "blood-moon": (k, o, t) => {
    for (const f of [55, 82.5, 116]) tone(k, o, t, { gain: 0.26, attack: 0.5, decay: 3.2, type: "sawtooth", from: f, to: f * 0.97 });
    hiss(k, o, t, { gain: 0.18, attack: 1, decay: 2.6, from: 220, to: 90 });
  },
};

export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

/** One step of the dance floor's loop: four beats to the bar, sixteen steps. */
export function playBeat(kit: Kit, out: AudioNode, t: number, step: number): void {
  const s = step % 32;
  const four = s % 4;
  if (four === 0) {
    tone(kit, out, t, { gain: 0.75, decay: 0.2, from: 132, to: 44, slide: 0.09 });
    hiss(kit, out, t, { gain: 0.07, decay: 0.012, type: "highpass", from: 2000 });
  }
  if (s % 8 === 4) hiss(kit, out, t, { gain: 0.2, decay: 0.12, type: "bandpass", from: 1700, q: 0.7 });
  if (four === 2) hiss(kit, out, t, { gain: 0.1, decay: 0.06, type: "highpass", from: 7000 });
  else hiss(kit, out, t, { gain: 0.03, decay: 0.022, type: "highpass", from: 8500 });
  const bass = [55, 0, 0, 55, 0, 0, 65.4, 0, 82.4, 0, 0, 73.4, 0, 0, 49, 0, 55, 0, 0, 55, 0, 65.4, 0, 0, 98, 0, 82.4, 0, 73.4, 0, 65.4, 0][s];
  if (bass) tone(kit, out, t, { gain: 0.26, attack: 0.005, decay: 0.17, type: "triangle", from: bass * 2, to: bass * 1.98 });
  if (s === 0 || s === 6 || s === 14 || s === 22) {
    const chord = s < 16 ? [220, 261.6, 329.6] : [196, 246.9, 293.7];
    for (const f of chord) tone(kit, out, t, { gain: 0.05, attack: 0.006, decay: 0.24, type: "sawtooth", from: f });
  }
}

export const BEATS_PER_SECOND = 1.8;
export const STEPS_PER_BEAT = 4;
