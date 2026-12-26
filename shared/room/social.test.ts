import { describe, expect, test } from "bun:test";
import { distance, dot, length } from "../math/vec3";
import { pitchToPhase } from "../net/codec";
import { OFFICIAL_PLANETS } from "../planet/catalog";
import { TOWN } from "../planet/clock";
import { offset } from "../planet/layout";
import { ACTION_IDS } from "../sim/actions";
import { TICK_RATE } from "../sim/constants";
import { testSpec, testWorld, timeAt } from "../sim/testing";
import { SafetyBook } from "./safety";
import type { Report } from "./social";
import { opposite, TestRoom } from "./testing";

const haven = testSpec({}, "haven");

function pair(metres = 2) {
  const reports: Report[] = [];
  const t = new TestRoom(haven, { onReport: (report) => reports.push(report) });
  const ada = t.land("Ada");
  const bo = t.land("Bo");
  const spot = offset(TOWN, 0, 30, 60);
  t.put(ada.r, spot);
  t.put(bo.r, offset(spot, metres, 0, 60));
  return { t, ada, bo, reports };
}

describe("chat", () => {
  test("reaches everyone, including the person who wrote it", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "chat", text: "hello there" });
    expect(bo.link.last("chat")).toEqual({ t: "chat", from: ada.r.id, text: "hello there" });
    expect(ada.link.last("chat")).toBeDefined();
  });

  test("is cleaned before anyone sees it", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "chat", text: "visit www.evil.example" });
    expect(bo.link.last("chat")?.text).toBe("visit [link removed]");
  });

  test("flooding stops after five quick messages, and the sender is told why", () => {
    const { t, ada, bo } = pair();
    for (let i = 0; i < 20; i++) t.say(ada.link, { t: "chat", text: `message ${"abcdefghijklmnopqrst"[i]}` });
    expect(bo.link.all("chat")).toHaveLength(5);
    expect(ada.link.last("notice")?.text).toContain("too fast");
    t.run(9 * TICK_RATE);
    t.say(ada.link, { t: "chat", text: "calmer now" });
    expect(bo.link.all("chat")).toHaveLength(6);
  });
});

describe("actions", () => {
  test("a wave is seen by all and ends by itself", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "wave" });
    expect(bo.link.last("acted")).toEqual({ t: "acted", from: ada.r.id, to: null, action: "wave" });
    t.run(4);
    expect(bo.link.snapshots.at(-1)!.players[0].action).toBe(ACTION_IDS.indexOf("wave"));
    t.run(3 * TICK_RATE);
    expect(ada.r.action).toBeNull();
  });

  test("dancing lasts until you walk off", () => {
    const { t, ada } = pair();
    t.say(ada.link, { t: "act", action: "dance" });
    t.run(20 * TICK_RATE);
    expect(ada.r.action?.id).toBe("dance");
    t.run(3, () => t.input(ada.link, { moveAmount: 1 }));
    expect(ada.r.action).toBeNull();
  });

  test("a hug happens only after the other person says yes", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    expect(bo.link.last("ask")).toEqual({ t: "ask", from: ada.r.id, action: "hug" });
    t.run(10);
    expect(bo.r.action).toBeNull();
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "hug", yes: true });
    expect(ada.r.action?.id).toBe("hug");
    expect(bo.r.action?.id).toBe("hug");
    // They end up face to face, close together, on the ground.
    expect(distance(ada.r.body.position, bo.r.body.position)).toBeLessThan(0.9);
    expect(dot(ada.r.facing!, bo.r.facing!)).toBeLessThan(-0.99);
    expect(length(ada.r.body.position)).toBeCloseTo(t.room.world.terrain.radiusAt(ada.r.body.position), 3);
  });

  test("no means no, and saying yes without being asked does nothing", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "kiss", target: bo.r.id });
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "kiss", yes: false });
    expect(ada.link.last("notice")?.text).toBe("Bo said no thanks.");
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "kiss", yes: true });
    expect(ada.r.action).toBeNull();
    expect(bo.r.action).toBeNull();
  });

  test("a yes only counts for the question that was on screen", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "high-five", target: bo.r.id });
    // Bo is tapping yes to the high five as a second question arrives.
    t.say(ada.link, { t: "act", action: "kiss", target: bo.r.id });
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "high-five", yes: true });
    expect(ada.r.action).toBeNull();
    expect(bo.r.action).toBeNull();
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "kiss", yes: true });
    expect(bo.r.action?.id).toBe("kiss");
  });

  test("an unanswered question expires", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    t.run(12 * TICK_RATE);
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "hug", yes: true });
    expect(bo.r.action).toBeNull();
  });

  test("either person can walk away from a hug", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "hug", yes: true });
    t.run(20);
    t.run(2, () => t.input(bo.link, { moveAmount: 1 }));
    expect(bo.r.action).toBeNull();
    expect(ada.r.action).toBeNull();
  });

  test("you have to be close", () => {
    const { t, ada, bo } = pair(12);
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    expect(bo.link.last("ask")).toBeUndefined();
    expect(ada.link.last("notice")?.text).toContain("closer");
  });

  test("a slap sends them stumbling, but can't be spammed", () => {
    const { t, ada, bo } = pair(1.2);
    const from = { ...bo.r.body.position };
    t.say(ada.link, { t: "act", action: "slap", target: bo.r.id });
    t.run(20);
    expect(distance(from, bo.r.body.position)).toBeGreaterThan(0.6);
    for (let i = 0; i < 5; i++) {
      t.put(bo.r, offset(ada.r.up, 1, 0, 60));
      t.say(ada.link, { t: "act", action: "slap", target: bo.r.id });
    }
    expect(bo.link.all("acted").filter((m) => m.action === "slap").length).toBeLessThanOrEqual(2);
  });

  test("bots are happy to be hugged", () => {
    const t = new TestRoom(haven, { crowd: 2 });
    const ada = t.land("Ada");
    const bot = [...t.room.residents.values()].find((r) => r.isBot)!;
    t.put(ada.r, offset(TOWN, 0, 30, 60));
    t.put(bot, offset(ada.r.up, 1.5, 0, 60));
    t.say(ada.link, { t: "act", action: "hug", target: bot.id });
    expect(ada.r.action?.id).toBe("hug");
  });
});

