import "./prankbook.css";
import { openModal } from "./modal";
import { districtById, DistrictId } from "../world/Layout";
import type { TaskManager } from "../game/TaskManager";
import type { NpcMemory } from "../game/NpcMemory";
import type { Human } from "../entities/Human";

// The order the neighborhoods are listed in.
const DISTRICT_ORDER: DistrictId[] = ["village", "suburbs", "park", "downtown", "forest", "zoo"];
const MOST_WANTED = 5; // how many people the "Most wanted by" list shows

// The prank book, opened from the pause menu: every prank by neighborhood with ticks, progress and hints,
// plus the people who remember the goose the most (see NpcMemory).
export class PrankBook {
  private root: HTMLElement;
  private body: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)
  // Set by the scene: which prank is tracked as the current goal, and what the "Track" button does.
  trackedId: () => string | null = () => null;
  onTrack: (id: string) => void = () => {};

  constructor(
    private tasks: TaskManager,
    private memory: NpcMemory,
    private humans: Human[],
  ) {
    this.root = document.createElement("div");
    this.root.className = "prankbook";
    this.root.innerHTML = `
      <div class="prankbook-panel">
        <div class="prankbook-head">
          <h2>Prank book</h2>
          <button class="prankbook-close" data-action="close">Back</button>
        </div>
        <div class="prankbook-body" data-id="body"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('[data-id="body"]') as HTMLElement;

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-action="close"]') || target === this.root) this.close();
      if (target.closest('[data-action="forget"]')) {
        this.memory.forgetAll();
        this.render();
      }
      const track = target.closest<HTMLElement>("[data-track]");
      if (track) {
        this.onTrack(track.dataset.track as string);
        this.render();
      }
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.isOpen) this.close();
    });
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(): void {
    this.isOpen = true;
    this.render();
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".prankbook-close"));
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  private render(): void {
    const parts: string[] = [];
    const tracked = this.trackedId();

    for (const id of DISTRICT_ORDER) {
      const list = this.tasks.tasks.filter((t) => t.district === id);
      if (list.length === 0) continue;
      const done = list.filter((t) => t.done).length;
      parts.push(`<section class="prankbook-district"><h3>${esc(districtById(id).name)} <span>${done}/${list.length}</span></h3>`);
      for (const task of list) {
        const counter = task.target > 1 ? ` <em>${task.progress}/${task.target}</em>` : "";
        parts.push(`
          <div class="prankbook-task${task.done ? " done" : ""}" data-id="${esc(task.id)}">
            <span class="tick">${task.done ? "&#10004;" : "&#9675;"}</span>
            <span class="info"><b>${esc(task.title)}</b>${counter}<small>${esc(task.hint)}</small></span>
            ${trackButton(task.id, task.done, task.id === tracked)}
            <span class="points">${task.points}</span>
          </div>`);
      }
      parts.push("</section>");
    }

    parts.push(`<section class="prankbook-wanted"><h3>Most wanted by</h3>`);
    const top = this.memory.all().filter((entry) => entry.record.pranked > 0).slice(0, MOST_WANTED);
    if (top.length === 0) parts.push(`<div class="empty">Nobody remembers you yet.</div>`);
    for (const { name, record } of top) {
      const label = this.humans.find((h) => h.name === name)?.label ?? name;
      const times = record.pranked === 1 ? "1 time" : `${record.pranked} times`;
      parts.push(`<div class="wanted"><b>${esc(label)}</b><span>pranked ${times}</span></div>`);
    }
    parts.push(`<button class="prankbook-forget" data-action="forget">Forget me</button></section>`);

    const scroll = this.body.scrollTop;
    this.body.innerHTML = parts.join("");
    this.body.scrollTop = scroll;
  }
}

// The "Track" button of a prank: it becomes the current goal. The one being tracked says so; finished ones have none.
function trackButton(id: string, done: boolean, tracked: boolean): string {
  if (done) return "";
  if (tracked) return `<span class="prankbook-tracking">Tracking</span>`;
  return `<button class="prankbook-track" data-track="${esc(id)}">Track</button>`;
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}
