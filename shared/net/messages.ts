import type { Vec3 } from "../math/vec3";
import { ACTIONS, type ActionId } from "../sim/actions";
import { LOOK_LIMIT } from "../sim/look";
import type { WeaponId } from "../sim/weapons";

/** Messages that happen now and then, sent as JSON. Constant traffic is in codec.ts. */

/** Raised whenever browser and server must update together. */
export const PROTOCOL_VERSION = 3;
export const MAX_CHAT_LENGTH = 160;
export const MAX_NAME_LENGTH = 16;
export const MAX_MESSAGE_LENGTH = 1000;

export const REPORT_REASONS = ["harassment", "sexual", "minor", "hate", "scam", "cheating"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type ClientMessage =
  | { t: "join"; version: number; planet: string; name: string; look: number; token: string; adult: boolean }
  | { t: "chat"; text: string }
  | { t: "act"; action: ActionId; target?: number }
  /** Names the action, so a yes can't be used for a question that arrived a moment later. */
  | { t: "reply"; from: number; action: ActionId; yes: boolean }
  | { t: "hop"; target: number }
  | { t: "block"; target: number; on: boolean }
  | { t: "report"; target: number; reason: ReportReason }
  /** Going on purpose, so nobody holds the place. */
  | { t: "leave" }
  | { t: "ping"; at: number };

export interface Person {
  id: number;
  name: string;
  look: number;
  bot: boolean;
}

export interface Score {
  id: number;
  kills: number;
  deaths: number;
}

export type RoundState =
  /** Haven and Wild planets have no rounds, but Wild still keeps score. */
  | { phase: "open" }
  | { phase: "playing"; endsAt: number; target: number }
  | { phase: "break"; endsAt: number; winner: number | null };

export type ErrorCode = "version" | "planet" | "full" | "adult" | "name" | "busy" | "idle";

export type ServerMessage =
  | {
      t: "welcome"; id: number; planet: string; tick: number; time: number;
      people: Person[]; scores: Score[]; round: RoundState; takenPickups: number[];
    }
  /** The planet is full. `place` is your position in the queue, starting at 1. */
  | { t: "orbit"; planet: string; place: number; time: number; tick: number; people: Person[] }
  | { t: "joined"; person: Person }
  /** Everyone here that you've blocked, on this visit or an earlier one. Replaces the last list. */
  | { t: "blocked"; ids: number[] }
  | { t: "left"; id: number }
  | { t: "chat"; from: number; text: string }
  | { t: "acted"; from: number; to: number | null; action: ActionId }
  | { t: "ask"; from: number; action: ActionId }
  | { t: "hurt"; amount: number; from: Vec3 | null; by: number | null }
  | { t: "hit"; target: number; amount: number; head: boolean; killed: boolean }
  | { t: "kill"; killer: number | null; victim: number; how: WeaponId | Hazard; head: boolean }
  | { t: "respawn"; at: number }
  | { t: "comet"; id: number; owner: number; position: Vec3; velocity: Vec3; age: number; orbiting: boolean; tick: number }
  | { t: "boom"; comet: number | null; at: Vec3; big: boolean }
  | { t: "pickup"; index: number; by: number | null; back: boolean }
  | { t: "hazard"; kind: "lightning" | "meteor"; at: Vec3; lands: number }
  | { t: "score"; scores: Score[] }
  | { t: "round"; round: RoundState; scores: Score[] }
  | { t: "notice"; text: string }
  | { t: "pong"; at: number; time: number }
  | { t: "error"; code: ErrorCode; text: string };

export type Hazard = "lava" | "acid" | "lightning" | "meteor" | "fall";

/** Turns text from a stranger's browser into a message we can trust the shape of, or null. */
export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_MESSAGE_LENGTH) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case "join":
      return isId(m.version) && isText(m.planet, 40) && isText(m.name, 64) && isText(m.token, 64) &&
        isWhole(m.look, LOOK_LIMIT - 1) && typeof m.adult === "boolean"
        ? { t: "join", version: m.version, planet: m.planet, name: m.name, look: m.look, token: m.token, adult: m.adult }
        : null;
    case "chat":
      return isText(m.text, MAX_CHAT_LENGTH * 4) ? { t: "chat", text: m.text } : null;
    case "act": {
      if (!isAction(m.action)) return null;
      const { action } = m;
      if (m.target === undefined) return { t: "act", action };
      return isId(m.target) ? { t: "act", action, target: m.target } : null;
    }
    case "reply":
      return isId(m.from) && isAction(m.action) && typeof m.yes === "boolean" ? { t: "reply", from: m.from, action: m.action, yes: m.yes } : null;
    case "hop":
      return isId(m.target) ? { t: "hop", target: m.target } : null;
    case "block":
      return isId(m.target) && typeof m.on === "boolean" ? { t: "block", target: m.target, on: m.on } : null;
    case "report":
      return isId(m.target) && REPORT_REASONS.includes(m.reason as ReportReason)
        ? { t: "report", target: m.target, reason: m.reason as ReportReason }
        : null;
    case "leave":
      return { t: "leave" };
    case "ping":
      return typeof m.at === "number" && Number.isFinite(m.at) ? { t: "ping", at: m.at } : null;
    default:
      return null;
  }
}

const isText = (v: unknown, longest: number): v is string => typeof v === "string" && v.length <= longest;
const isWhole = (v: unknown, most: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= most;
const isId = (v: unknown): v is number => isWhole(v, 255);
const isAction = (v: unknown): v is ActionId => typeof v === "string" && Object.hasOwn(ACTIONS, v);

export const encodeMessage = (message: ServerMessage | ClientMessage): string => JSON.stringify(message);

/** The browser trusts its own server's shapes, but still survives a broken frame. */
export function parseServerMessage(text: string): ServerMessage | null {
  try {
    const raw = JSON.parse(text) as ServerMessage;
    return raw && typeof raw === "object" && typeof raw.t === "string" ? raw : null;
  } catch {
    return null;
  }
}
