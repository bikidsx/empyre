import { describe, expect, test } from "bun:test";
import { Rng } from "../math/rng";
import { flattenForward } from "../math/sphere";
import { distance, dot, normalize, scale, vec3 } from "../math/vec3";
import { TOWN } from "../planet/clock";
import { randomDirection } from "../planet/terrain";
import { BOTTOM_NAMES, HEAD_NAMES, LOOK_LIMIT, packLook, randomLook, TOP_NAMES, unpackLook, type Look } from "../sim/look";
import { startHop, stepBody, createStepResult } from "../sim/movement";
import { clockAt, standAt, testWorld } from "../sim/testing";
import { createArms, takeGun } from "../sim/weapons";
import { TICK_DT } from "../sim/constants";
import {
  decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, Flag, PLAYER_BYTES, roundInput, type NetInput, type PlayerView, type SelfView,
} from "./codec";
import { encodeMessage, MAX_MESSAGE_LENGTH, parseClientMessage, parseServerMessage } from "./messages";

const rng = new Rng(11);

function randomInput(seq: number): NetInput {
  return {
    seq,
    aim: randomDirection(vec3(), rng),
    moveAngle: rng.range(-Math.PI, Math.PI),
    moveAmount: rng.next(),
    buttons: rng.int(0, 63),
  };
}

function randomPlayer(id: number, radius = 60): PlayerView {
  const d = randomDirection(vec3(), rng);
  return {
    id,
    position: scale(vec3(), d, radius + rng.range(-5, 45)),
    forward: flattenForward(vec3(), randomDirection(vec3(), rng), d),
    pitch: rng.range(-1.4, 1.4),
    flags: rng.int(0, 255), weapon: rng.int(0, 5), action: rng.int(0, 10), condition: rng.next(),
  };
}

describe("inputs", () => {
  test("arrive exactly as the browser predicted with them", () => {
    const inputs = Array.from({ length: 6 }, (_, i) => randomInput(100 + i));
    const frame = decodeInputs(encodeInputs(1234.5, inputs));
    expect(frame?.viewTick).toBe(1234.5);
    expect(frame?.inputs).toEqual(inputs.map(roundInput));
  });

  test("rounding twice changes nothing, so prediction can't drift", () => {
    for (let i = 0; i < 500; i++) {
      const once = roundInput(randomInput(i));
      const twice = roundInput(once);
      expect(distance(once.aim, twice.aim)).toBeLessThan(1e-9);
      expect(twice.moveAngle).toBeCloseTo(once.moveAngle, 12);
    }
  });

  test("aim is accurate to a thousandth of a degree or so", () => {
    for (let i = 0; i < 2000; i++) {
      const input = randomInput(i);
      expect(Math.acos(Math.min(1, dot(input.aim, roundInput(input).aim)))).toBeLessThan(1e-4);
    }
  });

  test("two inputs fit in 24 bytes", () => {
    expect(encodeInputs(5, [randomInput(1), randomInput(2)]).byteLength).toBe(24);
  });

  test("damaged or hostile frames are refused", () => {
    const good = new Uint8Array(encodeInputs(5, [randomInput(1)]));
    expect(decodeInputs(good.slice(0, 9))).toBeNull();
    expect(decodeInputs(good.slice(0, -1))).toBeNull();
    expect(decodeInputs(new Uint8Array(0))).toBeNull();
    const tooMany = good.slice();
    tooMany[1] = 200;
    expect(decodeInputs(tooMany)).toBeNull();
    for (let n = 0; n < 500; n++) {
      const noise = Uint8Array.from({ length: rng.int(0, 60) }, () => rng.int(0, 255));
      const frame = decodeInputs(noise);
      for (const input of frame?.inputs ?? []) expect(Number.isFinite(input.aim.x + input.moveAngle)).toBe(true);
    }
  });
});

