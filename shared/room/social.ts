import { addScaled, copy, distanceSq, length, normalize, projectOnPlane, scale, sub, vec3 } from "../math/vec3";
import type { NetInput } from "../net/codec";
import type { ClientMessage, ReportReason } from "../net/messages";
import { ACTION_REACH, ACTIONS, PAIR_GAP, type ActionDef, type ActionId } from "../sim/actions";
import { TICK_RATE } from "../sim/constants";
import { isExposed } from "../sim/law";
import { knock, startHop } from "../sim/movement";
import { checkChat } from "./moderation";
import type { Resident } from "./resident";
import type { PlanetRoom } from "./room";

export interface Report {
  time: number;
  planet: string;
  reason: ReportReason;
  reporter: { name: string; token: string };
  target: { name: string; token: string };
  /** What was said around the time, so a moderator can judge. */
  chat: { time: number; name: string; token: string; text: string }[];
}

interface Question {
  from: number;
  to: number;
  action: ActionId;
  expires: number;
}

const QUESTION_SECONDS = 10;
const CHAT_KEPT = 60;
const REPORTS_TO_MUTE = 3;
const REPORT_WINDOW_MS = 15 * 60_000;
const MUTE_MS = 15 * 60_000;
/** Moving ends an action, but not in the first moments, while the key that started it may still be down. */
const SETTLE_TICKS = 14;

/** Chat, actions between people, blocking and reporting. */
export class Social {
  private readonly chat: Report["chat"] = [];
  private readonly questions: Question[] = [];
  /** Who has reported each token lately. */
  private readonly reports = new Map<string, { by: string; time: number }[]>();

  constructor(private readonly room: PlanetRoom, private readonly onReport: (report: Report) => void) {}

  handle(from: Resident, message: ClientMessage): void {
    switch (message.t) {
      case "chat": return this.say(from, message.text);
      case "act": return this.act(from, message.action, message.target);
      case "reply": return this.reply(from, message.from, message.yes);
      case "hop": return this.hop(from, message.target);
      case "block": return this.block(from, message.target, message.on);
      case "report": return this.report(from, message.target, message.reason);
    }
  }

  // --- Chat ---

  private say(from: Resident, raw: string): void {
    const now = this.room.now();
    if (now < from.mutedUntil) {
      const minutes = Math.ceil((from.mutedUntil - now) / 60_000);
      from.tell({ t: "notice", text: `You can't chat for another ${minutes} min, because several people reported you.` });
      return;
    }
    const checked = checkChat(raw);
    if (!checked.ok) return;
    if (!from.repeats.allow(checked.text, now)) {
      from.tell({ t: "notice", text: "You've already said that." });
      return;
    }
    if (!from.chatLimit.allow(now)) {
      from.tell({ t: "notice", text: "You're sending messages too fast. Wait a few seconds." });
      return;
    }
    this.chat.push({ time: now, name: from.name, token: from.token, text: checked.text });
    if (this.chat.length > CHAT_KEPT) this.chat.shift();
    this.tellThoseNotBlocking(from, { t: "chat", from: from.id, text: checked.text });
  }

  private tellThoseNotBlocking(from: Resident, message: Parameters<Resident["tell"]>[0]): void {
    for (const r of this.room.residents.values()) if (!r.blocked.has(from.token)) r.tell(message);
  }

  private apart(a: Resident, b: Resident): boolean {
    return a.blocked.has(b.token) || b.blocked.has(a.token);
  }

  // --- Actions ---

  act(from: Resident, id: ActionId, targetId?: number): void {
    const { room } = this;
    const action = ACTIONS[id];
    if (!action || from.dead || from.body.hopDuration > 0 || !from.actLimit.allow(room.now())) return;
    if (!action.pair) {
      if (!from.body.grounded) return;
      this.begin(from, action, null);
      room.broadcast({ t: "acted", from: from.id, to: null, action: id });
      return;
    }

    const target = targetId === undefined ? undefined : room.residents.get(targetId);
    if (!target || target === from || target.dead || this.apart(from, target)) return;
    if (distanceSq(from.body.position, target.body.position) > ACTION_REACH * ACTION_REACH) {
      from.tell({ t: "notice", text: `Get closer to ${target.name} first.` });
      return;
    }
    if (action.asks) {
      this.dropQuestions((q) => q.from === from.id && q.to === target.id);
      this.questions.push({ from: from.id, to: target.id, action: id, expires: room.tick + QUESTION_SECONDS * TICK_RATE });
      target.tell({ t: "ask", from: from.id, action: id });
      from.tell({ t: "notice", text: `Asked ${target.name}.` });
      if (target.brain) this.reply(target, from.id, true);
      return;
    }
    if (from.slapLimit.allow(room.now())) this.slap(from, target);
  }

  private reply(target: Resident, fromId: number, yes: boolean): void {
    const { room } = this;
    const question = this.questions.find((q) => q.from === fromId && q.to === target.id);
    if (!question) return;
    this.dropQuestions((q) => q === question);
    const from = room.residents.get(fromId);
    const action = ACTIONS[question.action];
    if (!from || !action) return;
    if (!yes) {
      from.tell({ t: "notice", text: `${target.name} said no thanks.` });
      return;
    }
    if (from.dead || target.dead || from.body.hopDuration > 0 || target.body.hopDuration > 0) return;
    if (distanceSq(from.body.position, target.body.position) > (ACTION_REACH * 2) ** 2) {
      from.tell({ t: "notice", text: `${target.name} said yes, but you're too far apart.` });
      return;
    }
    this.bringTogether(from, target, PAIR_GAP[action.id] ?? 1);
    this.begin(from, action, target);
    this.begin(target, action, from);
    room.broadcast({ t: "acted", from: from.id, to: target.id, action: action.id });
  }

