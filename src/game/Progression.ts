import { Observable } from "@babylonjs/core/Misc/observable";

const KEY = "goose.progress";
const BEST_SCORE_KEY = "goose.best"; // the main menu's best score (see Menus.saveBest)

// What the player has achieved over all runs. It decides what gets unlocked (see Cosmetics.ts)
// and is saved in local storage.
export class Progression {
  totalPranks = 0; // pranks done in every run so far (each finished prank counts once per run)
  bestScore = 0; // best chaos score ever reached (also counts while a run is still going)
  runsFinished = 0; // runs where every prank was done
  bestRunPranks = 0; // most pranks done in a single run

  readonly onChange = new Observable<void>();

  private runPranks = 0;

  constructor(private storage: Storage | null = safeStorage()) {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) ?? "{}") as Partial<Progression>;
      this.totalPranks = Number(saved.totalPranks) || 0;
      this.bestScore = Number(saved.bestScore) || 0;
      this.runsFinished = Number(saved.runsFinished) || 0;
      this.bestRunPranks = Number(saved.bestRunPranks) || 0;
    } catch {
      // Broken save data: start fresh.
    }
    this.bestScore = Math.max(this.bestScore, Number(this.storage?.getItem(BEST_SCORE_KEY)) || 0);
  }

  // A prank was finished.
  addPrank(): void {
    this.totalPranks++;
    this.runPranks++;
    this.bestRunPranks = Math.max(this.bestRunPranks, this.runPranks);
    this.changed();
  }

  // Call whenever the chaos score changes.
  noteScore(score: number): void {
    if (score <= this.bestScore) return;
    this.bestScore = score;
    this.changed();
  }

  // The run ended because every prank was done.
  finishRun(score: number): void {
    this.runsFinished++;
    this.bestScore = Math.max(this.bestScore, score);
    this.changed();
  }

  private changed(): void {
    try {
      const data = { totalPranks: this.totalPranks, bestScore: this.bestScore, runsFinished: this.runsFinished, bestRunPranks: this.bestRunPranks };
      this.storage?.setItem(KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked: progress only lasts for this visit.
    }
    this.onChange.notifyObservers();
  }
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
