import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector3 } from "three";
import { CubeGrid } from "../../shared/planet/cube-grid";
import type { World } from "../../shared/planet/world";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FINISH, LIGHTING, NOISE, UNIFORMS } from "./glsl";
import { worldMaterial } from "./materials";

const VERTEX = /* glsl */ `
attribute float aDepth;
uniform float uTime;
uniform float uWave;
uniform float uTempBase;
uniform float uTempSwing;
uniform float uFreezes;
uniform vec3 uSun;
uniform vec3 uSunB;
uniform float uTwin;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec3 up = normalize(position);
  float sun = max(dot(up, uSun), mix(-1.0, dot(up, uSunB), uTwin));
  float open = 1.0 - uFreezes * smoothstep(0.4, -0.4, uTempBase + uTempSwing * sun);
  float swell = sin(dot(position, vec3(0.31, 0.17, 0.23)) + uTime * 0.9) * 0.55
    + sin(dot(position, vec3(-0.21, 0.37, 0.29)) - uTime * 1.25) * 0.45;
  // Waves die down in the shallows, so the shoreline stays put.
  float amount = uWave * open * clamp(aDepth * 0.8, 0.0, 1.0);
  vec3 p = position + up * swell * amount;
  vWorld = p;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */ `
${UNIFORMS}
${NOISE}
${LIGHTING}
uniform vec3 uSea;
uniform vec3 uSeaDeep;
uniform vec3 uSeaGlow;
uniform float uKind; // 0 water, 1 lava, 2 acid, 3 slime
uniform float uFreezes;
varying vec3 vWorld;
varying float vDepth;

vec3 ripple(vec3 up, vec3 p, float scale, float speed, float strength) {
  float e = 0.35;
  vec3 q = p * scale + vec3(0.0, uTime * speed, uTime * speed * 0.7);
  float a = vnoise(q);
  vec3 g = vec3(vnoise(q + vec3(e, 0, 0)) - a, vnoise(q + vec3(0, e, 0)) - a, vnoise(q + vec3(0, 0, e)) - a);
  g -= up * dot(g, up);
  return normalize(up - g * strength);
}

