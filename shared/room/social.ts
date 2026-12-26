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
import type { SafetyBook } from "./safety";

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
/** How long you can still report someone after they've gone. */
const GONE_KEPT_MS = 5 * 60_000;
/** A report counts towards a mute once the reporter has been around this long, so nobody can drop in just to silence someone. */
const REGULAR_AFTER_MS = 2 * 60_000;
/** Moving ends an action, but not in the first moments, while the key that started it may still be down. */
const SETTLE_TICKS = 14;

/**
 * In the middle of teleporting. Browsers run a moment ahead of the server, so
 * someone who looks whole on their own screen may still have a few steps to go.
 */
const isAway = ({ body }: Resident): boolean => body.hopDuration - body.hopTime > 0.3;

/** Chat, actions between people, blocking and reporting. */
export class Social {
  private readonly chat: Report["chat"] = [];
  private readonly questions: Question[] = [];
  /** People who left a moment ago, by the id they had. */
  private readonly gone = new Map<number, { name: string; token: string; at: number }>();

  constructor(
    private readonly room: PlanetRoom,
    private readonly safety: SafetyBook,
    private readonly onReport: (report: Report) => void,
  ) {}

  handle(from: Resident, message: ClientMessage): void {
    switch (message.t) {
      case "chat": return this.say(from, message.text);
      case "act": return this.act(from, message.action, message.target);
      case "reply": return this.reply(from, message.from, message.action, message.yes);
      case "hop": return this.hop(from, message.target);
      case "block": return this.block(from, message.target, message.on);
      case "report": return this.report(from, message.target, message.reason);
    }
  }

  // --- Chat ---

  private say(from: Resident, raw: string): void {
    const now = this.room.now();
    const mutedUntil = this.safety.mutedUntil(from.token);
    if (now < mutedUntil) {
      const minutes = Math.ceil((mutedUntil - now) / 60_000);
      from.tell({ t: "notice", text: `You can’t chat for another ${minutes} min, because several people reported you.` });
      return;
    }
    const checked = checkChat(raw);
    if (!checked.ok) return;
    if (!from.repeats.allow(checked.text, now)) {
      from.tell({ t: "notice", text: "You’ve already said that." });
      return;
    }
    if (!from.chatLimit.allow(now)) {
      from.tell({ t: "notice", text: "You’re sending messages too fast. Wait a few seconds." });
      return;
    }
    this.chat.push({ time: now, name: from.name, token: from.token, text: checked.text });
    if (this.chat.length > CHAT_KEPT) this.chat.shift();
    this.tellThoseNotBlocking([from], { t: "chat", from: from.id, text: checked.text });
  }

  /** Everyone except people who have blocked any of those involved. */
  private tellThoseNotBlocking(involved: Resident[], message: Parameters<Resident["tell"]>[0]): void {
    for (const r of this.room.residents.values()) {
      if (!involved.some((other) => this.safety.hasBlocked(r.token, other.token))) r.tell(message);
    }
  }

  private apart(a: Resident, b: Resident): boolean {
    return this.safety.apart(a.token, b.token);
  }

  // --- Actions ---

  act(from: Resident, id: ActionId, targetId?: number): void {
    const { room } = this;
    const action = ACTIONS[id];
    if (!action || from.dead || isAway(from) || !from.actLimit.allow(room.now())) return;
    if (!action.pair) {
      if (!from.body.grounded) return;
      this.begin(from, action, null);
      this.tellThoseNotBlocking([from], { t: "acted", from: from.id, to: null, action: id });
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
      if (target.isBot) this.reply(target, from.id, id, true);
      return;
    }
    if (from.slapLimit.allow(room.now())) this.slap(from, target);
  }