describe("snapshots", () => {
  test("a person costs 12 bytes, as the plan says", () => {
    const size = (n: number) =>
      encodeSnapshot({ tick: 1, ack: 1, self: null, players: Array.from({ length: n }, (_, i) => randomPlayer(i)) }).byteLength;
    expect(PLAYER_BYTES).toBe(12);
    expect(size(50) - size(0)).toBe(600);
  });

  test("positions are within a centimetre and facing within a degree", () => {
    const players = Array.from({ length: 50 }, (_, i) => randomPlayer(i, i % 2 ? 60 : 100));
    const back = decodeSnapshot(encodeSnapshot({ tick: 77, ack: 5, self: null, players }))!;
    expect(back.tick).toBe(77);
    expect(back.ack).toBe(5);
    back.players.forEach((p, i) => {
      expect(distance(p.position, players[i].position)).toBeLessThan(0.01);
      expect(dot(p.forward, players[i].forward)).toBeGreaterThan(Math.cos(0.0175));
      expect(p.pitch).toBeCloseTo(players[i].pitch, 1);
      expect([p.id, p.flags, p.weapon, p.action]).toEqual([players[i].id, players[i].flags, players[i].weapon, players[i].action]);
      expect(p.condition).toBeCloseTo(players[i].condition, 2);
    });
  });

  test("someone barely alive never looks dead", () => {
    const p = { ...randomPlayer(1), condition: 0.0001, flags: Flag.Grounded };
    expect(decodeSnapshot(encodeSnapshot({ tick: 1, ack: 0, self: null, players: [p] }))!.players[0].condition).toBeGreaterThan(0);
  });

  const world = testWorld({}, "warzone");
  const selfAt = (): SelfView => {
    const arms = createArms();
    takeGun(arms, "ranger");
    arms.cooldown = 0.25;
    arms.otherCooldown = 1.5;
    return { body: standAt(world), arms, health: 73, shield: 12, dead: false, protected: true, action: 3 };
  };

  test("your own state comes back intact, endless ammunition included", () => {
    const self = selfAt();
    const back = decodeSnapshot(encodeSnapshot({ tick: 1, ack: 9, self, players: [] }))!.self!;
    expect(distance(back.body.position, self.body.position)).toBeLessThan(1e-5);
    expect(back.arms).toEqual(self.arms);
    expect(back.arms.guns[0].spare).toBe(Infinity);
    expect(back).toMatchObject({ health: 73, shield: 12, dead: false, protected: true, action: 3 });
  });

  test("a hop in progress survives the trip and finishes in the same place", () => {
    const self = selfAt();
    startHop(self.body, normalize(vec3(), vec3(1, 0.4, 0.2)), 60);
    const back = decodeSnapshot(encodeSnapshot({ tick: 1, ack: 9, self, players: [randomPlayer(4)] }))!;
    expect(back.players).toHaveLength(1);
    const input = { aim: vec3(1, 0, 0), moveAngle: 0, moveAmount: 0, buttons: 0 };
    const clock = clockAt(world, 0.5);
    const result = createStepResult();
    for (let i = 0; i < 200; i++) {
      stepBody(self.body, input, world, clock, TICK_DT, result);
      stepBody(back.self!.body, input, world, clock, TICK_DT, result);
    }
    expect(distance(back.self!.body.position, self.body.position)).toBeLessThan(0.001);
  });

  test("cut-off or random frames give null, never an exception", () => {
    const good = new Uint8Array(encodeSnapshot({ tick: 1, ack: 1, self: selfAt(), players: [randomPlayer(1), randomPlayer(2)] }));
    for (let i = 0; i < good.length; i++) expect(decodeSnapshot(good.slice(0, i))).toBeNull();
  });
});