void main() {
  if (vDepth < -0.6) discard;
  vec3 up = normalize(vWorld);
  vec3 view = normalize(cameraPosition - vWorld);
  float deep = smoothstep(0.0, 2.6, vDepth);
  vec3 facet = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(facet, up) < 0.0) facet = -facet;
  float alpha = 1.0;
  vec3 color;

  if (uKind < 0.5) {
    vec3 n = normalize(mix(facet, ripple(up, vWorld, 1.1, 0.5, 0.75), 0.7));
    color = mix(uSea, uSeaDeep, deep) * lightAt(vWorld, n);
    float edge = pow(1.0 - max(dot(view, n), 0.0), 4.0);
    vec3 bounce = reflect(-view, n);
    bounce += up * max(0.0, 0.08 - dot(bounce, up));
    color = mix(color, skyColor(normalize(bounce), up), 0.12 + 0.6 * edge);
    // The sun's path across the water.
    vec3 h = normalize(view + uSun);
    float risen = smoothstep(-0.02, 0.06, dot(up, uSun));
    color += mix(uDuskColor * 2.2, uSunColor, smoothstep(0.0, 0.4, dot(up, uSun))) * pow(max(dot(n, h), 0.0), 190.0) * risen * 2.2;
    h = normalize(view + uMoonDir);
    color += uMoonColor * pow(max(dot(n, h), 0.0), 120.0) * 2.5 * (1.0 - smoothstep(-0.2, 0.1, sunHeight(up)));
    // Foam creeps up and down the beach.
    float line = vDepth + 0.14 * sin(uTime * 0.8 + vnoise(vWorld * 0.5) * 6.0);
    float foam = smoothstep(0.34, 0.1, line) * step(0.42, vnoise(vWorld * 2.6 + uTime * 0.15) + 0.22);
    color = mix(color, vec3(0.92) * lightAt(vWorld, up), foam * 0.8);
    alpha = mix(0.62, 0.96, smoothstep(0.0, 1.4, vDepth));

    float cold = temperatureAt(up) + (vnoise(vWorld * 1.4) - 0.5) * 0.35;
    float ice = uFreezes * smoothstep(0.14, -0.14, cold);
    if (ice > 0.0) {
      // Cracked plates: pale ice with darker seams.
      vec3 q = vWorld * 0.42;
      float a = vnoise(q + vnoise(q * 1.9) * 1.6);
      float seam = smoothstep(0.035, 0.0, abs(a - 0.5)) + 0.6 * smoothstep(0.03, 0.0, abs(vnoise(q * 2.1 + 7.0) - 0.5));
      vec3 plate = mix(vec3(0.62, 0.81, 0.89), vec3(0.88, 0.95, 0.98), vnoise(vWorld * 0.8));
      plate = mix(plate, uSeaDeep + vec3(0.1, 0.2, 0.25), seam * 0.6);
      vec3 lit = plate * lightAt(vWorld, up);
      lit = mix(lit, skyColor(reflect(-view, up), up), 0.1 + 0.35 * pow(1.0 - max(dot(view, up), 0.0), 3.0));
      color = mix(color, lit, ice);
      alpha = mix(alpha, 1.0, ice);
    }
  } else if (uKind < 1.5) {
    float slow = uTime * 0.05;
    float a = vnoise(vWorld * 0.35 + slow);
    float crust = vnoise(vWorld * 0.9 + a * 3.0 - slow * 1.6) * 0.68 + vnoise(vWorld * 2.9 - a * 2.0 + slow) * 0.32;
    float vein = smoothstep(0.62, 0.38, crust);
    float pulse = 0.85 + 0.15 * sin(uTime * 0.7 + a * 9.0);
    vec3 rock = vec3(0.045, 0.02, 0.022) * lightAt(vWorld, facet);
    vec3 hot = mix(uSeaGlow * 0.55, vec3(1.9, 0.86, 0.14), pow(vein, 3.0)) * pulse;
    color = mix(rock + uSeaGlow * 0.09, hot, vein);
    color = mix(color, vec3(2.0, 1.0, 0.2), smoothstep(0.45, 0.05, vDepth) * 0.75);
  } else {
    float blob = vnoise(vWorld * 0.7 + vec3(0.0, uTime * 0.18, 0.0));
    vec3 n = normalize(mix(facet, ripple(up, vWorld, 0.7, 0.22, 1.1), 0.8));
    color = mix(uSea, uSeaDeep, deep * 0.7 + blob * 0.3) * lightAt(vWorld, n);
    color += uSeaGlow * (0.18 + 0.3 * blob);
    float bubble = smoothstep(0.8, 0.86, vnoise(vWorld * 2.4 + vec3(uTime * 0.35, 0.0, -uTime * 0.2)));
    color += (uKind < 2.5 ? vec3(0.7, 0.9, 0.2) : vec3(1.0, 0.75, 0.85)) * bubble * 0.35;
    float gloss = pow(max(dot(n, normalize(view + uSun)), 0.0), 70.0) * smoothstep(-0.02, 0.06, dot(up, uSun));
    color += uSunColor * gloss * 0.7;
    color = mix(color, skyColor(reflect(-view, n), up), 0.4 * pow(1.0 - max(dot(view, n), 0.0), 3.0));
    alpha = 0.94;
  }
  gl_FragColor = vec4(applyFog(color, vWorld), alpha);
  ${FINISH}
}`;

const KIND = { dry: 0, water: 0, lava: 1, acid: 2, slime: 3 } as const;
const WAVE = { dry: 0, water: 0.13, lava: 0.05, acid: 0.06, slime: 0.16 } as const;

/** Water, lava, acid or slime. The ice you see is the ice you can stand on. */
export class SeaView {
  readonly mesh: Mesh;
  readonly triangles: number;

  constructor(world: World, env: EnvironmentUniforms) {
    const { liquid, grid } = world.env;
    // A little coarser than the ground: the sea has no small shapes to show.
    const cube = new CubeGrid(Math.round(grid * 0.8));
    const positions = new Float32Array(cube.vertexCount * 3);
    const depths = new Float32Array(cube.vertexCount);
    cube.forEachVertex((i, d) => {
      positions[i * 3] = d.x * world.seaRadius;
      positions[i * 3 + 1] = d.y * world.seaRadius;
      positions[i * 3 + 2] = d.z * world.seaRadius;
      depths[i] = world.seaRadius - world.terrain.radiusAt(d);
    });
    // Skip whatever is buried under land.
    const all = cube.triangles();
    const kept: number[] = [];
    for (let t = 0; t < all.length; t += 3) {
      if (Math.max(depths[all[t]], depths[all[t + 1]], depths[all[t + 2]]) > -0.6) kept.push(all[t], all[t + 1], all[t + 2]);
    }
    this.triangles = kept.length / 3;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("aDepth", new BufferAttribute(depths, 1));
    geometry.setIndex(kept);

    const { sea, seaDeep, seaGlow } = env.palette;
    this.mesh = new Mesh(geometry, worldMaterial(env, VERTEX, FRAGMENT, {
      uSea: { value: new Vector3(...sea) },
      uSeaDeep: { value: new Vector3(...seaDeep) },
      uSeaGlow: { value: new Vector3(...seaGlow) },
      uKind: { value: KIND[liquid] },
      uWave: { value: WAVE[liquid] },
      uFreezes: { value: liquid === "water" ? 1 : 0 },
    }, { transparent: liquid !== "lava" }));
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 2;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

