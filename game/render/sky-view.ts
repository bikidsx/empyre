import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, DoubleSide, Group, IcosahedronGeometry, Matrix4, Mesh,
  RingGeometry, ShaderMaterial, SphereGeometry, Vector3, type PerspectiveCamera,
} from "three";
import { hash01 } from "../../shared/math/rng";
import { fbm } from "../../shared/math/noise";
import type { World } from "../../shared/planet/world";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { FINISH, LIGHTING, NOISE, UNIFORMS } from "./glsl";
import { worldMaterial } from "./materials";

const DOME_VERTEX = /* glsl */ `
uniform mat4 uUnproject;
varying vec3 vRay;
void main() {
  vRay = (uUnproject * vec4(position.xy, 1.0, 1.0)).xyz;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const DOME_FRAGMENT = /* glsl */ `
${UNIFORMS}
${NOISE}
${LIGHTING}
uniform vec3 uSunDisc;
uniform float uBlackHole;
uniform float uAurora;
varying vec3 vRay;

float stars(vec3 d) {
  vec3 p = d * 95.0;
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float r = hash13(cell);
  if (r < 0.972) return 0.0;
  vec3 at = vec3(hash13(cell + 3.1), hash13(cell + 7.7), hash13(cell + 1.3)) * 0.5 - 0.25;
  float size = 0.06 + 0.16 * fract(r * 911.0);
  float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + 3.0 * fract(r * 57.0)) + r * 100.0);
  return smoothstep(size, 0.0, length(f - at)) * twinkle * (0.35 + 0.9 * fract(r * 333.0));
}

void main() {
  vec3 d = normalize(vRay);
  vec3 up = normalize(cameraPosition);
  float altitude = max(length(cameraPosition) - uRadius, 0.0);
  float space = smoothstep(12.0, 85.0, altitude);
  float sun = sunHeight(up);
  float day = smoothstep(-0.22, 0.2, sun);
  vec3 sky = skyColor(d, up);
  vec3 color = mix(sky, vec3(0.0035, 0.005, 0.011), space);

  // Stars show whenever the air isn't bright enough to hide them.
  float dark = max(max(1.0 - day, 1.0 - uAir), space);
  float s = stars(d);
  vec3 tint = mix(vec3(1.0, 0.86, 0.7), vec3(0.72, 0.85, 1.0), hash13(floor(d * 95.0) + 5.0));
  float band = pow(clamp(1.0 - abs(dot(d, normalize(vec3(0.5, 0.35, -0.8)))) * 2.3, 0.0, 1.0), 2.0);
  float dust = band * (0.35 + 0.65 * vnoise(d * 9.0)) * (0.5 + 0.5 * vnoise(d * 31.0));
  color += (tint * s * 1.7 + vec3(0.05, 0.065, 0.1) * dust) * dark * dark;

  if (uAurora > 0.5) {
    float h = dot(d, up);
    vec3 flat_ = d / max(h + 0.22, 0.06);
    float wave = vnoise(vec3(flat_.x * 0.8 + uTime * 0.03, flat_.y * 0.8, flat_.z * 0.8 + uTime * 0.05));
    float curtain = smoothstep(0.5, 0.58, wave) * smoothstep(0.74, 0.6, wave);
    float rays = 0.55 + 0.45 * vnoise(flat_ * 7.0 + uTime * 0.22);
    vec3 glow = mix(vec3(0.12, 1.0, 0.55), vec3(0.15, 0.55, 1.0), smoothstep(0.1, 0.65, h));
    color += glow * curtain * rays * smoothstep(-0.02, 0.25, h) * dark * 0.85 * (1.0 - space);
  }

  // Suns.
  for (int i = 0; i < 2; i++) {
    if (i == 1 && uTwin < 0.5) break;
    vec3 at = i == 0 ? uSun : uSunB;
    float c = dot(d, at);
    float angle = acos(clamp(c, -1.0, 1.0));
    float size = i == 0 ? 0.062 : 0.04;
    float low = smoothstep(0.35, 0.0, abs(dot(up, at)));
    vec3 hue = mix(uSunDisc, uDuskColor * 6.0, low * uAir * (1.0 - space) * 0.65);
    if (uBlackHole > 0.5 && i == 0) {
      float hole = smoothstep(0.1, 0.097, angle);
      float ring = exp(-abs(angle - 0.112) * 120.0) * 2.6 + exp(-abs(angle - 0.16) * 26.0) * 0.55;
      vec3 side = normalize(cross(at, vec3(0.2, 1.0, 0.1)));
      vec3 rise = cross(side, at);
      vec2 q = vec2(dot(d, side), dot(d, rise));
      float disc = exp(-abs(q.y - q.x * 0.12) * 85.0) * smoothstep(0.42, 0.1, abs(q.x)) * step(0.0, c);
      disc *= 0.7 + 0.5 * vnoise(vec3(q * 30.0, uTime * 0.5));
      color = mix(color, vec3(0.0), hole);
      color += uSunDisc * (ring * step(0.0, c) + disc * 1.6) * vec3(1.0, 0.72, 0.42);
    } else {
      float disc = smoothstep(size, size * 0.93, angle);
      float halo = exp(-angle * 9.0) * 0.16 * mix(0.35, 1.0, uAir) + exp(-angle * 34.0) * 0.3;
      color = mix(color, hue, disc) + hue * halo * (0.35 + 0.65 * smoothstep(-0.25, 0.1, dot(up, at)));
    }
  }
  gl_FragColor = vec4(color, 1.0);
  ${FINISH}
}`;

const BODY_VERTEX = /* glsl */ `
varying vec3 vNormal2;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vLocal = position;
  vNormal2 = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const MOON_FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
