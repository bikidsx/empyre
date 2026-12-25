/** Settings for the game server, all optional, read from environment variables. */
export interface Config {
  port: number;
  hostname: string;
  /** Web addresses allowed to connect. Empty allows any, which suits local development. */
  origins: string[];
  /** Most planets awake at once. */
  maxPlanets: number;
  /** Most connections from one address, so one person can't fill a planet. */
  maxPerAddress: number;
  /** New connections a minute from one address. Building a planet takes real work, so this can't be unlimited. */
  joinsPerMinute: number;
  /** Set when a proxy you control adds x-forwarded-for. Otherwise that header can be faked. */
  trustProxy: boolean;
  reportFile: string;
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
    trustProxy: env.TRUST_PROXY === "1",
    reportFile: env.REPORT_FILE ?? "data/reports.jsonl",
  };
}
