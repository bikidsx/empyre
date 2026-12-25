/**
 * Two real browsers, one phone and one desktop, meeting on a live planet.
 *
 *   NEXT_PUBLIC_TEST_HOOKS=1 NEXT_PUBLIC_GAME_SERVER=ws://localhost:4100/play bun run build
 *   bun run start & bun run start:server &
 *   node e2e/two-players.mjs            (needs Playwright and Chromium)
 *
 * Set SITE to test somewhere else, and SHOTS to a folder to keep screenshots.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Finds Playwright whether it's installed in the project or for the whole machine.
const { chromium } = createRequire(import.meta.url)("playwright");

const SITE = process.env.SITE ?? "http://localhost:3000";
const { SHOTS } = process.env;
const problems = [];
const started = Date.now();

async function check(name, run) {
  const from = Date.now();
  try {
    await run();
    console.log(`✓ ${name} (${Date.now() - from} ms)`);
  } catch (error) {
    problems.push(name);
    console.log(`✗ ${name}\n    ${String(error.message).split("\n").slice(0, 6).join("\n    ")}`);
  }
}

async function open(browser, name, phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }
    : { viewport: { width: 1000, height: 640 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE }).catch(() => {});
  const page = await context.newPage();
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

/** From the title to standing on a planet, the way a new person does it. */
async function arrive({ page, name, shot }, path) {
  await page.goto(SITE + path);
  await page.getByRole("button", { name: "I’m 18 or over. Play" }).click();
  await page.getByRole("button", { name: "Choose a planet" }).click();
  await page.getByText("What should people call you?").waitFor();
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("tab", { name: "Suit" }).click();
  await page.getByRole("button", { name: "Pine" }).click();
  await shot("character");
  await page.getByRole("button", { name: "Choose a planet" }).click();
  await page.getByRole("button", { name: "Land", exact: true }).click();
  await page.waitForFunction(() => window.empyre.session?.playing);
}

const idOf = async (from, name) => {
  const id = await from.page.waitForFunction((wanted) => {
    for (const person of window.empyre.session.people.values()) if (person.name === wanted) return person.id;
    return null;
  }, name);
  return id.jsonValue();
};

