import {
  AdditiveBlending, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion,
  ShaderMaterial, Vector3,
} from "three";
import { Rng } from "../../shared/math/rng";
import { noise3 } from "../../shared/math/noise";
import { tangentFrame, tangents } from "../../shared/math/sphere";
import { addScaled, distanceSq, dot, scale, vec3, type Vec3 } from "../../shared/math/vec3";
import { TOWN } from "../../shared/planet/clock";
import type { PropKind } from "../../shared/planet/props";
import { randomDirection } from "../../shared/planet/terrain";
import type { World } from "../../shared/planet/world";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FADE_NEAR, FINISH, LIGHTING, UNIFORMS } from "./glsl";
import { CASTER_FRAGMENT, worldMaterial } from "./materials";
import { ModelBuilder } from "./model-builder";
import { rgb } from "./palette";
import { buildProp } from "./prop-models";

/** Bends whatever the wind can move. Shared by the picture and its shadow. */
const SWAY = /* glsl */ `
vec3 swayed(vec3 p, vec3 base, float amount) {
  if (amount <= 0.0) return p;
  float phase = dot(base, vec3(0.7, 1.3, 0.9));
  float push = sin(uTime * 1.5 + phase) * 0.6 + sin(uTime * 3.7 + phase * 2.0 + p.y) * 0.4;
  vec3 up = normalize(base);
  vec3 side = normalize(cross(up, vec3(0.13, 1.0, 0.21)));
  return p + side * push * amount * uWind + up * abs(push) * amount * amount * uWind * 0.25;
}`;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWind;
attribute vec4 aColor;
attribute vec4 aAlt;
attribute vec4 aExtra;
attribute float aTint;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vGlow;
varying float vTint;
${SWAY}
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec3 base = m[3].xyz;
  vec3 world = swayed((m * vec4(position, 1.0)).xyz, base, aExtra.y);
  vec3 own = mix(aColor.rgb, aAlt.rgb, aTint);
  vColor = own * own * (0.93 + 0.14 * fract(aTint * 7.0));
  vGlow = vec2(floor(aExtra.x), fract(aExtra.x) * 8.0);
  vTint = aTint + dot(floor(position.xz * 0.91 + 0.5), vec2(0.37, 0.71));
  vN = mat3(m) * normal;
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
${FADE_NEAR}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vGlow;
varying float vTint;
void main() {
  fadeNear(vWorld);
  vec3 n = normalize(vN);
  vec3 up = normalize(vWorld);
  vec3 color = vColor;
  float frost = smoothstep(1.0, -7.0, temperatureAt(up)) * smoothstep(0.35, 0.85, dot(n, up));
  if (vGlow.x < 0.5) color = mix(color, vec3(0.8, 0.88, 0.94), frost * 0.7);
  vec3 result = color * lightAt(vWorld, n);
  float dark = 1.0 - smoothstep(-0.05, 0.14, sunHeight(up));
  if (vGlow.x > 2.5) {
    float beat = 0.5 + 0.5 * sin(uTime * 5.6549 + vTint * 40.0);
    result += vColor * vGlow.y * beat * beat * (0.06 + 0.7 * dark);
  } else if (vGlow.x > 1.5) {
    result += vColor * vGlow.y * (0.55 + 0.6 * dark);
  } else if (vGlow.x > 0.5) {
    result += vColor * vGlow.y * dark;
  }
  gl_FragColor = vec4(applyFog(result, vWorld), 1.0);
  ${FINISH}
}`;

const CASTER_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWind;
attribute vec4 aExtra;
${SWAY}
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec3 world = swayed((m * vec4(position, 1.0)).xyz, m[3].xyz, aExtra.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

/** Clouds scatter light all the way through, so they have no hard dark side. */
const CLOUD_FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vGlow;
varying float vTint;
void main() {
  vec3 up = normalize(vWorld);
  vec3 n = normalize(normalize(vN) + up * 0.55);
  float sun = sunHeight(up);
  float day = smoothstep(-0.25, 0.2, sun);
  vec3 warm = mix(uDuskColor * 1.15, uSunColor * 0.95, smoothstep(0.05, 0.45, sun));
  float wrap = dot(n, uSun) * 0.5 + 0.5;
  vec3 color = mix(uNightHorizon * 1.6 + uMoonColor * 0.12, mix(uHorizon * 0.62, warm, wrap * wrap), day) * vColor;
  color += uFlash;
  gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
  ${FINISH}
}`;

