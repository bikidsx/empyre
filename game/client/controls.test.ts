import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { Button } from "../../shared/sim/constants";

/** Just enough of a browser to send events to. */
class FakeElement extends EventTarget {
  isContentEditable = false;
  tagName = "DIV";
  lockCalls = 0;
  requestPointerLock = (): Promise<void> => {
    this.lockCalls++;
    if (page.refuseLock) return Promise.reject(new Error("refused"));
    page.lock(this);
    return Promise.resolve();
  };
}
const page = {
  refuseLock: false,
  locked: null as FakeElement | null,
  lock(element: FakeElement | null) {
    page.locked = element;
    fakeDocument.dispatchEvent(new Event("pointerlockchange"));
  },
};
const fakeWindow = Object.assign(new EventTarget(), { innerWidth: 400 });
const fakeDocument = Object.assign(new EventTarget(), { exitPointerLock: () => page.lock(null) });
Object.defineProperty(fakeDocument, "pointerLockElement", { get: () => page.locked });

const real = { window: globalThis.window, document: globalThis.document, matchMedia: globalThis.matchMedia, HTMLElement: globalThis.HTMLElement };
Object.assign(globalThis, { window: fakeWindow, document: fakeDocument, matchMedia: () => ({ matches: false }), HTMLElement: FakeElement });
afterAll(() => void Object.assign(globalThis, real));
const { Controls } = await import("./controls");

const send = (target: EventTarget, type: string, details: object): Event => {
  const event = Object.assign(new Event(type, { cancelable: true, bubbles: true }), details);
  target.dispatchEvent(event);
  return event;
};
const key = (type: "keydown" | "keyup", code: string, repeat = false) => send(fakeWindow, type, { code, repeat, ctrlKey: false, metaKey: false, altKey: false });
const mouse = (type: string, buttons: number, target: EventTarget = fakeWindow, button = -1) =>
  send(target, type, { pointerType: "mouse", pointerId: 1, button, buttons, clientX: 200, clientY: 200, movementX: 0, movementY: 0 });
const touch = (type: string, pointerId: number, x: number, target: EventTarget = fakeWindow) =>
  send(target, type, { pointerType: "touch", pointerId, button: 0, buttons: 1, clientX: x, clientY: 300 });

let surface: FakeElement;
let controls: InstanceType<typeof Controls>;
let presses: string[];
beforeEach(() => {
  controls?.dispose();
  page.refuseLock = false;
  page.locked = null;
  surface = new FakeElement();
  controls = new Controls(surface as unknown as HTMLElement);
  presses = [];
  controls.onPress = (press) => presses.push(press);
  controls.setEnabled(true);
});

/** Clicks once to capture the mouse, as a player would. */
const capture = () => {
  mouse("pointerdown", 1, surface, 0);
  mouse("pointerup", 0, fakeWindow, 0);
  mouse("pointermove", 0);
  controls.takeButtons();
};

