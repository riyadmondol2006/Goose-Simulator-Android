import { readStored, removeStored, writeStored } from "../../utils/storage";

export const STORY_KEY = "goose.story";
const START_HASH = "#story=";
const START_KEY = "goose.storyStart"; // session storage: the page was reloaded to start a chapter

export type Treaty = "signed" | "eaten";

export interface StorySaveData {
  chapter: number; // the chapter the player is in (0-based); equal to the number of chapters when the story is finished
  step: number; // the step within that chapter (a checkpoint: closing the tab never loses more than one step)
  unlocked: number; // the furthest chapter reached (0-based), for replaying
  finished: boolean; // saw the finale at least once
  treaty: Treaty | null; // what the goose did with the treaty, last time
}

const EMPTY: StorySaveData = { chapter: 0, step: 0, unlocked: 0, finished: false, treaty: null };

const count = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 100 ? value : 0);

// Reads the save. Anything broken or missing falls back to the start of the story.
export function readStory(): StorySaveData {
  try {
    const s = JSON.parse(readStored(STORY_KEY) ?? "{}") as Partial<StorySaveData> | null;
    if (!s || typeof s !== "object") return { ...EMPTY };
    const chapter = count(s.chapter);
    return {
      chapter,
      step: count(s.step),
      unlocked: s.finished === true ? count(s.unlocked) : Math.max(chapter, count(s.unlocked)),
      finished: s.finished === true,
      treaty: s.treaty === "signed" || s.treaty === "eaten" ? s.treaty : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function writeStory(data: StorySaveData): void {
  writeStored(STORY_KEY, JSON.stringify(data));
}

export function resetStory(): void {
  removeStored(STORY_KEY);
}

// ---------- Starting a chapter in a fresh world ----------
// Every chapter starts with the town as it was: the page is reloaded (the game files are cached, so it is quick) and this
// note tells the new page to go straight into the chapter instead of the main menu.

export interface StoryStart {
  chapter: number;
  step: number;
  replay: boolean; // an old chapter played again: the saved place in the story stays where it is
}

export function reloadIntoChapter(start: StoryStart): void {
  try {
    window.sessionStorage.setItem(START_KEY, JSON.stringify(start));
  } catch {
    // Blocked: the note travels in the address instead, so the story goes on even where nothing can be saved.
    window.location.hash = `${START_HASH}${start.chapter}.${start.step}.${start.replay ? 1 : 0}`;
  }
  window.location.reload();
}

export function takeStoryStart(): StoryStart | null {
  const { hash, pathname, search } = window.location;
  if (hash.startsWith(START_HASH)) {
    window.history.replaceState(null, "", pathname + search); // (used once)
    const [chapter, step, replay] = hash.slice(START_HASH.length).split(".").map(Number);
    return { chapter: count(chapter), step: count(step), replay: replay === 1 };
  }
  try {
    const text = window.sessionStorage.getItem(START_KEY);
    window.sessionStorage.removeItem(START_KEY);
    if (!text) return null;
    const s = JSON.parse(text) as Partial<StoryStart>;
    return { chapter: count(s.chapter), step: count(s.step), replay: s.replay === true };
  } catch {
    return null;
  }
}
