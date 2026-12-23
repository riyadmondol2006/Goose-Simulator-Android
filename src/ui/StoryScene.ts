import "./story.css";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { HonkVoice } from "../core/AudioManager";
import type { FollowCamera } from "../core/FollowCamera";
import type { Input } from "../core/Input";
import type { Human, HumanBehavior } from "../entities/Human";
import type { GameContext } from "../game/GameContext";
import type { Chapter, News, PaperText, Shot } from "../game/story/Chapters";
import type { StoryWorld } from "../game/story/StoryWorld";
import { escapeHtml } from "../utils/html";

// The scenes of the story: letterbox bars, a camera that glides around a place in town, and a caption that is typed line by
// line. Space, Enter, a click or a tap goes on; Esc or the Skip button ends the scene. The newspaper after a chapter and the
// treaty at the end are pages on top of it. The game is stopped meanwhile (flow state "story"); this class borrows the
// follow camera and the goose, and only keeps the people near the camera moving.

const TYPE_SPEED = 46; // characters per second
const TITLE_SECONDS = 3;
const FADE_SECONDS = 0.45; // the picture dips to black between two shots
const PEOPLE_RANGE = 26; // people this close to the picture keep moving (breathing, turning)
const DRAW_RANGE = 70;
const GLIDE_SECONDS = 12; // the glide slows down and stops: whoever reads slowly does not end up looking at a tree
const PICTURE = 0.68; // the part of the screen's height that is free of bars and caption on a desktop screen
const TOO_CLOSE = 3.5; // people this close to the camera (or half as far as what it looks at) are left out of the picture
const CLOSE_UP = 5; // a camera nearer than this shows one person or thing

const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface SceneTitle {
  small: string; // "Chapter One"
  big: string;
  below: string; // "Monday"
}

export interface PageButton {
  label: string;
  action: () => void;
  secondary?: boolean;
}

export interface NewsPage {
  news: News;
  small: string[]; // the little notices (the last chapter has different ones for each ending)
  paper: PaperText | null;
  papers: string; // "1 of 6 papers in the nest"
  extra: string; // a line under the paper ("Unlocked: the mayor's hat")
  buttons: PageButton[];
}

// The goose only stands and breathes in the scenes: no keys.
const NO_INPUT = {
  stickX: 0,
  stickY: 0,
  stickActive: false,
  isDown: () => false,
  wasPressed: () => false,
  isMouseDown: () => false,
  wasMousePressed: () => false,
} as unknown as Input;

const STANDING_BY: HumanBehavior = { ignoresGoose: true, update: (h) => h.stop() };

export class StoryScene {
  active = false;

  private root: HTMLElement;
  private title: HTMLElement;
  private caption: HTMLElement;
  private who: HTMLElement;
  private typed: HTMLElement;
  private rest: HTMLElement;
  private live: HTMLElement;
  private skipButton: HTMLButtonElement;
  private page: HTMLElement;
  private fade: HTMLElement;

  private shots: Shot[] = [];
  private shot = -1;
  private line = 0;
  private chars = 0;
  private shotTime = 0;
  private titleLeft = 0;
  private fadeLeft = 0; // counts down while the picture is dark; the next shot starts in the middle
  private pending = -1;
  private world: StoryWorld | null = null;
  private onDone: () => void = () => {};
  private pageButtons: PageButton[] = [];
  private pagePrimary: PageButton | null = null;
  private forward = new Vector3(0, 0, 1);
  private right = new Vector3(1, 0, 0);
  private lift = 0; // how far above the middle of the screen the picture is centered (0..1), so the caption covers nothing
  private stepBack = 1; // ...and how much further away the camera stands when little of the screen is free
  private inTheWay = new Set<Human>(); // passers-by right in front of the camera

