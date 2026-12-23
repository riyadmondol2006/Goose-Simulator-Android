import "./menus.css";
import { Capacitor } from "@capacitor/core";
import type { Input } from "../core/Input";
import type { AudioManager } from "../core/AudioManager";
import type { GameFlow, GameState, RunStats } from "../game/GameFlow";
import { categoryIcon } from "./EndingsGallery";
import type { EndingCategory } from "../game/Endings";
import { escapeHtml } from "../utils/html";
import { readStored, writeStored } from "../utils/storage";

// What the results screen says about the ending of the run.
export interface ResultsEnding {
  number: number;
  title: string;
  category: EndingCategory;
  isNew: boolean;
  collected: number;
  total: number;
  closeTo: string[]; // the gallery hints of endings the day was close to (their titles stay hidden)
}

const BEST_KEY = "goose.best";

// Safari (iPads) only has the prefixed fullscreen functions.
type FullscreenDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

// The main menu, the pause menu and the results screen, as plain HTML over the canvas.
// They show and hide themselves when the GameFlow state changes.
export class Menus {
  private main: HTMLElement;
  private pause: HTMLElement;
  private complete: HTMLElement;
  private hint: HTMLElement;
  private soundButtons: HTMLButtonElement[] = [];
  private fullscreenButtons: HTMLButtonElement[] = [];
  private bestLabel: HTMLElement;
  private resultsBody: HTMLElement;
  private resultsTitle: HTMLElement;
  private endingsButtons: HTMLButtonElement[] = [];
  // Set by the scene: what the Wardrobe, Prank book, How to play and Endings buttons do.
  onWardrobe: () => void = () => {};
  onPrankBook: () => void = () => {};
  onHowTo: () => void = () => {};
  onEndings: () => void = () => {};
  onStory: () => void = () => {}; // Story / Continue
  onChapters: () => void = () => {};
  onSettings: () => void = () => {};
  onAbout: () => void = () => {};
  // The Restart button. Free roam starts over on the main menu; the story starts the chapter again (set by the scene).
  onRestart: () => void = () => window.location.reload();

