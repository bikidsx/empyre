import {
  DepthFormat, DepthTexture, Group, HalfFloatType, LessEqualCompare, Matrix4, NearestFilter, NeutralToneMapping,
  OrthographicCamera, PerspectiveCamera, Scene, SRGBColorSpace, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
  LinearFilter,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Clock } from "../../shared/planet/clock";
import type { World } from "../../shared/planet/world";
import { EnvironmentUniforms } from "./environment-uniforms";
import { PropView } from "./prop-view";
import { SeaView } from "./sea-view";
import { SkyView } from "./sky-view";
import { TerrainView } from "./terrain-view";

export type QualityLevel = "low" | "medium" | "high";

interface Quality {
  pixelRatio: number;
  shadowSize: number;
  bloom: boolean;
  /** 0 to 1. Share of the grass, and of the detailed characters. */
  detail: number;
}

export const QUALITY: Record<QualityLevel, Quality> = {
  low: { pixelRatio: 1, shadowSize: 0, bloom: false, detail: 0.25 },
  medium: { pixelRatio: 1.5, shadowSize: 1024, bloom: false, detail: 0.65 },
  high: { pixelRatio: 2, shadowSize: 2048, bloom: true, detail: 1 },
};

/** Half the width of the square around you that has sharp shadows, in metres. */
const SHADOW_REACH = 26;

/** One planet, ready to draw. */
export class PlanetView {
  readonly env: EnvironmentUniforms;
  readonly group = new Group();
  readonly casters = new Group();
  readonly terrain: TerrainView;
  readonly sea: SeaView | null;
  readonly sky: SkyView;
  readonly props: PropView;

  constructor(readonly world: World) {
    this.env = new EnvironmentUniforms(world);
    this.terrain = new TerrainView(world, this.env);
    this.sea = world.seaRadius > 0 ? new SeaView(world, this.env) : null;
    this.sky = new SkyView(world, this.env);
    this.props = new PropView(world, this.env);
    this.group.add(this.sky.group, this.terrain.mesh, this.props.group);
    if (this.sea) this.group.add(this.sea.mesh);
    this.casters.add(this.terrain.caster, this.props.casters);
  }

  dispose(): void {
    this.terrain.dispose();
    this.sea?.dispose();
    this.sky.dispose();
    this.props.dispose();
  }
}

