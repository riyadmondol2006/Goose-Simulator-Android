import "./story.css";
import type { GuideLayer } from "./GuideLayer";

const READ_SPEED = 17; // characters per second (a calm reading speed while playing)
const MIN_SECONDS = 2.6;
const MAX_WAITING = 5; // when more is said than anybody can read, the oldest lines are dropped

// What the people and the narrator say while the game is played: one line at a time, in a card at the top (the same place as
// the tutorial card, which is gone by then). Lines wait for each other, so none is cut off.
export class StoryNote {
  private card: HTMLElement;
  private who: HTMLElement;
  private text: HTMLElement;
  private waiting: { who: string; text: string }[] = [];
  private left = 0; // seconds the current line stays

  constructor(layer: GuideLayer) {
    this.card = document.createElement("div");
    this.card.className = "story-note";
    this.card.setAttribute("role", "status");
    this.card.innerHTML = `<b class="story-note-who"></b><span class="story-note-text"></span>`;
    layer.stack.appendChild(this.card);
    this.who = this.card.querySelector(".story-note-who") as HTMLElement;
    this.text = this.card.querySelector(".story-note-text") as HTMLElement;
  }

  get busy(): boolean {
    return this.left > 0 || this.waiting.length > 0;
  }

  get shown(): string {
    return this.left > 0 ? this.text.textContent ?? "" : "";
  }

  say(who: string, text: string): void {
    this.waiting.push({ who, text });
    if (this.waiting.length > MAX_WAITING) this.waiting.shift();
  }

  clear(): void {
    this.waiting = [];
    this.left = 0;
    this.card.classList.remove("show");
  }

  // Call every frame while the game is played (so a line does not run out behind the pause menu).
  update(dt: number): void {
    if (this.left > 0) {
      this.left -= dt * (this.waiting.length > 1 ? 1.35 : 1); // a little brisker when more is waiting
      if (this.left > 0) return;
      if (this.waiting.length === 0) {
        this.card.classList.remove("show");
        return;
      }
    }
    const next = this.waiting.shift();
    if (!next) return;
    this.who.textContent = next.who;
    this.who.hidden = !next.who;
    this.card.classList.toggle("narrator", !next.who);
    this.text.textContent = next.text;
    this.left = Math.max(MIN_SECONDS, next.text.length / READ_SPEED + 0.8);
    this.card.classList.remove("show");
    void this.card.offsetWidth; // so the animation plays again
    this.card.classList.add("show");
  }
}