  constructor(
    private flow: GameFlow,
    private input: Input,
    private audio: AudioManager,
  ) {
    this.main = this.panel("main", `
      <h1>Goose Simulator</h1>
      <div class="tagline">Be a goose. Cause chaos. Do not get caught.</div>
      <button data-action="story" class="story-button"><span data-id="storyLabel">Play the story</span><small data-id="storyChapter"></small></button>
      <button data-action="play" class="roam-button">Free roam</button>
      <div class="menu-more">
        <button data-action="chapters" class="secondary">Chapters</button>
        <button data-action="endings" class="secondary">Endings</button>
        <button data-action="wardrobe" class="secondary">Wardrobe</button>
        <button data-action="howto" class="secondary">How to play</button>
        <button data-action="settings" class="secondary">Settings</button>
        <button data-action="about" class="secondary">About</button>
        <button data-action="sound" class="secondary"></button>
        <button data-action="fullscreen" class="secondary"></button>
      </div>
      <div class="touch-help">
        <b>Left thumb</b> move (push far to run) &nbsp; <b>Right thumb</b> look<br />
        <b>HONK</b> tap, or hold for a long honk &nbsp; <b>JUMP</b> <b>FLAP</b> <b>GRAB</b><br />
        <b>SNEAK</b> stealth &nbsp; <b>VOICE</b> honk voice &nbsp; tap the little map to enlarge it<br />
        Tap <b>?</b> next to your goal for a hint
      </div>
      <div class="controls">
        <b>W</b><b>A</b><b>S</b><b>D</b> move &nbsp; <b>Shift</b> run &nbsp; <b>Space</b> jump &nbsp; <b>Mouse</b> look<br />
        <b>H</b> / left click honk (hold for a long one) &nbsp; <b>Q</b> honk voice &nbsp; <b>C</b> sneak<br />
        <b>F</b> flap wings &nbsp; <b>E</b> grab / drop &nbsp; <b>M</b> map &nbsp; <b>Esc</b> pause<br />
        <b>G</b> hint &nbsp; <b>T</b> next goal
      </div>
      <div class="best" data-id="best"></div>
      <div class="footer">Made with Babylon.js</div>
    `);

    this.pause = this.panel("dim", `
      <h2>Paused</h2>
      <button data-action="resume">Resume</button>
      <div class="menu-more">
        <button data-action="prankbook" class="secondary">Prank book</button>
        <button data-action="endings" class="secondary">Endings</button>
        <button data-action="howto" class="secondary">How to play</button>
        <button data-action="settings" class="secondary">Settings</button>
        <button data-action="sound" class="secondary"></button>
        <button data-action="fullscreen" class="secondary"></button>
        <button data-action="restart" class="secondary">Restart</button>
        <button data-action="mainmenu" class="secondary">Main menu</button>
      </div>
    `);

    this.complete = this.panel("dim", `
      <h2 data-id="resultsTitle">All pranks done!</h2>
      <div data-id="results"></div>
      <button data-action="restart">Play again</button>
      <button data-action="endings" class="secondary" data-label="gallery">Endings gallery</button>
    `);

    this.hint = document.createElement("div");
    this.hint.id = "capture-hint";
    this.hint.textContent = "Click the game to capture the mouse";
    document.body.appendChild(this.hint);

    this.bestLabel = this.main.querySelector('[data-id="best"]') as HTMLElement;
    this.resultsBody = this.complete.querySelector('[data-id="results"]') as HTMLElement;
    this.resultsTitle = this.complete.querySelector('[data-id="resultsTitle"]') as HTMLElement;

    for (const root of [this.main, this.pause, this.complete]) {
      root.addEventListener("click", (event) => this.onClick(event));
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="sound"]')) this.soundButtons.push(button);
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="endings"]')) this.endingsButtons.push(button);
    }
    this.setStoryMode(false);
    this.refreshSoundButtons();
    this.refreshBest();
    this.setUpFullscreen();

    // Losing the mouse capture (Esc) while playing opens the pause menu.
    this.input.onLockChange = () => {
      if (this.flow.playing && !this.input.isLocked) this.flow.pause();
      // (Paused in the very moment the mouse was being captured: the menu needs the cursor back.)
      if (!this.flow.playing && this.input.isLocked) document.exitPointerLock();
      this.refreshHint();
    };

    // Esc is swallowed by the browser while the mouse is captured, but works when it is not. P always works.
    window.addEventListener("keydown", (event) => {
      if (event.code === "KeyP" || event.code === "Escape") {
        if (this.flow.playing) this.flow.pause();
      }
    });

    // Switching to another tab pauses too.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.flow.pause();
    });

    this.flow.onChange.add((state) => this.show(state));
    this.show(this.flow.state);
  }

  // Remembers the best score between visits. Returns true if `score` is a new record.
  static saveBest(score: number): boolean {
    const old = Menus.readBest();
    if (score <= old) return false;
    writeStored(BEST_KEY, String(score));
    return true;
  }

  private static readBest(): number {
    return Number(readStored(BEST_KEY)) || 0;
  }

  // "Endings 7/30" on the main menu and the pause menu.
  setEndingsCount(count: number, total: number): void {
    for (const button of this.endingsButtons) {
      if (!button.dataset.label) button.textContent = `Endings ${count}/${total}`;
    }
  }

  // The story button: where it goes on ("Continue the story", "Chapter Three: ..."), and whether there are chapters to pick.
  setStory(label: string, chapter: string, hasChapters: boolean): void {
    (this.main.querySelector('[data-id="storyLabel"]') as HTMLElement).textContent = label;
    (this.main.querySelector('[data-id="storyChapter"]') as HTMLElement).textContent = chapter;
    (this.main.querySelector('[data-action="chapters"]') as HTMLElement).hidden = !hasChapters;
  }

  // The pause menu in the story: "Restart chapter", and a way back to the main menu. (Free roam's Restart already goes there.)
  setStoryMode(on: boolean): void {
    (this.pause.querySelector('[data-action="restart"]') as HTMLElement).textContent = on ? "Restart chapter" : "Restart";
    (this.pause.querySelector('[data-action="mainmenu"]') as HTMLElement).hidden = !on;
    (this.pause.querySelector('[data-action="endings"]') as HTMLElement).hidden = on; // (the 30 endings belong to free roam)
  }

  // Fills the results screen. Call before the "complete" state is shown. `ending` is the ending of the run (the title,
  // how many endings are collected, and hints of the ones the day was close to).
  setResults(stats: RunStats, newBest: boolean, ending: ResultsEnding | null = null): void {
    this.resultsTitle.textContent = ending ? ending.title : "All pranks done!";
    const minutes = Math.floor(stats.time / 60);
    const seconds = String(Math.floor(stats.time % 60)).padStart(2, "0");
    this.resultsBody.innerHTML = `
      <div class="stats">
        <span class="big">${stats.score}</span>
        <span>Pranks</span><span>${stats.pranksDone} / ${stats.pranksTotal}</span>
        <span>Prank points</span><span>${stats.prankPoints}</span>
        <span>Best prank chain</span><span>x${stats.bestChain}</span>
        <span>Best combo</span><span>${stats.bestCombo} in a row</span>
        <span>Times caught</span><span>${stats.timesCaught}</span>
        <span>Time</span><span>${minutes}:${seconds}</span>
      </div>
      ${newBest ? '<div class="new-best">New best score!</div>' : `<div class="best">Best: ${Menus.readBest()}</div>`}
      ${ending ? endingBlock(ending) : ""}
    `;
    this.refreshBest();
  }

  // ---------- Internals ----------

  // The content sits in an inner box that centers itself with auto margins: that centers short menus, but lets
  // tall ones (a phone turned sideways) scroll with every part reachable.
  private panel(kind: string, html: string): HTMLElement {
    const element = document.createElement("div");
    element.className = `menu ${kind}`;
    element.innerHTML = `<div class="menu-inner">${html}</div>`;
    document.body.appendChild(element);
    return element;
  }

  private onClick(event: Event): void {
    const button = (event.target as HTMLElement).closest("button");
    if (!button) return;
    button.blur(); // otherwise pressing Space later would "click" this button again

    switch (button.dataset.action) {
      case "play":
        this.flow.start();
        this.input.capture(); // allowed here, because we are inside a click
        break;
      case "resume":
        this.flow.resume();
        this.input.capture();
        break;
      case "wardrobe":
        this.onWardrobe();
        break;
      case "prankbook":
        this.onPrankBook();
        break;
      case "endings":
        this.onEndings();
        break;
      case "howto":
        this.onHowTo();
        break;
      case "sound":
        this.audio.setMuted(!this.audio.muted);
        this.refreshSoundButtons();
        break;
      case "fullscreen":
        this.toggleFullscreen();
        break;
      case "story":
        this.onStory();
        break;
      case "chapters":
        this.onChapters();
        break;
      case "about":
        this.onAbout();
        break;
      case "settings":
        this.onSettings();
        break;
      case "restart":
        // The simplest clean reset: reload the page (the game files are cached, so it is quick).
        this.onRestart();
        break;
      case "mainmenu":
        window.location.reload();
        break;
    }
  }

  // The main menu steps aside while the wardrobe is open, so the goose can be seen.
  setMainAway(away: boolean): void {
    this.main.classList.toggle("away", away);
  }

  private show(state: GameState): void {
    this.main.classList.toggle("show", state === "menu");
    this.pause.classList.toggle("show", state === "paused");
    this.complete.classList.toggle("show", state === "complete");

    // Menus need the real mouse cursor.
    if (state !== "playing" && document.pointerLockElement) document.exitPointerLock();
    this.refreshHint();
  }

  private refreshHint(): void {
    this.hint.classList.toggle("show", this.flow.playing && !this.input.isLocked && !this.input.touchMode);
  }

  private refreshSoundButtons(): void {
    for (const button of this.soundButtons) button.textContent = this.audio.muted ? "Sound: off" : "Sound: on";
  }

  // The fullscreen button only exists where the browser can do fullscreen (iPhones cannot) and shows on touch screens
  // (CSS). Phones then play without the browser bars.
  private setUpFullscreen(): void {
    for (const root of [this.main, this.pause]) {
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="fullscreen"]')) this.fullscreenButtons.push(button);
    }
    const doc = document as FullscreenDocument;
    if (Capacitor.isNativePlatform() || !(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled)) { // (the app is always fullscreen)
      for (const button of this.fullscreenButtons) button.remove();
      this.fullscreenButtons = [];
      return;
    }
    const refresh = () => {
      const label = (doc.fullscreenElement ?? doc.webkitFullscreenElement) ? "Exit fullscreen" : "Fullscreen";
      for (const button of this.fullscreenButtons) button.textContent = label;
    };
    document.addEventListener("fullscreenchange", refresh);
    document.addEventListener("webkitfullscreenchange", refresh);
    refresh();
  }

  private toggleFullscreen(): void {
    const doc = document as FullscreenDocument;
    const page = document.documentElement as FullscreenElement;
    if (doc.fullscreenElement ?? doc.webkitFullscreenElement) {
      void (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc);
      return;
    }
    const request = page.requestFullscreen ?? page.webkitRequestFullscreen;
    // A phone held sideways stays sideways (turning it while playing would otherwise rearrange everything).
    // Locking the orientation does not work in every browser; that is fine.
    const landscape = window.matchMedia("(orientation: landscape)").matches;
    Promise.resolve(request?.call(page))
      .then(() => (landscape ? (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape") : undefined))
      .catch(() => {});
  }

  private refreshBest(): void {
    const best = Menus.readBest();
    this.bestLabel.textContent = best > 0 ? `Best chaos score: ${best}` : "";
  }
}

// The part of the results screen about the ending: which one it was, how many are collected, and teasers.
function endingBlock(e: ResultsEnding): string {
  const close = e.closeTo.length
    ? `<div class="ending-close"><b>You were close to: ???</b><ul>${e.closeTo.map((hint) => `<li>${escapeHtml(hint)}</li>`).join("")}</ul></div>`
    : "";
  return `
    <div class="ending-result" data-category="${e.category}">
      <div class="ending-result-tag">${categoryIcon(e.category)} ${e.isNew ? "New ending" : "Ending"} ${e.number} of ${e.total}</div>
      <div class="ending-result-title">${escapeHtml(e.title)}</div>
      <div class="ending-result-count">Endings collected ${e.collected}/${e.total}</div>
      ${close}
    </div>`;
}
