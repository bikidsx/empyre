import { DepthTexture, Matrix4, Vector3, Vector4, type IUniform } from "three";
import type { Vec3 } from "../../shared/math/vec3";
import { sunHeight, type Clock } from "../../shared/planet/clock";
import { PROP_LIGHTS } from "../../shared/planet/props";
import type { World } from "../../shared/planet/world";
import { LAMP_COUNT } from "./glsl";
import { choosePalette, type Palette, type Rgb } from "./palette";

interface LampSpot {
  position: Vector3;
  reach: number;
  color: Rgb;
}

const MAX_SPARKS = 3;

const v = (c: Rgb) => new Vector3(c[0], c[1], c[2]);

/**
 * The values every world shader reads. All materials share this one object, so
 * moving the sun is a single write.
 */
export class EnvironmentUniforms {
  readonly palette: Palette;
  readonly values: Record<string, IUniform>;
  private readonly lamps: LampSpot[];
  private readonly nearest: LampSpot[] = [];
  private flash = 0;
  private lampTimer = 0;
  private readonly sparks: (LampSpot & { life: number; age: number })[] = [];

  constructor(private readonly world: World) {
    const { env } = world;
    const p = (this.palette = choosePalette(world.spec.recipe));
    this.values = {
      uSun: { value: new Vector3(0, 0, 1) },
      uSunB: { value: new Vector3(0, 0, 1) },
      uTwin: { value: env.twinSuns ? 1 : 0 },
      uSunColor: { value: v(p.sun) },
      uDuskColor: { value: v(p.dusk) },
      uZenith: { value: v(p.zenith) },
      uHorizon: { value: v(p.horizon) },
      uNightZenith: { value: v(p.nightZenith) },
      uNightHorizon: { value: v(p.nightHorizon) },
      uAmbientDay: { value: p.ambientDay },
      uAmbientNight: { value: v(p.ambientNight) },
      uMoonDir: { value: new Vector3(0, 0, -1) },
      uMoonColor: { value: v(p.moon) },
      uFog: { value: env.fog },
      uAir: { value: env.hasAir ? 1 : 0 },
      uSteam: { value: env.steamAtNoon ? 1 : 0 },
      uTime: { value: 0 },
      uRadius: { value: env.radius },
      uTempBase: { value: env.baseTemperature },
      uTempSwing: { value: env.temperatureSwing },
      uFlash: { value: new Vector3() },
      uLamp: { value: Array.from({ length: LAMP_COUNT }, () => new Vector4(0, 0, 0, 0.001)) },
      uLampColor: { value: Array.from({ length: LAMP_COUNT }, () => new Vector3()) },
      uShadowMatrix: { value: new Matrix4() },
      uShadowMap: { value: null as DepthTexture | null },
      uShadow: { value: 0 },
    };
    this.lamps = this.findLamps();
  }

  private findLamps(): LampSpot[] {
    const { palette } = this;
    const lamps: LampSpot[] = [];
    this.world.props.forEach((prop, i) => {
      const light = PROP_LIGHTS[prop.kind];
      if (!light) return;
      const h = light.height * prop.scale;
      const color: Rgb = prop.kind === "crystal"
        ? (prop.tint < 0.5 ? palette.leaf : palette.leafAlt)
        : prop.kind === "campfire" ? [2.2, 0.75, 0.18]
        : prop.kind === "dance-floor" ? [0.9, 0.35, 0.6]
        : prop.kind === "arena-core" ? [0.4, 1.3, 1.9] : palette.lamp;
      // Crystals are everywhere, so only some of them light their surroundings.
      if (prop.kind === "crystal" && i % 3) return;
      lamps.push({
        position: new Vector3(prop.position.x + prop.up.x * h, prop.position.y + prop.up.y * h, prop.position.z + prop.up.z * h),
        reach: light.reach, color,
      });
    });
    return lamps;
  }

  update(clock: Clock, seconds: number, dt: number, focus: Vector3): void {
    const u = this.values;
    (u.uSun.value as Vector3).copy(clock.sun as Vector3);
    (u.uSunB.value as Vector3).copy(clock.secondSun as Vector3);
    // The moon sits roughly opposite the sun, so it rises at dusk and lights the night.
    const moon = u.uMoonDir.value as Vector3;
    moon.set(-clock.sun.x, -clock.sun.y + 0.42, -clock.sun.z).normalize();
    const [r, g, b] = this.palette.moon;
    if (clock.bloodMoon) (u.uMoonColor.value as Vector3).set(0.62, 0.07, 0.05);
    else (u.uMoonColor.value as Vector3).set(r, g, b);
    u.uTime.value = seconds;

    this.flash = Math.max(0, this.flash - dt * 4.5);
    const f = this.flash * this.flash;
    (u.uFlash.value as Vector3).set(f * 0.85, f * 0.95, f * 1.15);

    this.lampTimer -= dt;
    if (this.lampTimer <= 0) {
      this.lampTimer = 0.2;
      this.nearest.length = 0;
      this.nearest.push(...this.lamps);
      this.nearest.sort((a, b2) => a.position.distanceToSquared(focus) - b2.position.distanceToSquared(focus));
    }
    const spots = u.uLamp.value as Vector4[];
    const colors = u.uLampColor.value as Vector3[];
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i];
      spark.age += dt;
      if (spark.age >= spark.life) this.sparks.splice(i, 1);
    }
    // Rockets and explosions borrow slots from the lamps furthest away.
    const borrowed = Math.min(MAX_SPARKS, this.sparks.length);
    for (let i = 0; i < borrowed; i++) {
      const spark = this.sparks[this.sparks.length - 1 - i];
      const slot = LAMP_COUNT - 1 - i;
      spots[slot].set(spark.position.x, spark.position.y, spark.position.z, spark.reach);
      colors[slot].set(spark.color[0], spark.color[1], spark.color[2]).multiplyScalar(1 - spark.age / spark.life);
    }
    for (let i = 0; i < LAMP_COUNT - borrowed; i++) {
      const lamp = this.nearest[i];
      if (!lamp) {
        colors[i].set(0, 0, 0);
        continue;
      }
      spots[i].set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.reach);
      // Fade out the furthest ones, so lamps never pop as you walk.
      const last = this.nearest[LAMP_COUNT];
      const limit = last ? last.position.distanceTo(focus) : Infinity;
      const near = lamp.position.distanceTo(focus);
      const fade = Math.min(1, Math.max(0, (limit - near) / 4));
      const flicker = lamp.color[2] < 0.3 ? 0.86 + 0.14 * Math.sin(seconds * 11 + i * 2) * Math.sin(seconds * 7.3) : 1;
      colors[i].set(lamp.color[0], lamp.color[1], lamp.color[2]).multiplyScalar(fade * flicker);
    }
  }

  /** A light that fades out, such as from a rocket or an explosion. */
  addSpark(position: Vec3, reach: number, color: Rgb, life: number): void {
    this.sparks.push({ position: new Vector3(position.x, position.y, position.z), reach, color, life, age: 0 });
    if (this.sparks.length > 12) this.sparks.shift();
  }

  /** Lights up the whole view for an instant. */
  addFlash(strength: number): void {
    this.flash = Math.max(this.flash, strength);
  }

  isNight(clock: Clock, up: Vec3): boolean {
    return sunHeight(clock, up) < 0;
  }
}
