import {
  CircleGeometry, DataTexture, DynamicDrawUsage, FloatType, Group, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, NearestFilter, RGBAFormat,
  ShaderMaterial,
} from "three";
import { flattenForward } from "../../shared/math/sphere";
import { addScaled, cross, normalize, scale, vec3, type Vec3 } from "../../shared/math/vec3";
import type { Look } from "../../shared/sim/look";
import { buildAvatar, GLOWS, GUN_VARIANT, HAIRS, SKINS, SUITS } from "./avatar-model";
import { Bone, BONES, Poser, type PoseInput } from "./avatar-pose";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FADE_NEAR, FINISH, LIGHTING, UNIFORMS } from "./glsl";
import { CASTER_FRAGMENT, worldMaterial } from "./materials";

import { frameMatrix } from "./prop-view";

/** Each person is one row: 42 texels of bones, 3 of placement, then colours and choices. */
const PLACE_AT = BONES * 3;
const COLOR_AT = PLACE_AT + 3;
const TEXELS = COLOR_AT + 5;
/** People close enough to need the detailed model, and everyone else. Each group has its own rows. */
const MAX_NEAR = 12;
const MAX_FAR = 60;

const SKIN_VERTEX = /* glsl */ `
uniform highp sampler2D uPeople;
uniform int uFirst;
attribute vec4 aExtra;
vec4 cell(int at) { return texelFetch(uPeople, ivec2(at, uFirst + gl_InstanceID), 0); }
mat4 rows(int at) {
  vec4 a = cell(at);
  vec4 b = cell(at + 1);
  vec4 c = cell(at + 2);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
/** Parts this person isn't wearing shrink to nothing. */
bool hidden() {
  float variant = floor(aExtra.z / 32.0);
  vec4 choice = cell(${COLOR_AT + 4});
  return variant > 0.5 && abs(variant - choice.x) > 0.5 && abs(variant - choice.y) > 0.5;
}
mat4 skin() {
  return rows(${PLACE_AT}) * rows(int(mod(aExtra.z, 32.0) + 0.5) * 3);
}`;

const VERTEX = /* glsl */ `
${SKIN_VERTEX}
attribute vec4 aColor;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vGlow;
varying vec2 vState;
void main() {
  if (hidden()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  mat4 m = skin();
  vec4 world = m * vec4(position, 1.0);
  int slot = int(aExtra.w + 0.5);
  vec3 own = aColor.rgb * aColor.rgb;
  vColor = slot == 0 ? own : own * cell(${COLOR_AT - 1} + slot).rgb;
  vGlow = vec2(floor(aExtra.x), fract(aExtra.x) * 8.0);
  vState = cell(${COLOR_AT + 4}).zw;
  vWorld = world.xyz;
  vN = mat3(m) * normal;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
${FADE_NEAR}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vGlow;
varying vec2 vState; // x: hurt flash, y: spawn protection
void main() {
  fadeNear(vWorld);
  vec3 n = normalize(vN);
  vec3 up = normalize(vWorld);
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 color = vColor * lightAt(vWorld, n);
  float dark = 1.0 - smoothstep(-0.05, 0.14, sunHeight(up));
  // A thin rim of sky light keeps people readable against dark ground.
  float rim = pow(1.0 - max(dot(n, view), 0.0), 3.0) * (0.4 + 0.6 * max(dot(n, up), 0.0));
  color += mix(uHorizon * 0.35, uAmbientNight * 2.6, dark) * rim;
  if (vGlow.x > 0.5) color += vColor * vGlow.y * (0.35 + 0.85 * dark);
  color = mix(color, vec3(1.5, 0.3, 0.18), vState.x * 0.42);
  float shield = vState.y * (0.35 + 0.35 * sin(uTime * 9.0 + dot(vWorld, up) * 6.0));
  color += vec3(0.35, 0.8, 1.1) * shield * (0.15 + 1.6 * pow(1.0 - max(dot(n, view), 0.0), 2.0));
  gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
  ${FINISH}
}`;

