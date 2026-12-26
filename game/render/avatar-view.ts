import {
  BufferAttribute, CircleGeometry, DataTexture, DynamicDrawUsage, FloatType, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh,
  Matrix4, Mesh, NearestFilter, RGBAFormat, ShaderMaterial,
} from "three";
import { flattenForward } from "../../shared/math/sphere";
import { addScaled, cross, normalize, scale, vec3, type Vec3 } from "../../shared/math/vec3";
import type { Look } from "../../shared/sim/look";
import {
  CLOTHES, FAR, GLOWS, HAIRS, MODEL_SPAN, MOST_PIECES, PIECE_CORNERS, PIECE_TRIANGLES, SKINS, WARDROBE_WIDTH, type Pieces, type Wardrobe,
} from "./avatar-model";
import { Bone, BONES, Poser, type PoseInput } from "./avatar-pose";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FADE_NEAR, FINISH, LIGHTING, UNIFORMS } from "./glsl";
import { CASTER_FRAGMENT, worldMaterial } from "./materials";

import { frameMatrix } from "./prop-view";

/** Each person is one row: their bones, 3 texels of placement, 5 colours, then their state. */
const PLACE_AT = BONES * 3;
const COLOR_AT = PLACE_AT + 3;
const STATE_AT = COLOR_AT + 5;
const TEXELS = STATE_AT + 2;
const MAX_PEOPLE = 72;
/** Most people drawn at each level of detail, on the best devices. */
const MOST_NEAR = 5;
const MOST_MIDDLE = 18;

/**
 * Finds a corner of the piece being drawn, and the person wearing it.
 *
 * Teleporting breaks people into shards: each triangle lifts off, whirls round
 * the body and shrinks away, starting from the feet. Arriving is the same thing
 * backwards. Changing one part of an outfit does it to that part alone.
 */
const PERSON = /* glsl */ `
uniform highp sampler2D uPeople;
uniform highp usampler2D uWardrobe;
uniform float uCalm;
attribute vec3 aPiece; // person, piece, part of the outfit
vec4 cell(int at) { return texelFetch(uPeople, ivec2(at, int(aPiece.x + 0.5)), 0); }
mat4 rows(int at) {
  vec4 a = cell(at);
  vec4 b = cell(at + 1);
  vec4 c = cell(at + 2);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
/** \`position\` holds the corner's number in its piece, its triangle's number, and which corner of the triangle it is. */
uvec4 corner() {
  int at = int(aPiece.y + 0.5) * ${PIECE_CORNERS} + int(position.x + 0.5);
  return texelFetch(uWardrobe, ivec2(at % ${WARDROBE_WIDTH}, at / ${WARDROBE_WIDTH}), 0);
}
vec3 spot(uvec4 c) {
  return (vec3(c.x & 0xffffu, c.x >> 16, c.y & 0xffffu) / 65535.0 - 0.5) * ${MODEL_SPAN.toFixed(1)};
}
int boneOf(uvec4 c) { return int((c.y >> 16) & 15u) * 3; }
float shardHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
/** Moves a point of a shard, and says how far gone it is: 0 is in place, 1 has vanished. */
float shatter(inout vec3 p) {
  vec4 state = cell(${STATE_AT});
  vec4 change = cell(${STATE_AT + 1});
  float gone = state.z;
  float far = 1.0;
  if (change.y > 0.0 && abs(aPiece.z - change.x) < 0.5) {
    gone = max(gone, change.y);
    far = 0.22;
  }
  if (gone <= 0.0) return 0.0;
  float shard = shardHash(aPiece.y * ${PIECE_TRIANGLES}.0 + position.y);
  float height = clamp(p.y / 1.95, 0.0, 1.0);
  if (state.w > 0.5) height = 1.0 - height;
  float k = clamp(gone * 2.2 - 1.2 * (height * 0.72 + shard * 0.28), 0.0, 1.0);
  float e = k * k * far * (1.0 - uCalm);
  float turn = e * (2.2 + shard * 2.0);
  float reach = 1.0 + e * (0.35 + shard * 0.75);
  p.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p.xz * reach;
  p.y += e * (0.7 + shard * 1.5);
  return k;
}`;

