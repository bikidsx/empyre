import { ShaderMaterial, type IUniform, type ShaderMaterialParameters } from "three";
import type { EnvironmentUniforms } from "./environment-uniforms";

/** Shadows only need depth, so the colour doesn't matter. */
export const CASTER_FRAGMENT = /* glsl */ `void main() { gl_FragColor = vec4(1.0); }`;

/**
 * A material lit by the planet's own sky. The shared values are passed by
 * reference, so updating the environment once updates every material.
 */
export function worldMaterial(
  env: EnvironmentUniforms,
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, IUniform> = {},
  options: Omit<ShaderMaterialParameters, "uniforms" | "vertexShader" | "fragmentShader"> = {},
): ShaderMaterial {
  return new ShaderMaterial({ ...options, vertexShader, fragmentShader, uniforms: { ...env.values, ...uniforms } });
}
