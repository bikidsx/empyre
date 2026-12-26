import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry, RingGeometry, ShaderMaterial, Vector3, type PerspectiveCamera,
} from "three";
import { hash01 } from "../../shared/math/rng";
import { tangentFrame, tangents } from "../../shared/math/sphere";
import { addScaled, cross, distance, length, normalize, scale, sub, vec3, type Vec3 } from "../../shared/math/vec3";
import { sunHeight, temperature, weatherStrength, type Clock } from "../../shared/planet/clock";
import type { World } from "../../shared/planet/world";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FINISH } from "./glsl";
import { ModelBuilder, Glow } from "./model-builder";
import { mixRgb, rgb, type Rgb } from "./palette";
import { Particles } from "./particles";
import { frameMatrix, modelMaterial } from "./prop-view";
import { GUN_COLORS } from "./gun-models";

const TRACER_VERTEX = /* glsl */ `
uniform float uTime;
attribute vec4 aFrom; // position, birth
attribute vec4 aTo;   // position, width
attribute vec3 aTint;
varying vec2 vAt;
varying vec3 vTint;
varying float vFade;
void main() {
  float age = uTime - aFrom.w;
  float len = distance(aFrom.xyz, aTo.xyz);
  float flight = len / 260.0;
  float t = age / (flight + 0.07);
  if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // A short streak that runs along the line, leaving a thin trail.
  float head = min(1.0, age / max(flight, 0.001));
  float tail = max(0.0, head - 14.0 / max(len, 0.1)) + t * t * 0.4;
  float along = mix(min(tail, head), head, position.y + 0.5);
  vec3 p = mix(aFrom.xyz, aTo.xyz, along);
  vec3 dir = normalize(aTo.xyz - aFrom.xyz);
  vec3 side = normalize(cross(dir, p - cameraPosition));
  float width = aTo.w * (0.4 + 0.012 * distance(p, cameraPosition));
  p += side * position.x * width;
  vAt = vec2(position.x * 2.0, position.y + 0.5);
  vTint = aTint;
  vFade = 1.0 - t * t;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const TRACER_FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec3 vTint;
varying float vFade;
void main() {
  float core = pow(1.0 - abs(vAt.x), 2.0);
  vec3 color = mix(vTint, vec3(1.0), core * core * 0.7) * core * (0.25 + 0.75 * vAt.y) * vFade * 2.4;
  gl_FragColor = vec4(color, 1.0);
  ${FINISH}
}`;

const BLAST_VERTEX = /* glsl */ `
uniform float uTime;
attribute vec4 aBlast; // position, birth
attribute vec2 aKind;  // size, life
attribute float aFacet;
varying float vFacet;
varying vec3 vN;
varying vec3 vWorld;
varying float vT;
void main() {
  float t = (uTime - aBlast.w) / aKind.y;
  if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float grow = 1.0 - pow(1.0 - t, 3.0);
  vec3 p = aBlast.xyz + position * aKind.x * (0.25 + 0.75 * grow);
  vN = normalize(position);
  vFacet = aFacet;
  vWorld = p;
  vT = t;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const BLAST_FRAGMENT = /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
varying float vT;
varying float vFacet;
void main() {
  vec3 view = normalize(cameraPosition - vWorld);
  float facing = abs(dot(normalize(vN), view));
  // Facets burn away one by one instead of fading evenly.
  if (vFacet < vT * 1.7 - 0.62) discard;
  vec3 hot = mix(vec3(1.9, 1.35, 0.5), vec3(1.35, 0.34, 0.03), smoothstep(0.0, 0.42, vT + (1.0 - facing) * 0.3));
  if (!gl_FrontFacing) hot *= 1.25;
  hot = mix(hot, vec3(0.13, 0.09, 0.08), smoothstep(0.5, 0.95, vT));
  gl_FragColor = vec4(hot * (1.0 - vT * 0.35), 1.0);
  ${FINISH}
}`;