uniform float uBlood;
varying vec3 vNormal2;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
  vec3 up = normalize(cameraPosition);
  float lit = max(dot(n, uSun), 0.0);
  vec3 rock = mix(vec3(0.62, 0.66, 0.72), vec3(0.95, 0.16, 0.08), uBlood);
  vec3 color = rock * (lit * 1.35 + 0.035);
  float altitude = max(length(cameraPosition) - uRadius, 0.0);
  float space = max(smoothstep(12.0, 85.0, altitude), 1.0 - uAir);
  // By day the moon is only a pale shape in the sky.
  vec3 view = normalize(vWorld - cameraPosition);
  float day = smoothstep(-0.2, 0.2, sunHeight(up)) * (1.0 - space);
  color = mix(color, skyColor(view, up) + color * 0.18, day);
  gl_FragColor = vec4(color, 1.0);
  ${FINISH}
}`;

const RING_FRAGMENT = /* glsl */ `
${UNIFORMS}
${NOISE}
${LIGHTING}
uniform float uInner;
uniform float uOuter;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  float r = length(vLocal.xy);
  float t = (r - uInner) / (uOuter - uInner);
  float bands = vnoise(vec3(r * 0.42, 3.0, 1.0)) * 0.6 + vnoise(vec3(r * 1.7, 9.0, 4.0)) * 0.4;
  float gap = smoothstep(0.0, 0.018, abs(t - 0.62));
  float alpha = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.86, t) * (0.25 + 0.75 * bands) * gap;
  // The planet's shadow falls across the ring.
  float along = dot(vWorld, uSun);
  float off = length(vWorld - uSun * along);
  float shade = along < 0.0 ? smoothstep(uRadius * 0.97, uRadius * 1.06, off) : 1.0;
  vec3 color = mix(vec3(0.78, 0.62, 0.48), vec3(0.95, 0.9, 0.82), bands) * (0.05 + 0.95 * shade);
  vec3 up = normalize(cameraPosition);
  float altitude = max(length(cameraPosition) - uRadius, 0.0);
  float space = max(smoothstep(12.0, 85.0, altitude), 1.0 - uAir);
  float day = smoothstep(-0.2, 0.2, sunHeight(up)) * (1.0 - space);
  color *= mix(1.0, 0.8, day);
  gl_FragColor = vec4(color, alpha * mix(0.85, 0.34, day));
  ${FINISH}
}`;

const HALO_FRAGMENT = /* glsl */ `
${UNIFORMS}
${LIGHTING}
varying vec3 vNormal2;
varying vec3 vWorld;
void main() {
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal2);
  float rim = pow(clamp(dot(-n, view) * 1.75, 0.0, 1.0), 3.4);
  float sun = sunHeight(n);
  float day = smoothstep(-0.28, 0.25, sun);
  vec3 color = mix(uZenith, uHorizon, 0.3) * day * 0.8;
  color += uDuskColor * exp(-sun * sun * 30.0) * 0.28;
  float altitude = max(length(cameraPosition) - uRadius, 0.0);
  gl_FragColor = vec4(color * rim * uAir * smoothstep(20.0, 70.0, altitude), 1.0);
  ${FINISH}
}`;

/** Sky, stars, suns, moon, rings and aurora. */
export class SkyView {
  readonly group = new Group();
  private readonly dome: Mesh;
  private readonly moon: Mesh | null = null;
  private readonly unproject = new Matrix4();
  private readonly moonMaterial: ShaderMaterial | null = null;

  constructor(world: World, private readonly env: EnvironmentUniforms) {
    const { dials, seed } = world.spec.recipe;
    const triangle = new BufferGeometry();
    triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.dome = new Mesh(triangle, worldMaterial(env, DOME_VERTEX, DOME_FRAGMENT, {
      uUnproject: { value: this.unproject },
      uSunDisc: { value: new Vector3(...env.palette.sunDisc) },
      uBlackHole: { value: world.env.blackHole ? 1 : 0 },
      uAurora: { value: dials.sky === "aurora" ? 1 : 0 },
    }, { depthTest: false, depthWrite: false }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    // Every planet has moonlight, but only some have a moon close enough to see well.
    const R = world.env.radius;
    if (dials.sky === "moon") {
      this.moonMaterial = worldMaterial(env, BODY_VERTEX, MOON_FRAGMENT, { uBlood: { value: 0 } });
      this.moon = new Mesh(moonShape(R * 0.42, seed), this.moonMaterial);
      this.moon.frustumCulled = false;
      this.group.add(this.moon);
    }
    if (dials.sky === "rings") {
      const [inner, outer] = [R * 1.75, R * 2.85];
      const ring = new Mesh(new RingGeometry(inner, outer, 128, 1), worldMaterial(env, BODY_VERTEX, RING_FRAGMENT, {
        uInner: { value: inner }, uOuter: { value: outer },
      }, { transparent: true, depthWrite: false, side: DoubleSide }));
      ring.rotation.set(Math.PI / 2 - 0.42, 0.18 + hash01(seed, 8) * 0.25, 0);
      ring.renderOrder = -5;
      this.group.add(ring);
    }
    if (world.env.hasAir) {
      const halo = new Mesh(new SphereGeometry(R * 1.14, 64, 40), worldMaterial(env, BODY_VERTEX, HALO_FRAGMENT, {}, {
        transparent: true, depthWrite: false, side: BackSide, blending: AdditiveBlending,
      }));
      halo.renderOrder = -4;
      this.group.add(halo);
    }
  }

  update(camera: PerspectiveCamera, bloodMoon: boolean): void {
    // Direction of each pixel: undo the projection, then the camera's rotation.
    this.unproject.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    if (this.moon && this.moonMaterial) {
      const direction = this.env.values.uMoonDir.value as Vector3;
      this.moon.position.copy(direction).multiplyScalar((this.env.values.uRadius.value as number) * 5.2);
      this.moonMaterial.uniforms.uBlood.value = bloodMoon ? 1 : 0;
    }
  }

  dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        (child.material as ShaderMaterial).dispose();
      }
    });
  }
}

/** A lumpy little moon with a few craters pressed into it. */
function moonShape(radius: number, seed: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 9);
  const position = geometry.getAttribute("position") as BufferAttribute;
  const craters = Array.from({ length: 12 }, (_, i) => {
    const y = hash01(seed, i, 1) * 2 - 1;
    const a = hash01(seed, i, 2) * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    return { at: new Vector3(Math.cos(a) * r, y, Math.sin(a) * r), size: 0.16 + hash01(seed, i, 3) * 0.3 };
  });
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).normalize();
    let height = 1 + fbm(p.x * 2.2, p.y * 2.2, p.z * 2.2, 3, seed) * 0.07;
    for (const c of craters) {
      const d = p.distanceTo(c.at) / c.size;
      if (d < 1) height -= (1 - d * d) * c.size * 0.2;
    }
    position.setXYZ(i, p.x * height * radius, p.y * height * radius, p.z * height * radius);
  }
  return geometry;
}