  private slap(from: Resident, target: Resident): void {
    const { room } = this;
    const away = normalize(vec3(), projectOnPlane(vec3(), sub(vec3(), target.body.position, from.body.position), target.up));
    this.begin(from, ACTIONS.slap!, null);
    from.facing = { ...away };
    this.stopAction(target);
    target.action = { id: "slapped", since: room.tick, until: room.tick + TICK_RATE, partner: null };
    target.facing = scale(vec3(), away, -1);
    knock(target.body, addScaled(scale(vec3(), away, 3.2), scale(vec3(), away, 3.2), target.up, 2.4));
    room.broadcast({ t: "acted", from: from.id, to: target.id, action: "slap" });
  }

  /** Stands two people face to face, meeting halfway. */
  private bringTogether(a: Resident, b: Resident, gap: number): void {
    const { room } = this;
    const middle = normalize(vec3(), addScaled(vec3(), a.up, b.up, 1));
    const toB = projectOnPlane(vec3(), sub(vec3(), b.body.position, a.body.position), middle);
    if (length(toB) < 0.01) copy(toB, a.body.forward);
    normalize(toB, toB);
    const half = gap / 2 / room.world.env.radius;
    // Stand on whatever the lower of the two is on, so nobody ends up in the air.
    for (const [r, side] of [[a, -1], [b, 1]] as const) {
      const forward = scale(vec3(), toB, -side);
      const height = length(r.body.position);
      room.standAt(r, addScaled(vec3(), middle, toB, side * half), forward);
      const support = { radius: 0, collider: null };
      room.world.support(support, r.up, height + 0.5);
      scale(r.body.position, r.up, Math.max(support.radius, length(r.body.position)));
      r.facing = forward;
    }
  }

  private begin(r: Resident, action: ActionDef, partner: Resident | null): void {
    const { tick } = this.room;
    r.action = { id: action.id, since: tick, until: tick + action.seconds * TICK_RATE, partner: partner?.id ?? null };
    if (!partner) r.facing = null;
  }

  stopAction(r: Resident): void {
    const partner = r.action?.partner != null ? this.room.residents.get(r.action.partner) : undefined;
    r.action = null;
    r.facing = null;
    if (partner?.action?.partner === r.id) {
      partner.action = null;
      partner.facing = null;
    }
  }

  /** Walking off, jumping or shooting ends whatever you were doing. */
  interrupt(r: Resident, input: NetInput): void {
    if (!r.action || this.room.tick - r.action.since < SETTLE_TICKS) return;
    if (input.moveAmount > 0.3 || input.buttons & 5) this.stopAction(r);
  }

  step(): void {
    const { room } = this;
    for (const r of room.residents.values()) if (r.action && room.tick >= r.action.until) this.stopAction(r);
    if (room.tick % 40 === 0) this.dropQuestions((q) => room.tick >= q.expires);
  }

  private dropQuestions(match: (q: Question) => boolean): void {
    for (let i = this.questions.length - 1; i >= 0; i--) if (match(this.questions[i])) this.questions.splice(i, 1);
  }

  // --- Flying to people ---

  private hop(from: Resident, targetId: number): void {
    const { room } = this;
    const target = room.residents.get(targetId);
    if (!target || target === from || from.dead || target.dead || from.body.hopDuration > 0) return;
    if (this.apart(from, target)) return;
    if (room.spec.recipe.law === "warzone") return;
    if (isExposed(room.world, room.clock, from.up)) {
      from.tell({ t: "notice", text: "You can't fly to people from the dark. Get back to the light first." });
      return;
    }
    if (!from.hopLimit.allow(room.now())) return;
    this.stopAction(from);

    // Land just short of them, on the near side.
    const toward = projectOnPlane(vec3(), sub(vec3(), from.up, target.up), target.up);
    if (length(toward) < 1e-4) copy(toward, target.body.forward);
    normalize(toward, toward);
    startHop(from.body, addScaled(vec3(), target.up, toward, 1.7 / room.world.env.radius), room.world.env.radius);
  }

  // --- Safety ---

  private block(from: Resident, targetId: number, on: boolean): void {
    const target = this.room.residents.get(targetId);
    if (!target || target === from) return;
    if (on) {
      from.blocked.add(target.token);
      if (from.action?.partner === target.id) this.stopAction(from);
      this.dropQuestions((q) => (q.from === target.id && q.to === from.id) || (q.from === from.id && q.to === target.id));
    } else {
      from.blocked.delete(target.token);
    }
  }

  private report(from: Resident, targetId: number, reason: ReportReason): void {
    const { room } = this;
    const target = room.residents.get(targetId);
    const now = room.now();
    if (!target || target === from) return;
    if (!from.reportLimit.allow(now)) {
      from.tell({ t: "notice", text: "You've sent several reports already. We'll look at those first." });
      return;
    }
    this.onReport({
      time: now, planet: room.spec.id, reason,
      reporter: { name: from.name, token: from.token },
      target: { name: target.name, token: target.token },
      chat: this.chat.slice(-25),
    });
    this.block(from, targetId, true);
    from.tell({ t: "notice", text: `Reported. You won't see ${target.name}'s messages any more.` });

    // Several different people reporting someone quiets them until a person can look.
    const recent = (this.reports.get(target.token) ?? []).filter((r) => now - r.time < REPORT_WINDOW_MS && r.by !== from.token);
    recent.push({ by: from.token, time: now });
    this.reports.set(target.token, recent);
    if (recent.length >= REPORTS_TO_MUTE && !target.isBot) target.mutedUntil = now + MUTE_MS;
  }

  forget(r: Resident): void {
    this.stopAction(r);
    this.dropQuestions((q) => q.from === r.id || q.to === r.id);
  }
}
