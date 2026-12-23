import { Observable } from "@babylonjs/core/Misc/observable";
import { readStored, writeStored } from "../utils/storage";

export const SETTINGS_KEY = "goose.settings";

export interface SettingsData {
  music: number; // 0..1
  effects: number; // 0..1
  look: number; // how fast the camera turns: 0.3..2.5, 1 = normal
  invertY: boolean; // moving the mouse (or the finger) up looks down
  updates: boolean; // look for a new version when the game starts
  vibration: boolean; // the phone buzzes on a honk, when caught and when a prank is done
  shake: boolean; // camera shake on hard landings and when caught
}

export const DEFAULT_SETTINGS: Readonly<SettingsData> = { music: 1, effects: 1, look: 1, invertY: false, updates: true, vibration: true, shake: true };
export const LOOK_RANGE = { min: 0.3, max: 2.5 };

// The player's choices from the Settings panel (ui/SettingsPanel.ts), saved in local storage.
class Settings {
  readonly onChange = new Observable<SettingsData>();
  readonly data: SettingsData = { ...DEFAULT_SETTINGS };

  constructor() {
    try {
      const saved = JSON.parse(readStored(SETTINGS_KEY) ?? "{}") as Partial<SettingsData>;
      this.data.music = number(saved.music, 0, 1, DEFAULT_SETTINGS.music);
      this.data.effects = number(saved.effects, 0, 1, DEFAULT_SETTINGS.effects);
      this.data.look = number(saved.look, LOOK_RANGE.min, LOOK_RANGE.max, DEFAULT_SETTINGS.look);
      if (typeof saved.invertY === "boolean") this.data.invertY = saved.invertY;
      if (typeof saved.updates === "boolean") this.data.updates = saved.updates;
      if (typeof saved.vibration === "boolean") this.data.vibration = saved.vibration;
      if (typeof saved.shake === "boolean") this.data.shake = saved.shake;
    } catch {
      // broken save data: the defaults
    }
  }

  set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
    if (this.data[key] === value) return;
    this.data[key] = value;
    writeStored(SETTINGS_KEY, JSON.stringify(this.data));
    this.onChange.notifyObservers(this.data);
  }
}

function number(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export const settings = new Settings();
