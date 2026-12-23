import "./hud.css";
import type { ChaosSystem } from "../game/ChaosSystem";
import type { Task } from "../game/TaskManager";
import type { GameClock } from "../game/GameClock";
import { districtById, DistrictId } from "../world/Layout";

const LIST_OPEN_TIME = 10000; // milliseconds the phone prank list stays open after a tap

// The list of a story chapter: its name and its steps.
export interface StoryList {
  heading: string; // "Chapter 1"
  title: string;
  steps: { title: string; done: boolean }[];
}

// The on-screen display, made of plain HTML on top of the game canvas:
// the prank list of the current neighborhood (top left), a column on the top right (chaos score,
// combo meter, clock, status tags and the minimap), popups, and banners.
export class Hud {
  private taskTitle: HTMLElement;
  private taskList: HTMLElement;
  private scoreValue: HTMLElement;
  private comboLabel: HTMLElement;
  private comboBar: HTMLElement;
  private popups: HTMLElement;
  private banner: HTMLElement;
  private root: HTMLElement;
  private bannerTimeout = 0;
  private clockValue: HTMLElement;
  private eye: HTMLElement;
  private eyeLabel: HTMLElement;
  private sneakTag: HTMLElement;
  private chainTag: HTMLElement;
  private chainText: HTMLElement;
  private chainBar: HTMLElement;
  private districtBanner: HTMLElement;
  private districtTimeout = 0;
  private listTimeout = 0;
  // Where the minimap puts its canvas (see Minimap.ts).
  readonly minimapSlot: HTMLElement;
  private tasks: Task[] = [];
  private district: DistrictId = "village";
  private story: StoryList | null = null; // the story's to-do list, shown instead of the pranks

  // What is currently on screen, so we only touch the page when something changed.
  private shown = { score: -1, combo: -1, percent: -1, chain: -1, chainPercent: -1, eye: "", sneaking: false };

  constructor() {
    const root = document.createElement("div");
    root.id = "hud";
    root.innerHTML = `
      <div class="hud-tasks">
        <div class="hud-title" data-id="taskTitle"></div>
        <ul data-id="taskList"></ul>
      </div>
      <div class="hud-right">
        <div class="hud-chaos">
          <div class="hud-chaos-label">CHAOS</div>
          <div class="hud-score" data-id="score">0</div>
          <div class="hud-combo-label" data-id="comboLabel"></div>
          <div class="hud-combo-track"><div class="hud-combo-bar" data-id="comboBar"></div></div>
        </div>
        <div class="hud-clock" data-id="clock"></div>
        <div class="hud-status">
          <div class="hud-tag hud-sneak" data-id="sneak">SNEAKING</div>
          <div class="hud-tag hud-chain" data-id="chain">
            <span data-id="chainText"></span>
            <div class="hud-chain-track"><div class="hud-chain-bar" data-id="chainBar"></div></div>
          </div>
          <div class="hud-eye" data-id="eye" data-level="closed" title="How noticed you are">
            <svg class="hud-eye-svg" viewBox="0 0 32 20" aria-hidden="true">
              <g class="hud-eye-shape">
                <path class="hud-eye-white" d="M2 10 Q16 -3 30 10 Q16 23 2 10 Z" />
                <circle class="hud-eye-pupil" cx="16" cy="10" r="4.6" />
              </g>
              <path class="hud-eye-lid" d="M2 10 Q16 15 30 10" />
            </svg>
            <span class="hud-eye-label" data-id="eyeLabel">UNSEEN</span>
          </div>
        </div>
        <div class="hud-minimap-slot" data-id="minimapSlot"></div>
      </div>
      <div class="hud-popups" data-id="popups"></div>
      <div class="hud-district" data-id="districtBanner"></div>
      <div class="hud-banner" data-id="banner"></div>
    `;
    document.body.appendChild(root);
    this.root = root;

    const get = (id: string) => root.querySelector(`[data-id="${id}"]`) as HTMLElement;
    this.taskTitle = get("taskTitle");
    this.taskList = get("taskList");
    this.scoreValue = get("score");
    this.comboLabel = get("comboLabel");
    this.comboBar = get("comboBar");
    this.popups = get("popups");
    this.banner = get("banner");
    this.clockValue = get("clock");
    this.eye = get("eye");
    this.eyeLabel = get("eyeLabel");
    this.sneakTag = get("sneak");
    this.chainTag = get("chain");
    this.chainText = get("chainText");
    this.chainBar = get("chainBar");
    this.districtBanner = get("districtBanner");
    this.minimapSlot = get("minimapSlot");

    // On phones the prank list is a small chip (see hud.css). Tapping it opens the list, and it closes again after a
    // while so it does not cover the view. On a big screen the list is always open and this does nothing.
    const list = root.querySelector(".hud-tasks") as HTMLElement;
    list.addEventListener("click", () => {
      window.clearTimeout(this.listTimeout);
      if (list.classList.toggle("open")) this.listTimeout = window.setTimeout(() => list.classList.remove("open"), LIST_OPEN_TIME);
    });
  }

