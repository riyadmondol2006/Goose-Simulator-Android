import "./endings.css";
import { openModal } from "./modal";
import { CATEGORY_NAMES, ENDINGS, EndingCategory, EndingDef, TOTAL_ENDINGS, epilogueLines } from "../game/Endings";
import type { EndingBook } from "../game/Endings";

// A small picture for each kind of ending (drawn with SVG, so it looks the same on every device).
const ICONS: Record<EndingCategory, string> = {
  // a speaker with sound waves
  loud: '<path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  // an eye
  sneaky: '<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.2"/>',
  // a heart
  kind: '<path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.7A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z"/>',
  // a lightning bolt
  speedy: '<path d="M13.5 2L5 13.5h6L9.5 22 19 9.5h-6.2L13.5 2z"/>',
  // a star
  completionist: '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5z"/>',
  // a smiling face
  silly: '<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.8" cy="10" r="1.3"/><circle cx="15.2" cy="10" r="1.3"/><path d="M7.5 14.5c1.2 2.2 7.8 2.2 9 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

export function categoryIcon(category: EndingCategory): string {
  return `<svg class="ending-icon" data-category="${category}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[category]}</svg>`;
}

// The Endings gallery (main menu and pause menu): a scrollable grid of all 30 endings. An ending the player has not seen shows
// "???" and a hint, a collected one shows its title, its epilogue and its kind. Built like the wardrobe and the prank book.
export class EndingsGallery {
  private root: HTMLElement;
  private body: HTMLElement;
  private count: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)

  constructor(private book: EndingBook) {
    this.root = document.createElement("div");
    this.root.className = "endings-gallery";
    this.root.innerHTML = `
      <div class="endings-panel" role="dialog" aria-label="Endings gallery">
        <div class="endings-head">
          <h2>Endings <span class="endings-count" data-id="count"></span></h2>
          <button class="endings-close" data-action="close">Back</button>
        </div>
        <div class="endings-body" data-id="body"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('[data-id="body"]') as HTMLElement;
    this.count = this.root.querySelector('[data-id="count"]') as HTMLElement;

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-action="close"]') || target === this.root) this.close();
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.isOpen) this.close();
    });
    book.onChange.add(() => {
      if (this.isOpen) this.render();
    });
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(): void {
    this.isOpen = true;
    this.render();
    this.body.scrollTop = 0;
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".endings-close"));
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  private render(): void {
    this.count.textContent = `${this.book.count}/${TOTAL_ENDINGS}`;
    const scroll = this.body.scrollTop;
    this.body.innerHTML = `
      <div class="endings-bar"><i style="width:${(this.book.count / TOTAL_ENDINGS) * 100}%"></i></div>
      <div class="endings-grid">${ENDINGS.map((e) => this.card(e)).join("")}</div>
    `;
    this.body.scrollTop = scroll;
  }

  private card(e: EndingDef): string {
    const found = this.book.has(e.id);
    const icon = categoryIcon(e.category);
    const number = String(e.number).padStart(2, "0");
    if (!found) {
      return `
        <article class="ending-card locked" data-id="${e.id}" data-category="${e.category}">
          <header>${icon}<span class="ending-number">${number}</span>${e.secret ? '<span class="ending-secret">Secret</span>' : ""}</header>
          <h3>???</h3>
          <p class="ending-hint">${esc(e.hint)}</p>
        </article>`;
    }
    const lines = epilogueLines(e, null).map((line) => `<p>${esc(line)}</p>`).join("");
    return `
      <article class="ending-card found" data-id="${e.id}" data-category="${e.category}">
        <header>${icon}<span class="ending-number">${number}</span><span class="ending-kind">${CATEGORY_NAMES[e.category]}</span></header>
        <h3>${esc(e.title)}</h3>
        <div class="ending-epilogue">${lines}</div>
      </article>`;
  }
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}
