import "./goal.css";
import type { Scene } from "@babylonjs/core/scene";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Controls } from "../game/Controls";
import type { ObjectiveTracker } from "../game/ObjectiveTracker";
import type { Spot } from "../game/PrankGuide";
import type { TaskManager } from "../game/TaskManager";
import type { GuideLayer } from "./GuideLayer";

const OPEN_TIME = 10000; // milliseconds the phone panel stays open after a tap
const TOAST_TIME = 2600; // milliseconds the "prank done" message stays
const PING_TIME = 1800;
const EDGE_MARGIN = 34; // the edge arrow keeps this far from the left and right edges
const EDGE_TOP = 96; // ...and this far from the top (the HUD is there)
const EDGE_BOTTOM = 84; // ...and from the bottom
const PAD_GAP = 40; // ...and keeps clear of the touch buttons by this much
const IN_FRONT = 0.2; // a target this far in front of the camera (meters) can be projected onto the screen
const LAYOUT_REFRESH = 0.25; // seconds between looking at where the touch buttons and the prank chip are
const MIN_MOVE = 0.5; // pixels: the marker is only moved when it moved this much

// The "current goal": a panel with the tracked prank's title, its steps and the distance (bottom left on a big
// screen, a one-line chip under the prank list on a phone), a marker that floats over the target, an arrow at the edge
// of the screen when the target is out of view, and the hint / next-goal buttons for phones. It only touches the page
// when something changed; the marker moves every frame (a few style writes).
export class GoalPanel {
  private panel: HTMLElement;
  private main: HTMLElement;
  private title: HTMLElement;
  private count: HTMLElement;
  private dist: HTMLElement;
  private steps: HTMLElement;
  private toast: HTMLElement;
  private marker: HTMLElement;
  private markerArrow: HTMLElement;
  private markerDist: HTMLElement;
  private markerLabel: HTMLElement;

  private version = -1;
  private dirty = true;
  private shownDistance = -2;
  private openTimeout = 0;
  private toastTimeout = 0;
  private pingTimeout = 0;
  private width = 1;
  private height = 1;
  private padLeft = Infinity; // the touch buttons: the marker keeps out of this corner
  private padTop = Infinity;
  private padTimer = 0;
  private stackTop = -1;
  private stackBottom = -1;
  private lastX = -999;
  private lastY = -999;
  private lastAngle = -999;
  private edge = false;
  private readonly world = new Vector3();
  private readonly view = new Vector3();
  private readonly screen = new Vector3();