  // The "SNEAKING" tag (shown while the goose sneaks).
  setSneaking(sneaking: boolean): void {
    if (sneaking === this.shown.sneaking) return;
    this.shown.sneaking = sneaking;
    this.sneakTag.classList.toggle("show", sneaking);
  }

  // The eye: how noticed the goose is, from 0 (nobody sees it) to 1 (somebody is about to chase).
  setEye(noticed: number): void {
    const level = noticed < 0.12 ? "closed" : noticed < 0.55 ? "half" : "open";
    if (level === this.shown.eye) return;
    this.shown.eye = level;
    this.eye.dataset.level = level;
    this.eyeLabel.textContent = level === "closed" ? "UNSEEN" : level === "half" ? "NOTICED" : "SPOTTED";
  }

  // A small "Now entering Downtown" message that fades after about two seconds.
  showDistrict(name: string): void {
    const small = document.createElement("span");
    small.textContent = "Now entering";
    const big = document.createElement("b");
    big.textContent = name;
    this.districtBanner.replaceChildren(small, big);
    this.districtBanner.classList.remove("show");
    void this.districtBanner.offsetWidth; // so the animation plays again
    this.districtBanner.classList.add("show");
    window.clearTimeout(this.districtTimeout);
    this.districtTimeout = window.setTimeout(() => this.districtBanner.classList.remove("show"), 2300);
  }

  // The goose walked into another neighborhood: show that neighborhood's pranks.
  setDistrict(district: DistrictId): void {
    if (district === this.district) return;
    this.district = district;
    this.renderTasks();
  }

  hideBanner(): void {
    window.clearTimeout(this.bannerTimeout);
    this.banner.classList.remove("show");
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "" : "none";
  }

  // Redraws the prank list. Only the pranks of the current neighborhood are listed.
  setTasks(tasks: Task[]): void {
    this.tasks = tasks;
    this.renderTasks();
  }

  // Story mode: the to-do list of the chapter takes the place of the prank list.
  setStory(story: StoryList | null): void {
    this.story = story;
    this.renderTasks();
  }

  private renderStory(story: StoryList): void {
    const name = document.createElement("span");
    name.className = "hud-district-name";
    name.textContent = story.heading.toUpperCase();
    const count = document.createElement("span");
    count.className = "hud-district-count";
    count.textContent = `${story.steps.filter((s) => s.done).length}/${story.steps.length}`;
    const total = document.createElement("div");
    total.className = "hud-total";
    total.textContent = story.title;
    this.taskTitle.replaceChildren(name, count, total);
    // Steps that are still to come stay a surprise: only the finished ones and the current one are listed.
    const current = story.steps.findIndex((s) => !s.done);
    const shown = current < 0 ? story.steps : story.steps.slice(0, current + 1);
    this.taskList.replaceChildren(
      ...shown.map((step) => {
        const item = document.createElement("li");
        if (step.done) item.className = "done";
        item.textContent = `${step.done ? "✔" : "○"} ${step.title}`;
        return item;
      }),
    );
  }

