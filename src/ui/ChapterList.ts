import "./story.css";
import { openModal } from "./modal";
import { CHAPTERS } from "../game/story/Chapters";
import type { StoryDirector } from "../game/story/StoryDirector";
import { escapeHtml } from "../utils/html";
import { paperCard } from "./StoryScene";

// The "Chapters" panel of the main menu: every chapter reached so far can be played again, and the papers in the nest can be read.
export class ChapterList {
  onPlay: (chapter: number, step: number, replay: boolean) => void = () => {};

  private root: HTMLElement;
  private body: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)

  constructor(private story: StoryDirector) {
    this.root = document.createElement("div");
    this.root.className = "chapters";
    this.root.innerHTML = `
      <div class="chapters-panel" role="dialog" aria-label="Chapters">
        <div class="chapters-head"><h2>The Pond Papers</h2><button type="button" class="chapters-close" data-action="close">Back</button></div>
        <div class="chapters-body" data-id="body"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('[data-id="body"]') as HTMLElement;
    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-action="close"]') || target === this.root) return this.close();
      const button = target.closest<HTMLElement>("[data-chapter]");
      if (!button) return;
      const chapter = Number(button.dataset.chapter);
      const { save } = this.story;
      this.close();
      // The chapter the story is at goes on; any other one is played again on the side.
      if (chapter === save.chapter) this.onPlay(chapter, save.step, false);
      else this.onPlay(chapter, 0, true);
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
    this.story.refresh();
    this.render();
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".chapters-close"));
    this.body.scrollTop = 0;
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  private render(): void {
    const { save } = this.story;
    const rows = CHAPTERS.map((c, i) => {
      if (i > save.unlocked) {
        return `<li class="locked"><span class="chapter-day">?</span><span class="chapter-name"><b>Chapter ${c.number}</b><span>???</span></span></li>`;
      }
      const done = save.finished || i < save.unlocked;
      const current = i === save.chapter;
      const label = current && save.step > 0 ? "Continue" : done ? "Play again" : "Play";
      return `
        <li class="${done ? "done" : ""}">
          <span class="chapter-day">${escapeHtml(c.day)}</span>
          <span class="chapter-name"><b>${escapeHtml(c.title)}</b><span>Chapter ${c.number}, ${escapeHtml(c.place)}</span></span>
          <button type="button" data-chapter="${i}" class="${current ? "" : "secondary"}">${label}</button>
        </li>`;
    }).join("");
    const papers = CHAPTERS.filter((c, i) => c.paper && (save.finished || i < save.unlocked)).map((c) => c.paper && paperCard(c.paper, `${c.paper.title}, ${c.day}`)).join("");
    this.body.innerHTML = `
      <ol class="chapter-rows">${rows}</ol>
      <h3>In the nest</h3>
      ${papers ? `<div class="evidence-grid">${papers}</div>` : `<p class="chapters-empty">Nothing yet. The goose keeps its best papers here.</p>`}
    `;
  }
}
