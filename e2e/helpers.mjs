import { createRequire } from "node:module";

// Finds Playwright whether it's installed in the project or for the whole machine.
const { chromium } = createRequire(import.meta.url)("playwright");

export const SITE = process.env.SITE ?? "http://localhost:3000";
const { SHOTS } = process.env;

/** Chromium drawing 3D without a graphics card, so this works on any machine. */
export const launch = () => chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio"],
});

/** Runs named checks, keeps going after a failure, and reports at the end. */
export function createChecks() {
  const problems = [];
  const started = Date.now();
  return {
    problems,
    async check(name, run) {
      const from = Date.now();
      try {
        await run();
        console.log(`✓ ${name} (${Date.now() - from} ms)`);
      } catch (error) {
        problems.push(name);
        console.log(`✗ ${name}\n    ${String(error.message).split("\n").slice(0, 6).join("\n    ")}`);
      }
    },
    finish() {
      const real = problems.filter((p) => !/404|Failed to load resource/.test(p));
      console.log(real.length ? `\n${real.length} problems:\n${real.join("\n")}` : `\nEverything passed in ${Math.round((Date.now() - started) / 1000)} s`);
      process.exit(real.length ? 1 : 0);
    },
  };
}

export async function open(browser, problems, name, phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }
    : { viewport: { width: 1000, height: 640 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE }).catch(() => {});
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`${name}: ${message.text().slice(0, 200)}`);
  });
  const shot = async (label) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e2e-${name}-${label}.png` });
  };
  const hud = () => page.evaluate(() => window.empyre.hud.get());
  return { name, page, shot, hud };
}