  constructor(
    private layer: GuideLayer,
    private tracker: ObjectiveTracker,
    tasks: TaskManager,
    private scene: Scene,
    controls: Controls,
  ) {
    const c = controls;
    this.panel = document.createElement("div");
    this.panel.className = "goal";
    this.panel.innerHTML = `
      <div class="goal-toast" data-id="toast"></div>
      <button type="button" class="goal-main" data-id="main" aria-label="Current goal">
        <span class="goal-label">GOAL</span>
        <span class="goal-title" data-id="title"></span>
        <span class="goal-count" data-id="count"></span>
        <span class="goal-dist" data-id="dist"></span>
        <span class="goal-chevron" aria-hidden="true"></span>
      </button>
      <ol class="goal-steps" data-id="steps"></ol>
      <div class="goal-actions">
        <button type="button" class="goal-btn goal-hint" data-act="hint" aria-label="Hint"><b>${c.key("hint")}</b><span class="goal-btn-text"> Hint</span></button>
        <button type="button" class="goal-btn goal-next" data-act="next">${c.touch ? "" : `<b>${c.key("track")}</b> `}Next goal${c.touch ? " &#9656;" : ""}</button>
      </div>
    `;
    layer.stack.appendChild(this.panel);
    const get = (id: string) => this.panel.querySelector(`[data-id="${id}"]`) as HTMLElement;
    this.main = get("main");
    this.title = get("title");
    this.count = get("count");
    this.dist = get("dist");
    this.steps = get("steps");
    this.toast = get("toast");

    this.marker = document.createElement("div");
    this.marker.className = "goal-marker";
    this.marker.innerHTML = `
      <div class="gm-bob"><div class="gm-diamond"></div></div>
      <div class="gm-arrow" data-id="arrow"></div>
      <div class="gm-text"><span data-id="label"></span> <b data-id="dist"></b></div>
    `;
    layer.root.appendChild(this.marker);
    this.markerArrow = this.marker.querySelector('[data-id="arrow"]') as HTMLElement;
    this.markerDist = this.marker.querySelector('[data-id="dist"]') as HTMLElement;
    this.markerLabel = this.marker.querySelector('[data-id="label"]') as HTMLElement;

    // Phones: tap the line to open the steps (they close again after a while). On a big screen nothing happens.
    this.main.addEventListener("click", () => {
      window.clearTimeout(this.openTimeout);
      if (this.setOpen(!this.panel.classList.contains("open"))) this.openTimeout = window.setTimeout(() => this.setOpen(false), OPEN_TIME);
    });
    this.panel.querySelector('[data-act="hint"]')?.addEventListener("click", () => tracker.hint());
    this.panel.querySelector('[data-act="next"]')?.addEventListener("click", () => tracker.cycle());

    tasks.onChange.add(() => (this.dirty = true));
    tracker.onComplete.add(({ done, next }) => this.celebrate(done.title, next?.title ?? null));
    tracker.onPing.add(() => this.ping());

    // The prank list chip (top left on a phone) opens downwards: look again at where it ends when it does.
    const chip = document.querySelector(".hud-tasks");
    if (chip) {
      new MutationObserver(() => {
        this.padTimer = 0;
        if (chip.classList.contains("open")) this.setOpen(false); // two open panels would not fit on a short phone
      }).observe(chip, { attributes: true, attributeFilter: ["class"] });
    }

    window.addEventListener("resize", () => this.measure());
    this.measure();
  }

  // Call every frame while the game is played, with the place the marker (and the minimap) should point at.
  update(dt: number, spot: Spot | null): void {
    if (this.dirty || this.version !== this.tracker.version) this.renderPanel();
    const d = this.tracker.distance < 0 ? -1 : Math.round(this.tracker.distance);
    if (d !== this.shownDistance) {
      this.shownDistance = d;
      this.dist.textContent = d >= 0 ? `${d} m` : "";
      this.markerDist.textContent = d >= 0 ? `${d} m` : "";
    }

    this.padTimer -= dt;
    if (this.padTimer <= 0) {
      this.padTimer = LAYOUT_REFRESH;
      this.measurePad();
      this.measureStack();
    }
    this.placeMarker(spot);
  }

  // ---------- The panel ----------

  // Opens or closes the step list (phones). While it is open the tutorial card steps aside (see guide.css).
  private setOpen(open: boolean): boolean {
    this.panel.classList.toggle("open", open);
    this.layer.root.classList.toggle("goal-open", open);
    return open;
  }

  private renderPanel(): void {
    this.dirty = false;
    this.version = this.tracker.version;
    const title = this.tracker.title;
    this.panel.classList.toggle("empty", !title);
    if (title === null) {
      this.title.textContent = "All pranks done!";
      this.count.textContent = "";
      this.steps.replaceChildren();
      return;
    }
    this.title.textContent = title;
    this.count.textContent = this.tracker.count;
    this.steps.replaceChildren(
      ...this.tracker.steps.map((text, i) => {
        const item = document.createElement("li");
        item.textContent = text;
        if (i < this.tracker.stage) item.className = "done";
        else if (i === this.tracker.stage) item.className = "current";
        return item;
      }),
    );
  }

