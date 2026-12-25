/** Settings for the game server, all optional, read from environment variables. */
export interface Config {
  port: number;
  hostname: string;
  /** Web addresses allowed to connect. Empty allows any, which suits local development. */
  origins: string[];
  /** Most planets awake at once. The official ones are always available and don't count. */
  maxPlanets: number;
  /** Most connections from one address, so one person can't fill a planet. */
  maxPerAddress: number;
  /** New connections a minute from one address. Building a planet takes real work, so this can't be unlimited. */
  joinsPerMinute: number;
  /** A header your host sets to the visitor's address, such as fly-client-ip. Only name one that visitors can't fake. */
  addressHeader: string | null;
  /** How many proxies in front of the server add to x-forwarded-for. 0 ignores that header. */
  proxies: number;
  reportFile: string;
  /** Past this size the file is set aside and a new one started, so reports can't fill the disk. */
  maxReportBytes: number;
}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  const whole = (name: string, fallback: number) => {
    const value = Number(env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  return {
    port: whole("PORT", 4100),
    hostname: env.HOST ?? "0.0.0.0",
    origins: (env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
    maxPlanets: whole("MAX_PLANETS", 200),
    maxPerAddress: whole("MAX_PER_ADDRESS", 8),
    joinsPerMinute: whole("JOINS_PER_MINUTE", 40),
    addressHeader: env.ADDRESS_HEADER?.trim().toLowerCase() || null,
    proxies: whole("TRUST_PROXY", 0),
    reportFile: env.REPORT_FILE ?? "data/reports.jsonl",
    maxReportBytes: whole("MAX_REPORT_MB", 20) * 1_000_000,
  };
}