/** The canvas: draws whichever planet is loaded, with shadows and glow when the device can afford them. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly shadowScene = new Scene();
  readonly camera = new PerspectiveCamera(68, 1, 0.08, 1400);
  planet: PlanetView | null = null;
  quality: QualityLevel = "medium";
  /** Multiplies the quality level's sharpness. Lowered when frames take too long. */
  sharpness = 1;

  private readonly sunCamera = new OrthographicCamera(-SHADOW_REACH, SHADOW_REACH, SHADOW_REACH, -SHADOW_REACH, 1, 140);
  private shadowTarget: WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private passes: { dispose(): void }[] = [];
  private readonly retired: { dispose(): void }[] = [];
  private readonly size = new Vector2(1, 1);
  private readonly shadowMatrix = new Matrix4();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.info.autoReset = false;
    this.scene.matrixWorldAutoUpdate = true;
    this.setQuality(this.quality);
  }

  setPlanet(world: World): PlanetView {
    const next = new PlanetView(world);
    if (this.planet) {
      this.scene.remove(this.planet.group);
      this.shadowScene.remove(this.planet.casters);
      this.retire(this.planet);
    }
    this.planet = next;
    this.scene.add(next.group);
    this.shadowScene.add(next.casters);
    next.props.setDetail(QUALITY[this.quality].detail);
    this.connectShadows();
    return next;
  }

  /**
   * Throws something away after the next picture is drawn. By then its
   * replacement is using the same shaders, so they don't have to be built again.
   */
  retire(...things: { dispose(): void }[]): void {
    this.retired.push(...things);
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    const q = QUALITY[level];
    this.shadowTarget?.depthTexture?.dispose();
    this.shadowTarget?.dispose();
    this.shadowTarget = null;
    if (q.shadowSize > 0) {
      const depth = new DepthTexture(q.shadowSize, q.shadowSize, UnsignedIntType);
      depth.format = DepthFormat;
      depth.compareFunction = LessEqualCompare;
      depth.minFilter = depth.magFilter = LinearFilter;
      this.shadowTarget = new WebGLRenderTarget(q.shadowSize, q.shadowSize, { depthTexture: depth, minFilter: NearestFilter, magFilter: NearestFilter });
      // Clear it once. An untouched depth texture can't be read, and the first frame may need it.
      this.renderer.setRenderTarget(this.shadowTarget);
      this.renderer.clear();
      this.renderer.setRenderTarget(null);
    }
    this.connectShadows();
    this.planet?.props.setDetail(q.detail);

    this.composer?.dispose();
    // The composer leaves its passes for us to clean up.
    for (const pass of this.passes) pass.dispose();
    this.passes = [];
    this.composer = null;
    this.bloom = null;
    if (q.bloom) {
      const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.34, 0.5, 1.35);
      const output = new OutputPass();
      this.composer.addPass(this.bloom);
      this.composer.addPass(output);
      this.passes = [this.bloom, output];
    }
    this.applySize();
  }

  resize(width: number, height: number): void {
    if (this.size.x === width && this.size.y === height) return;
    this.size.set(Math.max(1, width), Math.max(1, height));
    this.applySize();
  }

  setSharpness(sharpness: number): void {
    this.sharpness = sharpness;
    this.applySize();
  }

  private applySize(): void {
    const { x, y } = this.size;
    const ratio = Math.min(globalThis.devicePixelRatio ?? 1, QUALITY[this.quality].pixelRatio) * this.sharpness;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(x, y, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(x, y);
    this.camera.aspect = x / y;
    this.camera.updateProjectionMatrix();
  }

  private connectShadows(): void {
    const values = this.planet?.env.values;
    if (!values) return;
    values.uShadowMap.value = this.shadowTarget?.depthTexture ?? null;
    values.uShadowMatrix.value = this.shadowMatrix;
    values.uShadow.value = this.shadowTarget ? 1 : 0;
  }

  /** Draws one frame. `focus` is what the camera is looking after, usually you. */
  render(clock: Clock, seconds: number, dt: number, focus: Vector3): void {
    const { planet, renderer } = this;
    if (!planet) return;
    renderer.info.reset();
    this.camera.updateMatrixWorld();
    planet.env.update(clock, seconds, dt, focus);
    planet.sky.update(this.camera, clock.bloodMoon);
    planet.props.update(seconds);
    this.renderShadows(clock, focus);
    if (this.composer) {
      this.composer.render(dt);
    } else {
      renderer.setRenderTarget(null);
      renderer.render(this.scene, this.camera);
    }
    for (const thing of this.retired.splice(0)) thing.dispose();
  }

  private renderShadows(clock: Clock, focus: Vector3): void {
    const values = this.planet!.env.values;
    const up = focus.clone().normalize();
    // No sun, no shadows: skip the work on the night side and from orbit.
    const useful = this.shadowTarget !== null && up.dot(clock.sun as Vector3) > -0.12 &&
      this.camera.position.distanceTo(focus) < 45;
    values.uShadow.value = useful ? 1 : 0;
    if (!useful || !this.shadowTarget) return;

    const { sunCamera } = this;
    const sun = clock.sun as Vector3;
    sunCamera.up.set(0, 1, 0);
    sunCamera.position.copy(focus).addScaledVector(sun, 70);
    sunCamera.lookAt(focus);
    sunCamera.updateMatrixWorld();
    // Move in whole shadow pixels, so edges don't shimmer as you walk.
    const texel = (SHADOW_REACH * 2) / this.shadowTarget.width;
    const local = sunCamera.position.clone().applyMatrix4(new Matrix4().extractRotation(sunCamera.matrixWorldInverse));
    const shift = new Vector3(Math.round(local.x / texel) * texel - local.x, Math.round(local.y / texel) * texel - local.y, 0);
    sunCamera.position.add(shift.applyMatrix4(new Matrix4().extractRotation(sunCamera.matrixWorld)));
    sunCamera.updateMatrixWorld();
    this.shadowMatrix.multiplyMatrices(sunCamera.projectionMatrix, sunCamera.matrixWorldInverse);

    const { renderer } = this;
    renderer.setRenderTarget(this.shadowTarget);
    renderer.clear();
    renderer.render(this.shadowScene, sunCamera);
    renderer.setRenderTarget(null);
  }

  dispose(): void {
    this.planet?.dispose();
    for (const thing of [...this.retired.splice(0), ...this.passes]) thing.dispose();
    this.shadowTarget?.depthTexture?.dispose();
    this.shadowTarget?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