describe("messages from strangers", () => {
  const join = { t: "join", version: 1, planet: "first-light", name: "Ada", look: 5, token: "abc", adult: true };

  test("good messages pass, and unknown extras are dropped", () => {
    expect(parseClientMessage(JSON.stringify({ ...join, admin: true }))).toEqual(join as never);
    expect(parseClientMessage('{"t":"act","action":"wave"}')).toEqual({ t: "act", action: "wave" });
    expect(parseClientMessage('{"t":"report","target":3,"reason":"scam"}')).toEqual({ t: "report", target: 3, reason: "scam" });
  });

  test("bad ones don't", () => {
    const bad = [
      "", "null", "[]", "7", "{", '{"t":"nope"}', '{"t":"chat"}', '{"t":"chat","text":5}',
      '{"t":"act","action":"__proto__"}', '{"t":"act","action":"none"}', '{"t":"act","action":"slapped"}', '{"t":"act","action":"hug","target":-1}',
      '{"t":"act","action":"hug","target":1.5}', '{"t":"report","target":1,"reason":"idk"}', '{"t":"ping","at":null}',
      '{"t":"block","target":1}', '{"t":"reply","from":1,"action":"hug","yes":"yes"}', '{"t":"reply","from":1,"yes":true}',
      JSON.stringify({ ...join, look: LOOK_LIMIT }), JSON.stringify({ ...join, name: { evil: 1 } }), JSON.stringify({ ...join, adult: "true" }),
      JSON.stringify({ t: "chat", text: "a".repeat(MAX_MESSAGE_LENGTH) }),
    ];
    for (const text of bad) expect(parseClientMessage(text)).toBeNull();
  });

  test("server messages survive the trip", () => {
    const message = { t: "chat", from: 4, text: 'He said "hi" 👋' } as const;
    expect(parseServerMessage(encodeMessage(message))).toEqual(message);
    expect(parseServerMessage("{oops")).toBeNull();
  });
});

describe("looks", () => {
  test("every choice packs into one number and back", () => {
    const rng = new Rng(4);
    for (let i = 0; i < 2000; i++) {
      const look = randomLook(() => rng.next());
      const packed = packLook(look);
      expect(packed).toBeLessThan(LOOK_LIMIT);
      expect(unpackLook(packed)).toEqual(look);
    }
  });

  test("head, top and bottom change on their own", () => {
    const start = randomLook(() => 0.4);
    const change = (part: Partial<Look>) => unpackLook(packLook({ ...start, ...part }));
    for (let head = 0; head < HEAD_NAMES.length; head++) expect(change({ head })).toEqual({ ...start, head });
    for (let top = 0; top < TOP_NAMES.length; top++) expect(change({ top })).toEqual({ ...start, top });
    for (let bottom = 0; bottom < BOTTOM_NAMES.length; bottom++) expect(change({ bottom })).toEqual({ ...start, bottom });
    for (let bottomColour = 0; bottomColour < 8; bottomColour++) expect(change({ bottomColour })).toEqual({ ...start, bottomColour });
    for (let topColour = 0; topColour < 8; topColour++) expect(change({ topColour })).toEqual({ ...start, topColour });
  });

  test("a character saved before tops and bottoms keeps its flight suit and colours", () => {
    // Skin 2, suit 4, hair 1, hair colour 1, lights 3, packed the old way.
    const old = (((2 * 8 + 4) * 8 + 1) * 8 + 1) * 8 + 3;
    expect(unpackLook(old)).toEqual({ skin: 2, topColour: 4, bottomColour: 4, head: 1, hairColour: 1, glow: 3, face: 0, top: 0, bottom: 0 });
  });

  test("any number gives someone presentable", () => {
    for (const packed of [-5, 0, 3.7, LOOK_LIMIT - 1, LOOK_LIMIT * 3 + 1]) {
      const look = unpackLook(packed);
      expect(look.head).toBeLessThan(HEAD_NAMES.length);
      for (const value of Object.values(look)) expect(Number.isInteger(value) && value >= 0).toBe(true);
    }
  });
});

test("the town direction is safe to encode", () => {
  const p = { ...randomPlayer(1), position: scale(vec3(), TOWN, 60) };
  const back = decodeSnapshot(encodeSnapshot({ tick: 1, ack: 0, self: null, players: [p] }))!;
  expect(distance(back.players[0].position, p.position)).toBeLessThan(0.01);
});