const BEAM_VERTEX = /* glsl */ `
varying float vAlong;
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vAlong = position.y;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  // The cone is stretched a long way, so leave its length out of the facing.
  vN = normalize(mat3(modelMatrix) * vec3(normal.x, 0.0, normal.z));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const BEAM_FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
uniform vec3 uLight;
varying float vAlong;
varying vec3 vWorld;
varying vec3 vN;
void main() {
  float dark = 1.0 - smoothstep(-0.05, 0.12, sunHeight(normalize(vWorld)));
  float soft = pow(abs(dot(normalize(vN), normalize(cameraPosition - vWorld))), 2.6);
  float fade = pow(1.0 - vAlong, 1.7) * smoothstep(0.0, 0.03, vAlong);
  gl_FragColor = vec4(uLight * soft * fade * dark * 0.42, 1.0);
  ${FINISH}
}`;

/** Length of the lighthouse beam in metres, and how fast it turns in radians a second. */
const BEAM_LENGTH = 46;
const BEAM_TURN = 0.55;

/** Nothing grows through the paving in the town square. */
const PAVED_RADIUS = 12;

const WIND = { still: 0.012, breeze: 0.1, gale: 0.3 } as const;

/** The material for anything made with ModelBuilder and drawn many times. */
export const modelMaterial = (env: EnvironmentUniforms, wind = 0): ShaderMaterial =>
  worldMaterial(env, VERTEX, FRAGMENT, { uWind: { value: wind } });

/** Buildings, plants, rocks, clouds and grass. One draw for each kind. */
export class PropView {
  readonly group = new Group();
  readonly casters = new Group();
  private readonly clouds: InstancedMesh | null = null;
  private readonly grass: InstancedMesh | null = null;
  private readonly material: ShaderMaterial;
  private readonly casterMaterial: ShaderMaterial;
  private readonly cloudMaterial: ShaderMaterial;
  private readonly grassTotal: number = 0;
  private readonly beams: { pivot: Group; up: Vector3; rest: Quaternion }[] = [];

  constructor(private readonly world: World, env: EnvironmentUniforms) {
    const wind = { value: world.env.hasAir ? WIND[world.spec.recipe.dials.wind] : 0 };
    this.material = worldMaterial(env, VERTEX, FRAGMENT, { uWind: wind });
    this.cloudMaterial = worldMaterial(env, VERTEX, CLOUD_FRAGMENT, { uWind: { value: 0 } });
    this.casterMaterial = new ShaderMaterial({
      vertexShader: CASTER_VERTEX, fragmentShader: CASTER_FRAGMENT, uniforms: { uTime: env.values.uTime, uWind: wind },
    });

    const byKind = new Map<PropKind, typeof world.props>();
    for (const prop of world.props) byKind.set(prop.kind, [...(byKind.get(prop.kind) ?? []), prop]);
    const matrix = new Matrix4();
    for (const [kind, props] of byKind) {
      const geometry = buildProp(kind, env.palette);
      const mesh = new InstancedMesh(geometry, this.material, props.length);
      const tints = new Float32Array(props.length);
      props.forEach((p, i) => {
        mesh.setMatrixAt(i, frameMatrix(matrix, p.right, p.up, p.forward, p.position, p.scale));
        tints[i] = p.tint;
      });
      geometry.setAttribute("aTint", new InstancedBufferAttribute(tints, 1));
      mesh.frustumCulled = false;
      this.group.add(mesh);
      if (kind === "dance-floor") continue;
      const caster = new InstancedMesh(geometry, this.casterMaterial, props.length);
      caster.instanceMatrix = mesh.instanceMatrix;
      caster.frustumCulled = false;
      this.casters.add(caster);
    }
    for (const prop of byKind.get("lighthouse") ?? []) this.addBeam(prop, env);
    if (world.env.hasAir) this.group.add((this.clouds = this.makeClouds()));
    const grass = this.makeGrass(env);
    if (grass) {
      this.group.add(grass);
      this.grass = grass;
      this.grassTotal = grass.count;
    }
  }