describe("teleporting to someone", () => {
  test("lands you next to them", () => {
    const { t, ada, bo } = pair();
    t.put(bo.r, opposite(TOWN));
    t.say(ada.link, { t: "hop", target: bo.r.id });
    t.run(5 * TICK_RATE);
    const gap = distance(ada.r.body.position, bo.r.body.position);
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(3);
  });

  test("you can ask for a hug the moment you arrive, but not on the way", () => {
    const { t, ada, bo } = pair();
    t.put(bo.r, offset(ada.r.up, 20, 0, 60));
    t.say(ada.link, { t: "hop", target: bo.r.id });
    t.run(TICK_RATE / 4);
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    expect(bo.link.last("ask")).toBeUndefined();
    // Ada's browser is a few steps ahead, so she sees herself arrive before the server does.
    while (ada.r.body.hopDuration - ada.r.body.hopTime > 0.1) t.run(1);
    expect(ada.r.body.hopDuration).toBeGreaterThan(0);
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    expect(bo.link.last("ask")).toEqual({ t: "ask", from: ada.r.id, action: "hug" });
    t.say(bo.link, { t: "reply", from: ada.r.id, action: "hug", yes: true });
    t.run(20);
    expect(ada.r.action?.id).toBe("hug");
    expect(distance(ada.r.body.position, bo.r.body.position)).toBeLessThan(0.9);
  });

  test("everyone nearby sees them come apart, and then come together", () => {
    const { t, ada, bo } = pair();
    t.put(bo.r, offset(ada.r.up, 9, 0, 60));
    const cy = t.land("Cy");
    t.put(cy.r, offset(ada.r.up, 4, 4, 60));
    t.say(ada.link, { t: "hop", target: bo.r.id });
    const seen: number[] = [];
    t.run(3 * TICK_RATE, () => {
      const view = cy.link.snapshots.at(-1)?.players.find((p) => p.id === ada.r.id);
      if (view && view.action === ACTION_IDS.indexOf("teleport")) seen.push(pitchToPhase(view.pitch));
    });
    expect(Math.min(...seen)).toBeLessThan(0.25);
    expect(Math.max(...seen)).toBeGreaterThan(0.75);
    expect(seen.some((phase) => Math.abs(phase - 0.5) < 0.02)).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect(cy.link.snapshots.at(-1)!.players.find((p) => p.id === ada.r.id)!.action).toBe(0);
  });

  test("isn't possible in a Warzone, or out of the dark on a Wild planet", () => {
    const war = new TestRoom(OFFICIAL_PLANETS[2]);
    const [a, b] = [war.land("Ada"), war.land("Bo")];
    war.say(a.link, { t: "hop", target: b.r.id });
    expect(a.r.body.hopDuration).toBe(0);

    const spec = testSpec({}, "wild");
    const night = new TestRoom(spec, { startTime: timeAt(testWorld({}, "wild"), 0, 3) });
    const [c, d] = [night.land("Cy"), night.land("Di")];
    night.put(c.r, offset(TOWN, 25, 0, 60));
    night.say(c.link, { t: "hop", target: d.r.id });
    expect(c.r.body.hopDuration).toBe(0);
    expect(c.link.last("notice")?.text).toContain("light");
  });
});

