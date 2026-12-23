// Local storage that never throws. Browsers can block it (private mode, or a game embedded in another site's page with
// third-party cookies off), and then even reading `window.localStorage` is an error that would stop the game from starting.
// With storage blocked the game plays normally; it just does not remember anything after the tab is closed.

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // blocked or full: it lasts for this visit only
  }
}

export function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // blocked: there is nothing to remove
  }
}

const PREFIX = "goose."; // every key of this game starts with this

// Deletes everything the game has saved (the "Erase all progress" button). `keep` lists keys that stay.
export function eraseAll(keep: string[] = []): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX) && !keep.includes(key)) window.localStorage.removeItem(key);
    }
  } catch {
    // blocked: nothing was saved
  }
}
