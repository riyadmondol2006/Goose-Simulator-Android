import { restoreSaves } from "./native/Saves";

const PATIENCE = 2000; // milliseconds: the game never waits longer than this for the saves

// First the saves, then the game.
Promise.race([restoreSaves(), new Promise((resolve) => setTimeout(resolve, PATIENCE))])
  .catch((error) => console.error("The saves could not be restored:", error))
  .finally(() => void import("./main"));
