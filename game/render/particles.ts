import {
  AddEquation, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial,
  BufferAttribute, DynamicDrawUsage, type IUniform,
} from "three";
import type { Vec3 } from "../../shared/math/vec3";
import { FINISH } from "./glsl";
import type { Rgb } from "./palette";

/**
 * Sparks, dust, smoke and stardust. The processor only says where each one
 * starts. The graphics card moves, turns and fades it, so thousands cost
 * almost nothing.
 */

const VERTEX = /* glsl */ `
uniform float uTime;
attribute vec4 aStart;  // position, birth time
attribute vec4 aMove;   // velocity, life
attribute vec4 aLook;   // colour, size
attribute vec4 aStyle;  // gravity, drag, solidity, growth
varying vec4 vColor;
varying vec2 vAt;
varying float vSolid;
void main() {
  float age = uTime - aStart.w;
  float t = age / aMove.w;
  if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 up = normalize(aStart.xyz);
  float drag = max(aStyle.y, 0.001);
  vec3 p = aStart.xyz + aMove.xyz * (1.0 - exp(-drag * age)) / drag - up * 0.5 * aStyle.x * age * age;
  float size = aLook.w * mix(1.0, aStyle.w, t) * smoothstep(0.0, 0.06, t);
  vec4 view = viewMatrix * vec4(p, 1.0);
  float spin = aStart.w * 17.0 + age * (3.0 + fract(aStart.w * 7.3) * 5.0) * aStyle.z;
  vec2 q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy;
  view.xy += q * size;
  vAt = position.xy;
  vSolid = aStyle.z;
  float fade = 1.0 - t * t;
  vColor = vec4(aLook.rgb, fade);
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
varying vec4 vColor;
varying vec2 vAt;
varying float vSolid;
void main() {
  float r = length(vAt);
  float soft = pow(max(1.0 - r, 0.0), 1.7);
  // Solid particles are little diamonds. Soft ones are glows and smoke.
  float diamond = step(abs(vAt.x) + abs(vAt.y), 0.9);
  float a = mix(soft, diamond, step(0.5, vSolid)) * vColor.a;
  if (a < 0.004) discard;
  // Smoke covers what's behind it, light adds to it.
  float cover = vSolid < 0.0 ? 1.0 : vSolid;
  gl_FragColor = vec4(vColor.rgb * a, a * clamp(cover, 0.0, 1.0));
  ${FINISH}
}`;

export interface Burst {
  at: Vec3;
  count: number;
  /** Everyone moves at this speed plus a random direction of `spread`. */
  velocity?: Vec3;
  spread?: number;
  colors: readonly Rgb[];
  size: number;
  life: number;
  gravity?: number;
  drag?: number;
  /** 0 glows, 1 is a solid fleck, -1 is smoke. */
  solid?: number;
  /** Size at the end compared with the start. */
  growth?: number;
  /** Start this far apart, in metres. */
  scatter?: number;
}

const FLOATS = 4;

export class Particles {
  readonly mesh: Mesh;
  private readonly start: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly style: InstancedBufferAttribute;
  private next = 0;
  private dirtyFrom = 0;
  private dirtyCount = 0;

  constructor(time: IUniform, private readonly most = 1800) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (name: string) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(most * FLOATS), FLOATS);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    this.start = make("aStart");
    this.move = make("aMove");
    this.look = make("aLook");
    this.style = make("aStyle");
    // Everything starts out long dead.
    for (let i = 0; i < most; i++) {
      this.start.setW(i, -1e6);
      this.move.setW(i, 0.001);
    }
    geometry.instanceCount = most;
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uTime: time }, transparent: true, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  emit(burst: Burst, now: number): void {
    const { at, count, velocity, spread = 0, colors, size, life, gravity = 0, drag = 0.5, solid = 0, growth = 0.3, scatter = 0 } = burst;
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % this.most;
      const [x, y, z] = randomInBall();
      const [sx, sy, sz] = scatter ? randomInBall() : [0, 0, 0];
      const color = colors[Math.floor(Math.random() * colors.length)];
      this.start.setXYZW(i, at.x + sx * scatter, at.y + sy * scatter, at.z + sz * scatter, now - Math.random() * 0.02);
      this.move.setXYZW(i, (velocity?.x ?? 0) + x * spread, (velocity?.y ?? 0) + y * spread, (velocity?.z ?? 0) + z * spread, life * (0.6 + Math.random() * 0.6));
      this.look.setXYZW(i, color[0], color[1], color[2], size * (0.6 + Math.random() * 0.8));
      this.style.setXYZW(i, gravity, drag, solid, growth);
    }
    this.dirtyCount = Math.min(this.most, this.dirtyCount + count);
  }

  /** Sends only what changed since the last frame to the graphics card. */
  flush(): void {
    if (this.dirtyCount === 0) return;
    const { most, dirtyFrom, dirtyCount } = this;
    for (const attribute of [this.start, this.move, this.look, this.style]) {
      attribute.clearUpdateRanges();
      const first = Math.min(dirtyCount, most - dirtyFrom);
      attribute.addUpdateRange(dirtyFrom * FLOATS, first * FLOATS);
      if (dirtyCount > first) attribute.addUpdateRange(0, (dirtyCount - first) * FLOATS);
      attribute.needsUpdate = true;
    }
    this.dirtyFrom = this.next;
    this.dirtyCount = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

function randomInBall(): [number, number, number] {
  for (;;) {
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2 - 1;
    const z = Math.random() * 2 - 1;
    if (x * x + y * y + z * z <= 1) return [x, y, z];
  }
}
