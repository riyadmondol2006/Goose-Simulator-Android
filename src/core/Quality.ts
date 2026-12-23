import { Observable } from "@babylonjs/core/Misc/observable";
import type { Engine } from "@babylonjs/core/Engines/engine";

// Graphics quality: how sharp the 3D view is drawn and which extras are on.
//
// Tiers:
//   high    desktops: sharp on HiDPI screens (up to 2 drawn pixels per css pixel), every effect, 4 lamp lights at night
//   medium  tablets, and desktops that could not hold 60 fps: up to 1.5 pixels per css pixel, 2 lamp lights
//   low     phones, and anything still too slow: 1 pixel per css pixel, 512 shadow map, still water and trees
// (The table in docs/GRAPHICS_PLAN.md.)
//
// "Auto" (the default) starts at the tier the device suggests and then watches the frame rate in 3 s windows: after two
// windows in a row under FPS_LOW the drawn resolution goes down one step, and when the resolution is already at the
// tier's floor the tier goes down. After UPGRADE_AFTER of steady frames it tries one step up again (at most
// MAX_UPGRADES times, so a device on the edge doesn't bounce between two settings).
// The player can also pick a tier (the Graphics button in the menus, see ui/GraphicsMenu.ts). The choice is saved.
export type QualityTier = "low" | "medium" | "high";
export type QualitySetting = "auto" | QualityTier;

interface TierSpec {
  maxScale: number; // drawn pixels per css pixel, at most (also never more than the screen has)
  maxPixels: number; // and at most this many pixels in total (big screens draw fewer per css pixel)
  minScale: number; // auto never goes below this
}

const TIERS: Record<QualityTier, TierSpec> = {
  high: { maxScale: 2, maxPixels: 6_000_000, minScale: 1 },
  medium: { maxScale: 1.5, maxPixels: 3_200_000, minScale: 0.85 },
  low: { maxScale: 1, maxPixels: 1_300_000, minScale: 0.75 },
};
const ORDER: QualityTier[] = ["low", "medium", "high"];
const STORAGE_KEY = "goose.graphics";

const SLOWER_STEP = 0.85; // each time the game runs too slowly, the scale is multiplied by this
const FPS_WINDOW = 3000; // milliseconds over which the frame rate is measured
const FPS_LOW = 55; // two windows in a row below this and the quality goes down one step
const FPS_GOOD = 58; // at or above this for UPGRADE_AFTER, auto tries one step up again
const UPGRADE_AFTER = 30000;
const MAX_UPGRADES = 2; // a device that keeps falling back down stays where it is
const SETTLE_TIME = 4000; // ignore the first seconds after start-up and after a change (shaders compile, sizes change)

export class Quality {
  readonly onChange = new Observable<QualityTier>();
  setting: QualitySetting = "auto";
  tier: QualityTier;
  private steps = 0; // resolution steps down within the current tier
  private frames = 0;
  private windowStart = 0;
  private settleUntil = 0;
  private goodSince = 0;
  private slowWindows = 0;
  private upgrades = 0;
  private engine: Engine | null = null;
  private canvas: HTMLCanvasElement | null = null;

