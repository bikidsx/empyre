import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector3 } from "three";
import { fbm } from "../../shared/math/noise";
import { hash01 } from "../../shared/math/rng";
import { clamp, dot, length, normalize, smoothstep, vec3 } from "../../shared/math/vec3";
import { TOWN } from "../../shared/planet/clock";
import { TOWN_SAFE_RADIUS } from "../../shared/planet/layout";
import type { World } from "../../shared/planet/world";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FINISH, LIGHTING, NOISE, UNIFORMS } from "./glsl";
import { CASTER_FRAGMENT, worldMaterial } from "./materials";
import { mixRgb, type Rgb } from "./palette";

const VERTEX = /* glsl */ `
attribute vec4 aColor;
flat varying vec3 vColor;
varying vec3 vWorld;
void main() {
  // Stored as square roots, which keeps dark colours smooth in 8 bits.
  vColor = aColor.rgb * aColor.rgb;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${NOISE}
${LIGHTING}
uniform float uSeaRadius;
uniform vec3 uSeaGlow;
uniform vec3 uTown;
uniform vec3 uTownEast;
uniform vec3 uPaving;
uniform float uSquare;
flat varying vec3 vColor;
varying vec3 vWorld;
void main() {
  vec3 up = normalize(vWorld);
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, up) < 0.0) n = -n;
  // Two sizes of mottling, so big flat areas still look like ground.
  float mottle = vnoise(vWorld * 0.55) * 0.6 + vnoise(vWorld * 2.7) * 0.4;
  vec3 color = vColor * (0.86 + 0.28 * mottle);

  // The town square: rings of paving stones with moss in the gaps.
  float away = acos(clamp(dot(up, uTown), -1.0, 1.0)) * uRadius;
  if (away < uSquare + 1.0) {
    vec3 north = cross(uTown, uTownEast);
    float turn = atan(dot(up, north), dot(up, uTownEast));
    float ring = floor(away / 1.15);
    float stones = max(6.0, floor(ring * 5.4));
    float along = turn / 6.28318 * stones + ring * 0.37;
    vec2 joint = min(vec2(fract(away / 1.15), fract(along)), 1.0 - vec2(fract(away / 1.15), fract(along)));
    joint.y *= 6.28318 * max(away, 0.6) / stones / 1.15;
    float gap = smoothstep(0.035, 0.075, min(joint.x, joint.y));
    float shade = 0.84 + 0.3 * hash13(vec3(ring, floor(along), 4.0));
    float worn = vnoise(vWorld * 0.9 + 3.0);
    float edge = smoothstep(uSquare + 0.4, uSquare - 1.6, away + worn * 2.2 - 0.8);
    color = mix(color, uPaving * shade * (0.9 + 0.2 * worn), gap * edge * (0.86 + 0.14 * worn));
  }

  // Frost follows the cold round the planet and melts at sunrise.
  float cold = temperatureAt(up);
  float frost = smoothstep(1.0, -7.0, cold) * smoothstep(0.55, 0.85, dot(n, up));
  frost *= 0.55 + 0.45 * vnoise(vWorld * 1.3);
  color = mix(color, vec3(0.78, 0.87, 0.94), frost * 0.75);

  // Wet sand, or scorched rock beside lava.
  float shore = 1.0 - smoothstep(0.0, 0.55, length(vWorld) - uSeaRadius);
  if (uSeaRadius > 0.0) color *= 1.0 - 0.35 * shore;

  vec3 light = lightAt(vWorld, n);
  float near = 1.0 - smoothstep(-0.2, 1.1, length(vWorld) - uSeaRadius);
  near *= near;
  vec3 result = color * light + (color + 0.02) * uSeaGlow * near * near * 0.8;
  gl_FragColor = vec4(applyFog(result, vWorld), 1.0);
  ${FINISH}
}`;

/** How far the paving reaches from the middle of town, in metres. */
const SQUARE_RADIUS = { letters: 12.6, lighthouse: TOWN_SAFE_RADIUS, arena: 11.5, none: 11.5 } as const;

const CASTER_VERTEX = /* glsl */ `void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;

/** The ground. Its vertices are the very same numbers the collision code reads. */
export class TerrainView {
  readonly mesh: Mesh;
  readonly caster: Mesh;
  readonly triangles: number;

  constructor(world: World, env: EnvironmentUniforms) {
    const { terrain } = world;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(terrain.positions, 3));
    geometry.setAttribute("aColor", new BufferAttribute(groundColors(world, env), 4, true));
    const index = terrain.grid.triangles();
    geometry.setIndex(new BufferAttribute(terrain.grid.vertexCount > 65535 ? index : new Uint16Array(index), 1));
    this.triangles = index.length / 3;

    const { seaGlow } = env.palette;
    this.mesh = new Mesh(geometry, worldMaterial(env, VERTEX, FRAGMENT, {
      uSeaRadius: { value: world.seaRadius },
      uSeaGlow: { value: new Vector3(...seaGlow) },
      uTown: { value: new Vector3(TOWN.x, TOWN.y, TOWN.z) },
      uTownEast: { value: new Vector3(1, 0, 0) },
      uPaving: { value: new Vector3(...env.palette.paving) },
      uSquare: { value: SQUARE_RADIUS[world.spec.landmark ?? "none"] },
    }));
    this.caster = new Mesh(geometry, new ShaderMaterial({ vertexShader: CASTER_VERTEX, fragmentShader: CASTER_FRAGMENT }));
    this.mesh.frustumCulled = this.caster.frustumCulled = false;
    this.mesh.matrixAutoUpdate = this.caster.matrixAutoUpdate = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    (this.caster.material as ShaderMaterial).dispose();
  }
}

/** Colours each corner by height, steepness and a little noise. */
function groundColors(world: World, env: EnvironmentUniforms): Uint8Array {
  const { terrain } = world;
  const { palette } = env;
  const { positions } = terrain;
  const seed = world.spec.recipe.seed + 400;
  const colors = new Uint8Array((positions.length / 3) * 4);
  const p = vec3();
  const up = vec3();
  const normal = vec3();
  const base = world.seaRadius || world.env.radius - 2.5;
  for (let i = 0; i < positions.length; i += 3) {
    p.x = positions[i];
    p.y = positions[i + 1];
    p.z = positions[i + 2];
    normalize(up, p);
    const height = length(p) - base;
    const flat = dot(terrain.normalAt(normal, up), up);
    const patch = fbm(p.x * 0.16, p.y * 0.16, p.z * 0.16, 2, seed);
    const fine = fbm(p.x * 0.9, p.y * 0.9, p.z * 0.9, 1, seed + 9);

    // Meadows drift between two greens, and every facet is a touch different.
    const turf = mixRgb(palette.ground, palette.leafAlt, clamp(patch * 0.9 + 0.12, 0, 0.42));
    let color: Rgb = mixRgb(palette.shore, turf, smoothstep(0.7, 1.5, height + patch * 0.9));
    color = mixRgb(color, palette.peak, smoothstep(3.4, 7.5, height + patch * 2.4));
    color = mixRgb(color, palette.cliff, smoothstep(0.8, 0.62, flat));
    // Below the surface the ground turns towards the colour of the deep.
    if (height < 0) color = mixRgb(color, palette.seaDeep, clamp(-height * 0.3, 0, 0.75));
    const shade = 0.95 + patch * 0.16 + fine * 0.13 + hash01(i, 5, 0, seed) * 0.1;
    for (let c = 0; c < 3; c++) colors[(i / 3) * 4 + c] = Math.round(clamp(color[c] * shade, 0, 1) ** 0.5 * 255);
  }
  return colors;
}