  private reply(target: Resident, fromId: number, asked: ActionId, yes: boolean): void {
    const { room } = this;
    const question = this.questions.find((q) => q.from === fromId && q.to === target.id && q.action === asked);
    if (!question) return;
    this.dropQuestions((q) => q === question);
    const from = room.residents.get(fromId);
    const action = ACTIONS[question.action];
    if (!from || !action) return;
    if (!yes) {
      from.tell({ t: "notice", text: `${target.name} said no thanks.` });
      return;
    }
    if (from.dead || target.dead || isAway(from) || isAway(target)) return;
    if (distanceSq(from.body.position, target.body.position) > (ACTION_REACH * 2) ** 2) {
      from.tell({ t: "notice", text: `${target.name} said yes, but you’re too far apart.` });
      return;
    }
    this.bringTogether(from, target, PAIR_GAP[action.id] ?? 1);
    this.begin(from, action, target);
    this.begin(target, action, from);
    this.tellThoseNotBlocking([from, target], { t: "acted", from: from.id, to: target.id, action: action.id });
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
    this.tellThoseNotBlocking([from, target], { t: "acted", from: from.id, to: target.id, action: "slap" });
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
    if (room.tick % 40 !== 0) return;
    this.dropQuestions((q) => room.tick >= q.expires);
    for (const [id, { at }] of this.gone) if (room.now() - at > GONE_KEPT_MS) this.gone.delete(id);
  }

  private dropQuestions(match: (q: Question) => boolean): void {
    for (let i = this.questions.length - 1; i >= 0; i--) if (match(this.questions[i])) this.questions.splice(i, 1);
  }

  // --- Teleporting to people ---

  private hop(from: Resident, targetId: number): void {
    const { room } = this;
    const target = room.residents.get(targetId);
    if (!target || target === from || from.dead || target.dead || from.body.hopDuration > 0) return;
    if (this.apart(from, target)) return;
    if (room.spec.recipe.law === "warzone") return;
    if (isExposed(room.world, room.clock, from.up)) {
      from.tell({ t: "notice", text: "You can’t teleport out of the dark. Get back to the light first." });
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

  /** Someone here, or who left in the last few minutes. */
  private find(id: number): { name: string; token: string } | undefined {
    const here = this.room.residents.get(id);
    return here ? (here.isBot ? undefined : here) : this.gone.get(id);
  }

  private block(from: Resident, targetId: number, on: boolean): void {
    const target = this.find(targetId);
    if (!target || target.token === from.token) return;
    this.safety.block(from.token, target.token, on);
    if (on) {
      if (from.action?.partner === targetId) this.stopAction(from);
      this.dropQuestions((q) => (q.from === targetId && q.to === from.id) || (q.from === from.id && q.to === targetId));
    }
    this.listBlocked(from);
  }

  private listBlocked(r: Resident): void {
    const ids = [...this.room.residents.values()].filter((other) => this.safety.hasBlocked(r.token, other.token)).map((other) => other.id);
    for (const [id, { token }] of this.gone) if (this.safety.hasBlocked(r.token, token)) ids.push(id);
    r.tell({ t: "blocked", ids });
  }

  private report(from: Resident, targetId: number, reason: ReportReason): void {
    const { room, safety } = this;
    const target = this.find(targetId);
    const now = room.now();
    if (!target || target.token === from.token) return;
    const source = from.link?.source ?? from.token;
    if (!safety.mayReport(source, now)) {
      this.block(from, targetId, true);
      from.tell({ t: "notice", text: `You’ve sent several reports already. We’ll look at those first. You won’t see ${target.name}’s messages any more.` });
      return;
    }
    this.onReport({
      time: now, planet: room.spec.id, reason,
      reporter: { name: from.name, token: from.token },
      target: { name: target.name, token: target.token },
      chat: this.chat.slice(-25),
    });
    this.block(from, targetId, true);
    from.tell({ t: "notice", text: `Reported. You won’t see ${target.name}’s messages any more.` });
    if (now - from.landedAt >= REGULAR_AFTER_MS) safety.reported(target.token, from.token, source, now);
  }

  // --- Coming and going ---

  /** Tells people who blocked this person before that it's them again. */
  arrived(r: Resident): void {
    this.gone.delete(r.id);
    if (r.isBot) return;
    for (const other of this.room.residents.values()) if (this.safety.hasBlocked(other.token, r.token)) this.listBlocked(other);
  }

  /** Tells someone who just landed which people here they've blocked before. */
  greet(r: Resident): void {
    this.listBlocked(r);
  }

  forget(r: Resident): void {
    this.stopAction(r);
    this.dropQuestions((q) => q.from === r.id || q.to === r.id);
    if (!r.isBot) this.gone.set(r.id, { name: r.name, token: r.token, at: this.room.now() });
  }
}
