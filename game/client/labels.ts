import type { PerspectiveCamera } from "three";
import { Vector3 } from "three";
import { length, type Vec3 } from "../../shared/math/vec3";
import { HEAD_TOP } from "../render/avatar-model";

interface Label {
  root: HTMLDivElement;
  name: HTMLSpanElement;
  bubble: HTMLDivElement;
  bar: HTMLDivElement;
  fill: HTMLDivElement;
  text: string;
  textUntil: number;
  used: boolean;
  shown: boolean;
}

export interface LabelInput {
  id: number;
  name: string;
  bot: boolean;
  feet: Vec3;
  /** 0 to 1, or null to hide the bar. */
  condition: number | null;
  visible: boolean;
}

const NAME_REACH = 30;
const BUBBLE_SECONDS = 6;

/**
 * Names and speech bubbles. They're ordinary page elements moved with
 * transforms, so any language and emoji works and the text stays sharp.
 */
export class Labels {
  private readonly labels = new Map<number, Label>();
  private readonly point = new Vector3();

  constructor(private readonly layer: HTMLElement) {}

  say(id: number, text: string, seconds: number): void {
    const label = this.get(id);
    label.text = text;
    label.textUntil = seconds + BUBBLE_SECONDS + Math.min(4, text.length / 30);
    label.bubble.textContent = text;
  }

  private get(id: number): Label {
    let label = this.labels.get(id);
    if (label) return label;
    const root = document.createElement("div");
    root.className = "label";
    root.hidden = true;
    const bubble = document.createElement("div");
    bubble.className = "label-bubble";
    const name = document.createElement("span");
    name.className = "label-name";
    const bar = document.createElement("div");
    bar.className = "label-bar";
    const fill = document.createElement("div");
    bar.append(fill);
    root.append(bubble, name, bar);
    this.layer.append(root);
    label = { root, name, bubble, bar, fill, text: "", textUntil: 0, used: false, shown: false };
    this.labels.set(id, label);
    return label;
  }

  update(people: Iterable<LabelInput>, camera: PerspectiveCamera, width: number, height: number, seconds: number): void {
    for (const label of this.labels.values()) label.used = false;
    for (const person of people) {
      const { feet } = person;
      const scale = (length(feet) + HEAD_TOP + 0.16) / length(feet);
      const p = this.point.set(feet.x * scale, feet.y * scale, feet.z * scale);
      const metres = p.distanceTo(camera.position);
      p.project(camera);
      const talking = (this.labels.get(person.id)?.textUntil ?? 0) > seconds;
      if (!person.visible || p.z > 1 || metres > NAME_REACH || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.15) continue;

      const label = this.get(person.id);
      label.used = true;
      const wantedName = person.bot ? `${person.name} · bot` : person.name;
      if (label.name.textContent !== wantedName) label.name.textContent = wantedName;
      label.bubble.hidden = !talking;
      label.bar.hidden = person.condition === null;
      if (person.condition !== null) label.fill.style.transform = `scaleX(${person.condition.toFixed(3)})`;
      const x = ((p.x + 1) / 2) * width;
      const y = ((1 - p.y) / 2) * height;
      const size = Math.max(0.72, Math.min(1, 9 / metres));
      label.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${size.toFixed(3)})`;
      label.root.style.opacity = String(Math.min(1, (NAME_REACH - metres) / 8));
    }
    for (const label of this.labels.values()) {
      if (label.shown === label.used) continue;
      label.shown = label.used;
      label.root.hidden = !label.used;
    }
  }

  remove(id: number): void {
    this.labels.get(id)?.root.remove();
    this.labels.delete(id);
  }

  clear(): void {
    for (const id of [...this.labels.keys()]) this.remove(id);
  }
}