  /** 0 to 1. Fewer blades of grass on slower phones. */
  setDetail(share: number): void {
    if (this.grass) this.grass.count = Math.round(this.grassTotal * share);
  }

  update(seconds: number): void {
    if (this.clouds) this.clouds.rotation.y = seconds * 0.0035;
    for (const { pivot, up, rest } of this.beams) {
      pivot.quaternion.setFromAxisAngle(up, (seconds * BEAM_TURN) % (Math.PI * 2)).multiply(rest);
    }
  }

  /** Two cones of light sweeping round from the top of a lighthouse. */
  private addBeam(prop: World["props"][number], env: EnvironmentUniforms): void {
    const material = worldMaterial(env, BEAM_VERTEX, BEAM_FRAGMENT, { uLight: { value: new Vector3(1.5, 1.15, 0.66) } }, {
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    });
    const cone = new CylinderGeometry(4.2, 0.55, 1, 20, 1, true);
    cone.translate(0, 0.5, 0);
    const pivot = new Group();
    for (const side of [1, -1]) {
      const beam = new Mesh(cone, material);
      beam.scale.set(1, BEAM_LENGTH, 1);
      // Tip the beam down a little, so it brushes the curve of the planet.
      beam.rotation.z = side * (Math.PI / 2 + 0.1);
      beam.renderOrder = 6;
      beam.frustumCulled = false;
      pivot.add(beam);
    }
    const up = new Vector3(prop.up.x, prop.up.y, prop.up.z);
    pivot.position.set(prop.position.x, prop.position.y, prop.position.z).addScaledVector(up, 13.5 * prop.scale);
    this.beams.push({ pivot, up, rest: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), up) });
    this.group.add(pivot);
  }

  private makeClouds(): InstancedMesh {
    const { env, spec } = this.world;
    const thick = spec.recipe.dials.air === "thick" || env.weather === "rain" || env.weather === "lightning";
    const white = thick ? rgb("#aab0b8") : rgb("#ffffff");
    const m = new ModelBuilder();
    const puff = (radius: number, at: [number, number, number]) =>
      m.ball(radius, { color: white }, { at, size: [1.15, 0.62, 1] }, 9);
    puff(2.1, [0, 0.2, 0]);
    puff(1.6, [2.3, -0.1, 0.4]);
    puff(1.45, [-2.1, -0.15, -0.3]);
    puff(1.35, [0.9, 0.75, -0.5]);
    puff(1.05, [3.8, -0.35, 0.1]);
    puff(0.95, [-3.5, -0.4, 0.2]);
    const count = Math.round((env.radius * env.radius * (thick ? 1.6 : 0.85)) / 100);
    const geometry = m.build();
    const mesh = new InstancedMesh(geometry, this.cloudMaterial, count);
    const rng = new Rng(spec.recipe.seed ^ 0x77);
    const matrix = new Matrix4();
    const tints = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const up = randomDirection(vec3(), rng);
      this.setUpright(matrix, up, rng.range(0, 6.28), env.radius + rng.range(23, 31), rng.range(0.8, 1.9));
      mesh.setMatrixAt(i, matrix);
      tints[i] = rng.next();
    }
    geometry.setAttribute("aTint", new InstancedBufferAttribute(tints, 1));
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Grass, flowers or pebbles, purely for looks. Nothing here can be bumped into. */
  private makeGrass(env: EnvironmentUniforms): InstancedMesh | null {
    const { world } = this;
    const { life, heat } = world.spec.recipe.dials;
    const { palette } = env;
    const m = new ModelBuilder();
    const barren = life === "barren" || heat === "scorched" || heat === "frozen";
    if (barren) {
      m.lump(0.16, 0, 0.2, 1, { color: palette.cliff, alt: palette.peak }, { at: [0, 0.03, 0], size: [1, 0.6, 1] });
      m.lump(0.09, 0, 0.2, 2, { color: palette.peak, alt: palette.cliff }, { at: [0.24, 0.02, 0.1] });
    } else {
      const blade = { color: palette.ground, alt: palette.leafAlt, sway: 0.5 };
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257;
        m.cone(0.05, 0.42 + (i % 3) * 0.12, 3, blade, {
          at: [Math.cos(a) * 0.1, 0.17, Math.sin(a) * 0.1], turn: [Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35],
        });
      }
      m.bead(0.04, { color: palette.accent, alt: palette.leafAlt, sway: 0.55 }, { at: [0.06, 0.5, 0.02] });
    }
    const wanted = Math.round((world.env.radius ** 2 * (barren ? 0.16 : 0.75)));
    const geometry = m.build();
    const mesh = new InstancedMesh(geometry, this.material, wanted);
    const tints = new Float32Array(wanted);
    const rng = new Rng(world.spec.recipe.seed ^ 0x31415);
    const matrix = new Matrix4();
    const up = vec3();
    const normal = vec3();
    const f = world.env.radius / 9;
    let placed = 0;
    for (let tries = 0; tries < wanted * 4 && placed < wanted; tries++) {
      randomDirection(up, rng);
      const r = world.terrain.radiusAt(up);
      if (r < world.seaRadius + 0.75 || dot(world.terrain.normalAt(normal, up), up) < 0.84) continue;
      if (noise3(up.x * f, up.y * f, up.z * f, 77) < -0.05) continue;
      if (Math.sqrt(distanceSq(up, TOWN)) * world.env.radius < PAVED_RADIUS) continue;
      this.setUpright(matrix, up, rng.range(0, 6.28), r, rng.range(0.7, 1.5));
      mesh.setMatrixAt(placed, matrix);
      tints[placed++] = rng.next();
    }
    if (placed === 0) return null;
    geometry.setAttribute("aTint", new InstancedBufferAttribute(tints, 1));
    mesh.count = placed;
    mesh.frustumCulled = false;
    return mesh;
  }

  private setUpright(out: Matrix4, up: Vec3, yaw: number, radius: number, size: number): Matrix4 {
    const t = tangentFrame(tangents(), up);
    const right = scale(vec3(), t.east, Math.cos(yaw));
    addScaled(right, right, t.north, Math.sin(yaw));
    const forward = vec3(right.y * up.z - right.z * up.y, right.z * up.x - right.x * up.z, right.x * up.y - right.y * up.x);
    return frameMatrix(out, right, up, forward, scale(vec3(), up, radius), size);
  }

  get triangles(): number {
    let total = 0;
    for (const mesh of this.group.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      total += (mesh.geometry.getAttribute("position").count / 3) * mesh.count;
    }
    return total;
  }

  dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof InstancedMesh) child.dispose();
      if (child instanceof Mesh) child.geometry.dispose();
    });
    for (const { pivot } of this.beams) ((pivot.children[0] as Mesh).material as ShaderMaterial).dispose();
    this.material.dispose();
    this.casterMaterial.dispose();
    this.cloudMaterial.dispose();
  }
}

export function frameMatrix(out: Matrix4, right: Vec3, up: Vec3, forward: Vec3, at: Vec3, size: number): Matrix4 {
  return out.set(
    right.x * size, up.x * size, forward.x * size, at.x,
    right.y * size, up.y * size, forward.y * size, at.y,
    right.z * size, up.z * size, forward.z * size, at.z,
    0, 0, 0, 1,
  );
}

