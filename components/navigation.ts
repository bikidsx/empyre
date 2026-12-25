/** True in the static preview, which has bots but no server and no links of its own. */
export const PREVIEW = process.env.NEXT_PUBLIC_PREVIEW === "1";

/** Puts a planet's address in the address bar, so the link can be shared. Adds a step for Back unless it replaces this one. */
export function showPath(path: string, replace = false): void {
  if (PREVIEW) return;
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
}
