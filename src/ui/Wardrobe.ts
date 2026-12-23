import "./wardrobe.css";
import { openModal } from "./modal";
import { Observable } from "@babylonjs/core/Misc/observable";
import type { Cosmetics, CosmeticDef, CosmeticKind } from "../game/Cosmetics";
import type { AudioManager, HonkVoice } from "../core/AudioManager";

const ROWS: { kind: CosmeticKind; title: string }[] = [
  { kind: "skin", title: "Skins" },
  { kind: "hat", title: "Hats" },
  { kind: "voice", title: "Honk voices" },
];

// The wardrobe: a panel opened from the main menu, where the player picks a skin, a hat and a honk voice.
// Locked tiles show how to unlock them. A choice is applied to the goose at once, so the main-menu camera
// (which is moved closer while this panel is open) shows it.
export class Wardrobe {
  readonly onToggle = new Observable<boolean>(); // sends true when the panel opens, false when it closes

  private root: HTMLElement;
  private body: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)

  constructor(
    private cosmetics: Cosmetics,
    private audio: AudioManager,
  ) {
    this.root = document.createElement("div");
    this.root.className = "wardrobe";
    this.root.innerHTML = `
      <div class="wardrobe-panel">
        <div class="wardrobe-head">
          <h2>Wardrobe</h2>
          <button class="wardrobe-close" data-action="close">Back</button>
        </div>
        <div class="wardrobe-body" data-id="body"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('[data-id="body"]') as HTMLElement;

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-action="close"]')) {
        this.close();
        return;
      }
      const tile = target.closest<HTMLElement>(".wardrobe-tile");
      if (tile) this.choose(tile.dataset.kind as CosmeticKind, tile.dataset.id as string);
    });

    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.isOpen) this.close();
    });
    this.cosmetics.onUnlock.add(() => {
      if (this.isOpen) this.render();
    });
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.render();
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".wardrobe-close"));
    this.onToggle.notifyObservers(true);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
    this.onToggle.notifyObservers(false);
  }

  private choose(kind: CosmeticKind, id: string): void {
    if (!this.cosmetics.select(kind, id)) return; // locked
    if (kind === "voice") this.audio.playHonk(id as HonkVoice);
    this.render();
  }

  private render(): void {
    const rows = ROWS.map(({ kind, title }) => {
      const tiles = this.cosmetics.list(kind).map((def) => this.tile(kind, def)).join("");
      return `<section class="wardrobe-row"><h3>${title}</h3><div class="wardrobe-tiles">${tiles}</div></section>`;
    });
    // Keep the scroll position when a tile is chosen.
    const scroll = this.body.scrollTop;
    this.body.innerHTML = rows.join("");
    this.body.scrollTop = scroll;
  }

  private tile(kind: CosmeticKind, def: CosmeticDef): string {
    const unlocked = this.cosmetics.isUnlocked(kind, def.id);
    const selected = this.cosmetics.selected[kind] === def.id;
    const classes = ["wardrobe-tile", unlocked ? "" : "locked", selected ? "selected" : ""].filter(Boolean).join(" ");
    const sub = unlocked ? (selected ? "Selected" : "") : this.cosmetics.ruleText(def);
    const swatchClass = def.swatch === "transparent" ? "swatch empty" : "swatch";
    return `
      <button class="${classes}" data-kind="${kind}" data-id="${def.id}" aria-pressed="${selected}">
        <span class="${swatchClass}" style="background:${def.swatch}"></span>
        <span class="name">${def.name}</span>
        <span class="sub">${sub}</span>
      </button>`;
  }
}
