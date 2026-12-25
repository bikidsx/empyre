import type { GameSettings } from "@/game/client/game";
import { LOOK_LIMIT, packLook, randomLook } from "@/shared/sim/look";

/** What this browser remembers. Nothing here is an account. */
export interface Saved {
  name: string;
  look: number;
  /** Proves you're the same person after a dropped connection. Never shown to anyone. */
  token: string;
  adult: boolean;
  settings: GameSettings;
}

const KEY = "empyre";

export const DEFAULT_SETTINGS: GameSettings = { quality: "auto", volume: 0.8, lookSpeed: 1, invertY: false, autoFire: true };

export function loadSaved(): Saved {
  let old: Partial<Saved> = {};
  try {
    old = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
  } catch {
    // Storage is off or damaged. Start fresh.
  }
  const look = typeof old.look === "number" && old.look >= 0 && old.look < LOOK_LIMIT ? old.look : packLook(randomLook(Math.random));
  return {
    name: typeof old.name === "string" ? old.name.slice(0, 16) : "",
    look,
    token: typeof old.token === "string" && old.token.length >= 16 ? old.token : makeToken(),
    adult: old.adult === true,
    settings: { ...DEFAULT_SETTINGS, ...(typeof old.settings === "object" ? old.settings : {}) },
  };
}

export function store(saved: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Private windows can refuse. The game still works for this visit.
  }
}

function makeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
