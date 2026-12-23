import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export const REPO = "https://github.com/riyadmondol2006/Goose-Simulator-Android";

export interface Update {
  available: boolean;
  versionName: string;
  size: number; // bytes
  notes: string;
}

// The Java side is UpdaterPlugin.java. A failed call rejects with the message "check", "download", "permission"...
interface UpdaterPlugin {
  check(): Promise<Update>;
  download(): Promise<void>;
  install(): Promise<void>;
  addListener(event: "progress", listener: (event: { done: number }) => void): Promise<PluginListenerHandle>;
}

export const updater = registerPlugin<UpdaterPlugin>("Updater");

const CHECKED_KEY = "device.updateChecked"; // (no "goose." prefix: this is about the phone, not about the player's progress)
const LATER_KEY = "device.updateLater";
const CHECK_EVERY = 6 * 60 * 60 * 1000; // milliseconds between automatic checks

// The automatic check when the game starts: at most every few hours, and quiet when there is no connection.
// A version the player put off is not brought up again by itself.
export async function newVersion(): Promise<Update | null> {
  const last = Number(localStorage.getItem(CHECKED_KEY)) || 0;
  if (Math.abs(Date.now() - last) < CHECK_EVERY) return null;
  try {
    const update = await updater.check();
    if (update.available && localStorage.getItem(LATER_KEY) === update.versionName) return null;
    // (An update that is there keeps being offered at every start, until it is installed or put off.)
    if (!update.available) localStorage.setItem(CHECKED_KEY, String(Date.now()));
    return update.available ? update : null;
  } catch {
    return null;
  }
}

export function putOff(update: Update): void {
  localStorage.setItem(LATER_KEY, update.versionName);
}