describe("mouse", () => {
  test("the click that captures the mouse doesn't fire", () => {
    mouse("pointerdown", 1, surface, 0);
    mouse("pointermove", 1);
    expect(controls.mouse).toBe("captured");
    expect(controls.takeButtons()).toBe(0);
    mouse("pointerup", 0, fakeWindow, 0);
    expect(controls.takeButtons()).toBe(0);
  });

  test("you can fire while zoomed, and nothing sticks afterwards", () => {
    capture();
    // Browsers report the second button only as a move, and only the last release as an up.
    mouse("pointerdown", 2, surface, 2);
    expect(controls.takeButtons()).toBe(Button.Focus);
    mouse("pointermove", 3, fakeWindow, 0);
    expect(controls.takeButtons()).toBe(Button.Focus | Button.Fire);
    mouse("pointermove", 1, fakeWindow, 2);
    expect(controls.takeButtons()).toBe(Button.Fire);
    mouse("pointerup", 0, fakeWindow, 0);
    expect(controls.takeButtons()).toBe(0);
  });

  test("the very first click after capturing fires", () => {
    mouse("pointerdown", 1, surface, 0);
    mouse("pointerup", 0, fakeWindow, 0);
    controls.takeButtons();
    mouse("pointerdown", 1, surface, 0);
    expect(controls.takeButtons()).toBe(Button.Fire);
  });

  test("a click shorter than one step still counts", () => {
    capture();
    mouse("pointerdown", 1, surface, 0);
    mouse("pointerup", 0, fakeWindow, 0);
    expect(controls.takeButtons()).toBe(Button.Fire);
    expect(controls.takeButtons()).toBe(0);
  });

  test("closing a panel takes the mouse back, but never insists", async () => {
    capture();
    controls.setEnabled(false);
    expect(controls.mouse).toBe("free");
    expect(presses).toEqual([]);
    controls.setEnabled(true);
    expect(controls.mouse).toBe("captured");
    controls.setEnabled(false);
    page.refuseLock = true;
    controls.setEnabled(true);
    await Bun.sleep(0);
    expect(controls.mouse).toBe("free");
  });

  test("a page that never allows capturing is noticed, and forgiven once it does", async () => {
    page.refuseLock = true;
    mouse("pointerdown", 1, surface, 0);
    await Bun.sleep(0);
    expect(controls.mouse).toBe("refused");
    mouse("pointerup", 0, fakeWindow, 0);
    page.refuseLock = false;
    mouse("pointerdown", 1, surface, 0);
    mouse("pointerup", 0, fakeWindow, 0);
    page.lock(null);
    expect(controls.mouse).toBe("free");
  });

  test("letting go of the mouse with Esc opens the menu", () => {
    capture();
    page.lock(null);
    expect(presses).toEqual(["menu"]);
  });
});

describe("thumbs", () => {
  test("a held button is let go when that finger lifts, even if the button has gone", () => {
    controls.press(Button.Fire, 7);
    controls.press(Button.Jump, 8);
    expect(controls.takeButtons()).toBe(Button.Fire | Button.Jump);
    // The Fire button disappeared when you died. Its finger lifts over the bare screen.
    touch("pointerup", 7, 300);
    expect(controls.takeButtons()).toBe(Button.Jump);
    touch("pointercancel", 8, 300);
    expect(controls.takeButtons()).toBe(0);
  });

  test("the stick works on the left and looking on the right", () => {
    touch("pointerdown", 1, 60, surface);
    touch("pointermove", 1, 60 + 56);
    expect(controls.moveX).toBeCloseTo(1);
    touch("pointerdown", 2, 300, surface);
    touch("pointermove", 2, 310);
    expect(controls.takeTurn().x).toBeGreaterThan(0);
    touch("pointerup", 1, 116);
    expect(controls.amount).toBe(0);
  });

  test("the phone's own edge swipes don't start from the stick", () => {
    expect(send(surface, "touchstart", {}).defaultPrevented).toBe(true);
  });

  test("touching the world while a panel is open closes it", () => {
    controls.setEnabled(false);
    touch("pointerdown", 1, 300, surface);
    expect(presses).toEqual(["dismiss"]);
  });
});

describe("keyboard", () => {
  test("Esc opens the menu when the mouse isn't captured", () => {
    expect(key("keydown", "Escape").defaultPrevented).toBe(true);
    expect(presses).toEqual(["menu"]);
  });

  test("holding Space never presses whatever button was last used", () => {
    expect(key("keydown", "Space").defaultPrevented).toBe(true);
    expect(key("keydown", "Space", true).defaultPrevented).toBe(true);
    expect(controls.takeButtons()).toBe(Button.Jump);
  });

  test("while a panel is open, every key belongs to the page", () => {
    controls.setEnabled(false);
    for (const code of ["Tab", "Space", "Enter", "Escape", "KeyG", "KeyW"]) expect(key("keydown", code).defaultPrevented).toBe(false);
    expect(presses).toEqual([]);
    expect(controls.takeButtons()).toBe(0);
  });

  test("a menu opening mid-stride doesn't leave you walking", () => {
    key("keydown", "KeyW");
    expect(controls.amount).toBe(1);
    controls.setEnabled(false);
    controls.setEnabled(true);
    expect(controls.amount).toBe(0);
  });
});
