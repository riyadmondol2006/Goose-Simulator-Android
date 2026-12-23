import "./minimap.css";
import { DISTRICTS } from "../world/Layout";
import { WORLD_SIZE } from "../world/WorldConfig";
import type { Goose } from "../entities/Goose";
import type { Human } from "../entities/Human";

const REFRESH = 0.1; // seconds between redraws (10 per second is plenty for a map)
const SMALL_PIXELS = 300; // drawing size of the small map (shown at about 150 css pixels, so it is sharp on 2x screens)
const LARGE_PIXELS = 720; // drawing size of the large map
const HALF = WORLD_SIZE / 2;

// A map of the town: the district rectangles in their colors, the goose as an arrow and the people as dots
// (red while they chase the goose). North is up. M, or a tap on the map, switches to a large version.
export class Minimap {
  readonly canvas: HTMLCanvasElement; // the small map in the HUD
  readonly largeCanvas: HTMLCanvasElement; // the large map, shown over the game
  drawCount = 0; // how many times the map was redrawn (for tests)
  // The place the current goal points at (a pulsing diamond), or null for none. Set by the scene every frame.
  marker: { x: number; z: number } | null = null;

  private overlay: HTMLElement;
  private smallContext: CanvasRenderingContext2D;
  private largeContext: CanvasRenderingContext2D;
  private timer = 0;
  private isLarge = false;

  constructor(
    slot: HTMLElement,
    private goose: Goose,
    private humans: Human[],
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "minimap";
    this.canvas.width = SMALL_PIXELS;
    this.canvas.height = SMALL_PIXELS;
    this.canvas.title = "Map (M)";
    slot.appendChild(this.canvas);

    this.overlay = document.createElement("div");
    this.overlay.className = "minimap-overlay";
    this.largeCanvas = document.createElement("canvas");
    this.largeCanvas.className = "minimap-large";
    this.largeCanvas.width = LARGE_PIXELS;
    this.largeCanvas.height = LARGE_PIXELS;
    this.overlay.appendChild(this.largeCanvas);
    document.body.appendChild(this.overlay);

    this.smallContext = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.largeContext = this.largeCanvas.getContext("2d") as CanvasRenderingContext2D;

    // Tap or click the map to make it big, and again to make it small.
    this.canvas.addEventListener("click", (event) => {
      event.stopPropagation();
      this.setLarge(true);
    });
    this.overlay.addEventListener("click", (event) => {
      event.stopPropagation();
      this.setLarge(false);
    });
    this.draw();
  }

  get large(): boolean {
    return this.isLarge;
  }

  toggle(): void {
    this.setLarge(!this.isLarge);
  }

  setLarge(large: boolean): void {
    this.isLarge = large;
    this.overlay.classList.toggle("show", large);
    this.draw();
  }

  // Call every frame with the frame time. Only redraws about 10 times a second.
  update(dt: number): void {
    this.timer += dt;
    if (this.timer < REFRESH) return;
    this.timer = 0;
    this.draw();
  }

  private draw(): void {
    this.drawCount++;
    if (this.isLarge) this.render(this.largeContext, LARGE_PIXELS, true);
    else this.render(this.smallContext, SMALL_PIXELS, false);
  }

  private render(c: CanvasRenderingContext2D, size: number, large: boolean): void {
    const scale = size / WORLD_SIZE;
    const sx = (x: number) => (x + HALF) * scale;
    const sy = (z: number) => (HALF - z) * scale; // north (+z) is up

    c.clearRect(0, 0, size, size);
    c.fillStyle = "#3f7a3a"; // open ground
    c.fillRect(0, 0, size, size);

    // The first district in the list wins where two overlap, so draw them backwards.
    for (let i = DISTRICTS.length - 1; i >= 0; i--) {
      const d = DISTRICTS[i];
      c.fillStyle = d.color;
      c.fillRect(sx(d.minX), sy(d.maxZ), (d.maxX - d.minX) * scale, (d.maxZ - d.minZ) * scale);
    }
    c.strokeStyle = "rgba(0, 0, 0, 0.35)";
    c.lineWidth = large ? 2 : 1;
    for (const d of DISTRICTS) c.strokeRect(sx(d.minX), sy(d.maxZ), (d.maxX - d.minX) * scale, (d.maxZ - d.minZ) * scale);

    if (large) {
      c.font = "bold 22px system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const d of DISTRICTS) {
        const cx = sx((d.minX + d.maxX) / 2);
        const cy = sy((d.minZ + d.maxZ) / 2);
        c.lineWidth = 4;
        c.strokeStyle = "rgba(0, 0, 0, 0.6)";
        c.strokeText(d.name, cx, cy);
        c.fillStyle = "#fff";
        c.fillText(d.name, cx, cy);
      }
    }

    // People: a dot each, red while chasing the goose.
    const dot = large ? 5 : 3.5;
    for (const human of this.humans) {
      if (human.hidden) continue;
      c.fillStyle = human.state === "chase" ? "#ff2a2a" : "#2a2a2a";
      c.beginPath();
      c.arc(sx(human.position.x), sy(human.position.z), dot, 0, Math.PI * 2);
      c.fill();
    }

    // The goal: a pulsing diamond, so the player can find the target on the map too.
    if (this.marker) {
      const mx = sx(this.marker.x);
      const my = sy(this.marker.z);
      const pulse = 1 + 0.25 * Math.sin(performance.now() / 180);
      const r = (large ? 10 : 7) * pulse;
      c.beginPath();
      c.moveTo(mx, my - r);
      c.lineTo(mx + r, my);
      c.lineTo(mx, my + r);
      c.lineTo(mx - r, my);
      c.closePath();
      c.fillStyle = "#ffd93b";
      c.strokeStyle = "#3a2a00";
      c.lineWidth = large ? 3 : 2;
      c.fill();
      c.stroke();
    }

    // The goose: an arrow that points where it faces (rotating by the yaw turns "up" into the facing direction).
    const gx = sx(this.goose.position.x);
    const gy = sy(this.goose.position.z);
    const arrow = large ? 13 : 9;
    c.save();
    c.translate(gx, gy);
    c.rotate(this.goose.root.rotation.y);
    c.beginPath();
    c.moveTo(0, -arrow);
    c.lineTo(arrow * 0.7, arrow * 0.7);
    c.lineTo(0, arrow * 0.3);
    c.lineTo(-arrow * 0.7, arrow * 0.7);
    c.closePath();
    c.fillStyle = "#ffffff";
    c.strokeStyle = "#e07000";
    c.lineWidth = large ? 3 : 2;
    c.fill();
    c.stroke();
    c.restore();
  }
}