  constructor(private touch = false) {
    this.tier = this.suggested();
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as QualitySetting | null;
      if (saved && (saved === "auto" || ORDER.includes(saved as QualityTier))) this.setting = saved;
    } catch {
      // storage can be blocked (private mode); auto it is
    }
    if (this.setting !== "auto") this.tier = this.setting;
  }

  // The tier this device starts with: phones low, tablets medium, desktops high.
  private suggested(): QualityTier {
    if (!this.touch) return "high";
    const short = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
    // A strong phone starts sharper too; auto steps down when it cannot hold the frame rate.
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;
    const strong = memory >= 6 && navigator.hardwareConcurrency >= 8;
    return short >= 700 || strong ? "medium" : "low";
  }

  // Connects the engine whose resolution this controls.
  attach(engine: Engine, canvas: HTMLCanvasElement): void {
    this.engine = engine;
    this.canvas = canvas;
    this.applyRenderScale();
    this.settle();
  }

  // Pixels drawn per css pixel for the current tier, screen and adaptive steps.
  get renderScale(): number {
    const spec = TIERS[this.tier];
    const width = this.canvas?.clientWidth || window.innerWidth;
    const height = this.canvas?.clientHeight || window.innerHeight;
    const device = window.devicePixelRatio || 1;
    const budget = Math.sqrt(spec.maxPixels / Math.max(1, width * height));
    const scale = Math.min(device, spec.maxScale, budget) * SLOWER_STEP ** this.steps;
    return Math.max(scale, Math.min(spec.minScale, device, budget));
  }

  // Sets the engine's resolution (call after a resize too). A hardware scaling level of 1 / scale draws `scale`
  // pixels per css pixel.
  applyRenderScale(): void {
    if (!this.engine) return;
    const level = 1 / this.renderScale;
    if (Math.abs(level - this.engine.getHardwareScalingLevel()) > 0.001) this.engine.setHardwareScalingLevel(level);
  }

  // The player picked a setting (or "auto").
  set(setting: QualitySetting): void {
    this.setting = setting;
    try {
      localStorage.setItem(STORAGE_KEY, setting);
    } catch {
      // not saved, still applied
    }
    this.steps = 0;
    this.upgrades = 0;
    this.setTier(setting === "auto" ? this.suggested() : setting);
  }

  // auto -> low -> medium -> high -> auto
  cycle(): QualitySetting {
    const all: QualitySetting[] = ["auto", "low", "medium", "high"];
    this.set(all[(all.indexOf(this.setting) + 1) % all.length]);
    return this.setting;
  }

  private setTier(tier: QualityTier): void {
    const changed = tier !== this.tier;
    this.tier = tier;
    this.applyRenderScale();
    this.settle();
    if (changed) this.onChange.notifyObservers(tier);
  }

  private settle(): void {
    this.settleUntil = performance.now() + SETTLE_TIME;
    this.goodSince = 0;
    this.slowWindows = 0;
  }

  // Lamp lights near the goose at night (core of the "pooled local lights" in the plan).
  get lampLights(): number {
    return this.tier === "high" ? 4 : this.tier === "medium" ? 2 : 0;
  }

  // Animated water and swaying trees (still on the low tier).
  get animated(): boolean {
    return this.tier !== "low";
  }

  // Call once per rendered frame (only while the game is being played, so menus and pauses don't count).
  frame(): void {
    if (this.setting !== "auto" || !this.engine) return;
    const now = performance.now();
    if (now < this.settleUntil) {
      this.windowStart = now;
      this.frames = 0;
      return;
    }
    this.frames++;
    const elapsed = now - this.windowStart;
    if (elapsed < FPS_WINDOW) return;
    const fps = (this.frames * 1000) / elapsed;
    this.windowStart = now;
    this.frames = 0;
    if (document.hidden || elapsed > FPS_WINDOW * 2) return; // a stall (hidden tab) is not a slow game

    if (fps < FPS_LOW) {
      this.goodSince = 0;
      if (++this.slowWindows >= 2) {
        this.slowWindows = 0;
        this.stepDown();
      }
      return;
    }
    this.slowWindows = 0;
    if (fps >= FPS_GOOD && this.upgrades < MAX_UPGRADES && (this.steps > 0 || this.tier !== this.suggested())) {
      if (!this.goodSince) this.goodSince = now;
      else if (now - this.goodSince > UPGRADE_AFTER) {
        this.upgrades++;
        this.stepUp();
      }
    } else {
      this.goodSince = 0;
    }
  }

  private stepDown(): void {
    const before = this.renderScale;
    this.steps++;
    if (this.renderScale < before - 0.001) {
      this.applyRenderScale();
      this.settle();
      return;
    }
    // Already at this tier's floor: one tier down, starting from its top resolution.
    this.steps--;
    const index = ORDER.indexOf(this.tier);
    if (index > 0) {
      this.steps = 0;
      this.setTier(ORDER[index - 1]);
    }
  }

  private stepUp(): void {
    if (this.steps > 0) {
      this.steps--;
      this.applyRenderScale();
      this.settle();
      return;
    }
    const index = ORDER.indexOf(this.tier);
    const top = ORDER.indexOf(this.suggested());
    if (index < top) {
      // back up a tier, at the bottom of its resolution range
      const tier = ORDER[index + 1];
      const spec = TIERS[tier];
      this.tier = tier;
      this.steps = 0;
      while (this.renderScale * SLOWER_STEP >= spec.minScale && this.steps < 6) this.steps++;
      this.applyRenderScale();
      this.settle();
      this.onChange.notifyObservers(tier);
    }
  }

  // "High (1.5x)" etc., for the Graphics button.
  get label(): string {
    const tier = this.tier[0].toUpperCase() + this.tier.slice(1);
    return this.setting === "auto" ? `Auto (${tier})` : tier;
  }
}

// One instance for the whole game (created by Game.ts, read by the scenery and the menus).
export const quality = new Quality(detectTouch());

// The same test as Input.ts: is a finger the main way to point?
function detectTouch(): boolean {
  const matches = (query: string) => window.matchMedia(query).matches;
  if (matches("(pointer: coarse)")) return true;
  if (matches("(pointer: fine)") || matches("(hover: hover)")) return false;
  return navigator.maxTouchPoints > 0 && matches("(any-pointer: coarse)");
}