const MARK_VERTEX = /* glsl */ `
attribute vec4 aMark; // start, end, kind, unused
varying vec2 vAt;
varying vec4 vMark;
void main() {
  vAt = position.xy;
  vMark = aMark;
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const MARK_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vAt;
varying vec4 vMark;
void main() {
  float t = (uTime - vMark.x) / (vMark.y - vMark.x);
  if (t < 0.0 || t > 1.0) discard;
  float r = length(vAt);
  float a;
  vec3 color;
  if (vMark.z < 0.5) {
    // A warning on the ground: the inner ring closes in until it lands.
    float edge = smoothstep(0.05, 0.0, abs(r - 0.95));
    float closing = smoothstep(0.06, 0.0, abs(r - 0.95 * (1.0 - t)));
    a = edge * 0.8 + closing + 0.14 * step(r, 0.95);
    color = vec3(1.7, 0.35, 0.12);
  } else {
    // A shockwave running outwards.
    float ring = smoothstep(0.2, 0.0, abs(r - t * 0.95)) * step(r, t);
    a = ring * (1.0 - t) * 0.7;
    color = vec3(1.0, 0.86, 0.7);
  }
  gl_FragColor = vec4(color * a, a);
  ${FINISH}
}`;

const FALL_VERTEX = /* glsl */ `
uniform vec3 uShift;
uniform vec3 uFall;
uniform float uStretch;
uniform float uSize;
attribute vec3 aSeed;
varying vec2 vAt;
varying float vFade;
const float BOX = 17.0;
void main() {
  // Drops live in a repeating box that follows the camera, but stay put in the world.
  vec3 rel = mod(aSeed * BOX + uShift - cameraPosition, BOX) - BOX * 0.5;
  vec3 p = cameraPosition + rel;
  vec3 side = normalize(cross(uFall, rel + 0.001));
  float wobble = uStretch < 0.1 ? sin(aSeed.x * 40.0 + uShift.x + uShift.y) * 0.4 : 0.0;
  p += side * (position.x * uSize + wobble) + normalize(uFall) * position.y * max(uStretch, uSize);
  vAt = position.xy * 2.0;
  vFade = smoothstep(BOX * 0.5, BOX * 0.28, length(rel)) * smoothstep(0.5, 1.6, length(rel));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FALL_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uAlpha;
varying vec2 vAt;
varying float vFade;
void main() {
  float a = (1.0 - smoothstep(0.35, 1.0, length(vAt))) * vFade * uAlpha;
  gl_FragColor = vec4(uTint, a);
  ${FINISH}
}`;

const FIRE: Rgb[] = [rgb("#ffc24a", 1.5), rgb("#ff7414", 1.45), rgb("#ff3d0c", 1.25)];
const SMOKE: Rgb[] = [rgb("#6f6862"), rgb("#8b8279"), rgb("#57504c")];
const EMBER: Rgb[] = [rgb("#ffb347", 1.7), rgb("#ff5a14", 1.5)];
const DUST = rgb("#cdb898");
const MAX_TRACERS = 90;
const MAX_BLASTS = 14;
const MAX_MARKS = 24;
const MAX_COMETS = 40;
const DROPS = 1000;

interface Falling {
  from: Vec3;
  to: Vec3;
  start: number;
  lands: number;
}

/** Everything that flies, burns, flashes or falls. */
export class Effects {
  readonly group = new Group();
  readonly particles: Particles;
  /** 0 to 1. How hard the camera should shake. */
  shake = 0;

  private readonly tracers: InstancedBufferGeometry;
  private readonly blasts: InstancedBufferGeometry;
  private readonly marks: InstancedMesh;
  private readonly rockets: InstancedMesh;
  private readonly meteors: InstancedMesh;
  private readonly bolts: Mesh[] = [];
  private readonly rain: Mesh | null = null;
  private readonly shift = new Vector3();
  private readonly falling: Falling[] = [];
  private nextTracer = 0;
  private nextBlast = 0;
  private nextMark = 0;
  private nextBolt = 0;
  private now = 0;
  /** 0 to 1. Dust and smoke don't glow, so they darken with the sky. */
  private light = 1;
  private readonly materials: ShaderMaterial[] = [];