const VERTEX = /* glsl */ `
${PERSON}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vFinish; // glow, gloss, how far gone
varying vec3 vEdge;
varying vec3 vLight;
varying vec2 vState;
void main() {
  uvec4 c = corner();
  mat4 bone = rows(boneOf(c));
  mat4 stand = rows(${PLACE_AT});
  vec3 p = (bone * vec4(spot(c), 1.0)).xyz;
  float gone = shatter(p);
  vec4 world = stand * vec4(p, 1.0);
  int slot = int((c.y >> 20) & 15u);
  vec3 own = vec3(c.w & 255u, (c.w >> 8) & 255u, (c.w >> 16) & 255u) / 255.0;
  own *= own * 2.0;
  vColor = slot == 0 ? own : own * cell(${COLOR_AT - 1} + slot).rgb;
  float glows = float((c.y >> 24) & 1u);
  vFinish = vec3(glows * float(c.y >> 26) / 63.0 * 8.0, float(c.w >> 24) / 255.0, gone);
  int k = int(position.z + 0.5);
  vEdge = vec3(k == 0, k == 1, k == 2);
  vLight = cell(${COLOR_AT + 3}).rgb;
  vState = cell(${STATE_AT}).xy;
  vWorld = world.xyz;
  vec3 n = vec3(c.z & 1023u, (c.z >> 10) & 1023u, (c.z >> 20) & 1023u) / 511.5 - 1.0;
  vN = mat3(stand) * (mat3(bone) * n);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
${FADE_NEAR}
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vFinish;
varying vec3 vEdge;
varying vec3 vLight;
varying vec2 vState; // x: hurt flash, y: spawn protection
uniform float uStudio;
/** Steady light from the front and above, for pictures of outfits. */
vec4 studio(vec3 n) {
  vec3 view = normalize(cameraPosition - vWorld);
  float key = max(dot(n, normalize(vec3(-0.45, 0.75, 0.85))), 0.0);
  float fill = 0.5 + 0.5 * dot(n, normalize(vec3(0.6, 0.35, 0.5)));
  vec3 color = vColor * (key * vec3(1.35, 1.28, 1.18) + fill * vec3(0.5, 0.54, 0.62));
  float spark = pow(max(dot(n, normalize(view + vec3(-0.45, 0.75, 0.85))), 0.0), mix(12.0, 70.0, vFinish.y));
  color += spark * vFinish.y * 0.5 + pow(1.0 - max(dot(n, view), 0.0), 3.0) * 0.16;
  color += vColor * vFinish.x * 0.5;
  // Pictures go to an ordinary image, so squeeze the range and convert here.
  color = min(color, vec3(1.0)) - 0.12 * smoothstep(0.6, 1.4, color);
  return vec4(pow(max(color, 0.0), vec3(1.0 / 2.2)), 1.0);
}
void main() {
  float gone = vFinish.z;
  if (uStudio > 0.5) { gl_FragColor = studio(normalize(vN)); return; }
  // Each shard shrinks towards its own middle.
  if (gone > 0.0 && min(vEdge.x, min(vEdge.y, vEdge.z)) < gone * 0.34) discard;
  fadeNear(vWorld);
  vec3 n = normalize(vN);
  vec3 up = normalize(vWorld);
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 color = vColor * lightAt(vWorld, n);
  float sun = sunHeight(up);
  float dark = 1.0 - smoothstep(-0.05, 0.14, sun);
  // Shine: a highlight from the sun, and a sheen of sky at the edges.
  float gloss = vFinish.y;
  float facing = max(dot(n, view), 0.0);
  float edge = pow(1.0 - facing, 3.0);
  if (gloss > 0.02) {
    float spark = pow(max(dot(n, normalize(view + uSun)), 0.0), mix(12.0, 90.0, gloss)) * smoothstep(-0.02, 0.1, dot(up, uSun));
    color += uSunColor * spark * gloss * 0.9;
    color = mix(color, skyColor(reflect(-view, n), up), gloss * (0.06 + 0.4 * edge));
  }
  // A thin rim of sky light keeps people readable against dark ground.
  float rim = edge * (0.4 + 0.6 * max(dot(n, up), 0.0));
  color += mix(uHorizon * 0.35, uAmbientNight * 2.6, dark) * rim;
  if (vFinish.x > 0.0) color += vColor * vFinish.x * (0.35 + 0.85 * dark);
  color = mix(color, vec3(1.5, 0.3, 0.18), vState.x * 0.42);
  float shield = vState.y * (0.35 + 0.35 * sin(uTime * 9.0 + dot(vWorld, up) * 6.0));
  color += vec3(0.35, 0.8, 1.1) * shield * (0.15 + 1.6 * pow(1.0 - facing, 2.0));
  color = mix(color, vLight * 1.9 + 0.12, smoothstep(0.0, 0.3, gone) * 0.92);
  gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
  ${FINISH}
}`;

