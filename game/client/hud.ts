import type { Hazard, RoundState, Score } from "../../shared/net/messages";
import type { Law } from "../../shared/planet/dials";
import type { ActionId } from "../../shared/sim/actions";
import type { WeaponId } from "../../shared/sim/weapons";
import type { Status } from "./session";
import { createStore, type Store } from "./store";

/** The part of your character being changed. */
export type Dressing = "head" | "face" | "top" | "bottom";

export type Screen = "title" | "look" | "galaxy" | "mixer" | "play";

export interface ChatLine {
  key: number;
  kind: "say" | "act" | "news" | "notice";
  /** Who said it, when it was a person. */
  from: number | null;
  name: string;
  /** CSS colour of their suit. */
  color: string;
  text: string;
  mine: boolean;
}

export interface FeedLine {
  key: number;
  killer: string | null;
  victim: string;
  how: WeaponId | Hazard;
  head: boolean;
  mine: boolean;
}

export interface ScoreRow extends Score {
  name: string;
  bot: boolean;
  me: boolean;
}

export interface PersonCard {
  id: number;
  name: string;
  bot: boolean;
  blocked: boolean;
  /** Close enough for a hug. */
  close: boolean;
  canFly: boolean;
  /** They've left. You can still block or report them. */
  gone: boolean;
}

export type Safety =
  /** No weapons on this planet. */
  | "haven"
  /** Protected by daylight. */
  | "light"
  /** Protected by the town's lamps. */
  | "town"
  /** Anyone can hurt you. */
  | "exposed";

/** Everything the interface shows. The game writes it and React draws it. */
export interface Hud {
  screen: Screen;
  dressing: Dressing;
  status: Status | null;
  practice: boolean;
  planet: { id: string; name: string; law: Law };
  myId: number;
  health: number;
  shield: number;
  dead: boolean;
  /** Whole seconds until you're back. */
  respawnIn: number;
  killedBy: string | null;
  gun: { id: WeaponId; name: string; rounds: number; spare: number; reloading: boolean; second: string | null } | null;
  fuel: number;
  safety: Safety;
  /** Seconds until the light changes here, or null if it never does. */
  lightIn: number | null;
  lightTo: "light" | "dark";
  /** 0 to 24 where you're standing. */
  hour: number;
  bloodMoon: boolean;
  people: number;
  bots: number;
  round: RoundState;
  roundLeft: number;
  scores: ScoreRow[];
  showScores: boolean;
  chat: ChatLine[];
  feed: FeedLine[];
  ask: { from: number; name: string; action: ActionId; question: string } | null;
  person: PersonCard | null;
  typing: boolean;
  actionsOpen: boolean;
  menuOpen: boolean;
  touch: boolean;
  /** Whether moving the mouse turns the view. Some embedded pages never allow it. */
  mouse: "captured" | "free" | "refused";
  stick: { x: number; y: number; dx: number; dy: number } | null;
  /** Goes up by one for each hit, so the marker replays. */
  hits: number;
  lastHit: "body" | "head" | "kill";
  hurts: number;
  /** Which way the damage came from: 0 ahead, positive clockwise, in radians. Null if unknown. */
  hurtAngle: number | null;
  /** 0 to 1. Opens up with spread. */
  spread: number;
  zoomed: boolean;
  /** The crosshair is on someone you can hurt. */
  onTarget: boolean;
  ping: number;
  fps: number;
}

export const createHud = (): Store<Hud> => createStore<Hud>({
  screen: "title", dressing: "head", status: null, practice: false, planet: { id: "first-light", name: "First Light", law: "haven" }, myId: 0,
  health: 100, shield: 50, dead: false, respawnIn: 0, killedBy: null, gun: null, fuel: 1,
  safety: "haven", lightIn: null, lightTo: "dark", hour: 12, bloodMoon: false,
  people: 0, bots: 0, round: { phase: "open" }, roundLeft: 0, scores: [], showScores: false,
  chat: [], feed: [], ask: null, person: null, typing: false, actionsOpen: false, menuOpen: false, touch: false, mouse: "free", stick: null,
  hits: 0, lastHit: "body", hurts: 0, hurtAngle: null, spread: 0, zoomed: false, onTarget: false, ping: 0, fps: 60,
});
