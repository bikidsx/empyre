import { describe, expect, test } from "bun:test";
import { ACTION_IDS } from "../../shared/sim/actions";
import {
  ANKLE, Bone, BONES, EYE_Y, FOREARM, POSE_FLOATS, Poser, restingInput, SHIN, strideLength, THIGH, UPPER_ARM, type PoseInput,
} from "./avatar-pose";

function pose(input: Partial<PoseInput>, seconds = 1): Float32Array {
  const out = new Float32Array(POSE_FLOATS);
  const poser = new Poser();
  for (let t = 0; t < seconds; t += 1 / 60) poser.update({ ...restingInput(), ...input }, 1 / 60, out, 0);
  return out;
}

const at = (p: Float32Array, bone: number, x = 0, y = 0, z = 0): number[] => {
  const o = bone * 12;
  return [0, 1, 2].map((r) => p[o + r * 4] * x + p[o + r * 4 + 1] * y + p[o + r * 4 + 2] * z + p[o + r * 4 + 3]);
};
const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const everyInput: Partial<PoseInput>[] = [
  {}, { speed: 5, stride: 1 }, { speed: 8, stride: 4, travelZ: 1 }, { speed: 5, stride: 2, travelZ: 0, travelX: 1 },
  { grounded: false, rising: 5 }, { grounded: false, rising: -12 }, { grounded: false, jetting: true }, { wet: true },
  ...[0, 1, 2, 3, 4, 5].flatMap((weapon) => [
    { weapon }, { weapon, pitch: 1.2 }, { weapon, pitch: -1.2, focus: true }, { weapon, reloading: true }, { weapon, recoil: 1 },
  ]),
  ...ACTION_IDS.flatMap((action) => [0.05, 0.4, 1.2, 2.5].map((actionTime) => ({ action, actionTime, time: actionTime }))),
  ...ACTION_IDS.map((action) => ({ action, actionTime: 0.5, leads: false })),
];

