import { clamp } from "../../shared/math/vec3";
import { Button } from "../../shared/sim/constants";

/** Something pressed once, handled by the game or the screens around it. */
export type Press = "chat" | "actions" | "scores-on" | "scores-off" | "menu" | "person" | "wave";

export interface ControlSettings {
  /** 0.2 to 3. */
  lookSpeed: number;
  invertY: boolean;
  autoFire: boolean;
}

const MOUSE_RADIANS = 0.0022;
const TOUCH_RADIANS = 0.0052;
/** How far the thumb moves for full speed, in pixels. */
const STICK_REACH = 56;
const STICK_DEAD = 0.14;
/** Push the stick this far to sprint. */
const SPRINT_AT = 0.92;

const HELD_KEYS: Record<string, number> = {
  Space: Button.Jump, ShiftLeft: Button.Sprint, ShiftRight: Button.Sprint, KeyR: Button.Reload, KeyQ: Button.Swap, KeyF: Button.Fire, KeyC: Button.Focus,
};
const PRESSES: Record<string, Press> = {
  Enter: "chat", KeyT: "chat", KeyG: "actions", KeyE: "person", KeyV: "wave",
};

export interface Stick {
  /** Where the thumb went down, in screen pixels. */
  x: number;
  y: number;
  /** Direction pushed, -1 to 1. */
  dx: number;
  dy: number;
}

/**
 * Reads keyboard, mouse and touch into one simple state. It knows nothing about
 * planets, so it only says "forward" or "turn right a little".
 */
export class Controls {
  /** Right and forward, each -1 to 1. */
  moveX = 0;
  moveY = 0;
  stick: Stick | null = null;
  /** Playing with thumbs. Follows whatever was used last. */
  touch = matchMedia("(pointer: coarse)").matches;
  onPress: (press: Press) => void = () => {};
  /** A quick touch on the world, in screen pixels. */
  onTap: (x: number, y: number) => void = () => {};
  settings: ControlSettings = { lookSpeed: 1, invertY: false, autoFire: true };
  /** Off while typing or in a menu. */
  enabled = false;

  private readonly keys = new Set<string>();
  private held = 0;
  /** Buttons tapped since the last step, so a quick tap is never missed. */
  private tapped = 0;
  private turnX = 0;
  private turnY = 0;
  private stickPointer = -1;
  /** The browser wouldn't hand over the mouse, so dragging turns the view instead. */
  private refused = false;
  private readonly lookPointers = new Map<number, { x: number; y: number }>();
  private readonly downs = new Map<number, { x: number; y: number; at: number }>();
  private readonly undo: (() => void)[] = [];

  constructor(private readonly surface: HTMLElement) {
    this.listen(window, "keydown", (event) => this.keyDown(event as KeyboardEvent));
    this.listen(window, "keyup", (event) => this.keyUp(event as KeyboardEvent));
    this.listen(window, "blur", () => this.release());
    this.listen(document, "pointerlockchange", () => {
      if (!this.locked && !this.touch && this.enabled) this.onPress("menu");
    });
    this.listen(document, "pointerlockerror", () => void (this.refused = true));
    this.listen(surface, "pointerdown", (event) => this.pointerDown(event as PointerEvent));
    this.listen(window, "pointermove", (event) => this.pointerMove(event as PointerEvent));
    this.listen(window, "pointerup", (event) => this.pointerUp(event as PointerEvent));
    this.listen(window, "pointercancel", (event) => this.pointerUp(event as PointerEvent));
    this.listen(surface, "contextmenu", (event) => event.preventDefault());
  }

  private listen(target: EventTarget, type: string, run: (event: Event) => void): void {
    target.addEventListener(type, run, { passive: false });
    this.undo.push(() => target.removeEventListener(type, run));
  }

  get mouse(): "captured" | "free" | "refused" {
    return this.locked ? "captured" : this.refused ? "refused" : "free";
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.surface;
  }

  // --- Keyboard ---

  private keyDown(event: KeyboardEvent): void {
    if (isTyping(event.target)) return;
    if (event.code === "Tab" && this.enabled) {
      event.preventDefault();
      if (!event.repeat) this.onPress("scores-on");
      return;
    }
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    const press = PRESSES[event.code];
    if (press) {
      event.preventDefault();
      this.onPress(press);
      return;
    }
    if (HELD_KEYS[event.code] !== undefined) {
      if (event.code === "Space") event.preventDefault();
      this.tapped |= HELD_KEYS[event.code];
    }
    this.keys.add(event.code);
    this.readKeys();
  }

  private keyUp(event: KeyboardEvent): void {
    if (event.code === "Tab") this.onPress("scores-off");
    this.keys.delete(event.code);
    this.readKeys();
  }

