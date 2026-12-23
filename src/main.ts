import { Game, StartError } from "./core/Game";

const SLOW_AFTER = 30000; // milliseconds of loading before a reload is offered

// What happened and what to try, in words for a player.
const PROBLEMS: Record<StartError["kind"], [title: string, what: string, advice: string]> = {
  graphics: [
    "This device can't draw the game",
    "The town needs 3D graphics (WebGL 2), and they are not available here.",
    "Update \"Android System WebView\" and Chrome in the Play Store, then try again.",
  ],
  download: [
    "Part of the game did not load",
    "The physics engine could not be started.",
    "Try again. If it keeps happening, update \"Android System WebView\" or install the game again.",
  ],
  other: [
    "The goose tripped over",
    "Something went wrong while the town was being set up.",
    "Try again. If it keeps happening, restart your phone.",
  ],
};

const element = (id: string) => document.getElementById(id);

function showProblem(kind: StartError["kind"]): void {
  const [title, what, advice] = PROBLEMS[kind];
  element("loading")?.classList.add("failed");
  for (const [id, words] of [["problem-title", title], ["problem-what", what], ["problem-try", advice]]) {
    const line = element(id);
    if (line) line.textContent = words;
  }
  for (const id of ["loading-problem", "loading-retry"]) {
    const part = element(id);
    if (part) part.hidden = false;
  }
  element("loading-retry")?.focus();
}

// A very slow connection is not an error, but the player should not have to wonder.
const slow = window.setTimeout(() => {
  const text = element("loading-text");
  if (text) text.textContent = "This is taking a while. You can keep waiting, or try again.";
  const retry = element("loading-retry");
  if (retry) retry.hidden = false;
}, SLOW_AFTER);

async function main(): Promise<void> {
  const canvas = element("game-canvas") as HTMLCanvasElement;
  await new Game(canvas).start();
}

main()
  .catch((error) => {
    console.error("The game failed to start:", error); // for bug reports
    showProblem(error instanceof StartError ? error.kind : "other");
  })
  .finally(() => window.clearTimeout(slow));
