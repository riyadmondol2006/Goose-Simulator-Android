import "./coach.css";
import type { Controls } from "../game/Controls";
import type { ContextPrompts, Prompt } from "../game/ContextPrompts";
import type { Tutorial } from "../game/Tutorial";
import type { GuideLayer } from "./GuideLayer";

// The tutorial card (a small, non-blocking card with the current step, progress dots and Skip / Next) and the hint
// bubble at the bottom ("E Grab apple"). Neither blocks the game: the layer ignores clicks, only the two buttons of
// the card take them. On a keyboard the mouse is captured while playing, so the buttons have keys too (N and K).
export class Coach {
  private card: HTMLElement;
  private tick: HTMLElement;
  private word: HTMLElement;
  private count: HTMLElement;
  private title: HTMLElement;
  private line: HTMLElement;
  private dots: HTMLElement;
  private skip: HTMLButtonElement;
  private next: HTMLButtonElement;
  private bubble: HTMLElement;
  private bubbleKey: HTMLElement;
  private bubbleText: HTMLElement;
  private shownStep = -1;

  constructor(
    layer: GuideLayer,
    private tutorial: Tutorial,
    prompts: ContextPrompts,
    controls: Controls,
  ) {
    this.card = document.createElement("div");
    this.card.className = "coach";
    this.card.innerHTML = `
      <div class="coach-head">
        <span class="coach-tick" data-id="tick"></span>
        <span class="coach-tag"><span class="coach-word" data-id="word"></span><span data-id="count"></span></span>
        <span class="coach-dots" data-id="dots"></span>
      </div>
      <div class="coach-title" data-id="title"></div>
      <div class="coach-line" data-id="line"></div>
      <div class="coach-buttons">
        <button type="button" class="coach-skip" data-id="skip">Skip<span class="coach-more"> tutorial</span>${controls.touch ? "" : " (K)"}</button>
        <button type="button" class="coach-next" data-id="next">Next${controls.touch ? "" : " (N)"} &#9656;</button>
      </div>
    `;
    layer.stack.appendChild(this.card);
    const get = <T extends HTMLElement>(id: string) => this.card.querySelector(`[data-id="${id}"]`) as T;
    this.tick = get("tick");
    this.word = get("word");
    this.count = get("count");
    this.title = get("title");
    this.line = get("line");
    this.dots = get("dots");
    this.skip = get("skip");
    this.next = get("next");

    this.bubble = document.createElement("div");
    this.bubble.className = "prompt";
    this.bubble.innerHTML = `<span class="prompt-key" data-id="key"></span><span class="prompt-text" data-id="text"></span>`;
    layer.root.appendChild(this.bubble);
    this.bubbleKey = this.bubble.querySelector('[data-id="key"]') as HTMLElement;
    this.bubbleText = this.bubble.querySelector('[data-id="text"]') as HTMLElement;

    this.skip.addEventListener("click", () => tutorial.skip());
    this.next.addEventListener("click", () => tutorial.next());

    tutorial.onChange.add(() => this.renderCard());
    prompts.onChange.add((prompt) => this.renderPrompt(prompt));
    this.renderCard();
    this.renderPrompt(null);
  }

  // The card is showing (for tests).
  get cardVisible(): boolean {
    return this.card.classList.contains("show");
  }

  private renderCard(): void {
    const t = this.tutorial;
    this.card.classList.toggle("show", t.active);
    if (!t.active) return;

    const finished = t.phase === "finished";
    const success = t.phase === "success";
    this.card.dataset.phase = t.phase;
    this.word.textContent = finished ? "TUTORIAL COMPLETE" : "TUTORIAL ";
    this.count.textContent = finished ? "" : `${t.index + 1}/${t.stepCount}`;
    this.title.textContent = t.title;
    this.line.textContent = t.line;
    this.tick.textContent = finished || success ? "✔" : String(t.index + 1);

    // One dot per step: filled when done, ringed for the current step.
    if (this.dots.childElementCount !== t.stepCount) {
      this.dots.replaceChildren(...Array.from({ length: t.stepCount }, () => document.createElement("i")));
    }
    Array.from(this.dots.children).forEach((dot, i) => {
      dot.classList.toggle("done", finished || i < t.index || (i === t.index && success));
      dot.classList.toggle("current", !finished && i === t.index);
    });

    this.skip.hidden = finished;
    this.next.hidden = finished || success;

    // A new step slides in (the class is removed and added again so the animation plays again).
    if (t.index !== this.shownStep || finished) {
      this.shownStep = finished ? -1 : t.index;
      this.card.classList.remove("enter");
      void this.card.offsetWidth;
      this.card.classList.add("enter");
    }
  }

  private renderPrompt(prompt: Prompt | null): void {
    this.bubble.classList.toggle("show", !!prompt);
    if (!prompt) return;
    this.bubble.dataset.kind = prompt.kind;
    this.bubbleKey.textContent = prompt.key ?? "";
    this.bubbleKey.hidden = !prompt.key;
    this.bubbleText.textContent = prompt.text;
  }
}
