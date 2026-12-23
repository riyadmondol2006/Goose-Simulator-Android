// What the guidance system remembers between visits (in the browser's local storage): whether the tutorial was
// finished or skipped, and which one-time tips were already shown. Storage can be blocked (private mode), then
// everything simply lasts for this visit.

export const TUTORIAL_KEY = "goose.tutorialDone";
export const TIPS_KEY = "goose.tipsSeen";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readTutorialDone(): boolean {
  return storage()?.getItem(TUTORIAL_KEY) === "1";
}

export function writeTutorialDone(done: boolean): void {
  try {
    if (done) storage()?.setItem(TUTORIAL_KEY, "1");
    else storage()?.removeItem(TUTORIAL_KEY);
  } catch {
    // blocked: the tutorial just shows again next time
  }
}

export function readTipsSeen(): Set<string> {
  try {
    const list: unknown = JSON.parse(storage()?.getItem(TIPS_KEY) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeTipsSeen(tips: Set<string>): void {
  try {
    storage()?.setItem(TIPS_KEY, JSON.stringify([...tips]));
  } catch {
    // blocked
  }
}
