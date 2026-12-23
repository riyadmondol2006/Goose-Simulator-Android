import "./endings.css";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Input } from "../core/Input";
import type { Controls } from "../game/Controls";
import { EndingDef, TOTAL_ENDINGS } from "../game/Endings";
import type { EndingDirector, UnlockEvent } from "../game/EndingDirector";
import type { GameContext } from "../game/GameContext";
import type { GameFlow } from "../game/GameFlow";

const TOAST_SECONDS = 3.4;

// The small pieces of the endings on top of the game:
//  - a toast "ENDING UNLOCKED: <title> (n/30)" the moment an ending is collected,
//  - the offer panel "Watch ending / Keep playing" (the game is stopped while it is open; keys Enter and Esc, or tap),
//  - the "Sleep (end the day)" button that shows while the goose stands in the nest (after 5 minutes of play),
//  - the "Nest" label over the nest.
// The mouse is captured while playing, so the offer releases it (see Menus.show) and its buttons can be clicked.
export class EndingOffer {
  private toast: HTMLElement;
  private panel: HTMLElement;
  private sleep: HTMLButtonElement;
  private sleepKey: HTMLElement;
  private nestLabel: HTMLElement;
  private toastTimer = 0; // a window.setTimeout handle (toasts keep their time while the game is stopped)
  private sleepShown = false;
  private shownKey = "";

  constructor(
    ctx: GameContext,
    private director: EndingDirector,
    flow: GameFlow,
    private input: Input,
    private controls: Controls,
  ) {
    const touch = controls.touch;

    this.toast = document.createElement("div");
    this.toast.className = "ending-toast";
    this.toast.setAttribute("role", "status");
    document.body.appendChild(this.toast);

    this.panel = document.createElement("div");
    this.panel.className = "ending-offer";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-label", "Ending");
    this.panel.innerHTML = `
      <div class="ending-offer-card">
        <div class="ending-offer-tag" data-id="tag"></div>
        <div class="ending-offer-title" data-id="title"></div>
        <div class="ending-offer-note">The game is paused.</div>
        <div class="ending-offer-buttons">
          <button type="button" class="ending-watch" data-action="watch">Watch ending${touch ? "" : ' <span class="key">Enter</span>'}</button>
          <button type="button" class="ending-keep" data-action="keep">Keep playing${touch ? "" : ' <span class="key">Esc</span>'}</button>
        </div>
      </div>
    `;
    document.body.appendChild(this.panel);

    this.sleep = document.createElement("button");
    this.sleep.type = "button";
    this.sleep.className = "ending-sleep";
    this.sleep.innerHTML = `<span class="key"></span><span class="ending-sleep-text">Sleep (end the day)</span>`;
    this.sleepKey = this.sleep.querySelector(".key") as HTMLElement;
    document.body.appendChild(this.sleep);

    // The label over the nest (it follows the nest in the world, see WorldLabels).
    const node = new TransformNode("nestLabelNode", ctx.scene);
    node.position.set(ctx.facts.nest.x, 0, ctx.facts.nest.z);
    this.nestLabel = document.createElement("div");
    this.nestLabel.className = "nest-label";
    this.nestLabel.textContent = "Nest";
    ctx.labels.track(node, this.nestLabel, 1.5);

    this.panel.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (!button) return;
      button.blur(); // otherwise pressing Space later would "click" this button again
      if (button.dataset.action === "watch") this.watch();
      else this.keep();
    });
    this.sleep.addEventListener("click", () => {
      this.sleep.blur();
      this.director.endDay("nest");
    });

    // Enter watches, Esc keeps playing. (Menus' own Esc handler is registered first: it only pauses while playing, and this
    // press changes the state afterwards, so Esc cannot also open the pause menu.)
    window.addEventListener("keydown", (event) => {
      if (!director.offerOpen || event.repeat) return;
      if (event.code === "Enter" || event.code === "NumpadEnter") {
        event.preventDefault();
        this.watch();
      } else if (event.code === "Escape") {
        event.preventDefault();
        this.keep();
      }
    });

    director.onUnlock.add((event) => this.showToast(event));
    director.onOffer.add((ending) => this.show(ending));
    flow.onChange.add((state) => {
      this.panel.classList.toggle("show", state === "offer");
      this.nestLabel.style.visibility = state === "playing" ? "" : "hidden"; // (WorldLabels owns its display)
      if (state !== "playing") this.setSleepVisible(false);
      if (state === "ending" || state === "menu" || state === "complete") this.clearToasts();
    });
    this.nestLabel.style.visibility = "hidden"; // the game starts on the main menu
  }

  get offerVisible(): boolean {
    return this.panel.classList.contains("show");
  }

  get sleepVisible(): boolean {
    return this.sleepShown;
  }

  // Call every frame while the game is played (the sleep button).
  update(): void {
    const can = this.director.canSleep;
    this.setSleepVisible(can);
    if (can) {
      const key = this.controls.touch ? "" : this.director.sleepKey;
      if (key !== this.shownKey) {
        this.shownKey = key;
        this.sleepKey.textContent = key;
        this.sleepKey.hidden = !key;
      }
    }
  }

  // ---------- Internals ----------

  private watch(): void {
    if (!this.director.offerOpen) return;
    this.director.watch();
  }

  private keep(): void {
    if (!this.director.offerOpen) return;
    this.director.keep();
    this.input.capture(); // (works when this was a click or a key press; otherwise the "click to capture" hint shows)
  }

  private show(ending: EndingDef): void {
    const text = (id: string) => this.panel.querySelector(`[data-id="${id}"]`) as HTMLElement;
    text("tag").textContent = `Ending ${ending.number} of ${TOTAL_ENDINGS}`;
    text("title").textContent = ending.title;
    this.panel.classList.add("show");
  }

  private setSleepVisible(visible: boolean): void {
    if (visible === this.sleepShown) return;
    this.sleepShown = visible;
    this.sleep.classList.toggle("show", visible);
    document.documentElement.classList.toggle("sleep-open", visible); // (see endings.css: one-time tips make room)
    this.shownKey = "\0";
  }

  // The newest ending replaces the toast on screen (a day can unlock two at once: the later one is the bigger).
  private showToast(event: UnlockEvent): void {
    const head = event.isNew ? "ENDING UNLOCKED" : "ENDING REACHED";
    this.toast.textContent = `${head}: ${event.ending.title} (${event.count}/${TOTAL_ENDINGS})`;
    this.toast.classList.remove("show");
    void this.toast.offsetWidth; // so the animation plays again
    this.toast.classList.add("show");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove("show"), TOAST_SECONDS * 1000);
  }

  private clearToasts(): void {
    window.clearTimeout(this.toastTimer);
    this.toast.classList.remove("show");
  }
}
