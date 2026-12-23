import type { Item } from "../../entities/Item";
import type { GameContext } from "../GameContext";

const HONK_NEAR_RANGE = 10; // a honk only scores if a human is this close
const POINTS_HONK = 5;
const POINTS_FIRST_GRAB = 10;
const POINTS_CHASED = 20;
const POINTS_ESCAPED = 30;

// Small chaos points that are not tied to one prank: honking near people, grabbing things,
// being chased and escaping. Installed last, so it sees the people of every district.
export function install(ctx: GameContext): void {
  const grabbedBefore = new Set<Item>();

  ctx.goose.onGrab.add((item) => {
    if (grabbedBefore.has(item)) return;
    grabbedBefore.add(item);
    ctx.chaos.add(POINTS_FIRST_GRAB, "Sticky beak");
  });

  ctx.goose.onHonk.add((position) => {
    const near = ctx.humans.some((h) => !h.hidden && Math.hypot(h.position.x - position.x, h.position.z - position.z) < HONK_NEAR_RANGE);
    if (near) ctx.chaos.add(POINTS_HONK, "Honk");
  });

  for (const human of ctx.humans) {
    human.onStateChange.add((change) => {
      if (change.to === "chase") ctx.chaos.add(POINTS_CHASED, "Chased");
      // A human that stops chasing without having caught the goose means the goose got away.
      if (change.from === "chase" && change.to === "giveup" && !change.caught) ctx.chaos.add(POINTS_ESCAPED, "Escaped");
    });
  }

  // Being caught always ends the combo (after any points above are given).
  ctx.goose.onCaught.add(() => ctx.chaos.breakCombo());
}
