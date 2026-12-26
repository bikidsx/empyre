/**
 * The controls, on a desktop and a phone, in practice mode. No game server needed.
 *
 *   NEXT_PUBLIC_TEST_HOOKS=1 bun run build && bun run start &
 *   node e2e/controls.mjs               (needs Playwright and Chromium)
 */
import assert from "node:assert/strict";
import { createChecks, launch, open, SITE } from "./helpers.mjs";

const { check, finish, problems } = createChecks();
const FIRE = 4;
const FOCUS = 16;

/** The parts of your own character, as drawn. */
const wearing = (page) => page.evaluate(() => {
  const { head, face, top, bottom, topColour, bottomColour } = window.empyre.rigs.get(-1).look;
  return { head, face, top, bottom, topColour, bottomColour };
});

/** Head, face, top and bottom on the character screen. */
async function dressingUp(browser) {
  const player = await open(browser, problems, "Cy", true);
  const { page } = player;
  await page.addInitScript(() => {
    localStorage.setItem("empyre", JSON.stringify({ name: "Cy", look: 9876, token: "dressing-test-token-cy", adult: true, settings: { quality: "low" } }));
  });
  // Start on the smallest phone, where the panel doesn't fit.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(SITE);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => window.empyre.rigs.get(-1)?.state.gone === 0);

  await check("the 3D picture shows even when the panel has to scroll", async () => {
    await page.locator("[role=group] [style*=blob]").first().waitFor();
    await page.waitForTimeout(900);
    const shot = (await page.screenshot({ clip: { x: 10, y: 10, width: 20, height: 20 } })).toString("base64");
    const blue = await page.evaluate(async (data) => {
      const picture = new Image();
      picture.src = `data:image/png;base64,${data}`;
      await picture.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
      const pen = canvas.getContext("2d");
      pen.drawImage(picture, 0, 0);
      return pen.getImageData(0, 0, 1, 1).data[2];
    }, shot);
    assert.ok(blue > 90, `the sky should be blue, not ${blue}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
  });

  await check("head and bottom change separately, and nothing else does", async () => {
    const before = await wearing(page);
    await page.getByRole("button", { name: "Locs" }).click();
    await page.getByRole("tab", { name: "Bottom" }).click();
    await page.getByRole("button", { name: "Skirt" }).click();
    await page.getByRole("button", { name: "Rose" }).click();
    assert.deepEqual(await wearing(page), { ...before, head: 9, bottom: 6, bottomColour: 4 });
    await player.shot("dressed");
  });

  await check("every choice has a real picture", async () => {
    for (const [tab, count] of [["Head", 12], ["Face", 8], ["Top", 8], ["Bottom", 8]]) {
      await page.getByRole("tab", { name: tab }).click();
      const tiles = page.getByRole("group", { name: tab.toLowerCase() }).getByRole("button");
      assert.equal(await tiles.count(), count);
      const image = await page.waitForFunction((label) => {
        const tile = document.querySelector(`[role=group][aria-label=${label}] [style*=blob]`);
        return tile && tile.style.backgroundImage.slice(5, -2);
      }, tab.toLowerCase());
      // An empty picture has nothing in it. Different clothes make different pictures.
      const sums = await page.evaluate(async ([url, many]) => {
        const picture = new Image();
        picture.src = url;
        await picture.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
        const pen = canvas.getContext("2d");
        pen.drawImage(picture, 0, 0);
        return Array.from({ length: many }, (_, i) => {
          const { data } = pen.getImageData(i * picture.height, 0, picture.height, picture.height);
          let sum = 0;
          for (let k = 0; k < data.length; k += 4) sum += data[k] * 3 + data[k + 1] * 5 + data[k + 2] * 7 + data[k + 3];
          return sum;
        });
      }, [await image.jsonValue(), count]);
      assert.ok(sums.every((sum) => sum > 1e6), `empty pictures: ${sums}`);
      assert.equal(new Set(sums).size, count);
    }
  });

  await check("tapping your character picks the part you tapped", async () => {
    await page.getByRole("tab", { name: "Head" }).click();
    await page.waitForTimeout(900);
    const chest = await page.evaluate(() => {
      const game = window.empyre;
      const { position } = game.rigs.get(-1).state;
      const p = game.stage.camera.position.clone().copy(position).multiplyScalar(1 + 1.05 / Math.hypot(position.x, position.y, position.z)).project(game.stage.camera);
      return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (0.5 - p.y * 0.5) * innerHeight };
    });
    await page.touchscreen.tap(chest.x, chest.y);
    await page.waitForFunction(() => window.empyre.hud.get().dressing === "top");
    assert.equal(await page.getByRole("tab", { name: "Top" }).getAttribute("aria-selected"), "true");
  });

  await check("your outfit is saved exactly as you wear it", async () => {
    const worn = await wearing(page);
    await page.waitForTimeout(100);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("empyre")).look);
    assert.ok(saved > 2 ** 15);
    await page.evaluate((look) => window.empyre.setLook(look), saved);
    assert.deepEqual(await wearing(page), worn);
  });
}

/** Lands on Crater Nine with bots that stand still, so nothing interrupts. */
async function practise({ page, name }) {
  await page.addInitScript((who) => {
    localStorage.setItem("empyre", JSON.stringify({ name: who, look: 20123, token: `controls-test-token-${who}`, adult: true, settings: { quality: "low", autoFire: false } }));
    localStorage.setItem("empyre-hint", "1");
  }, name);
  await page.goto(`${SITE}/p/crater-nine`);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Choose a planet" }).click();
  await page.getByRole("button", { name: "Practise with bots" }).click();
  await page.waitForFunction(() => window.empyre.session?.playing && window.empyre.controls.enabled);
  await page.evaluate(() => {
    const { room } = window.empyre.session.transport;
    for (const r of room.residents.values()) {
      if (r.brain) r.brain.think = () => {};
      r.protectedUntil = room.tick + 1e6;
    }
  });
}

const pressed = (page, mask, on) => page.waitForFunction(([m, want]) => ((window.empyre.buttons & m) === m) === want, [mask, on]);
const state = (page) => page.evaluate(() => {
  const { menuOpen, actionsOpen, typing, person, mouse } = window.empyre.hud.get();
  return { menuOpen, actionsOpen, typing, person: person?.name ?? null, mouse, enabled: window.empyre.controls.enabled };
});

async function desktop(browser) {
  const player = await open(browser, problems, "Ada", false);
  const { page } = player;
  await practise(player);
  const captured = (on) => page.waitForFunction((want) => (window.empyre.hud.get().mouse === "captured") === want, on);

  await check("Esc opens the menu with the mouse free, and Space then flies instead of pressing Menu", async () => {
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Menu" }).waitFor();
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForFunction(() => window.empyre.controls.enabled);
    for (let i = 0; i < 6; i++) await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await page.waitForTimeout(150);
    assert.equal((await state(page)).menuOpen, false);
  });

  await check("you can fire while zoomed, and nothing sticks", async () => {
    await page.mouse.click(500, 320);
    await captured(true);
    await page.mouse.down({ button: "right" });
    await pressed(page, FOCUS, true);
    await page.mouse.down({ button: "left" });
    await pressed(page, FOCUS | FIRE, true);
    await page.mouse.up({ button: "right" });
    await pressed(page, FOCUS, false);
    await page.mouse.up({ button: "left" });
    await pressed(page, FIRE, false);
  });

  await check("the actions panel works from the keyboard, and gives the mouse back", async () => {
    await page.keyboard.press("KeyG");
    const panel = page.getByRole("region", { name: "Actions" });
    await panel.waitFor();
    await captured(false);
    assert.equal((await state(page)).menuOpen, false);
    const first = await page.evaluate(() => document.activeElement.textContent);
    await page.keyboard.press("Tab");
    assert.notEqual(await page.evaluate(() => document.activeElement.textContent), first);
    await page.keyboard.press("Space");
    await panel.waitFor({ state: "detached" });
    await page.waitForFunction(() => window.empyre.session.prediction.action > 0);
    await page.waitForFunction(() => window.empyre.controls.enabled);
    await page.keyboard.press("KeyG");
    await panel.waitFor();
    await page.keyboard.press("KeyG");
    await panel.waitFor({ state: "detached" });
  });

  await check("you keep control when the person whose card is open leaves", async () => {
    const name = await page.evaluate(() => {
      const game = window.empyre;
      const [bot] = [...game.session.transport.room.residents.values()].filter((r) => r.isBot);
      game.openPerson(bot.id);
      return bot.name;
    });
    await page.getByRole("region", { name }).waitFor();
    assert.equal((await state(page)).enabled, false);
    await page.evaluate((who) => {
      const { room } = window.empyre.session.transport;
      room.remove([...room.residents.values()].find((r) => r.name === who));
    }, name);
    await page.getByRole("region", { name }).waitFor({ state: "detached" });
    assert.equal((await state(page)).enabled, true);
  });

  await check("clicking the world closes the chat and takes the mouse", async () => {
    await page.keyboard.press("Enter");
    await page.getByLabel("Message").waitFor();
    await page.mouse.click(500, 200);
    await page.getByLabel("Message").waitFor({ state: "detached" });
    assert.equal((await state(page)).enabled, true);
  });

  await check("nobody from the planet follows you back to your portrait", async () => {
    await page.evaluate(() => window.empyre.openMenu(true));
    await page.getByRole("button", { name: "Leave planet" }).click();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByLabel("Your name").waitFor();
    await page.waitForTimeout(600);
    const at = () => page.evaluate(() => [...window.empyre.seenNow.values()].map((p) => p.position.x + p.position.y + p.position.z));
    const before = await at();
    await page.waitForTimeout(1500);
    const after = await at();
    await player.shot("portrait");
    // The bots here are alive, not frozen leftovers.
    assert.ok(after.length === 0 || after.some((value, i) => value !== before[i]));
  });
}

async function phone(browser) {
  const player = await open(browser, problems, "Bo", true);
  const { page } = player;
  await practise(player);
  const cdp = await page.context().newCDPSession(page);
  const fingers = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });

  await check("a thumb lifted after you die doesn't leave you firing", async () => {
    const box = await page.getByRole("button", { name: "Fire" }).boundingBox();
    await fingers("touchStart", { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 });
    await pressed(page, FIRE, true);
    await page.evaluate(() => {
      const { room } = window.empyre.session.transport;
      const me = room.residents.get(window.empyre.session.id);
      me.protectedUntil = 0;
      room.fight.damage(me, 1000, { killer: null, how: "fall", head: false });
    });
    await page.getByRole("button", { name: "Fire" }).waitFor({ state: "detached" });
    await player.shot("dead");
    await fingers("touchEnd");
    await page.waitForFunction(() => !window.empyre.hud.get().dead, null, { timeout: 15_000 });
    await page.getByRole("button", { name: "Fire" }).waitFor();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.empyre.buttons), 0);
  });

  await check("the gun stays quiet while you type", async () => {
    await page.evaluate(() => {
      const game = window.empyre;
      game.applySettings({ ...game.settings, autoFire: true });
      Object.defineProperty(game, "onTargetFor", { get: () => 1, set() {}, configurable: true });
    });
    await pressed(page, FIRE, true);
    await page.getByRole("button", { name: "Chat" }).click();
    await page.getByLabel("Message").waitFor();
    await pressed(page, FIRE, false);
    await page.evaluate(() => {
      delete window.empyre.onTargetFor;
      window.empyre.onTargetFor = 0;
    });
    await page.getByRole("button", { name: "Close" }).click();
  });

  await check("in a deathmatch you can still reach anyone, through the list of people", async () => {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "See everyone here" }).click();
    const list = page.getByRole("region", { name: "Everyone here" });
    await list.waitFor();
    await player.shot("everyone");
    assert.equal(await list.evaluate((element) => getComputedStyle(element).pointerEvents), "auto");
    const row = list.getByRole("button", { name: /bot/ }).last();
    const name = (await row.innerText()).split(/\s·/)[0];
    await row.click();
    await page.getByRole("region", { name }).waitFor();
    assert.equal(await list.count(), 0);
    await player.shot("card");
    await page.getByRole("button", { name: "Close" }).click();
  });
}

const browser = await launch();
await Promise.all([desktop(browser), phone(browser), dressingUp(browser)]);
await browser.close();
finish();