  constructor(private readonly world: World, private readonly env: EnvironmentUniforms) {
    const uTime = env.values.uTime;
    const material = (vertexShader: string, fragmentShader: string, more = {}) => {
      const made = new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { uTime }, ...more });
      this.materials.push(made);
      return made;
    };
    this.particles = new Particles(uTime);
    this.group.add(this.particles.mesh);

    this.tracers = instanced(new PlaneGeometry(1, 1), MAX_TRACERS, { aFrom: 4, aTo: 4, aTint: 3 });
    fill(this.tracers, "aFrom", 3, -1e6);
    this.add(new Mesh(this.tracers, material(TRACER_VERTEX, TRACER_FRAGMENT, { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })), 7);

    this.blasts = instanced(new IcosahedronGeometry(1, 2), MAX_BLASTS, { aBlast: 4, aKind: 2 });
    const corners = this.blasts.getAttribute("position").count;
    this.blasts.setAttribute("aFacet", new BufferAttribute(Float32Array.from({ length: corners }, (_, i) => hash01(Math.floor(i / 3), 6)), 1));
    fill(this.blasts, "aBlast", 3, -1e6);
    fill(this.blasts, "aKind", 1, 1);
    this.add(new Mesh(this.blasts, material(BLAST_VERTEX, BLAST_FRAGMENT, { side: DoubleSide })), 5);

    const disc = new RingGeometry(0, 1, 40, 1);
    disc.setAttribute("aMark", new InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4).fill(-1e6), 4).setUsage(DynamicDrawUsage));
    this.marks = new InstancedMesh(disc, material(MARK_VERTEX, MARK_FRAGMENT, {
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }), MAX_MARKS);
    this.add(this.marks, 3);

    this.rockets = this.makeRockets();
    this.meteors = this.makeMeteors();
    for (let i = 0; i < 3; i++) this.bolts.push(this.makeBolt());
    const { weather } = world.env;
    if (weather === "rain" || weather === "lightning" || weather === "sandstorm") {
      this.rain = this.makeRain();
      this.add(this.rain, 9);
    }
  }

  private lit(colors: readonly Rgb[]): Rgb[] {
    return colors.map((c) => c.map((v) => v * this.light) as Rgb);
  }

  private add(mesh: Mesh, order: number): void {
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.group.add(mesh);
  }

  // --- Guns ---

  tracer(from: Vec3, to: Vec3, gun: number): void {
    const i = this.nextTracer;
    this.nextTracer = (i + 1) % MAX_TRACERS;
    const tint = GUN_COLORS[gun] ?? GUN_COLORS[0];
    set(this.tracers, "aFrom", i, [from.x, from.y, from.z, this.now]);
    set(this.tracers, "aTo", i, [to.x, to.y, to.z, gun === 4 ? 0.09 : 0.05]);
    set(this.tracers, "aTint", i, tint);
  }

  muzzleFlash(at: Vec3, aim: Vec3, gun: number): void {
    const tint = GUN_COLORS[gun] ?? GUN_COLORS[0];
    const bright = tint.map((c) => c * 3) as Rgb;
    this.particles.emit({ at, count: 2, velocity: scale(vec3(), aim, 1.5), colors: [bright], size: gun === 2 || gun === 5 ? 0.42 : 0.24, life: 0.06, growth: 1.4 }, this.now);
    this.particles.emit({ at, count: 3, velocity: scale(vec3(), aim, 6), spread: 2.5, colors: [bright], size: 0.035, life: 0.14, solid: 0.6, drag: 3 }, this.now);
  }

  /** Where a bullet met the world. */
  impact(at: Vec3, towards: Vec3): void {
    const back = scale(vec3(), towards, -2.2);
    this.particles.emit({ at, count: 4, velocity: back, spread: 2, colors: this.lit([mixRgb(DUST, this.env.palette.cliff, 0.5)]), size: 0.05, life: 0.4, gravity: 6, solid: 1 }, this.now);
    this.particles.emit({ at, count: 1, velocity: scale(vec3(), back, 0.2), colors: this.lit([DUST]), size: 0.22, life: 0.35, solid: -1, growth: 2.4 }, this.now);
  }

  /** Where a bullet met a person: sparks off the suit rather than blood. */
  hit(at: Vec3, color: Rgb): void {
    this.particles.emit({ at, count: 7, spread: 3.2, colors: [color, rgb("#ffffff", 2)], size: 0.055, life: 0.35, gravity: 5, solid: 1, drag: 2 }, this.now);
  }

  // --- Rockets and explosions ---

  explode(at: Vec3, big: boolean): void {
    const size = big ? 5 : 3.4;
    const i = this.nextBlast;
    this.nextBlast = (i + 1) % MAX_BLASTS;
    set(this.blasts, "aBlast", i, [at.x, at.y, at.z, this.now]);
    set(this.blasts, "aKind", i, [size, big ? 0.75 : 0.55]);
    const up = normalize(vec3(), at);
    this.particles.emit({ at, count: big ? 34 : 22, velocity: scale(vec3(), up, 4), spread: 11, colors: EMBER, size: 0.09, life: 0.9, gravity: 9, solid: 0.7, drag: 1 }, this.now);
    this.particles.emit({ at, count: big ? 16 : 10, velocity: scale(vec3(), up, 2.2), spread: 3.4, colors: this.lit(SMOKE), size: 0.95, life: 1.7, drag: 1.6, solid: -1, growth: 2.4, scatter: 0.8 }, this.now);
    this.particles.emit({ at, count: 2, colors: [rgb("#fff0c8", 3.4)], size: size * 1.4, life: 0.12, growth: 1.2 }, this.now);
    this.mark(at, size * 1.7, 0.5, 1);
    this.env.addSpark(addScaled(vec3(), at, up, 1), 26, [5, 2.6, 1], 0.6);
  }

  private mark(at: Vec3, radius: number, seconds: number, kind: 0 | 1): void {
    const i = this.nextMark;
    this.nextMark = (i + 1) % MAX_MARKS;
    const up = normalize(vec3(), at);
    const t = tangentFrame(tangents(), up);
    const floor = Math.max(this.world.terrain.radiusAt(up), this.world.seaRadius) + 0.12;
    this.marks.setMatrixAt(i, frameMatrix(new Matrix4(), t.east, t.north, up, scale(vec3(), up, floor), radius));
    this.marks.instanceMatrix.needsUpdate = true;
    const marks = this.marks.geometry.getAttribute("aMark") as InstancedBufferAttribute;
    marks.setXYZW(i, this.now, this.now + seconds, kind, 0);
    marks.needsUpdate = true;
  }

  /** Call every frame with every comet in the air. */
  drawComets(comets: readonly { position: Vec3; velocity: Vec3 }[]): void {
    const matrix = new Matrix4();
    const count = Math.min(comets.length, MAX_COMETS);
    for (let i = 0; i < count; i++) {
      const { position, velocity } = comets[i];
      const forward = normalize(vec3(), velocity);
      const right = normalize(vec3(), cross(vec3(), normalize(vec3(), position), forward));
      this.rockets.setMatrixAt(i, frameMatrix(matrix, right, cross(vec3(), forward, right), forward, position, 1.25));
      const back = addScaled(vec3(), position, forward, -0.5);
      this.particles.emit({ at: back, count: 2, velocity: scale(vec3(), forward, -3), spread: 0.7, colors: FIRE, size: 0.2, life: 0.32, growth: 0.1, scatter: 0.06 }, this.now);
      for (const step of [0, 0.2, 0.4]) {
        this.particles.emit({ at: addScaled(vec3(), back, forward, -step), count: 1, spread: 0.35, colors: this.lit(SMOKE), size: 0.2, life: 1.3, solid: -1, growth: 3.2, scatter: 0.08 }, this.now);
      }
      this.env.addSpark(position, 9, [2.6, 1.1, 0.35], 0.07);
    }
    this.rockets.count = count;
    this.rockets.visible = count > 0;
    this.rockets.instanceMatrix.needsUpdate = true;
  }

  // --- People ---

  /** Someone dies in a burst of stardust in their own colours. */
  stardust(feet: Vec3, colors: readonly Rgb[]): void {
    const up = normalize(vec3(), feet);
    const middle = addScaled(vec3(), feet, up, 0.95);
    const bright = colors.map((c) => c.map((v) => v * 1.6 + 0.05) as Rgb);
    this.particles.emit({ at: middle, count: 46, velocity: scale(vec3(), up, 2.6), spread: 4.6, colors: bright, size: 0.085, life: 1.5, gravity: 2.4, solid: 1, drag: 1.5, growth: 0.1, scatter: 0.45 }, this.now);
    this.particles.emit({ at: middle, count: 22, velocity: scale(vec3(), up, 3.2), spread: 1.8, colors: [rgb("#fff3cf", 2.4), ...bright], size: 0.1, life: 2.2, gravity: -0.8, drag: 1.8, growth: 0.1, scatter: 0.5 }, this.now);
    this.particles.emit({ at: middle, count: 1, colors: [rgb("#fff3cf", 2.6)], size: 1.9, life: 0.18, growth: 1.3 }, this.now);
  }

  /** Glints rising round someone who is vanishing, or falling into place as they appear. */
  teleport(feet: Vec3, colors: readonly Rgb[], direction: "in" | "out"): void {
    const up = normalize(vec3(), feet);
    const bright = colors.map((c) => c.map((v) => v * 2 + 0.08) as Rgb);
    const high = direction === "in" ? 2.7 : 0.35;
    const speed = direction === "in" ? -2.4 : 3.4;
    for (let i = 0; i < 4; i++) {
      const at = addScaled(vec3(), feet, up, high + i * 0.28);
      this.particles.emit({ at, count: 7, velocity: scale(vec3(), up, speed), spread: 0.5, colors: bright, size: 0.05, life: 0.75, drag: 1.1, solid: i % 2, growth: 0.2, scatter: 0.42 }, this.now);
    }
  }

  /** The streak left by someone crossing the planet as light. */
  streak(at: Vec3, colors: readonly Rgb[]): void {
    const up = normalize(vec3(), at);
    const middle = addScaled(vec3(), at, up, 0.9);
    const bright = colors.map((c) => c.map((v) => v * 1.5 + 0.06) as Rgb);
    this.particles.emit({ at: middle, count: 2, spread: 0.3, colors: bright, size: 0.15, life: 0.6, drag: 1, growth: 0.1, scatter: 0.22 }, this.now);
    this.particles.emit({ at: middle, count: 3, spread: 1.2, colors: bright, size: 0.06, life: 1, gravity: 1.2, solid: 1, drag: 1, growth: 0.2, scatter: 0.42 }, this.now);
  }

  jetFlame(at: Vec3, up: Vec3): void {
    this.particles.emit({ at, count: 1, velocity: scale(vec3(), up, -5.5), spread: 0.5, colors: FIRE, size: 0.12, life: 0.2, growth: 0.15 }, this.now);
    if (Math.random() < 0.3) this.particles.emit({ at, count: 1, velocity: scale(vec3(), up, -2.4), spread: 0.6, colors: this.lit([rgb("#b9b1a8")]), size: 0.13, life: 0.65, solid: -1, growth: 3 }, this.now);
  }

  dust(at: Vec3, strength: number): void {
    const up = normalize(vec3(), at);
    const color = mixRgb(this.env.palette.ground, DUST, 0.5);
    this.particles.emit({ at, count: Math.round(1 + strength * 8), velocity: scale(vec3(), up, 0.7), spread: 0.8 + strength * 2, colors: this.lit([color]), size: 0.07 + strength * 0.12, life: 0.55, solid: -1, drag: 3, growth: 2.2 }, this.now);
  }

  splash(at: Vec3): void {
    const up = normalize(vec3(), at);
    const { sea, seaGlow } = this.env.palette;
    const color = mixRgb(sea.map((c, i) => c + seaGlow[i]) as Rgb, [1, 1, 1], 0.4);
    this.particles.emit({ at, count: 14, velocity: scale(vec3(), up, 3.4), spread: 2, colors: [color], size: 0.09, life: 0.7, gravity: 10, solid: 0.5 }, this.now);
  }

  /** A little rising sparkle for hugs, kisses and pickups. */
  sparkle(at: Vec3, color: Rgb): void {
    const up = normalize(vec3(), at);
    this.particles.emit({ at, count: 12, velocity: scale(vec3(), up, 1.3), spread: 0.8, colors: [color.map((c) => c * 2) as Rgb], size: 0.07, life: 1, drag: 1.2, scatter: 0.4 }, this.now);
  }

  // --- Weather ---

  /** Marks where a strike or meteor will land, in this many seconds. */
  warn(kind: "lightning" | "meteor", at: Vec3, seconds: number): void {
    this.mark(at, kind === "meteor" ? 6 : 2.6, Math.max(0.1, seconds), 0);
    if (kind === "lightning") {
      this.falling.push({ from: at, to: at, start: -1, lands: this.now + seconds });
      return;
    }
    const up = normalize(vec3(), at);
    const t = tangentFrame(tangents(), up);
    const from = addScaled(vec3(), at, up, 85);
    addScaled(from, from, t.east, 45);
    this.falling.push({ from, to: at, start: this.now, lands: this.now + seconds });
  }

  private strike(at: Vec3): void {
    const bolt = this.bolts[this.nextBolt];
    this.nextBolt = (this.nextBolt + 1) % this.bolts.length;
    const up = normalize(vec3(), at);
    const t = tangentFrame(tangents(), up);
    const position = bolt.geometry.getAttribute("position") as BufferAttribute;
    const steps = position.count / 2;
    let x = 0;
    let z = 0;
    for (let i = 0; i < steps; i++) {
      const h = (i / (steps - 1)) * 46;
      const p = addScaled(vec3(), at, up, h);
      addScaled(p, p, t.east, x);
      addScaled(p, p, t.north, z);
      const width = 0.16 + h * 0.008;
      position.setXYZ(i * 2, p.x - t.east.x * width, p.y - t.east.y * width, p.z - t.east.z * width);
      position.setXYZ(i * 2 + 1, p.x + t.east.x * width, p.y + t.east.y * width, p.z + t.east.z * width);
      x += (Math.random() - 0.5) * 3.1;
      z += (Math.random() - 0.5) * 3.4;
    }
    position.needsUpdate = true;
    bolt.userData.until = this.now + 0.28;
    this.env.addFlash(1);
    this.env.addSpark(addScaled(vec3(), at, up, 2), 40, [3, 3.6, 5], 0.35);
    this.particles.emit({ at, count: 20, velocity: scale(vec3(), up, 3), spread: 6, colors: [rgb("#d9ecff", 3)], size: 0.07, life: 0.5, gravity: 8, solid: 0.5 }, this.now);
  }

  // --- Every frame ---

  update(seconds: number, dt: number, clock: Clock, camera: PerspectiveCamera, timeMs: number): void {
    this.now = seconds;
    const height = sunHeight(clock, normalize(vec3(), camera.position));
    this.light = 0.16 + 0.6 * Math.max(0, Math.min(1, height * 3 + 0.45));
    this.shake = Math.max(0, this.shake - dt * 2.4);

    let meteorCount = 0;
    const matrix = new Matrix4();
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      if (seconds >= f.lands) {
        if (f.start < 0) this.strike(f.to);
        this.falling.splice(i, 1);
        continue;
      }
      if (f.start < 0) continue;
      const t = (seconds - f.start) / (f.lands - f.start);
      const p = vec3(f.from.x + (f.to.x - f.from.x) * t, f.from.y + (f.to.y - f.from.y) * t, f.from.z + (f.to.z - f.from.z) * t);
      const forward = normalize(vec3(), sub(vec3(), f.to, f.from));
      const right = normalize(vec3(), cross(vec3(), forward, normalize(vec3(), p)));
      if (meteorCount < 8) this.meteors.setMatrixAt(meteorCount++, frameMatrix(matrix, right, cross(vec3(), forward, right), forward, p, 1));
      this.particles.emit({ at: p, count: 3, velocity: scale(vec3(), forward, -6), spread: 1.5, colors: FIRE, size: 0.7, life: 0.5, growth: 0.1, scatter: 0.4 }, seconds);
      this.particles.emit({ at: p, count: 1, spread: 0.6, colors: this.lit(SMOKE), size: 0.9, life: 1.6, solid: -1, growth: 2.5 }, seconds);
    }
    this.meteors.count = meteorCount;
    this.meteors.visible = meteorCount > 0;
    this.meteors.instanceMatrix.needsUpdate = true;
    for (const bolt of this.bolts) {
      const left = (bolt.userData.until as number) - seconds;
      // Flickers twice before it goes.
      bolt.visible = left > 0 && !(left > 0.1 && left < 0.15);
    }

    if (this.rain) this.updateRain(this.rain, dt, clock, camera, timeMs);
    this.particles.flush();
    for (const [geometry, names] of [[this.tracers, ["aFrom", "aTo", "aTint"]], [this.blasts, ["aBlast", "aKind"]]] as const) {
      for (const name of names) {
        const attribute = geometry.getAttribute(name) as InstancedBufferAttribute & { dirty?: boolean };
        if (attribute.dirty) {
          attribute.needsUpdate = true;
          attribute.dirty = false;
        }
      }
    }
  }

  private updateRain(rain: Mesh, dt: number, clock: Clock, camera: PerspectiveCamera, timeMs: number): void {
    const uniforms = (rain.material as ShaderMaterial).uniforms;
    const up = normalize(vec3(), camera.position);
    const sand = this.world.env.weather === "sandstorm";
    const snow = !sand && temperature(this.world.env, clock, up) < 1;
    const t = tangentFrame(tangents(), up);
    const fall = uniforms.uFall.value as Vector3;
    const wind = sand ? 17 : snow ? 1.6 : 2.2;
    const drop = sand ? 0.8 : snow ? 2.2 : 21;
    fall.set(t.east.x * wind - up.x * drop, t.east.y * wind - up.y * drop, t.east.z * wind - up.z * drop);
    this.shift.addScaledVector(fall, dt);
    (uniforms.uShift.value as Vector3).copy(this.shift);
    const strength = weatherStrength(timeMs);
    uniforms.uStretch.value = sand ? 0.9 : snow ? 0 : 0.75;
    uniforms.uSize.value = sand ? 0.025 : snow ? 0.06 : 0.016;
    uniforms.uAlpha.value = (sand ? 0.4 : snow ? 0.9 : 0.5) * strength;
    const tint = uniforms.uTint.value as Vector3;
    const day = Math.max(0.16, Math.min(1, (up.x * clock.sun.x + up.y * clock.sun.y + up.z * clock.sun.z) * 2 + 0.5));
    if (sand) tint.set(0.85, 0.62, 0.38).multiplyScalar(day);
    else tint.set(0.78, 0.87, 0.95).multiplyScalar(day);
    // Nothing falls in space.
    rain.visible = length(camera.position) < this.world.env.radius + 30;
  }

  // --- Making things ---

  private makeRockets(): InstancedMesh {
    const m = new ModelBuilder();
    const red = rgb("#ff4f7b");
    m.tube(0.075, 0.09, 0.5, 8, { color: rgb("#e9e2d6"), smooth: true }, { turn: [Math.PI / 2, 0, 0] });
    m.cone(0.077, 0.2, 8, { color: red, glow: Glow.Always, bright: 1.4 }, { at: [0, 0, 0.35], turn: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      m.box(0.02, 0.16, 0.16, { color: red }, { at: [Math.sin(a) * 0.12, Math.cos(a) * 0.12, -0.2], turn: [0, 0, -a] });
    }
    return this.model(m, MAX_COMETS);
  }

  private makeMeteors(): InstancedMesh {
    const m = new ModelBuilder();
    m.lump(0.85, 1, 0.2, 4, { color: rgb("#3b2a26"), glow: Glow.Always, bright: 0.3 });
    m.lump(0.7, 1, 0.2, 9, { color: rgb("#ff6a14"), glow: Glow.Always, bright: 1.4 }, { at: [0, 0, 0.28] });
    return this.model(m, 8);
  }

  private model(m: ModelBuilder, most: number): InstancedMesh {
    const geometry = m.build();
    geometry.setAttribute("aTint", new InstancedBufferAttribute(new Float32Array(most), 1));
    const material = modelMaterial(this.env);
    this.materials.push(material);
    const mesh = new InstancedMesh(geometry, material, most);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    this.add(mesh, 0);
    return mesh;
  }

  private makeBolt(): Mesh {
    const steps = 30;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(steps * 6), 3).setUsage(DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < steps - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geometry.setIndex(index);
    const material = new ShaderMaterial({
      vertexShader: "void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: `void main() { gl_FragColor = vec4(4.2, 4.8, 6.0, 1.0); ${FINISH} }`,
      side: DoubleSide,
    });
    this.materials.push(material);
    const bolt = new Mesh(geometry, material);
    bolt.visible = false;
    bolt.userData.until = -1;
    this.add(bolt, 6);
    return bolt;
  }

  private makeRain(): Mesh {
    const geometry = instanced(new PlaneGeometry(1, 1), DROPS, { aSeed: 3 });
    const seeds = geometry.getAttribute("aSeed") as InstancedBufferAttribute;
    for (let i = 0; i < DROPS; i++) seeds.setXYZ(i, Math.random(), Math.random(), Math.random());
    const material = new ShaderMaterial({
      vertexShader: FALL_VERTEX, fragmentShader: FALL_FRAGMENT, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: {
        uShift: { value: new Vector3() }, uFall: { value: new Vector3(0, -1, 0) }, uStretch: { value: 0.5 },
        uSize: { value: 0.02 }, uTint: { value: new Vector3(1, 1, 1) }, uAlpha: { value: 0.4 },
      },
    });
    this.materials.push(material);
    return new Mesh(geometry, material);
  }

  /** Shakes the camera, less the further away it happened. */
  shakeFrom(at: Vec3, listener: Vec3, strength: number): void {
    const fade = Math.max(0, 1 - distance(at, listener) / 26);
    this.shake = Math.min(1, this.shake + strength * fade * fade);
  }

  dispose(): void {
    this.particles.dispose();
    this.group.traverse((child) => {
      if (child instanceof InstancedMesh) child.dispose();
      if (child instanceof Mesh) child.geometry.dispose();
    });
    for (const material of this.materials) material.dispose();
  }
}

function instanced(base: BufferGeometry, count: number, attributes: Record<string, number>): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", base.getAttribute("position"));
  if (base.index) geometry.setIndex(base.index);
  for (const [name, size] of Object.entries(attributes)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage));
  }
  geometry.instanceCount = count;
  return geometry;
}

function fill(geometry: InstancedBufferGeometry, name: string, component: number, value: number): void {
  const attribute = geometry.getAttribute(name) as InstancedBufferAttribute;
  for (let i = 0; i < attribute.count; i++) attribute.setComponent(i, component, value);
}

function set(geometry: InstancedBufferGeometry, name: string, index: number, values: readonly number[]): void {
  const attribute = geometry.getAttribute(name) as InstancedBufferAttribute & { dirty?: boolean };
  values.forEach((value, i) => attribute.setComponent(index, i, value));
  attribute.dirty = true;
}
