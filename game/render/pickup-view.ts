import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, type ShaderMaterial } from "three";
import { tangentFrame, tangents } from "../../shared/math/sphere";
import { addScaled, cross, scale, vec3 } from "../../shared/math/vec3";
import type { World } from "../../shared/planet/world";
import { weaponIndex } from "../../shared/sim/weapons";
import type { EnvironmentUniforms } from "./environment-uniforms";
import { addGun, GUN_COLORS } from "./gun-models";
import { Glow, ModelBuilder } from "./model-builder";
import { rgb, type Rgb } from "./palette";
import { frameMatrix, modelMaterial } from "./prop-view";

const HEALTH = 6;
export const HEALTH_COLOR = rgb("#7dffb0");
export const pickupColor = (type: number): Rgb => (type === HEALTH ? HEALTH_COLOR : GUN_COLORS[type]);

/** Guns and health floating over their spots, turning slowly. */
export class PickupView {
  readonly group = new Group();
  private readonly kinds: { mesh: InstancedMesh; spots: number[] }[] = [];
  private readonly rings: InstancedMesh;
  private readonly taken = new Set<number>();
  private readonly material: ShaderMaterial;
  readonly types: number[];

  constructor(private readonly world: World, env: EnvironmentUniforms) {
    this.material = modelMaterial(env);
    this.types = world.pickups.map(({ kind }) => (kind.type === "health" ? HEALTH : weaponIndex(kind.weapon)));
    for (let type = 0; type <= HEALTH; type++) {
      const spots = this.types.flatMap((t, i) => (t === type ? [i] : []));
      if (spots.length === 0) continue;
      const m = new ModelBuilder();
      if (type === HEALTH) {
        const glow = { color: HEALTH_COLOR, glow: Glow.Always, bright: 1.3 };
        m.box(0.5, 0.17, 0.17, glow).box(0.17, 0.5, 0.17, glow);
      } else {
        addGun(m, type, {}, 1.7);
      }
      this.kinds.push({ mesh: this.instances(m, spots.length), spots });
    }
    const ring = new ModelBuilder();
    ring.tube(0.72, 0.8, 0.09, 14, { color: rgb("#3b4148") }, { at: [0, 0.03, 0] });
    ring.tube(0.62, 0.62, 0.03, 14, { color: rgb("#d8fff0"), glow: Glow.Always, bright: 0.7 }, { at: [0, 0.085, 0] });
    this.rings = this.instances(ring, Math.max(1, world.pickups.length));
    const matrix = new Matrix4();
    world.pickups.forEach(({ direction, position }, i) => {
      const t = tangentFrame(tangents(), direction);
      this.rings.setMatrixAt(i, frameMatrix(matrix, t.east, direction, cross(vec3(), t.east, direction), position, 1));
    });
    this.rings.count = world.pickups.length;
  }

  private instances(m: ModelBuilder, count: number): InstancedMesh {
    const geometry = m.build();
    geometry.setAttribute("aTint", new InstancedBufferAttribute(new Float32Array(count), 1));
    const mesh = new InstancedMesh(geometry, this.material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  setTaken(index: number, taken: boolean): void {
    if (taken) this.taken.add(index);
    else this.taken.delete(index);
  }

  update(seconds: number): void {
    const matrix = new Matrix4();
    for (const { mesh, spots } of this.kinds) {
      let count = 0;
      for (const index of spots) {
        if (this.taken.has(index)) continue;
        const { direction, position } = this.world.pickups[index];
        const t = tangentFrame(tangents(), direction);
        const angle = seconds * 1.3 + index;
        const right = scale(vec3(), t.east, Math.cos(angle));
        addScaled(right, right, t.north, Math.sin(angle));
        const at = addScaled(vec3(), position, direction, 0.85 + Math.sin(seconds * 2 + index * 1.7) * 0.09);
        mesh.setMatrixAt(count++, frameMatrix(matrix, right, direction, cross(vec3(), right, direction), at, 1));
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of [this.rings, ...this.kinds.map((k) => k.mesh)]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
