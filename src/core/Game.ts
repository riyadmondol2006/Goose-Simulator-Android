import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Input } from "./Input";
import { AudioManager } from "./AudioManager";
import { createMainScene } from "../scenes/MainScene";
import { quality } from "./Quality";
import { installResponsive } from "../ui/Responsive";
import { installGraphicsMenu } from "../ui/GraphicsMenu";

// Why the game could not start; main.ts turns this into words for the player.
export class StartError extends Error {
  constructor(
    readonly kind: "graphics" | "download" | "other",
    cause?: unknown,
  ) {
    super(`start-up failed (${kind})`, { cause });
  }
}

const CONTEXT_RELOAD_AFTER = 8000; // milliseconds without graphics before a reload is offered
const PHYSICS_LOADED = 0.4; // the progress at which the physics engine has arrived (see createMainScene)

// Owns the Babylon engine, the input, the audio, and the render loop.
export class Game {
  private engine: Engine;
  private scene: Scene | null = null;
  private input: Input;
  private audio: AudioManager;

  constructor(canvas: HTMLCanvasElement) {
    // Babylon would quietly fall back to WebGL 1, which the game is not made for.
    if (!document.createElement("canvas").getContext("webgl2")) throw new StartError("graphics");
    this.input = new Input(canvas);
    try {
      this.engine = new Engine(canvas, true);
    } catch (error) {
      throw new StartError("graphics", error);
    }
    this.watchContext();
    this.audio = new AudioManager();

    // CSS can style touch devices (bigger buttons, a collapsed prank list) with this class on <html>.
    document.documentElement.classList.toggle("touch-ui", this.input.touchMode);
    if (this.input.touchMode) {
      // iOS Safari still zooms with a pinch even with user-scalable=no; its gesture events can be cancelled.
      document.addEventListener("gesturestart", (event) => event.preventDefault());
    }
    // The UI scale for the screen size (--ui, see Responsive.ts) and the drawn resolution (see Quality.ts:
    // sharp on HiDPI screens, lower when the frame rate drops).
    installResponsive(this.input.touchMode);
    quality.attach(this.engine, canvas);

    // The window changes size when the phone is turned, the browser bars slide away or fullscreen starts.
    // iOS reports the old size for a moment after "orientationchange", so it is checked again a bit later.
    const onResize = () => {
      quality.applyRenderScale();
      this.engine.resize();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", () => {
      onResize();
      window.setTimeout(onResize, 250);
    });
    window.visualViewport?.addEventListener("resize", onResize);
  }

  // Loading the physics engine is asynchronous, so the scene is created here, not in the constructor.
  async start(): Promise<void> {
    const loading = document.getElementById("loading");
    const fill = document.getElementById("loading-fill");
    const text = document.getElementById("loading-text");
    let progress = 0;
    const onProgress = (fraction: number, label: string) => {
      progress = fraction;
      if (fill) fill.style.width = `${Math.round(fraction * 100)}%`;
      if (text) text.textContent = label;
    };

    // When the physics .wasm cannot be downloaded, Havok's own promise never settles: the error only shows up as an
    // unhandled rejection, so that is listened for until the physics engine is in.
    let onRejection = (_event: PromiseRejectionEvent) => {};
    const lost = new Promise<never>((_, reject) => {
      onRejection = (event) => {
        if (progress < PHYSICS_LOADED) reject(event.reason);
      };
    });
    window.addEventListener("unhandledrejection", onRejection);
    try {
      this.scene = await Promise.race([createMainScene(this.engine, this.input, this.audio, onProgress), lost]);
    } catch (error) {
      throw new StartError(progress < PHYSICS_LOADED ? "download" : "other", error);
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }

    installGraphicsMenu();
    this.engine.runRenderLoop(() => {
      this.scene?.render();
      this.input.endFrame();
      quality.frame();
    });
    if (loading) {
      loading.classList.add("done"); // fades out
      window.setTimeout(() => loading.remove(), 500);
    }
  }

  // The browser can take the graphics away (driver reset, a phone short of memory). Babylon stops drawing and
  // rebuilds everything when it comes back; the player is told meanwhile, and offered a reload if it takes long.
  private watchContext(): void {
    const box = document.getElementById("context-lost");
    const text = document.getElementById("context-lost-text");
    const reload = document.getElementById("context-lost-reload");
    if (!box || !text || !reload) return;
    let timer = 0;
    this.engine.onContextLostObservable.add(() => {
      text.textContent = "The graphics stopped for a moment. Hang on...";
      reload.hidden = true;
      box.hidden = false;
      timer = window.setTimeout(() => {
        text.textContent = "The graphics have not come back. Reloading should fix it.";
        reload.hidden = false;
      }, CONTEXT_RELOAD_AFTER);
    });
    this.engine.onContextRestoredObservable.add(() => {
      window.clearTimeout(timer);
      box.hidden = true;
    });
  }
}
