/** Things people can do to express themselves, alone or with someone else. */

export interface ActionDef {
  id: ActionId;
  label: string;
  /** How long it lasts. Infinity until the person moves. */
  seconds: number;
  /** Needs another person within reach. */
  pair: boolean;
  /** The other person must say yes first. */
  asks: boolean;
  /** Shown in chat. `{a}` acts, `{b}` receives. */
  line: string;
  /** Shown to the other person when asking. */
  question?: string;
}

/** Order matters: the position is sent over the network. 0 means no action. */
export const ACTION_IDS = [
  "none", "wave", "dance", "salute", "laugh", "sit", "high-five", "hug", "kiss", "slap", "slapped", "teleport",
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

const solo = (id: ActionId, label: string, seconds: number, line: string): ActionDef =>
  ({ id, label, seconds, pair: false, asks: false, line });

export const ACTIONS: Partial<Record<ActionId, ActionDef>> = {
  wave: solo("wave", "Wave", 2.2, "{a} waves"),
  dance: solo("dance", "Dance", Infinity, "{a} starts dancing"),
  salute: solo("salute", "Salute", 2, "{a} salutes"),
  laugh: solo("laugh", "Laugh", 2.4, "{a} laughs"),
  sit: solo("sit", "Sit", Infinity, "{a} sits down"),
  "high-five": {
    id: "high-five", label: "High five", seconds: 1.6, pair: true, asks: true,
    line: "{a} high-fives {b}", question: "wants a high five",
  },
  hug: { id: "hug", label: "Hug", seconds: 3, pair: true, asks: true, line: "{a} hugs {b}", question: "wants to hug you" },
  kiss: { id: "kiss", label: "Kiss", seconds: 2.6, pair: true, asks: true, line: "{a} kisses {b}", question: "wants to kiss you" },
  slap: { id: "slap", label: "Slap", seconds: 0.9, pair: true, asks: false, line: "{a} slaps {b}" },
};

/** Actions a person can choose, in menu order. */
export const SOLO_ACTIONS: readonly ActionDef[] = Object.values(ACTIONS).filter((action) => !action.pair);
export const PAIR_ACTIONS: readonly ActionDef[] = Object.values(ACTIONS).filter((action) => action.pair);

/** How close you need to be, in metres. */
export const ACTION_REACH = 3.2;
/** How far apart two people stand while doing it. */
export const PAIR_GAP: Partial<Record<ActionId, number>> = { hug: 0.62, kiss: 0.72, "high-five": 1.05, slap: 1 };

export const actionIndex = (id: ActionId): number => ACTION_IDS.indexOf(id);

export const actionLine = (action: ActionDef, a: string, b = ""): string =>
  action.line.replace("{a}", a).replace("{b}", b);