  // (The story passes no `next`: what comes next is a surprise.)
  celebrate(done: string, next?: string | null): void {
    this.toast.textContent = next ? `✔ ${done} done! Next: ${next}` : next === null ? `✔ ${done} done!` : `✔ ${done}`;
    this.panel.classList.remove("celebrate");
    void this.panel.offsetWidth; // so the animation plays again
    this.panel.classList.add("celebrate");
    window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => this.panel.classList.remove("celebrate"), TOAST_TIME);
  }

  // The marker pulses (after the hint was asked for).
  private ping(): void {
    this.marker.classList.remove("ping");
    void this.marker.offsetWidth;
    this.marker.classList.add("ping");
    window.clearTimeout(this.pingTimeout);
    this.pingTimeout = window.setTimeout(() => this.marker.classList.remove("ping"), PING_TIME);
  }

  // ---------- The marker ----------

  private measure(): void {
    this.width = this.layer.root.clientWidth || window.innerWidth;
    this.height = this.layer.root.clientHeight || window.innerHeight;
    this.measurePad();
  }

  // Phones: the column under the prank chip starts where the chip ends (the chip grows when it is opened or its title
  // wraps), and the hud pushes its popups below the column. Both go through CSS variables.
  private measureStack(): void {
    const chip = document.querySelector(".hud-tasks");
    const style = document.documentElement.style;
    if (chip) {
      const top = Math.round(chip.getBoundingClientRect().bottom) + 4;
      if (top !== this.stackTop) {
        this.stackTop = top;
        style.setProperty("--guide-top", `${top}px`);
      }
    }
    const bottom = Math.round(this.layer.stack.getBoundingClientRect().bottom) + 4;
    if (bottom !== this.stackBottom) {
      this.stackBottom = bottom;
      style.setProperty("--guide-bottom", `${bottom}px`);
    }
  }

  // Where the touch buttons start (phones), so the edge arrow does not hide under them.
  private measurePad(): void {
    const pad = document.querySelector(".touch .pad");
    if (!pad) {
      this.padLeft = Infinity;
      this.padTop = Infinity;
      return;
    }
    const r = pad.getBoundingClientRect();
    if (r.width === 0) return; // not shown yet
    this.padLeft = r.left;
    this.padTop = r.top;
  }

  private placeMarker(spot: Spot | null): void {
    const camera = this.scene.activeCamera;
    if (!spot || !camera) {
      this.marker.classList.remove("show");
      return;
    }
    const engine = this.scene.getEngine();
    const rw = engine.getRenderWidth();
    const rh = engine.getRenderHeight();
    const w = this.width;
    const h = this.height;

    // Where is the target, seen from the camera? (z is how far in front.)
    this.world.set(spot.x, spot.y, spot.z);
    Vector3.TransformCoordinatesToRef(this.world, this.scene.getViewMatrix(), this.view);
    let x = 0;
    let y = 0;
    let dx = this.view.x;
    let dy = -this.view.y;
    let onScreen = false;
    if (this.view.z > IN_FRONT) {
      Vector3.ProjectToRef(this.world, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), camera.viewport.toGlobal(rw, rh), this.screen);
      x = (this.screen.x / rw) * w;
      y = (this.screen.y / rh) * h;
      onScreen = x > EDGE_MARGIN && x < w - EDGE_MARGIN && y > EDGE_TOP && y < h - EDGE_BOTTOM;
      dx = x - w / 2;
      dy = y - h / 2;
    }

    let angle = 0;
    if (!onScreen) {
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1; // straight behind: point down
      // Slide the point along the direction until it hits the edge rectangle.
      const cy = (EDGE_TOP + h - EDGE_BOTTOM) / 2;
      const scale = Math.min((w / 2 - EDGE_MARGIN) / Math.abs(dx || 1e-6), (cy - EDGE_TOP) / Math.abs(dy || 1e-6));
      x = w / 2 + dx * scale;
      y = cy + dy * scale;
      // Keep out from under the touch buttons.
      if (x > this.padLeft - PAD_GAP && y > this.padTop - PAD_GAP) y = this.padTop - PAD_GAP;
      angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    }

    if (!this.marker.classList.contains("show")) this.marker.classList.add("show");
    if (onScreen === this.edge) {
      this.edge = !onScreen;
      this.marker.classList.toggle("edge", this.edge);
      this.lastX = -999;
    }
    if (Math.abs(x - this.lastX) > MIN_MOVE || Math.abs(y - this.lastY) > MIN_MOVE) {
      this.lastX = x;
      this.lastY = y;
      this.marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    if (!onScreen && angle !== this.lastAngle) {
      this.lastAngle = angle;
      this.markerArrow.style.transform = `rotate(${angle}deg)`;
    }
    if (this.markerLabel.textContent !== spot.label) this.markerLabel.textContent = spot.label;
  }
}
