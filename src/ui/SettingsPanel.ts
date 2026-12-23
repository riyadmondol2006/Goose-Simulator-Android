import "./story.css";
import { openModal } from "./modal";
import type { AudioManager } from "../core/AudioManager";
import { DEFAULT_SETTINGS, LOOK_RANGE, settings } from "../core/Settings";
import { eraseAll } from "../utils/storage";

// The Settings panel (main menu and pause menu): volumes, how the camera turns, camera shake, and erasing the progress.
export class SettingsPanel {
  private root: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)
  private eraseArmed = 0; // the erase button asks once more; it calms down after a few seconds

  constructor(
    private audio: AudioManager,
    touch: boolean,
  ) {
    const slider = (id: string, label: string, min: number, max: number) => `
      <label class="setting"><span>${label}</span><input type="range" data-setting="${id}" min="${min}" max="${max}" step="5" /><output></output></label>`;
    const toggle = (id: string, label: string) => `
      <label class="setting"><span>${label}</span><input type="checkbox" data-setting="${id}" /></label>`;
    this.root = document.createElement("div");
    this.root.className = "chapters settings";
    this.root.innerHTML = `
      <div class="chapters-panel" role="dialog" aria-label="Settings">
        <div class="chapters-head"><h2>Settings</h2><button type="button" class="chapters-close" data-action="close">Back</button></div>
        <div class="chapters-body">
          ${slider("music", "Music", 0, 100)}
          ${slider("effects", "Sound effects", 0, 100)}
          ${slider("look", touch ? "Camera speed" : "Mouse speed", LOOK_RANGE.min * 100, LOOK_RANGE.max * 100)}
          ${toggle("invertY", "Invert looking up and down")}
          ${toggle("vibration", "Vibration")}
          ${toggle("shake", "Camera shake")}
          ${toggle("updates", "Look for updates")}
          <div class="settings-buttons">
            <button type="button" class="secondary" data-action="defaults">Reset settings</button>
            <button type="button" class="secondary danger" data-action="erase">Erase all progress</button>
          </div>
          <p class="chapters-empty">Your progress is saved on this device.</p>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);

    this.root.addEventListener("input", (event) => {
      const input = event.target as HTMLInputElement;
      const id = input.dataset.setting;
      if (id === "music" || id === "effects" || id === "look") settings.set(id, Number(input.value) / 100);
      else if (id === "invertY" || id === "shake" || id === "vibration" || id === "updates") settings.set(id, input.checked);
      this.refresh();
    });
    this.root.addEventListener("change", (event) => {
      if ((event.target as HTMLElement).dataset.setting === "effects") this.audio.playPickup(); // hear how loud it is
    });
    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
      if (action === "close" || target === this.root) this.close();
      else if (action === "defaults") {
        for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) settings.set(key as keyof typeof DEFAULT_SETTINGS, value as never);
        this.refresh();
      } else if (action === "erase") this.erase();
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.isOpen) this.close();
    });
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(): void {
    this.isOpen = true;
    this.disarm();
    this.refresh();
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".chapters-close"));
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  private refresh(): void {
    for (const input of this.root.querySelectorAll<HTMLInputElement>("[data-setting]")) {
      const value = settings.data[input.dataset.setting as keyof typeof settings.data];
      if (typeof value === "boolean") input.checked = value;
      else {
        input.value = String(Math.round(value * 100));
        const output = input.nextElementSibling;
        if (output) output.textContent = `${Math.round(value * 100)}%`;
      }
    }
  }

  private erase(): void {
    if (!this.eraseArmed) {
      this.eraseButton.textContent = "Really erase everything?";
      this.eraseArmed = window.setTimeout(() => this.disarm(), 4000);
      return;
    }
    eraseAll(["goose.settings", "goose.graphics", "goose.muted"]);
    window.location.reload();
  }

  private disarm(): void {
    window.clearTimeout(this.eraseArmed);
    this.eraseArmed = 0;
    this.eraseButton.textContent = "Erase all progress";
  }

  private get eraseButton(): HTMLElement {
    return this.root.querySelector('[data-action="erase"]') as HTMLElement;
  }
}
