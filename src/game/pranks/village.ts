import type { GameContext } from "../GameContext";

const HONK_NEAR_RANGE = 10;

// The original seven pranks of the village (the plaza, the stall, the garden and the pond).
export function install(ctx: GameContext): void {
  const { tasks, goose } = ctx;
  const human = (name: string) => ctx.humans.find((h) => h.name === name) ?? null;

  tasks.define({ id: "sandwich", title: "Steal the vendor's sandwich", district: "village", points: 100, hint: "The vendor's sandwich sits near the market stall." });
  tasks.define({ id: "newspaper", title: "Swipe the old man's newspaper", district: "village", points: 100, hint: "He left it on the plaza." });
  tasks.define({ id: "honk10", title: "Honk 10 times near people", district: "village", points: 150, target: 10, hint: "Honk (H) within 10 m of anyone." });
  tasks.define({ id: "hatInPond", title: "Drop the hat in the pond", district: "village", points: 200, hint: "The purple hat, into the pond on the west." });
  tasks.define({ id: "gardenerChase", title: "Make the gardener chase you", district: "village", points: 100, hint: "Steal his shovel, or annoy him enough." });
  tasks.define({ id: "outrun", title: "Outrun a chasing human", district: "village", points: 150, hint: "Run (Shift) until they give up." });
  tasks.define({ id: "redHanded", title: "Get caught red-handed with loot", district: "village", points: 150, hint: "Get caught while carrying something." });

  goose.onGrab.add((item) => {
    if (item.name === "sandwich") tasks.progress("sandwich", 1, human("vendor"));
    if (item.name === "newspaper") tasks.progress("newspaper", 1, human("oldMan"));
  });

  goose.onHonk.add((position) => {
    const near = ctx.humans.some((h) => !h.hidden && Math.hypot(h.position.x - position.x, h.position.z - position.z) < HONK_NEAR_RANGE);
    if (near) tasks.progress("honk10");
  });

  for (const h of ctx.humans) {
    h.onStateChange.add((change) => {
      if (change.to === "chase" && change.human.name === "gardener") tasks.progress("gardenerChase", 1, change.human);
      if (change.from === "chase" && change.to === "giveup" && !change.caught) tasks.progress("outrun", 1, change.human);
    });
  }

  goose.onCaught.add((droppedItem) => {
    if (droppedItem) tasks.progress("redHanded");
  });

  // Some pranks are about where things are, not about events.
  const hat = ctx.items.find((item) => item.name === "hat");
  ctx.onUpdate.add(() => {
    if (hat && !hat.held && !hat.attachedTo && ctx.pond.contains(hat.position.x, hat.position.z)) tasks.progress("hatInPond");
  });
}
