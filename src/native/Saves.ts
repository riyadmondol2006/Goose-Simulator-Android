import { Preferences } from "@capacitor/preferences";

// The game saves in the web view's local storage. Android can clear that (for example "Clear cache" tools, or a broken web view
// update), so a copy is kept in the app's own preferences file, and put back when local storage turns out to be empty.

const COPY_KEY = "save";
const MARKER = "device.saved"; // in local storage: this is not a fresh (or cleared) web view. No "goose." prefix: erasing keeps it
const PREFIX = "goose.";
const CHECK_EVERY = 5000; // milliseconds between looks for changes

let lastCopy = "";

function snapshot(): string {
  const all: Record<string, string> = {};
  for (const key of Object.keys(localStorage).sort()) if (key.startsWith(PREFIX)) all[key] = localStorage.getItem(key) ?? "";
  return JSON.stringify(all);
}

// Before the game starts (its modules read the saves as soon as they load).
export async function restoreSaves(): Promise<void> {
  if (localStorage.getItem(MARKER) === null) {
    const { value } = await Preferences.get({ key: COPY_KEY });
    for (const [key, text] of Object.entries(JSON.parse(value ?? "{}") as Record<string, unknown>)) {
      if (key.startsWith(PREFIX) && typeof text === "string") localStorage.setItem(key, text);
    }
    localStorage.setItem(MARKER, "1");
  }
  lastCopy = snapshot();
}

export function copySaves(): void {
  const now = snapshot();
  if (now === lastCopy) return;
  lastCopy = now;
  void Preferences.set({ key: COPY_KEY, value: now }).catch(() => (lastCopy = ""));
}

export function keepCopies(): void {
  window.setInterval(copySaves, CHECK_EVERY);
  window.addEventListener("pagehide", copySaves);
}
