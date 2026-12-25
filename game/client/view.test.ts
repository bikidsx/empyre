import { describe, expect, test } from "bun:test";
import { addScaled, cross, distance, dot, length, normalize, scale, vec3 } from "../../shared/math/vec3";
import { TOWN } from "../../shared/planet/clock";
import { offset } from "../../shared/planet/layout";
import { rayBody } from "../../shared/sim/combat";
import { testWorld } from "../../shared/sim/testing";
import { readStick } from "./controls";
import { aimFrom, aimHelp, restingPitch, travelAngle, turnTowards, View, type CameraPlacement } from "./view";

const placement = (): CameraPlacement => ({ position: vec3(), look: vec3(), up: vec3() });

describe("looking around", () => {
  test("turning right turns right, looking up looks up", () => {
    const view = new View();
    view.moveTo(vec3(0, 60, 0));
    view.face(vec3(1, 0, 0));
    const right = view.right(vec3());
    view.turn(0.5, 0.3);
    const look = view.look(vec3());
    expect(dot(look, right)).toBeGreaterThan(0.3);
    expect(look.y).toBeCloseTo(Math.sin(0.3), 9);
    expect(length(look)).toBeCloseTo(1, 9);
  });

  test("you can't tip over backwards", () => {
    const view = new View();
    view.moveTo(vec3(0, 60, 0));
    for (let i = 0; i < 100; i++) view.turn(0, 1);
    expect(view.pitch).toBeLessThan(Math.PI / 2);
    expect(length(view.look(vec3()))).toBeCloseTo(1, 9);
  });

  test("walking straight all the way round the planet leaves you facing the same way", () => {
    const view = new View();
    const position = vec3(0, 0, 60);
    view.moveTo(position);
    view.face(vec3(1, 0, 0));
    for (let i = 0; i < 3770; i++) {
      addScaled(position, position, view.forward, 0.1);
      scale(position, normalize(position, position), 60);
      view.moveTo(position);
    }
    expect(distance(position, vec3(0, 0, 60))).toBeLessThan(0.3);
    expect(dot(view.forward, vec3(1, 0, 0))).toBeGreaterThan(0.999);
  });
});

test("the resting view is just under the horizon on every size of planet", () => {
  for (const radius of [40, 60, 100]) {
    const horizon = -Math.acos(radius / (radius + 2.4));
    expect(restingPitch(radius)).toBeGreaterThan(horizon);
    expect(restingPitch(radius)).toBeLessThan(horizon * 0.6);
  }
});

describe("the camera", () => {
  const world = testWorld({ land: "ruins" }, "warzone");
  const feetAt = (d: typeof TOWN) => scale(vec3(), d, world.terrain.radiusAt(d));

  test("sits behind you, above the ground, whichever way you look", () => {
    const view = new View();
    const feet = feetAt(offset(TOWN, 0, 30, 60));
    view.moveTo(feet);
    for (let i = 0; i < 300; i++) {
      view.turn(0.13, Math.sin(i / 7) * 0.2);
      const camera = view.place(placement(), feet, world, 0.016, false, 1);
      expect(length(camera.position)).toBeGreaterThan(world.terrain.radiusAt(camera.position) + 0.2);
      expect(distance(camera.position, feet)).toBeLessThan(6.5);
    }
  });

  test("never ends up inside a wall", () => {
    const tower = world.props.find((p) => p.kind === "tower")!;
    const d = normalize(vec3(), addScaled(vec3(), tower.position, tower.forward, 2.9));
    const feet = feetAt(d);
    const view = new View();
    view.moveTo(feet);
    view.face(tower.forward);
    const camera = view.place(placement(), feet, world, 0.016, true, 1);
    const rel = addScaled(vec3(), camera.position, tower.position, -1);
    expect(dot(rel, tower.forward)).toBeGreaterThan(2.4);
  });
});

describe("aiming", () => {
  test("the shot goes where the crosshair points, though the camera is off to one side", () => {
    const up = vec3(0, 1, 0);
    const eye = vec3(0, 61.55, 0);
    const camera = vec3(-3, 62, 0.6);
    for (const metres of [5, 12, 40]) {
      const feet = vec3(metres, 60, 1);
      const chest = vec3(metres, 61, 1);
      const look = normalize(vec3(), addScaled(vec3(), chest, camera, -1));
      const aim = aimFrom(vec3(), eye, camera, look, distance(camera, chest));
      expect(rayBody(eye, aim, feet, up, 100)).not.toBeNull();
    }
  });

  test("something right in front of the camera doesn't swing the aim", () => {
    const look = vec3(1, 0, 0);
    expect(aimFrom(vec3(), vec3(0, 0, 0), vec3(-3, 0, 0.6), look, 2)).toEqual(look);
  });

  test("the travel angle undoes itself: heading right of the aim is a quarter turn", () => {
    const up = vec3(0, 1, 0);
    const aim = vec3(1, 0, 0);
    expect(travelAngle(aim, aim, up)).toBeCloseTo(0, 9);
    expect(travelAngle(cross(vec3(), aim, up), aim, up)).toBeCloseTo(Math.PI / 2, 9);
  });

  test("turning towards something takes the short way and stops there", () => {
    const up = vec3(0, 1, 0);
    let facing = vec3(1, 0, 0);
    const goal = normalize(vec3(), vec3(-1, 0, 0.2));
    for (let i = 0; i < 40; i++) facing = turnTowards(vec3(), facing, goal, up, 0.1);
    expect(dot(facing, goal)).toBeGreaterThan(0.9999);
  });
});

describe("aim help", () => {
  const view = new View();
  view.moveTo(vec3(0, 60, 0));
  view.face(vec3(1, 0, 0));
  const camera = vec3(0, 61.6, 0);
  const at = (metres: number, off: number) => [{ chest: vec3(metres, 61.6, off) }];

  test("slows the view on a target and pulls towards them", () => {
    const help = aimHelp(view, camera, at(12, 0.5));
    expect(help.slow).toBeLessThan(1);
    // The target is on the right.
    expect(help.pullX).toBeGreaterThan(0);
  });

  test("does nothing when nobody is near the crosshair, or they're far away", () => {
    for (const targets of [[], at(12, 6), at(80, 0), at(-12, 0)]) {
      expect(aimHelp(view, camera, targets)).toEqual({ slow: 1, pullX: 0, pullY: 0 });
    }
  });

  test("is light: never faster than a slow turn", () => {
    for (let off = -2; off <= 2; off += 0.1) expect(Math.abs(aimHelp(view, camera, at(12, off)).pullX)).toBeLessThan(0.2);
  });
});

test("the thumbstick ignores a resting thumb and tops out at full push", () => {
  expect(readStick(3, 3)).toEqual({ x: 0, y: 0 });
  expect(readStick(0, 0)).toEqual({ x: 0, y: 0 });
  const full = readStick(300, 400);
  expect(Math.hypot(full.x, full.y)).toBeCloseTo(1, 9);
  expect(full.x).toBeCloseTo(0.6, 9);
});
