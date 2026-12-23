import { Observable } from "@babylonjs/core/Misc/observable";

// "offer": an instant ending just happened and the game waits for Watch ending / Keep playing (see EndingOffer.ts).
// "story": a story scene plays: the opening of a chapter, its newspaper, the finale (see ui/StoryScene.ts).
// "ending": the ending scene plays (see EndingScene.ts). "complete" is the results screen after it.
export type GameState = "menu" | "story" | "playing" | "paused" | "offer" | "ending" | "complete";

// What happened during one run. Shown on the level-complete screen.
export interface RunStats {
  time: number; // seconds spent playing (time in the pause menu does not count)
  timesCaught: number;
  score: number;
  bestCombo: number;
  pranksDone: number;
  pranksTotal: number;
  bestChain: number; // the longest prank chain (pranks within 45 s of each other)
  prankPoints: number; // points earned from pranks, including chain bonuses
}

function emptyStats(): RunStats {
  return { time: 0, timesCaught: 0, score: 0, bestCombo: 0, pranksDone: 0, pranksTotal: 0, bestChain: 0, prankPoints: 0 };
}

// Knows which screen the game is on. The menus change the state, and the game loop
// only moves things around while the state is "playing".
export class GameFlow {
  state: GameState = "menu";
  stats: RunStats = emptyStats();
  readonly onChange = new Observable<GameState>();

  get playing(): boolean {
    return this.state === "playing";
  }

  // Back to the main menu with fresh stats (used when a new run is prepared).
  reset(): void {
    this.stats = emptyStats();
    this.set("menu");
  }

  start(): void {
    this.set("playing");
  }

  // A story scene takes over the screen (from the main menu, or when a chapter is finished). play() goes back into the game.
  beginStory(): void {
    if (this.state === "menu" || this.state === "playing") this.set("story");
  }

  endStory(): void {
    if (this.state === "story") this.set("playing");
  }

  pause(): void {
    if (this.state === "playing") this.set("paused");
  }

  resume(): void {
    if (this.state === "paused") this.set("playing");
  }

  // An instant ending happened: the game stops until the player chooses (watch it, or keep playing).
  offer(): void {
    if (this.state === "playing") this.set("offer");
  }

  keepPlaying(): void {
    if (this.state === "offer") this.set("playing");
  }

  // The day ended (or the player chose to watch an ending): the ending scene takes over the screen.
  beginEnding(): void {
    if (this.state === "playing" || this.state === "offer") this.set("ending");
  }

  // The run is over: remember the final numbers and show the results screen.
  finish(result: Pick<RunStats, "score" | "bestCombo" | "pranksDone" | "pranksTotal"> & Partial<Pick<RunStats, "bestChain" | "prankPoints">>): void {
    if (this.state !== "playing" && this.state !== "ending") return;
    Object.assign(this.stats, result);
    this.set("complete");
  }

  private set(state: GameState): void {
    this.state = state;
    this.onChange.notifyObservers(state);
  }
}
