import type { GameContext } from "../GameContext";
import * as village from "./village";
import * as suburbs from "./suburbs";
import * as park from "./park";
import * as downtown from "./downtown";
import * as wilds from "./wilds";
import * as common from "./common";

// Every prank module, in the order their pranks appear in the prank book.
// `common` (small points for honks, grabs and chases) goes last so it sees everyone.
const MODULES = [village, suburbs, park, downtown, wilds, common];

export function installPranks(ctx: GameContext): void {
  for (const module of MODULES) module.install(ctx);
}
