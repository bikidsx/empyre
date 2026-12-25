/**
 * Shader code shared by everything in the world. three.js lights assume one flat
 * "up", so a planet needs its own: every spot has its own noon and its own night.
 */

export const LAMP_COUNT = 6;

export const UNIFORMS = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunB;
uniform float uTwin;
uniform vec3 uSunColor;
uniform vec3 uDuskColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uNightZenith;
uniform vec3 uNightHorizon;
uniform float uAmbientDay;
uniform vec3 uAmbientNight;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform float uFog;
uniform float uAir;
uniform float uSteam;
uniform float uTime;
uniform float uRadius;
uniform float uTempBase;
uniform float uTempSwing;
uniform vec3 uFlash;
uniform vec4 uLamp[${LAMP_COUNT}];
uniform vec3 uLampColor[${LAMP_COUNT}];
uniform mat4 uShadowMatrix;
uniform highp sampler2DShadow uShadowMap;
uniform float uShadow;
`;

export const NOISE = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

export const LIGHTING = /* glsl */ `
/** Height of the brightest sun over a spot: 1 overhead, 0 on the horizon. */
float sunHeight(vec3 up) {
  return max(dot(up, uSun), mix(-1.0, dot(up, uSunB), uTwin));
}

float temperatureAt(vec3 up) {
  return uTempBase + uTempSwing * sunHeight(up);
}

/** Colour of the sky looking along \`view\` from a spot where \`up\` is up. */
vec3 skyColor(vec3 view, vec3 up) {
  float sun = sunHeight(up);
  float day = smoothstep(-0.22, 0.2, sun);
  float h = dot(view, up);
  float lift = pow(clamp(h * 1.15 + 0.12, 0.0, 1.0), 0.6);
  vec3 daySky = mix(uHorizon, uZenith, lift);
  vec3 nightSky = mix(uNightHorizon, uNightZenith, lift);
  vec3 sky = mix(nightSky, daySky, day);
  // Sunset glow hugs the horizon on the sun's side.
  float low = exp(-sun * sun * 13.0);
  float facing = pow(clamp(dot(view, uSun) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float band = exp(-max(h + 0.05, 0.0) * 3.2);
  sky = mix(sky, uDuskColor, low * band * (0.22 + 0.7 * facing) * smoothstep(-0.34, -0.02, sun) * mix(0.25, 1.0, uAir));
  sky += uDuskColor * low * pow(facing, 6.0) * 0.35 * smoothstep(-0.3, 0.0, sun) * uAir;
  return sky + uFlash * (0.25 + 0.4 * band);
}

float shadowAt(vec3 world, vec3 n) {
  if (uShadow < 0.5) return 1.0;
  vec4 p = uShadowMatrix * vec4(world + n * 0.09, 1.0);
  vec3 c = p.xyz * 0.5 + 0.5;
  vec2 edge = abs(c.xy - 0.5);
  if (max(edge.x, edge.y) > 0.495 || c.z > 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float z = c.z - 0.0009;
  float lit = 0.0;
  lit += texture(uShadowMap, vec3(c.xy + texel * vec2(-0.6, -0.6), z));
  lit += texture(uShadowMap, vec3(c.xy + texel * vec2(0.6, -0.6), z));
  lit += texture(uShadowMap, vec3(c.xy + texel * vec2(-0.6, 0.6), z));
  lit += texture(uShadowMap, vec3(c.xy + texel * vec2(0.6, 0.6), z));
  return mix(lit * 0.25, 1.0, smoothstep(0.42, 0.49, max(edge.x, edge.y)));
}

vec3 sunLight(vec3 n, vec3 up, vec3 sun) {
  float height = dot(up, sun);
  // The planet itself blocks the sun once it has set.
  float risen = smoothstep(-0.015, 0.085, height);
  vec3 color = mix(uDuskColor * 1.5, uSunColor, smoothstep(0.0, 0.42, height));
  return color * risen * max(dot(n, sun), 0.0);
}

/** All the light falling on a surface. */
vec3 lightAt(vec3 world, vec3 n) {
  vec3 up = normalize(world);
  float sun = sunHeight(up);
  float day = smoothstep(-0.2, 0.24, sun);
  float open = 0.62 + 0.38 * dot(n, up);
  vec3 skyFill = mix(uHorizon, uZenith, 0.45) * uAmbientDay + vec3(0.12) * uAmbientDay + uSunColor * 0.13;
  // Low sun fills the shadows with warm light from the horizon.
  skyFill = mix(skyFill, uDuskColor * 0.34 + uNightHorizon, exp(-sun * sun * 16.0) * 0.55 * uAir);
  vec3 light = mix(uAmbientNight, skyFill, day) * open;
  float shade = shadowAt(world, n);
  light += sunLight(n, up, uSun) * shade;
  if (uTwin > 0.5) light += sunLight(n, up, uSunB) * 0.75;
  light += uMoonColor * max(dot(n, uMoonDir), 0.0) * smoothstep(-0.05, 0.15, dot(up, uMoonDir)) * (1.0 - day);
  float dark = 1.0 - smoothstep(-0.06, 0.16, sun);
  for (int i = 0; i < ${LAMP_COUNT}; i++) {
    vec3 to = uLamp[i].xyz - world;
    float d2 = dot(to, to);
    float reach = uLamp[i].w;
    float fade = clamp(1.0 - d2 / (reach * reach), 0.0, 1.0);
    vec3 dir = to * inversesqrt(d2 + 1e-4);
    light += uLampColor[i] * (0.35 + 0.65 * max(dot(n, dir), 0.0)) * fade * fade * dark;
  }
  return light + uFlash * (0.3 + 0.7 * max(dot(n, up), 0.0));
}

/** Air between the camera and a surface. From orbit only the last stretch counts. */
vec3 applyFog(vec3 color, vec3 world) {
  vec3 ray = world - cameraPosition;
  float d = length(ray);
  vec3 up = normalize(world);
  float altitude = max(length(cameraPosition) - uRadius, 0.0);
  float through = min(d, 70.0) * mix(1.0, 0.3, smoothstep(10.0, 90.0, altitude));
  float steam = uSteam * smoothstep(0.45, 0.8, sunHeight(up));
  float thickness = through * (uFog * 0.03 + steam * 0.07 * mix(1.0, 0.2, smoothstep(10.0, 90.0, altitude)));
  float amount = 1.0 - exp(-thickness * thickness - thickness * 0.35);
  vec3 air = skyColor(ray / max(d, 1e-3), normalize(mix(cameraPosition, world, 0.5)));
  return mix(color, air, amount);
}
`;

/** Things right in front of the camera fade out in a fine checker, so they never block the view. */
export const FADE_NEAR = /* glsl */ `
void fadeNear(vec3 world) {
  float d = distance(world, cameraPosition);
  if (d > 2.4) return;
  vec2 cell = mod(gl_FragCoord.xy, 4.0);
  vec2 half_ = floor(cell / 2.0);
  vec2 fine = mod(floor(cell), 2.0);
  float order = (mod(fine.x * 2.0 + fine.y * 3.0, 4.0) * 4.0 + mod(half_.x * 2.0 + half_.y * 3.0, 4.0) + 0.5) / 16.0;
  if (order > smoothstep(0.75, 2.4, d)) discard;
}
`;

/** Ends every world shader: tone mapping and output colour, when drawing straight to the screen. */
export const FINISH = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