  constructor(
    private ctx: GameContext,
    private camera: FollowCamera,
    private input: Input,
    private voice: () => HonkVoice,
  ) {
    const touch = input.touchMode;
    this.root = document.createElement("div");
    this.root.className = "story-scene";
    this.root.innerHTML = `
      <div class="ss-bar top"></div>
      <div class="ss-bar bottom"></div>
      <div class="ss-fade"></div>
      <div class="ss-title"><span class="ss-title-small"></span><h2 class="ss-title-big"></h2><span class="ss-title-below"></span></div>
      <div class="ss-caption">
        <b class="ss-who"></b>
        <p class="ss-text" aria-hidden="true"><span class="ss-typed"></span><span class="ss-rest"></span></p>
        <span class="ss-next">${touch ? "Tap to go on" : "<b>Space</b> or click to go on"}</span>
      </div>
      <div class="ss-live" aria-live="polite"></div>
      <button type="button" class="ss-skip">Skip scene${touch ? "" : ' <span class="key">Esc</span>'}</button>
      <div class="ss-page" role="dialog" aria-modal="true"></div>
    `;
    document.body.appendChild(this.root);
    const get = (selector: string) => this.root.querySelector(selector) as HTMLElement;
    this.title = get(".ss-title");
    this.caption = get(".ss-caption");
    this.who = get(".ss-who");
    this.typed = get(".ss-typed");
    this.rest = get(".ss-rest");
    this.live = get(".ss-live");
    this.fade = get(".ss-fade");
    this.page = get(".ss-page");
    this.skipButton = get(".ss-skip") as HTMLButtonElement;

    this.skipButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.skipButton.blur();
      this.skip();
    });
    this.page.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (button) this.press(this.pageButtons[Number(button.dataset.index)]);
    });
    this.root.addEventListener("click", () => {
      if (!this.pageOpen) this.next();
    });
    window.addEventListener("resize", () => {
      if (this.active && !this.pageOpen) this.fitCaption();
    });
    window.addEventListener("keydown", (event) => {
      if (!this.active || event.repeat) return;
      if (event.code === "Escape") {
        if (!this.pageOpen) this.skip();
      } else if (["Space", "Enter", "NumpadEnter"].includes(event.code)) {
        // On a page, Enter or Space on a focused button is a normal click; otherwise Enter presses the main one.
        if (this.pageOpen) {
          if (document.activeElement instanceof HTMLButtonElement && this.page.contains(document.activeElement)) return;
          if (event.code !== "Space") this.press(this.pagePrimary ?? undefined);
          return;
        }
        event.preventDefault();
        this.next();
      }
    });
  }

  get pageOpen(): boolean {
    return this.page.classList.contains("show");
  }

  // What is on screen (for the tests).
  get captionText(): string {
    return this.typed.textContent ?? "";
  }

  // ---------- Playing ----------

  play(world: StoryWorld, shots: Shot[], onDone: () => void, title: SceneTitle | null = null): void {
    this.world = world;
    this.shots = shots;
    this.onDone = onDone;
    this.active = true;
    this.shot = -1;
    this.pending = -1;
    this.fadeLeft = 0;
    this.closePage();
    this.showDust(false);
    this.root.classList.add("show");
    this.root.classList.remove("titled");
    this.caption.classList.remove("show");
    this.titleLeft = 0;
    if (title) {
      this.titleLeft = TITLE_SECONDS;
      (this.title.querySelector(".ss-title-small") as HTMLElement).textContent = title.small;
      (this.title.querySelector(".ss-title-big") as HTMLElement).textContent = title.big;
      (this.title.querySelector(".ss-title-below") as HTMLElement).textContent = title.below;
      void this.root.offsetWidth;
      this.root.classList.add("titled");
      this.live.textContent = `${title.small}: ${title.big}`;
    }
    this.startShot(0);
  }

  // What is seen behind a page when no scene was playing.
  backdrop(world: StoryWorld, shot: Shot): void {
    this.world = world;
    this.shots = [shot];
    this.shot = 0;
    this.shotTime = 0;
    this.active = true;
    this.lift = 0;
    this.stepBack = 1;
    this.inTheWay.clear();
    this.showDust(false);
    this.setStage(shot, false);
  }

  // Space, Enter, a click or a tap: finish the line that is being typed, else the next line, else the next shot.
  next(): void {
    if (!this.active || this.pageOpen || this.fadeLeft > 0) return;
    if (this.titleLeft > 0) {
      this.titleLeft = 0;
      this.showLine();
      return;
    }
    const lines = this.shots[this.shot].lines;
    const text = lines[this.line]?.[1] ?? "";
    if (this.chars < text.length) {
      this.chars = text.length;
      this.drawLine();
      return;
    }
    if (this.line + 1 < lines.length) {
      this.line++;
      this.showLine();
    } else if (this.shot + 1 < this.shots.length) {
      this.caption.classList.remove("show");
      this.pending = this.shot + 1;
      this.fadeLeft = FADE_SECONDS;
      this.fade.classList.add("dark");
    } else {
      this.end();
    }
  }

  // Straight to the end of the scene. (Every shot still puts its people in place, so what comes next looks right.)
  skip(): void {
    if (!this.active || this.pageOpen) return;
    for (let i = Math.max(this.shot, this.pending - 1) + 1; i < this.shots.length; i++) this.setStage(this.shots[i], false);
    this.end();
  }

  // Closes everything and gives the camera back.
  close(): void {
    this.active = false;
    this.closePage();
    this.root.classList.remove("show", "titled");
    this.caption.classList.remove("show");
    this.fade.classList.remove("dark");
    this.live.textContent = "";
    this.showDust(true);
    this.input.endFrame(); // (the key that ended the scene is not also a jump)
    this.camera.snap();
  }

  // Call every frame while the flow state is "story".
  update(dt: number): void {
    if (!this.active) return;
    this.shotTime += dt;
    if (this.fadeLeft > 0) {
      this.fadeLeft -= dt;
      if (this.fadeLeft <= 0 && this.pending >= 0) {
        const shot = this.pending;
        this.pending = -1;
        this.startShot(shot);
        this.fade.classList.remove("dark");
      }
    } else if (this.titleLeft > 0) {
      this.titleLeft -= dt;
      if (this.titleLeft <= 0) this.showLine();
    } else if (!this.pageOpen) {
      const text = this.shots[this.shot]?.lines[this.line]?.[1] ?? "";
      if (this.chars < text.length) {
        this.chars = Math.min(text.length, this.chars + dt * TYPE_SPEED);
        this.drawLine();
      }
    }
    this.moveWorld(dt);
    this.moveCamera();
  }

  // ---------- Pages (the newspaper, the treaty) ----------

  showNews(p: NewsPage): void {
    const notices = p.small.map((text) => `<li>${escapeHtml(text)}</li>`).join("");
    this.openPage("news", `
      <article class="paper">
        <header class="paper-head"><span>${escapeHtml(p.news.day)}</span><h2>The Daily Crumb</h2><span>Price: one sandwich</span></header>
        <h3>${escapeHtml(p.news.headline)}</h3>
        <div class="paper-body">${p.news.body.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}</div>
        ${notices ? `<ul class="paper-small">${notices}</ul>` : ""}
      </article>
      ${p.paper ? paperCard(p.paper, p.papers) : ""}
      ${p.extra ? `<p class="page-extra">${escapeHtml(p.extra)}</p>` : ""}
      ${this.buttons(p.buttons)}
    `, p.news.headline);
  }

  showChoice(text: string[], choices: { label: string; note: string; action: () => void }[]): void {
    const [title, ...lines] = text;
    this.openPage("treaty", `
      <article class="paper treaty">
        <h3>${escapeHtml(title)}</h3>
        ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}
      </article>
      ${this.buttons(choices.map((c) => ({ label: `${c.label}|${c.note}`, action: c.action })))}
    `, title);
    this.pagePrimary = null; // a choice is never made by accident
  }

  private buttons(list: PageButton[]): string {
    this.pageButtons = list;
    this.pagePrimary = list[0] ?? null;
    const html = list.map((b, i) => {
      const [label, note] = b.label.split("|");
      return `<button type="button" data-index="${i}" class="${b.secondary ? "secondary" : ""}">${escapeHtml(label)}${note ? `<small>${escapeHtml(note)}</small>` : ""}</button>`;
    });
    return `<div class="page-buttons">${html.join("")}</div>`;
  }

  private press(button: PageButton | undefined): void {
    if (!button || !this.pageOpen) return;
    button.action();
  }

  private openPage(kind: string, html: string, label: string): void {
    this.active = true;
    this.root.classList.add("show");
    this.caption.classList.remove("show");
    this.page.innerHTML = `<div class="page-inner">${html}</div>`;
    this.page.dataset.kind = kind;
    this.page.setAttribute("aria-label", label);
    this.page.classList.add("show");
    this.root.classList.add("paged");
    this.page.scrollTop = 0;
    document.exitPointerLock?.();
  }

  private closePage(): void {
    this.page.classList.remove("show");
    this.root.classList.remove("paged");
    this.pageButtons = [];
    this.pagePrimary = null;
  }

  // ---------- Internals ----------

  private end(): void {
    const done = this.onDone;
    this.onDone = () => {};
    this.caption.classList.remove("show");
    this.fade.classList.remove("dark");
    this.titleLeft = 0;
    this.fadeLeft = 0;
    this.pending = -1;
    done();
  }

  private startShot(index: number): void {
    this.shot = index;
    this.line = 0;
    this.shotTime = 0;
    const shot = this.shots[index];
    if (!shot) return;
    this.setStage(shot, true);
    this.fitCaption();
    this.clearView(shot);
    if (this.titleLeft <= 0) this.showLine();
  }

  // The caption gets the size of the longest line of the shot (so it does not jump from line to line), and the picture is
  // centered in what is left of the screen above it.
  private fitCaption(): void {
    const lines = this.shots[this.shot]?.lines ?? [];
    if (lines.length === 0) return;
    this.caption.style.minHeight = "";
    let height = 0;
    for (const [who, text] of lines) {
      this.setSpeaker(who);
      this.typed.textContent = "";
      this.rest.textContent = text;
      height = Math.max(height, this.caption.offsetHeight);
    }
    this.caption.style.minHeight = `${height}px`;
    this.setSpeaker(lines[this.line]?.[0] ?? "");
    this.drawLine();
    const screen = Math.max(1, this.root.clientHeight);
    const top = (this.root.querySelector(".ss-bar.top") as HTMLElement).offsetHeight;
    const bottom = this.caption.offsetTop; // (the top edge of the caption)
    this.lift = Math.min(0.5, Math.max(0, 1 - (top + bottom) / screen));
    this.stepBack = Math.min(1.3, Math.max(1, (PICTURE * screen) / Math.max(1, bottom - top)));
  }

  // Finds the people who stand right in front of the camera, somewhere along its glide.
  private clearView(shot: Shot): void {
    this.inTheWay.clear();
    const reach = Math.min(TOO_CLOSE, shot.radius * 0.5);
    const radius = shot.radius * this.distance(shot.radius) * Math.sin(shot.beta ?? 1.25);
    for (const turned of [0, 0.5, 1]) {
      const alpha = shot.alpha + (shot.turn ?? 0) * GLIDE_SECONDS * turned;
      const x = shot.at.x + Math.cos(alpha) * radius;
      const z = shot.at.z + Math.sin(alpha) * radius;
      for (const h of this.ctx.humans) if (Math.hypot(h.position.x - x, h.position.z - z) < reach) this.inTheWay.add(h);
    }
  }

  private setStage(shot: Shot, live: boolean): void {
    const { goose, clock, audio } = this.ctx;
    if (shot.hour !== undefined) clock.setHour(shot.hour);
    if (shot.goose) {
      goose.root.position.set(shot.goose.x, 0, shot.goose.z);
      goose.root.rotation.y = shot.goose.yaw;
    }
    if (this.world) shot.enter?.(this.world);
    if (shot.honk && live) {
      goose.beakGesture(true);
      audio.playHonk(this.voice(), true);
    }
  }

  private showLine(): void {
    const line = this.shots[this.shot]?.lines[this.line];
    if (!line) return;
    this.chars = calmMotion() ? line[1].length : 0;
    this.setSpeaker(line[0]);
    this.live.textContent = line[0] ? `${line[0]}: ${line[1]}` : line[1];
    this.drawLine();
    this.caption.classList.add("show");
  }

  private setSpeaker(who: string): void {
    this.who.textContent = who;
    this.who.hidden = !who;
    this.caption.classList.toggle("narrator", !who);
  }

  private drawLine(): void {
    const text = this.shots[this.shot]?.lines[this.line]?.[1] ?? "";
    const n = Math.floor(this.chars);
    this.typed.textContent = text.slice(0, n);
    this.rest.textContent = text.slice(n); // (invisible: the box has its final size from the start)
    this.caption.classList.toggle("ready", n >= text.length);
  }

  // The puffs of dust under the goose stop moving when the game stops: do not leave one hanging in the picture.
  private showDust(show: boolean): void {
    for (const mesh of this.camera.camera.getScene().meshes) if (mesh.name === "dust") mesh.isVisible = show;
  }

  // The goose breathes, the people near the picture stand and turn, the geese potter about.
  private moveWorld(dt: number): void {
    const { goose, humans } = this.ctx;
    const at = this.shots[this.shot]?.at ?? goose.position;
    const { x, y, z } = goose.position;
    goose.update(dt, NO_INPUT, this.forward, this.right, []);
    goose.position.set(x, y > 0.01 ? goose.position.y : 0, z);
    for (const h of humans) {
      const d = Math.hypot(h.position.x - at.x, h.position.z - at.z);
      h.setCulled(d > DRAW_RANGE || this.inTheWay.has(h));
      if (d > PEOPLE_RANGE || h.hidden) continue;
      if (h.behavior?.ignoresGoose) {
        h.update(dt);
      } else if (h.isCalm) {
        // Everybody else only stands (or sits) and breathes; their own day waits until the scene is over.
        const own = h.behavior;
        h.behavior = STANDING_BY;
        h.update(dt);
        h.behavior = own;
      }
    }
    this.world?.update(dt);
  }

  // How many times further away than on a wide screen the camera stands. A phone held upright sees a narrow slice: step back
  // so the same things are in the picture. (A close-up of one person or the goose needs less of that than a view of a place.)
  private distance(radius: number): number {
    const engine = this.camera.camera.getScene().getEngine();
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    return aspect < 1 ? Math.min(1.5, 1 + (1 - aspect) * (radius < CLOSE_UP ? 0.5 : 0.9)) : this.stepBack;
  }

  private moveCamera(): void {
    const shot = this.shots[this.shot];
    if (!shot) return;
    const cam = this.camera.camera;
    const glide = calmMotion() ? 0 : GLIDE_SECONDS * (1 - Math.exp(-this.shotTime / GLIDE_SECONDS));
    this.camera.anchorNode.position.set(shot.at.x, shot.at.y ?? 0.9, shot.at.z);
    cam.fov = this.camera.baseFov;
    cam.alpha = shot.alpha + (shot.turn ?? 0) * glide;
    cam.beta = shot.beta ?? 1.25;
    cam.radius = shot.radius * this.distance(shot.radius);
    cam.targetScreenOffset.set(0, cam.radius * Math.tan(cam.fov / 2) * this.lift);
  }
}

// A paper the goose brought home, as the player (who can read) sees it. ~~text~~ is crossed out.
export function paperCard(p: PaperText, caption: string): string {
  const [first, ...lines] = p.text;
  const strike = (text: string) => escapeHtml(text).replace(/~~(.+?)~~/g, "<s>$1</s>");
  return `
    <section class="evidence" data-paper="${p.id}">
      <span class="evidence-tag">${escapeHtml(caption)}</span>
      <h4>${strike(first)}</h4>
      ${lines.map((text) => `<p>${strike(text)}</p>`).join("")}
    </section>`;
}

export function chapterTitle(c: Chapter): SceneTitle {
  return { small: `Chapter ${c.number}`, big: c.title, below: c.day };
}