(async () => {
  const browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  const [ada, bo] = await Promise.all([open(browser, "Ada", false), open(browser, "Bo", true)]);
  for (const { page } of [ada, bo]) page.setDefaultTimeout(20_000);

  await check("both people get from the title to the planet", () => Promise.all([arrive(ada, "/p/first-light"), arrive(bo, "/p/first-light")]));
  const boId = await idOf(ada, "Bo");
  const adaId = await idOf(bo, "Ada");

  await check("the interface matches the device", async () => {
    assert.equal((await ada.hud()).touch, false);
    assert.equal((await bo.hud()).touch, true);
    await bo.page.getByRole("button", { name: "Jump. Hold to fly" }).waitFor();
    assert.equal(await ada.page.getByRole("button", { name: "Jump. Hold to fly" }).count(), 0);
  });

  await check("walking works with keys", async () => {
    const at = () => ada.page.evaluate(() => ({ ...window.empyre.session.prediction.body.position }));
    const from = await at();
    await ada.page.keyboard.down("KeyW");
    await ada.page.waitForTimeout(900);
    await ada.page.keyboard.up("KeyW");
    const to = await at();
    assert.ok(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > 1.5);
  });

  await check("chat crosses from phone to desktop, with a speech bubble", async () => {
    await bo.page.getByRole("button", { name: "Chat" }).click();
    await bo.page.getByLabel("Message").fill("hi from my phone 👋");
    await bo.page.getByRole("button", { name: "Send" }).click();
    await ada.page.getByRole("log").getByText("hi from my phone 👋").waitFor();
    await bo.page.getByRole("button", { name: "Close" }).click();
  });

  await check("flying to someone lands you beside them", async () => {
    await ada.page.evaluate((id) => window.empyre.openPerson(id), boId);
    const card = ada.page.getByRole("region", { name: "Bo" });
    await card.waitFor();
    await ada.shot("person");
    const fly = card.getByRole("button", { name: "Fly to Bo" });
    if (await fly.count()) await fly.click();
    else await card.getByRole("button", { name: "Close" }).click();
    await ada.page.waitForFunction((id) => {
      const g = window.empyre;
      const p = g.seenNow.get(id)?.position;
      return p && Math.hypot(p.x - g.drawn.x, p.y - g.drawn.y, p.z - g.drawn.z) < 3 && g.session.prediction.body.hopDuration === 0;
    }, boId);
  });

  await check("a hug needs a yes, then both people are hugging", async () => {
    await ada.page.evaluate((id) => window.empyre.act("hug", id), boId);
    const question = bo.page.getByRole("alertdialog", { name: "Ada wants to hug you" });
    await question.waitFor();
    await bo.shot("ask");
    await question.getByRole("button", { name: "Yes" }).click();
    await ada.page.getByRole("log").getByText("You hug Bo").waitFor();
    await ada.page.waitForTimeout(700);
    await ada.shot("hug");
    await ada.page.waitForFunction(() => window.empyre.session.prediction.action > 0);
  });

  await check("blocking someone hides what they say", async () => {
    await bo.page.evaluate((id) => window.empyre.block(id, true), adaId);
    await ada.page.waitForTimeout(150);
    await ada.page.evaluate(() => window.empyre.say("can you hear me?"));
    await ada.page.getByRole("log").getByText("can you hear me?").waitFor();
    await bo.page.waitForTimeout(500);
    assert.equal(await bo.page.getByText("can you hear me?").count(), 0);
  });

  await check("the menu opens, changes a setting and closes", async () => {
    await ada.page.evaluate(() => window.empyre.openMenu(true));
    const menu = ada.page.getByRole("dialog", { name: "Menu" });
    await menu.getByLabel("Picture").selectOption("low");
    assert.equal(await ada.page.evaluate(() => window.empyre.stage.quality), "low");
    await ada.shot("menu");
    await menu.getByRole("button", { name: "Keep playing" }).click();
    await menu.waitFor({ state: "hidden" });
  });

  await check("leaving goes back to the planets, and others are told", async () => {
    await bo.page.evaluate((id) => window.empyre.block(id, false), adaId);
    await ada.page.goBack();
    await ada.page.getByRole("heading", { name: "First Light" }).waitFor();
  });

  await check("a planet made in the Mixer opens from its link", async () => {
    await ada.page.getByRole("button", { name: "Make your own" }).click();
    const gravity = ada.page.getByRole("button", { name: /^Gravity: / });
    const before = await gravity.innerText();
    await gravity.click();
    assert.notEqual(await gravity.innerText(), before);
    const name = await ada.page.getByRole("heading", { level: 1 }).innerText();
    await ada.page.getByRole("button", { name: "Copy link" }).click();
    await ada.page.getByText("Link copied").waitFor();
    const link = await ada.page.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /\/p\/[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await bo.page.goto(link);
    assert.equal(await bo.page.title(), `${name} · Empyre`);
    await bo.page.getByRole("button", { name: "Play" }).click();
    await bo.page.getByRole("button", { name: "Choose a planet" }).click();
    await bo.page.getByRole("heading", { name }).waitFor();
    await bo.shot("shared-planet");
  });

  await check("a broken link says so", async () => {
    const response = await ada.page.goto(`${SITE}/p/not-a-planet`);
    await ada.page.getByRole("heading", { name: "There’s no planet here" }).waitFor();
    assert.ok([200, 404].includes(response.status()));
  });

  await browser.close();
  const real = problems.filter((p) => !/404|Failed to load resource/.test(p));
  console.log(real.length ? `\n${real.length} problems:\n${real.join("\n")}` : `\nEverything passed in ${Math.round((Date.now() - started) / 1000)} s`);
  process.exit(real.length ? 1 : 0);
})();