const CASTER_VERTEX = /* glsl */ `
${SKIN_VERTEX}
void main() {
  if (hidden()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * skin() * vec4(position, 1.0);
}`;

const SPOT_VERTEX = /* glsl */ `
varying vec2 vAt;
varying vec3 vWorld;
void main() {
  vAt = position.xy;
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SPOT_FRAGMENT = /* glsl */ `
varying vec2 vAt;
void main() {
  float r = length(vAt);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 0.42 * smoothstep(1.0, 0.15, r));
}`;

/** One person as the renderer sees them. */
export interface AvatarState {
  look: Look;
  position: Vec3;
  forward: Vec3;
  pose: PoseInput;
  hurt: number;
  shielded: boolean;
  /** Distance from the feet to the ground, for the soft shadow. */
  height: number;
}

/** One group of people sharing a model. Drawn in a single call. */
class Crowd {
  readonly mesh: Mesh;
  readonly caster: Mesh;
  readonly triangles: number;
  count = 0;
  private readonly geometry = new InstancedBufferGeometry();

  constructor(env: EnvironmentUniforms, people: DataTexture, detail: number, readonly first: number, readonly most: number) {
    const model = buildAvatar(detail);
    this.triangles = model.getAttribute("position").count / 3;
    for (const name of ["position", "normal", "aColor", "aExtra"]) this.geometry.setAttribute(name, model.getAttribute(name));
    const uniforms = { uPeople: { value: people }, uFirst: { value: first } };
    this.mesh = new Mesh(this.geometry, worldMaterial(env, VERTEX, FRAGMENT, uniforms));
    this.caster = new Mesh(this.geometry, new ShaderMaterial({ vertexShader: CASTER_VERTEX, fragmentShader: CASTER_FRAGMENT, uniforms }));
    this.mesh.frustumCulled = this.caster.frustumCulled = false;
  }

  finish(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.caster.visible = this.count > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    (this.caster.material as ShaderMaterial).dispose();
  }
}

/** Everyone on the planet, in two draws: detailed people nearby, simpler ones further off. */
export class AvatarView {
  readonly group = new Group();
  readonly casters = new Group();
  private readonly data = new Float32Array(TEXELS * 4 * (MAX_NEAR + MAX_FAR));
  private readonly texture: DataTexture;
  private readonly near: Crowd;
  private readonly far: Crowd;
  private readonly spots: InstancedMesh;
  private spotCount = 0;
  private nearMetres = 11;
  private nearLimit = MAX_NEAR;
  private readonly posers = new Map<number, Poser>();

  constructor(env: EnvironmentUniforms) {
    this.texture = new DataTexture(this.data, TEXELS, MAX_NEAR + MAX_FAR, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.near = new Crowd(env, this.texture, 1, 0, MAX_NEAR);
    this.far = new Crowd(env, this.texture, 0.4, MAX_NEAR, MAX_FAR);

    this.spots = new InstancedMesh(
      new CircleGeometry(1, 16),
      new ShaderMaterial({ vertexShader: SPOT_VERTEX, fragmentShader: SPOT_FRAGMENT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      MAX_NEAR + MAX_FAR,
    );
    this.spots.instanceMatrix.setUsage(DynamicDrawUsage);
    this.spots.frustumCulled = false;
    this.spots.renderOrder = 1;
    this.group.add(this.near.mesh, this.far.mesh, this.spots);
    this.casters.add(this.near.caster, this.far.caster);
  }

  get trianglesEach(): { near: number; far: number } {
    return { near: this.near.triangles, far: this.far.triangles };
  }

  /** Fewer detailed people on slower devices. `share` is 0 to 1. */
  setDetail(share: number): void {
    this.nearMetres = 4 + 7 * share;
    this.nearLimit = Math.round(3 + (MAX_NEAR - 3) * share);
  }

  begin(): void {
    this.near.count = this.far.count = this.spotCount = 0;
  }

  /**
   * Adds someone to this frame. `id` keeps their movement smooth from frame to
   * frame, and `metres` is how far they are from the camera. Returns their row,
   * for finding their hands and jetpack, or -1 if there's no room.
   */
  add(id: number, state: AvatarState, dt: number, metres: number): number {
    const crowd = metres < this.nearMetres && this.near.count < this.nearLimit ? this.near : this.far;
    if (crowd.count >= crowd.most) return -1;
    let poser = this.posers.get(id);
    if (!poser) this.posers.set(id, (poser = new Poser()));
    const index = crowd.first + crowd.count++;
    const row = index * TEXELS * 4;
    const { data } = this;
    poser.update(state.pose, dt, data, row);

    normalize(up, state.position);
    flattenForward(forward, state.forward, up);
    cross(left, up, forward);
    let at = row + PLACE_AT * 4;
    data.set([left.x, up.x, forward.x, state.position.x], at);
    data.set([left.y, up.y, forward.y, state.position.y], at + 4);
    data.set([left.z, up.z, forward.z, state.position.z], at + 8);
    at = row + COLOR_AT * 4;
    const { look } = state;
    data.set(SKINS[look.skin], at);
    data.set(SUITS[look.suit], at + 4);
    data.set(HAIRS[look.hairColour], at + 8);
    data.set(GLOWS[look.glow], at + 12);
    data[at + 16] = look.hair;
    data[at + 17] = state.pose.weapon < 6 ? GUN_VARIANT + state.pose.weapon : 0;
    data[at + 18] = state.hurt;
    data[at + 19] = state.shielded ? 1 : 0;

    // A soft dark spot on the ground, smaller and fainter the higher they are.
    const lift = Math.max(0, state.height);
    const size = lift > 7 ? 0 : 0.46 * (1 - lift / 9);
    addScaled(ground, state.position, up, -lift + 0.035);
    scale(back, forward, -1);
    this.spots.setMatrixAt(this.spotCount++, frameMatrix(matrix, left, back, up, ground, size));
    return index;
  }

  end(): void {
    this.near.finish();
    this.far.finish();
    this.spots.visible = this.spotCount > 0;
    this.spots.count = this.spotCount;
    this.spots.instanceMatrix.needsUpdate = true;
    this.texture.needsUpdate = true;
  }

  forget(id: number): void {
    this.posers.delete(id);
  }

  /** World position of the gun's muzzle for the person in a row. */
  muzzle(out: Vec3, index: number, local: readonly [number, number, number]): Vec3 {
    const row = index * TEXELS * 4;
    const [x, y, z] = transform(this.data, row + Bone.Gun * 12, local[0] * 1.12, local[1] * 1.12, local[2] * 1.12);
    const [wx, wy, wz] = transform(this.data, row + PLACE_AT * 4, x, y, z);
    out.x = wx;
    out.y = wy;
    out.z = wz;
    return out;
  }

  /** World position of a jetpack nozzle, for its flame. */
  nozzle(out: Vec3, index: number, side: -1 | 1): Vec3 {
    const row = index * TEXELS * 4;
    const [x, y, z] = transform(this.data, row + Bone.Chest * 12, side * 0.085, 0.02, -0.24);
    const [wx, wy, wz] = transform(this.data, row + PLACE_AT * 4, x, y, z);
    out.x = wx;
    out.y = wy;
    out.z = wz;
    return out;
  }

  dispose(): void {
    this.near.dispose();
    this.far.dispose();
    this.texture.dispose();
    this.spots.geometry.dispose();
    (this.spots.material as ShaderMaterial).dispose();
    this.spots.dispose();
  }
}

function transform(d: Float32Array, at: number, x: number, y: number, z: number): [number, number, number] {
  return [
    d[at] * x + d[at + 1] * y + d[at + 2] * z + d[at + 3],
    d[at + 4] * x + d[at + 5] * y + d[at + 6] * z + d[at + 7],
    d[at + 8] * x + d[at + 9] * y + d[at + 10] * z + d[at + 11],
  ];
}

const up = vec3();
const forward = vec3();
const left = vec3();
const back = vec3();
const ground = vec3();
const matrix = new Matrix4();

