import type { Config } from "./config";

/**
 * Works out where a visitor is connecting from, for the limits on each address.
 *
 * Behind a proxy, every connection seems to come from the proxy itself, and the
 * real address is in a header. Which header can be trusted depends on the host,
 * so it's a setting. Check it with /whoami after going online.
 */
export function visitorAddress(headers: Headers, direct: string | undefined, config: Pick<Config, "addressHeader" | "proxies">): string {
  const named = config.addressHeader ? headers.get(config.addressHeader)?.trim() : undefined;
  // Each proxy adds the address it heard from to the end. Anything before that, the visitor could have made up.
  const chain = config.proxies > 0 ? headers.get("x-forwarded-for")?.split(",").at(-config.proxies)?.trim() : undefined;
  return neighbourhood(named || chain || direct || "unknown");
}

/** One home or phone usually has a whole /64 of IPv6 addresses, so those count as one. */
export function neighbourhood(address: string): string {
  const plain = address.replace(/^\[|\](:\d+)?$/g, "").replace(/%.*$/, "").toLowerCase();
  if (!plain.includes(":")) return plain;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(plain);
  if (mapped) return mapped[1];
  const [head, tail] = plain.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return `${groups.slice(0, 4).map((group) => parseInt(group || "0", 16).toString(16)).join(":")}::/64`;
}
