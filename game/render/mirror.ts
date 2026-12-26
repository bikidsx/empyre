import { Color, LinearSRGBColorSpace, PerspectiveCamera, Scene, Vector3, WebGLRenderTarget, type WebGLRenderer } from "three";
import type { Look } from "../../shared/sim/look";
import type { Wardrobe } from "./avatar-model";
import { restingInput } from "./avatar-pose";
import { AvatarView } from "./avatar-view";
import type { EnvironmentUniforms } from "./environment-uniforms";

/** What part of someone a picture shows, as height on the body and metres across. */
export interface Framing {
  height: number;
  across: number;
  /** Turned this far to one side, in radians. */
  turn: number;
}

export const FRAMINGS = {
  head: { height: 1.56, across: 0.98, turn: 0.42 },
  face: { height: 1.46, across: 0.62, turn: 0.12 },
  top: { height: 1.02, across: 0.98, turn: 0.35 },
  bottom: { height: 0.42, across: 1.02, turn: 0.42 },
} as const satisfies Record<string, Framing>;

/**
 * Takes pictures of outfits for the character screen, so people choose from what
 * they'll really look like. Uses the same clothes and shaders as the game, under
 * its own steady light.
 */
export class Mirror {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(16, 1, 0.5, 20);
  private readonly avatars: AvatarView;

  constructor(env: EnvironmentUniforms, private readonly wardrobe: Wardrobe) {
    this.avatars = new AvatarView(env, wardrobe);
    this.avatars.setStudio();
    this.scene.add(this.avatars.group);
  }

  /** Returns one canvas with the pictures side by side, each `size` pixels square, on a clear background. */
  take(renderer: WebGLRenderer, looks: readonly Look[], framing: Framing, size: number): HTMLCanvasElement {
    const target = new WebGLRenderTarget(size * looks.length, size, { samples: 4, colorSpace: LinearSRGBColorSpace });
    const { camera, avatars } = this;
    const feet = { x: 0, y: 60, z: 0 };
    const away = framing.across / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(0, feet.y + framing.height + 0.12, away);
    camera.up.set(0, 1, 0);
    camera.lookAt(new Vector3(0, feet.y + framing.height, 0));

    const before = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new Color());
    const { autoClear } = renderer;
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.autoClear = false;
    this.wardrobe.begin(Infinity);
    looks.forEach((look, i) => {
      avatars.forget(0);
      avatars.begin();
      avatars.add(0, {
        look, position: feet, forward: { x: Math.sin(framing.turn), y: 0, z: Math.cos(framing.turn) }, pose: { ...restingInput(), time: 0.6 },
        hurt: 0, shielded: false, height: 9,
      }, 1, 1);
      avatars.end();
      target.viewport.set(i * size, 0, size, size);
      renderer.setRenderTarget(target);
      renderer.render(this.scene, camera);
    });
    const pixels = new Uint8Array(size * looks.length * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size * looks.length, size, pixels);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, alpha);
    target.dispose();
    return develop(pixels, size * looks.length, size);
  }

  dispose(): void {
    this.avatars.dispose();
  }
}

/** Turns the raw pixels the right way up, and undoes the blending at soft edges. */
function develop(pixels: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d")!;
  const image = pen.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((height - 1 - y) * width + x) * 4;
      const to = (y * width + x) * 4;
      const alpha = pixels[from + 3];
      if (alpha === 0) continue;
      for (let c = 0; c < 3; c++) image.data[to + c] = Math.min(255, (pixels[from + c] * 255) / alpha);
      image.data[to + 3] = alpha;
    }
  }
  pen.putImageData(image, 0, 0);
  return canvas;
}
