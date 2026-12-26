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
import { createChecks, launch, open, SITE } from "./helpers.mjs";

const { check, finish, problems } = createChecks();

/** From the title to standing on a planet, the way a new person does it. */
async function arrive({ page, name, shot }, path) {
  await page.goto(SITE + path);
  await page.getByRole("button", { name: "I’m 18 or over. Play" }).click();
  await page.getByRole("button", { name: "Choose a planet" }).click();
  await page.getByText("What should people call you?").waitFor();
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("tab", { name: "Top" }).click();
  await page.getByRole("button", { name: "Hoodie" }).click();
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
  const browser = await launch();
  const [ada, bo] = await Promise.all([open(browser, problems, "Ada", false), open(browser, problems, "Bo", true)]);

  await check("both people get from the title to the planet", () => Promise.all([arrive(ada, "/p/first-light"), arrive(bo, "/p/first-light")]));
  const boId = await idOf(ada, "Bo");
  const adaId = await idOf(bo, "Ada");

  await check("the interface matches the device", async () => {
    assert.equal((await ada.hud()).touch, false);
    assert.equal((await bo.hud()).touch, true);
    await bo.page.getByRole("button", { name: "Jump. Hold to fly" }).waitFor();
    assert.equal(await ada.page.getByRole("button", { name: "Jump. Hold to fly" }).count(), 0);
  });

  await check("everyone sees the outfit you put together", async () => {
    const seen = await bo.page.evaluate((id) => window.empyre.rigs.get(id)?.look ?? null, adaId);
    const worn = await ada.page.evaluate(() => window.empyre.rigs.get(-1).look);
    assert.deepEqual(seen, worn);
    assert.equal(worn.top, 2);
    assert.equal(worn.topColour, 2);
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

  await check("teleporting to someone puts you beside them", async () => {
    await ada.page.evaluate((id) => window.empyre.openPerson(id), boId);
    const card = ada.page.getByRole("region", { name: "Bo" });
    await card.waitFor();
    await ada.shot("person");
    const fly = card.getByRole("button", { name: "Teleport to Bo" });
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

  await check("Back opens the menu first, then leaves, and others are told", async () => {
    await bo.page.evaluate((id) => window.empyre.block(id, false), adaId);
    await ada.page.waitForTimeout(150);
    await ada.page.evaluate(() => window.empyre.say("right, I’m off"));
    await bo.page.getByRole("log").getByText("right, I’m off").waitFor();
    await ada.page.goBack();
    await ada.page.getByRole("dialog", { name: "Menu" }).waitFor();
    assert.equal(new URL(ada.page.url()).pathname, "/p/first-light");
    await ada.page.goBack();
    await ada.page.getByRole("button", { name: "Make your own" }).waitFor();
    assert.equal(new URL(ada.page.url()).pathname, "/");
    await bo.page.getByRole("log").getByText("Ada left").waitFor();
  });

  await check("someone who has left can still be reported from what they said", async () => {
    await bo.page.getByRole("button", { name: "Chat" }).click();
    await bo.page.getByRole("log").getByRole("button", { name: "Ada" }).first().click();
    const card = bo.page.getByRole("region", { name: "Ada" });
    await card.getByText("They’ve left.").waitFor();
    await bo.shot("gone");
    await card.getByRole("button", { name: "Report" }).click();
    await card.getByRole("button", { name: "Scam or spam" }).click();
    await bo.page.waitForFunction(() => window.empyre.hud.get().chat.some((line) => line.text.startsWith("Reported.")));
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
  finish();
})();