const CASTER_VERTEX = /* glsl */ `
${PERSON}
void main() {
  uvec4 c = corner();
  vec3 p = (rows(boneOf(c)) * vec4(spot(c), 1.0)).xyz;
  float gone = shatter(p);
  // Shards are too small to cast a shadow.
  if (gone > 0.35) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * rows(${PLACE_AT}) * vec4(p, 1.0);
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
  /** Teleporting: 0 is all here, 1 is all gone. */
  gone?: number;
  /** Coming rather than going. */
  arriving?: boolean;
  /** Part of the outfit being changed, and how much of it is missing. */
  change?: { part: number; gone: number };
}

/** A list of pieces to draw, whoever is wearing them. */
class PieceList {
  readonly mesh: Mesh;
  private count = 0;
  private readonly list: InstancedBufferAttribute;
  private readonly geometry = new InstancedBufferGeometry();

  constructor(material: ShaderMaterial, private readonly most: number) {
    // Every piece is the same size, so the shape is just numbers to look corners up by.
    const numbers = new Float32Array(PIECE_CORNERS * 3);
    for (let i = 0; i < PIECE_CORNERS; i++) numbers.set([i, Math.floor(i / 3), i % 3], i * 3);
    this.geometry.setAttribute("position", new BufferAttribute(numbers, 3));
    this.list = new InstancedBufferAttribute(new Float32Array(most * 3), 3);
    this.list.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("aPiece", this.list);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(person: number, { from, count }: Pieces, part: number): void {
    const { array } = this.list;
    for (let i = 0; i < count && this.count < this.most; i++) {
      const at = this.count++ * 3;
      array[at] = person;
      array[at + 1] = from + i;
      array[at + 2] = part;
    }
  }

  get triangles(): number {
    return this.count * PIECE_TRIANGLES;
  }

  finish(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.list.clearUpdateRanges();
    this.list.addUpdateRange(0, this.count * 3);
    this.list.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

/** Everyone on the planet, in one draw. Shadows are a second, with the simplest clothes. */
export class AvatarView {
  readonly group = new Group();
  readonly casters = new Group();
  private readonly data = new Float32Array(TEXELS * 4 * MAX_PEOPLE);
  private readonly texture: DataTexture;
  private readonly people: PieceList;
  private readonly shadows: PieceList;
  private readonly spots: InstancedMesh;
  private count = 0;
  /** How many have been drawn at the two better levels this frame. */
  private readonly drawnAt = [0, 0];
  private share = 1;
  private readonly posers = new Map<number, Poser>();
  private readonly calm = { value: 0 };
  private readonly studio = { value: 0 };

  constructor(env: EnvironmentUniforms, private readonly wardrobe: Wardrobe) {
    this.texture = new DataTexture(this.data, TEXELS, MAX_PEOPLE, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    const uniforms = { uPeople: { value: this.texture }, uWardrobe: { value: wardrobe.texture }, uCalm: this.calm, uStudio: this.studio };
    const typical = Math.round(MOST_PIECES * 0.36);
    this.people = new PieceList(worldMaterial(env, VERTEX, FRAGMENT, uniforms), MOST_NEAR * MOST_PIECES + (MAX_PEOPLE - MOST_NEAR) * typical);
    this.shadows = new PieceList(new ShaderMaterial({ vertexShader: CASTER_VERTEX, fragmentShader: CASTER_FRAGMENT, uniforms }), MAX_PEOPLE * typical);

    this.spots = new InstancedMesh(
      new CircleGeometry(1, 16),
      new ShaderMaterial({ vertexShader: SPOT_VERTEX, fragmentShader: SPOT_FRAGMENT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      MAX_PEOPLE,
    );
    this.spots.instanceMatrix.setUsage(DynamicDrawUsage);
    this.spots.frustumCulled = false;
    this.spots.renderOrder = 1;
    this.group.add(this.people.mesh, this.spots);
    this.casters.add(this.shadows.mesh);
  }

  /** Triangles drawn this frame, not counting shadows. */
  get triangles(): number {
    return this.people.triangles;
  }

  /** Lights people for a picture instead of by the planet's sky. */
  setStudio(): void {
    this.studio.value = 1;
    this.spots.visible = false;
    this.group.remove(this.spots);
  }

  /** For people who ask their device for less motion: shards fade where they are. */
  setCalm(calm: boolean): void {
    this.calm.value = calm ? 1 : 0;
  }

  /** Fewer detailed people on slower devices. `share` is 0 to 1. */
  setDetail(share: number): void {
    this.share = share;
  }

  begin(): void {
    this.people.begin();
    this.shadows.begin();
    this.count = this.drawnAt[0] = this.drawnAt[1] = 0;
  }

  /**
   * Adds someone to this frame. `id` keeps their movement smooth from frame to
   * frame, and `metres` is how far they are from the camera. Returns their row,
   * for finding their hands and jetpack, or -1 if there's no room.
   */
  add(id: number, state: AvatarState, dt: number, metres: number): number {
    if (this.count >= MAX_PEOPLE) return -1;
    const { share, drawnAt } = this;
    let level: number = FAR;
    if (metres < 4 + 3 * share && drawnAt[0] < 1 + (MOST_NEAR - 1) * share) level = 0;
    else if (metres < 9 + 8 * share && drawnAt[1] < 4 + (MOST_MIDDLE - 4) * share) level = 1;
    if (level < FAR) drawnAt[level]++;
    let poser = this.posers.get(id);
    if (!poser) this.posers.set(id, (poser = new Poser()));
    const index = this.count++;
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
    const { look, change } = state;
    const gone = state.gone ?? 0;
    // In the order of the wearer's slots.
    data.set(SKINS[look.skin], at);
    data.set(CLOTHES[look.topColour], at + 4);
    data.set(HAIRS[look.hairColour], at + 8);
    data.set(GLOWS[look.glow], at + 12);
    data.set(CLOTHES[look.bottomColour], at + 16);
    data[at + 20] = state.hurt;
    data[at + 21] = state.shielded ? 1 : 0;
    data[at + 22] = gone;
    data[at + 23] = state.arriving ? 1 : 0;
    data[at + 24] = change?.part ?? 0;
    data[at + 25] = change?.gone ?? 0;

    const outfit = [0, look.head, look.face, look.top, look.bottom, state.pose.weapon < 6 ? state.pose.weapon : -1];
    for (let part = 0; part < outfit.length; part++) {
      if (outfit[part] < 0) continue;
      this.people.add(index, this.wardrobe.find(level, part, outfit[part]), part);
      this.shadows.add(index, this.wardrobe.find(FAR, part, outfit[part]), part);
    }

    // A soft dark spot on the ground, smaller and fainter the higher they are.
    const lift = Math.max(0, state.height);
    const size = lift > 7 ? 0 : 0.46 * (1 - lift / 9) * (1 - gone);
    addScaled(ground, state.position, up, -lift + 0.035);
    scale(back, forward, -1);
    this.spots.setMatrixAt(index, frameMatrix(matrix, left, back, up, ground, size));
    return index;
  }

  end(): void {
    this.people.finish();
    this.shadows.finish();
    this.spots.visible = this.count > 0;
    this.spots.count = this.count;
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
    const [x, y, z] = transform(this.data, row + Bone.Chest * 12, side * 0.095, -0.005, -0.252);
    const [wx, wy, wz] = transform(this.data, row + PLACE_AT * 4, x, y, z);
    out.x = wx;
    out.y = wy;
    out.z = wz;
    return out;
  }

  dispose(): void {
    this.people.dispose();
    this.shadows.dispose();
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