  private readKeys(): void {
    if (this.stick) return;
    const on = (...codes: string[]) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
    this.moveX = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft");
    this.moveY = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
  }

  // --- Mouse and touch ---

  private pointerDown(event: PointerEvent): void {
    if (!this.enabled) return;
    if (event.pointerType === "touch") {
      event.preventDefault();
      this.downs.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp });
      this.touch = true;
      const left = event.clientX < window.innerWidth * 0.42;
      if (left && this.stickPointer < 0) {
        this.stickPointer = event.pointerId;
        this.stick = { x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      } else {
        this.startLook(event);
      }
      return;
    }
    this.touch = false;
    if (!this.locked) {
      // Some embedded pages don't allow capturing the mouse. Dragging still works there.
      const refuse = () => void (this.refused = true);
      if (!this.surface.requestPointerLock) refuse();
      else (this.surface.requestPointerLock() as Promise<void> | undefined)?.catch?.(refuse);
      this.startLook(event);
      return;
    }
    this.press(event.button === 2 ? Button.Focus : Button.Fire);
  }

  startLook(event: { pointerId: number; clientX: number; clientY: number }): void {
    this.lookPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  private pointerMove(event: PointerEvent): void {
    if (this.locked && event.pointerType !== "touch") {
      this.turn(event.movementX * MOUSE_RADIANS, event.movementY * MOUSE_RADIANS);
      return;
    }
    if (event.pointerId === this.stickPointer && this.stick) {
      this.pushStick(event.clientX - this.stick.x, event.clientY - this.stick.y);
      return;
    }
    const last = this.lookPointers.get(event.pointerId);
    if (!last) return;
    this.turn((event.clientX - last.x) * TOUCH_RADIANS, (event.clientY - last.y) * TOUCH_RADIANS);
    last.x = event.clientX;
    last.y = event.clientY;
  }

  private pushStick(x: number, y: number): void {
    const push = readStick(x, y);
    this.stick = { ...this.stick!, dx: push.x, dy: push.y };
    this.moveX = push.x;
    this.moveY = -push.y;
  }

  private pointerUp(event: PointerEvent): void {
    if (event.pointerId === this.stickPointer) {
      this.stickPointer = -1;
      this.stick = null;
      this.moveX = this.moveY = 0;
      this.readKeys();
    }
    this.lookPointers.delete(event.pointerId);
    const down = this.downs.get(event.pointerId);
    this.downs.delete(event.pointerId);
    if (down && event.type === "pointerup" && event.timeStamp - down.at < 240 && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 12) {
      this.onTap(event.clientX, event.clientY);
    }
    if (event.pointerType !== "touch") this.lift(event.button === 2 ? Button.Focus : Button.Fire);
  }

  private turn(x: number, y: number): void {
    this.turnX += x * this.settings.lookSpeed;
    this.turnY += (this.settings.invertY ? y : -y) * this.settings.lookSpeed;
  }

  // --- For the on-screen buttons and the game loop ---

  press(button: number): void {
    this.held |= button;
    this.tapped |= button;
  }

  lift(button: number): void {
    this.held &= ~button;
  }

  /** Turning since the last call, in radians. */
  takeTurn(): { x: number; y: number } {
    const turn = { x: this.turnX, y: this.turnY };
    this.turnX = this.turnY = 0;
    return turn;
  }

  /** Buttons for this step, including anything tapped and released since the last one. */
  takeButtons(): number {
    let buttons = this.held | this.tapped;
    this.tapped = 0;
    for (const [code, button] of Object.entries(HELD_KEYS)) if (this.keys.has(code)) buttons |= button;
    if (this.stick && Math.hypot(this.moveX, this.moveY) > SPRINT_AT) buttons |= Button.Sprint;
    return this.enabled ? buttons : 0;
  }

  get amount(): number {
    return this.enabled ? clamp(Math.hypot(this.moveX, this.moveY), 0, 1) : 0;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.release();
    if (!enabled && this.locked) document.exitPointerLock();
  }

  /** Lets go of everything, for example when the window loses focus. */
  release(): void {
    this.keys.clear();
    this.held = this.tapped = 0;
    this.moveX = this.moveY = 0;
    this.stick = null;
    this.stickPointer = -1;
    this.lookPointers.clear();
    this.downs.clear();
  }

  dispose(): void {
    this.setEnabled(false);
    for (const undo of this.undo) undo();
  }
}

/** Turns thumb travel in pixels into a push from 0 to 1, ignoring tiny movements. */
export function readStick(x: number, y: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  const push = clamp(length / STICK_REACH, 0, 1);
  if (push < STICK_DEAD || length === 0) return { x: 0, y: 0 };
  const amount = (push - STICK_DEAD) / (1 - STICK_DEAD);
  return { x: (x / length) * amount, y: (y / length) * amount };
}

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
