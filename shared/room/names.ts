import { MAX_NAME_LENGTH } from "../net/messages";

/** Removes control characters, invisible marks and stacked accents used to break layouts. */
export function tidyText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, (character) => (character === "\u200d" ? character : " "))
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A name with anything unusable removed, or null if too little is left. The
 * browser uses this for a quick answer. The server also refuses rude names.
 */
export function checkName(raw: string): string | null {
  const name = [...tidyText(raw).replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, "")].slice(0, MAX_NAME_LENGTH).join("").trim();
  if ([...name.replace(/[^\p{L}\p{N}]/gu, "")].length < 2) return null;
  // Nobody may pose as staff.
  if (/^(admin|moderator|mod|empyre|system|staff|bot)\b/i.test(name)) return null;
  return name;
}