describe("poses", () => {
  test("every pose gives clean numbers and unstretched bones", () => {
    for (const input of everyInput) {
      const p = pose(input, 0.5);
      for (const n of p) expect(Number.isFinite(n)).toBe(true);
      for (let bone = 0; bone < BONES; bone++) {
        // These two squash on purpose.
        if (bone === Bone.Eyes || bone === Bone.Mouth) continue;
        const origin = at(p, bone);
        for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
          expect(gap(at(p, bone, axis[0], axis[1], axis[2]), origin)).toBeCloseTo(1, 4);
        }
      }
    }
  });

  test("limbs never come apart, whatever the pose", () => {
    for (const input of everyInput) {
      const p = pose(input, 0.5);
      for (const [upper, lower, length] of [
        [Bone.ArmR, Bone.ForearmR, UPPER_ARM], [Bone.ArmL, Bone.ForearmL, UPPER_ARM],
        [Bone.ThighR, Bone.ShinR, THIGH], [Bone.ThighL, Bone.ShinL, THIGH],
      ]) expect(gap(at(p, upper, 0, -length, 0), at(p, lower))).toBeLessThan(1e-4);
      expect(gap(at(p, Bone.ShinR, 0, -SHIN, 0), at(p, Bone.FootR))).toBeLessThan(1e-4);
    }
  });

  test("standing still, both soles are on the ground", () => {
    const p = pose({});
    for (const foot of [Bone.FootR, Bone.FootL]) expect(at(p, foot, 0, -ANKLE, 0)[1]).toBeCloseTo(0, 2);
  });

  test("at any point in a run, one foot is down and neither goes through the floor", () => {
    for (let stride = 0; stride < Math.PI * 2; stride += 0.2) {
      const p = pose({ speed: 7, stride });
      // Heel or toe, whichever is lower.
      const heights = [Bone.FootR, Bone.FootL].flatMap((foot) => [at(p, foot, 0, -ANKLE, -0.06)[1], at(p, foot, 0, -ANKLE, 0.18)[1]]);
      expect(Math.min(...heights)).toBeGreaterThan(-0.06);
      expect(Math.min(...heights)).toBeLessThan(0.1);
    }
  });

  test("a planted foot moves back exactly as fast as the body moves forward", () => {
    const speed = 5;
    const cycle = strideLength(speed);
    const footAt = (metres: number) => at(pose({ speed, stride: (metres / cycle) * Math.PI * 2 }), Bone.FootR)[2];
    // Early in the cycle the right foot is flat on the ground.
    const moved = footAt(cycle * 0.08) - footAt(cycle * 0.28);
    expect(moved).toBeCloseTo(cycle * 0.2, 1);
  });

  test("both hands reach every gun, looking up, level and down", () => {
    for (let weapon = 0; weapon < 6; weapon++) {
      for (const pitch of [-0.9, 0, 0.9]) {
        const p = pose({ weapon, pitch });
        const grip = at(p, Bone.Gun);
        expect(gap(at(p, Bone.ForearmR, 0, -FOREARM, 0), grip)).toBeLessThan(0.04);
        const left = at(p, Bone.ForearmL, 0, -FOREARM, 0);
        expect(gap(left, grip)).toBeLessThan(0.5);
      }
    }
  });

  test("the gun points where the person is looking", () => {
    for (const pitch of [-1, 0, 0.7]) {
      const p = pose({ weapon: 3, pitch });
      const [, y, z] = at(p, Bone.Gun, 0, 0, 1).map((v, i) => v - at(p, Bone.Gun)[i]);
      expect(Math.atan2(y, z)).toBeCloseTo(pitch, 2);
    }
  });

  test("poses blend instead of snapping", () => {
    const out = new Float32Array(POSE_FLOATS);
    const poser = new Poser();
    const input = restingInput();
    for (let i = 0; i < 30; i++) poser.update(input, 1 / 60, out, 0);
    const before = at(out, Bone.ForearmR, 0, -FOREARM, 0);
    poser.update({ ...input, action: "wave", actionTime: 0.5 }, 1 / 60, out, 0);
    const after = at(out, Bone.ForearmR, 0, -FOREARM, 0);
    expect(gap(before, after)).toBeGreaterThan(0.02);
    expect(gap(before, after)).toBeLessThan(0.45);
  });

  /** How tall something on a face bone is, compared with its full size. */
  const openness = (p: Float32Array, bone: number) => gap(at(p, bone, 0, 1, 0), at(p, bone));

  test("people blink now and then, but mostly have their eyes open", () => {
    let shut = 0;
    let blinks = 0;
    let was = false;
    for (let i = 0; i < 60 * 60; i++) {
      const now = openness(pose({ time: i / 60 }, 0.01), Bone.Eyes) < 0.4;
      if (now) shut++;
      if (now && !was) blinks++;
      was = now;
    }
    expect(blinks).toBeGreaterThan(10);
    expect(blinks).toBeLessThan(40);
    expect(shut / 3600).toBeLessThan(0.05);
  });

  test("mouths move only when talking or laughing, and eyes close for a kiss", () => {
    const mouth = (input: Partial<PoseInput>) => Array.from({ length: 30 }, (_, i) => openness(pose({ ...input, time: 1 + i / 30 }), Bone.Mouth));
    expect(Math.max(...mouth({}))).toBe(0);
    const words = mouth({ talking: true });
    expect(Math.max(...words) - Math.min(...words)).toBeGreaterThan(0.5);
    expect(Math.min(...mouth({ action: "laugh", actionTime: 1 }))).toBeGreaterThan(0.3);
    expect(openness(pose({ action: "kiss", actionTime: 1.2 }), Bone.Eyes)).toBeLessThan(0.2);
  });

  test("the eyes close towards their own line, not the neck", () => {
    const open = at(pose({ time: 1 }), Bone.Eyes, 0, EYE_Y, 0.2);
    const shut = at(pose({ time: 1, action: "laugh", actionTime: 1 }), Bone.Eyes, 0, EYE_Y, 0.2);
    const head = at(pose({ time: 1, action: "laugh", actionTime: 1 }), Bone.Head, 0, EYE_Y, 0.2);
    expect(gap(shut, head)).toBeLessThan(1e-5);
    expect(open[1]).toBeGreaterThan(1);
  });

  test("sitting lowers the body, and a wave lifts the right hand overhead", () => {
    expect(at(pose({ action: "sit", actionTime: 2 }), Bone.Hips)[1]).toBeLessThan(0.5);
    const hand = at(pose({ action: "wave", actionTime: 1 }), Bone.ForearmR, 0, -FOREARM, 0);
    expect(hand[1]).toBeGreaterThan(1.4);
    expect(hand[0]).toBeLessThan(-0.2);
  });
});
