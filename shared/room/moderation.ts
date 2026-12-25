import { DataSet, englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";
import { MAX_CHAT_LENGTH, MAX_NAME_LENGTH } from "../net/messages";

/**
 * First line of defence for chat and names. It blocks slurs and sexual terms,
 * links and contact details. People can still be unkind without any of those,
 * which is what block and report are for.
 */

/** Everyday swearing. Fine between adults in chat, but not in names. */
const TOLERATED = new Set(["arse", "ass", "bastard", "bollocks", "boob", "damn", "fuck", "piss", "shit", "turd"]);

const strict = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const relaxed = new RegExpMatcher({
  ...new DataSet<{ originalWord: string }>()
    .addAll(englishDataset)
    .removePhrasesIf((phrase) => TOLERATED.has(phrase.metadata?.originalWord ?? ""))
    .build(),
  ...englishRecommendedTransformers,
});

const LINK = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\s?(?:\.|\(dot\)|\bdot\b)\s?(?:com|net|org|io|me|gg|ru|tv|xyz|link|app|co|ly|info|site|online|club)\b\S*/gi;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
/** Seven or more digits, however they're spaced out. */
const PHONE = /\+?(?:\d[\s().+-]*){7,}/g;

export type ChatCheck = { ok: true; text: string; changed: boolean } | { ok: false; reason: "empty" };

/** Removes control characters, invisible marks and stacked accents used to break layouts. */
export function tidyText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, (character) => (character === "\u200d" ? character : " "))
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function checkChat(raw: string): ChatCheck {
  let text = [...tidyText(raw)].slice(0, MAX_CHAT_LENGTH).join("");
  if (!text) return { ok: false, reason: "empty" };
  const before = text;
  text = text.replace(EMAIL, "[contact removed]").replace(LINK, "[link removed]").replace(PHONE, "[number removed] ").trim();
  text = censor(text);
  return { ok: true, text, changed: text !== before };
}

function censor(text: string): string {
  const matches = relaxed.getAllMatches(text, true);
  if (!matches.length) return text;
  let out = "";
  let at = 0;
  for (const { startIndex, endIndex } of matches) {
    if (endIndex < at) continue;
    out += text.slice(at, Math.max(at, startIndex)) + "•".repeat(endIndex + 1 - Math.max(at, startIndex));
    at = endIndex + 1;
  }
  return out + text.slice(at);
}

/** A clean display name, or null if nothing usable is left. */
export function checkName(raw: string): string | null {
  const name = [...tidyText(raw).replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, "")].slice(0, MAX_NAME_LENGTH).join("").trim();
  if ([...name.replace(/[^\p{L}\p{N}]/gu, "")].length < 2) return null;
  if (strict.hasMatch(name)) return null;
  // Nobody may pose as staff.
  if (/^(admin|moderator|mod|empyre|system|staff|bot)\b/i.test(name)) return null;
  return name;
}

/** Allows a number of events in a sliding stretch of time. */
export class RateLimit {
  private times: number[] = [];

  constructor(private readonly most: number, private readonly windowMs: number) {}

  /** Returns false when the limit is reached. Refused tries don't count. */
  allow(now: number): boolean {
    this.times = this.times.filter((time) => now - time < this.windowMs);
    if (this.times.length >= this.most) return false;
    this.times.push(now);
    return true;
  }
}

/** Stops the same line being pasted over and over. */
export class RepeatGuard {
  private last = "";
  private repeats = 0;
  private at = 0;

  allow(text: string, now: number): boolean {
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || text;
    if (key !== this.last || now - this.at > 30_000) {
      this.last = key;
      this.repeats = 0;
    }
    this.at = now;
    return ++this.repeats <= 2;
  }
}