describe("staying safe", () => {
  test("blocking hides their chat and stops them reaching you", () => {
    const { t, ada, bo } = pair();
    t.say(bo.link, { t: "block", target: ada.r.id, on: true });
    t.say(ada.link, { t: "chat", text: "hey" });
    t.say(ada.link, { t: "act", action: "hug", target: bo.r.id });
    t.say(ada.link, { t: "act", action: "slap", target: bo.r.id });
    t.say(ada.link, { t: "hop", target: bo.r.id });
    expect(bo.link.last("chat")).toBeUndefined();
    expect(bo.link.last("ask")).toBeUndefined();
    expect(bo.link.last("acted")).toBeUndefined();
    expect(ada.r.body.hopDuration).toBe(0);
    t.say(bo.link, { t: "block", target: ada.r.id, on: false });
    t.say(ada.link, { t: "chat", text: "sorry" });
    expect(bo.link.last("chat")?.text).toBe("sorry");
  });

  test("a block still holds after the person leaves and comes back", () => {
    const { t, ada, bo } = pair();
    t.say(bo.link, { t: "block", target: ada.r.id, on: true });
    t.room.drop(ada.link);
    t.run(14 * TICK_RATE);
    const back = t.join("Ada");
    t.say(back, { t: "chat", text: "me again" });
    expect(bo.link.last("chat")).toBeUndefined();
  });

  test("a report carries what was said, and blocks them for you", () => {
    const { t, ada, bo, reports } = pair();
    t.say(ada.link, { t: "chat", text: "something nasty" });
    t.say(bo.link, { t: "report", target: ada.r.id, reason: "harassment" });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: "harassment", target: { name: "Ada" }, reporter: { name: "Bo" } });
    expect(reports[0].chat.at(-1)).toMatchObject({ name: "Ada", text: "something nasty" });
    t.say(ada.link, { t: "chat", text: "more of the same" });
    expect(bo.link.all("chat")).toHaveLength(1);
  });

  test("blocks last when the person who made them leaves and returns, and their list says so", () => {
    const { t, ada, bo } = pair();
    t.say(bo.link, { t: "block", target: ada.r.id, on: true });
    expect(bo.link.last("blocked")).toEqual({ t: "blocked", ids: [ada.r.id] });
    t.room.drop(bo.link);
    t.run(14 * TICK_RATE);
    const back = t.land("Bo");
    expect(back.link.last("blocked")).toEqual({ t: "blocked", ids: [ada.r.id] });
    t.say(ada.link, { t: "chat", text: "hey again" });
    expect(back.link.last("chat")).toBeUndefined();
    t.say(back.link, { t: "block", target: ada.r.id, on: false });
    expect(back.link.last("blocked")).toEqual({ t: "blocked", ids: [] });
  });

  test("blocks follow you to other planets on the same server", () => {
    const safety = new SafetyBook();
    const [here, there] = [new TestRoom(haven, { safety }), new TestRoom(testSpec({}, "wild"), { safety })];
    const [ada, bo] = [here.land("Ada"), here.land("Bo")];
    here.say(bo.link, { t: "block", target: ada.r.id, on: true });
    const bo2 = there.land("Bo");
    const ada2 = there.land("Ada");
    expect(bo2.link.last("blocked")).toEqual({ t: "blocked", ids: [ada2.r.id] });
    there.say(ada2.link, { t: "chat", text: "found you" });
    expect(bo2.link.last("chat")).toBeUndefined();
  });

  test("someone you blocked can't reach you with gestures either", () => {
    const { t, ada, bo } = pair();
    const cy = t.land("Cy");
    t.say(bo.link, { t: "block", target: ada.r.id, on: true });
    t.say(ada.link, { t: "act", action: "laugh", target: undefined });
    expect(cy.link.last("acted")).toBeDefined();
    expect(bo.link.last("acted")).toBeUndefined();
  });

  test("saying something vile and leaving doesn't get you out of a report", () => {
    const { t, ada, bo, reports } = pair();
    const { id } = ada.r;
    t.say(ada.link, { t: "chat", text: "something nasty" });
    t.room.drop(ada.link);
    t.run(14 * TICK_RATE);
    expect(t.room.residents.has(id)).toBe(false);
    t.say(bo.link, { t: "report", target: id, reason: "hate" });
    expect(reports[0]).toMatchObject({ target: { name: "Ada" } });
    const back = t.join("Ada");
    t.say(back, { t: "chat", text: "me again" });
    expect(bo.link.all("chat")).toHaveLength(1);
  });

  test("a number that now belongs to someone new never points at the old person", () => {
    const { t, ada, bo, reports } = pair();
    const { id } = ada.r;
    t.room.remove(ada.r);
    // Ids go round after 250.
    let cy = t.land("Cy");
    while (cy.r.id !== id) {
      t.room.remove(cy.r);
      cy = t.land("Cy");
    }
    t.say(bo.link, { t: "report", target: id, reason: "hate" });
    expect(reports[0].target.name).toBe("Cy");
  });

  test("being muted lasts through leaving and coming back", () => {
    const { t, ada, bo } = pair();
    const reporters = [bo, t.land("Cy"), t.land("Di")];
    t.time += 3 * 60_000;
    for (const { link } of reporters) t.say(link, { t: "report", target: ada.r.id, reason: "hate" });
    t.room.remove(ada.r);
    const back = t.join("Ada");
    const ed = t.land("Ed");
    t.say(back, { t: "chat", text: "hello?" });
    expect(ed.link.last("chat")).toBeUndefined();
    t.time += 16 * 60_000;
    t.say(back, { t: "chat", text: "sorry about that" });
    expect(ed.link.last("chat")?.text).toBe("sorry about that");
  });

  test("one person with several tabs can't mute anyone", () => {
    const { t, ada } = pair();
    const tabs = ["Cy", "Di", "Ed", "Flo"].map((name) => t.land(name));
    for (const { link } of tabs) link.source = "203.0.113.7";
    t.time += 3 * 60_000;
    for (const { link } of tabs) t.say(link, { t: "report", target: ada.r.id, reason: "hate" });
    t.say(ada.link, { t: "chat", text: "still here" });
    expect(ada.link.last("chat")?.text).toBe("still here");
  });

  test("dropping in just to report someone is noted, but doesn't mute them", () => {
    const { t, ada, reports } = pair();
    for (const name of ["Cy", "Di", "Ed"]) t.say(t.land(name).link, { t: "report", target: ada.r.id, reason: "hate" });
    expect(reports).toHaveLength(3);
    t.say(ada.link, { t: "chat", text: "still here" });
    expect(ada.link.last("chat")?.text).toBe("still here");
  });

  test("leaving and returning doesn't refill your reports", () => {
    const { t, ada, reports } = pair();
    for (let i = 0; i < 12; i++) {
      const cy = t.land("Cy");
      t.say(cy.link, { t: "report", target: ada.r.id, reason: "scam" });
      t.room.remove(cy.r);
    }
    expect(reports).toHaveLength(5);
  });

  test("three different reporters mute someone, one angry person can't", () => {
    const { t, ada, bo } = pair();
    const others = ["Cy", "Di"].map((name) => t.land(name));
    t.time += 3 * 60_000;
    for (let i = 0; i < 4; i++) t.say(bo.link, { t: "report", target: ada.r.id, reason: "hate" });
    t.say(ada.link, { t: "chat", text: "still talking" });
    expect(others[0].link.last("chat")?.text).toBe("still talking");

    for (const o of others) t.say(o.link, { t: "report", target: ada.r.id, reason: "hate" });
    const newcomer = t.land("Ed");
    t.say(ada.link, { t: "chat", text: "anyone there" });
    expect(newcomer.link.last("chat")).toBeUndefined();
    expect(ada.link.last("notice")?.text).toContain("can’t chat");
  });

  test("nobody's private token is ever sent to anyone", () => {
    const { t, ada, bo } = pair();
    t.say(ada.link, { t: "chat", text: "hi" });
    t.say(bo.link, { t: "report", target: ada.r.id, reason: "scam" });
    t.run(50);
    expect(JSON.stringify([ada.link.messages, bo.link.messages])).not.toContain("test-token");
  });
});