  private renderTasks(): void {
    if (this.story) {
      this.renderStory(this.story);
      return;
    }
    const tasks = this.tasks;
    const done = tasks.filter((task) => task.done).length;
    const here = tasks.filter((task) => task.district === this.district);
    const hereDone = here.filter((task) => task.done).length;
    const name = document.createElement("span");
    name.className = "hud-district-name";
    name.textContent = districtById(this.district).name.toUpperCase();
    const count = document.createElement("span");
    count.className = "hud-district-count";
    count.textContent = `${hereDone}/${here.length}`;
    const total = document.createElement("div");
    total.className = "hud-total";
    total.textContent = `All pranks ${done}/${tasks.length}`;
    this.taskTitle.replaceChildren(name, count, total);

    this.taskList.replaceChildren(
      ...here.map((task) => {
        const item = document.createElement("li");
        if (task.done) item.className = "done";
        const counter = task.target > 1 && !task.done ? ` (${task.progress}/${task.target})` : "";
        item.textContent = `${task.done ? "✔" : "○"} ${task.title}${counter}`;
        return item;
      }),
    );
  }

  // Call every frame. Updates the score, the combo meter and the clock.
  update(chaos: ChaosSystem, clock?: GameClock): void {
    if (clock) {
      const label = clock.label;
      if (label !== this.clockValue.textContent) this.clockValue.textContent = label;
    }

    if (chaos.score !== this.shown.score) {
      this.shown.score = chaos.score;
      this.scoreValue.textContent = String(chaos.score);
    }

    const combo = chaos.combo;
    if (combo !== this.shown.combo) {
      this.shown.combo = combo;
      this.comboLabel.textContent = combo > 0 ? `COMBO x${chaos.multiplier}  (${combo} in a row)` : "";
    }

    const percent = Math.round(chaos.comboFraction * 100);
    if (percent !== this.shown.percent) {
      this.shown.percent = percent;
      this.comboBar.style.width = `${percent}%`;
    }

    // The prank chain: only shown when two or more pranks were chained.
    const chain = chaos.chain;
    if (chain !== this.shown.chain) {
      this.shown.chain = chain;
      this.chainTag.classList.toggle("show", chain >= 2);
      this.chainText.textContent = `PRANK CHAIN x${chain}`;
    }
    const chainPercent = Math.round(chaos.chainFraction * 50) * 2; // steps of 2%, so it is not rewritten every frame
    if (chainPercent !== this.shown.chainPercent) {
      this.shown.chainPercent = chainPercent;
      this.chainBar.style.width = `${chainPercent}%`;
    }
  }

  // A short message that floats up and fades, like "+10 Honk".
  popup(text: string, big = false): void {
    const element = document.createElement("div");
    element.className = big ? "hud-popup big" : "hud-popup";
    element.textContent = text;
    this.popups.appendChild(element);

    while (this.popups.childElementCount > 6) this.popups.firstElementChild?.remove();
    window.setTimeout(() => element.remove(), 1700);
  }

  // A big message in the middle of the screen.
  showBanner(title: string, subtitle: string): void {
    const titleElement = document.createElement("div");
    titleElement.className = "hud-banner-title";
    titleElement.textContent = title;
    const subtitleElement = document.createElement("div");
    subtitleElement.className = "hud-banner-sub";
    subtitleElement.textContent = subtitle;
    this.banner.replaceChildren(titleElement, subtitleElement);

    // Remove and re-add the class so the pop-in animation plays again.
    this.banner.classList.remove("show");
    void this.banner.offsetWidth;
    this.banner.classList.add("show");

    window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => this.banner.classList.remove("show"), 6000);
  }
}
