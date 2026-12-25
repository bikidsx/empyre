import { MAX_NAME_LENGTH } from "../net/messages";

/** A whole emoji, including skin tones and joined ones such as families. */
const EMOJI = String.raw`\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*`;
/** These scripts use invisible joiners in ordinary spelling. */
const JOINING = String.raw`[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Oriya}\p{Script=Sinhala}\p{Script=Tamil}\p{Script=Telugu}]`;
/** Characters that draw nothing. Hidden inside a word, they'd get it past the filter or make two names look the same. */
const INVISIBLE = new RegExp(String.raw`(${EMOJI}|(?<=${JOINING})[\u200c\u200d](?=${JOINING}))|[\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800]`, "gu");

/** Removes control characters, invisible marks and stacked accents used to break layouts. Fancy letters become plain ones. */
export function tidyText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\p{Cc}/gu, " ")
    .replace(INVISIBLE, (_, keep?: string) => keep ?? "")
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Letters from other alphabets, and digits, that pass for a Latin letter at a glance. */
const LOOKALIKES: Record<string, string> = {
  // Cyrillic
  а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ї: "i", ј: "j", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", ґ: "r", г: "r", п: "n", и: "n", ӏ: "i",
  // Greek
  α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", μ: "m", ν: "v", ο: "o", ρ: "p", σ: "o", τ: "t", υ: "u", χ: "x", ω: "w", γ: "y",
  // Latin letters and digits
  ı: "i", l: "i", ɑ: "a", ø: "o", đ: "d", ł: "i", "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
};

/** What a name looks like, so "Ada", "ADA", "Аdа" and "A.d.a" all come out the same. */
export function shapeOf(name: string): string {
  return [...name.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "")].map((c) => LOOKALIKES[c] ?? c).join("");
}

// Written as shapes: an "l" looks like an "i".
const STAFF_ANYWHERE = /(?<!b)admin|moderator|empyre(?!an)|officiai/;
const STAFF_WORDS = new Set(["mod", "mods", "staff", "system", "server", "support", "bot", "bots", "owner"].map(shapeOf));

function posesAsStaff(name: string): boolean {
  if (STAFF_ANYWHERE.test(shapeOf(name))) return true;
  const words = name.split(/[^\p{L}\p{M}\p{N}]+/u);
  return words.some((word) => STAFF_WORDS.has(shapeOf(word)) || STAFF_WORDS.has(shapeOf(word.replace(/^\d+|\d+$/g, ""))));
}

/**
 * A name with anything unusable removed, or null if too little is left. The
 * browser uses this for a quick answer. The server also refuses rude names.
 */
export function checkName(raw: string): string | null {
  const name = [...tidyText(raw).replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, "")].slice(0, MAX_NAME_LENGTH).join("").trim();
  if ([...name.replace(/[^\p{L}\p{N}]/gu, "")].length < 2) return null;
  return posesAsStaff(name) ? null : name;
}
