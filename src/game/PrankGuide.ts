import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Human } from "../entities/Human";
import type { Item } from "../entities/Item";
import { DISTRICTS, DistrictId, districtAt, districtById } from "../world/Layout";
import { CLEARING } from "../world/Forest";
import { DT } from "../world/districts/Downtown";
import { BEDS, FOUNTAIN, PICNIC, PLINTH } from "../world/districts/Park";
import { MAPLE_HOUSES, OUTHOUSE, PARCEL_STACK, doorStand, frontPoint, hedgeRects } from "../world/districts/Suburbs";
import { PADDOCK, PEN, PEN_PLANK } from "../world/districts/Zoo";
import { wilds } from "./pranks/wilds";
import type { GameContext } from "./GameContext";
import { Controls, sentence } from "./Controls";

// Everything the guidance system knows about each prank, in one place: the steps to show (with the right key or
// button for the device) and a function that says where to go right now. The target is a function, not a fixed
// point, because it follows a person, picks the nearest item, or changes once the goose carries something.
//
// Targets are found by name in ctx.items / ctx.humans, or from the exported district coordinates, so this file
// does not need anything from the prank modules.

// A place in the world to point at. (x, z) is on the ground; y is how high the marker floats.
export interface Spot {
  x: number;
  y: number;
  z: number;
  label: string; // "the sandwich", "Texting Tom"...
}

export interface PrankGuide {
  // 2 to 4 short steps. Device aware: they name the key or the button.
  steps(c: Controls, ctx: GameContext): string[];
  // Where to go right now, or null when there is nothing to point at (for example while you run away).
  where(ctx: GameContext): Spot | null;
  // Which step the goose is on (0-based), worked out from what it is doing. Default 0.
  stage?(ctx: GameContext): number;
  // False when the prank cannot be done at this moment (the Morning Alarm in daylight). Default true.
  available?(ctx: GameContext): boolean;
}

// Where each neighborhood is, for "Go to ..." steps.
const PLACE: Record<DistrictId, string> = {
  village: "the Village (centre)",
  suburbs: "Maple Street (north)",
  park: "Fountain Park (south)",
  downtown: "Downtown (east)",
  forest: "Whispering Woods (west)",
  zoo: "the City Zoo (south-east)",
};

const MARKER_ITEM = 0.9; // the marker floats this far above an item
const MARKER_PERSON = 3.1; // ...and this high above a person's feet
const MARKER_POINT = 2.6; // ...and this high over a place

const UP = Vector3.Up();
const NEAR = 4; // closer than this counts as "arrived" for the stage
const RUN_SPEED = 6.5; // the goose is running above this speed (walking is 4, running 8)

// ---------- Small helpers ----------

const hypot = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
const gooseDist = (ctx: GameContext, x: number, z: number): number => hypot(ctx.goose.position.x, ctx.goose.position.z, x, z);
const currentDistrict = (ctx: GameContext): DistrictId => districtAt(ctx.goose.position.x, ctx.goose.position.z).id;
const goTo = (id: DistrictId, extra = ""): string => `Go to ${PLACE[id]}${extra}`;

export const point = (x: number, z: number, label: string, y = MARKER_POINT): Spot => ({ x, y, z, label });

export function atItem(item: Item, label: string): Spot {
  const p = item.worldPosition;
  return { x: p.x, y: Math.max(p.y, 0) + item.height + MARKER_ITEM, z: p.z, label };
}

export function atPerson(h: Human, label = h.label): Spot {
  return { x: h.position.x, y: h.position.y + MARKER_PERSON, z: h.position.z, label };
}

function atDistrict(id: DistrictId): Spot {
  const d = districtById(id);
  return point((d.minX + d.maxX) / 2, (d.minZ + d.maxZ) / 2, d.name, 4);
}

const itemNamed = (ctx: GameContext, name: string): Item | null => ctx.items.find((i) => i.name === name) ?? null;
const personNamed = (ctx: GameContext, name: string): Human | null => ctx.humans.find((h) => h.name === name) ?? null;
const peopleNamed = (ctx: GameContext, names: string[]): Human[] => ctx.humans.filter((h) => names.includes(h.name));
const awake = (list: Human[]): Human[] => list.filter((h) => !h.hidden);

// The item or person closest to the goose (on the ground).
function nearest<T>(ctx: GameContext, list: T[], at: (t: T) => { x: number; z: number }): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const t of list) {
    const p = at(t);
    const d = gooseDist(ctx, p.x, p.z);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

const nearestItem = (ctx: GameContext, list: Item[]): Item | null => nearest(ctx, list, (i) => i.worldPosition);
const nearestPerson = (ctx: GameContext, list: Human[]): Human | null => nearest(ctx, list, (h) => h.position);
const distToItem = (ctx: GameContext, item: Item | null): number => (item ? gooseDist(ctx, item.worldPosition.x, item.worldPosition.z) : Infinity);
const distToPerson = (ctx: GameContext, h: Human | null): number => (h ? gooseDist(ctx, h.position.x, h.position.z) : Infinity);

// The item the goose carries, if it passes the test.
const carrying = (ctx: GameContext, test: (item: Item) => boolean): Item | null => {
  const item = ctx.goose.carriedItem;
  return item && test(item) ? item : null;
};
const carryingName = (ctx: GameContext, name: string): boolean => ctx.goose.carriedItem?.name === name;
const carryingTag = (ctx: GameContext, tag: string): boolean => !!ctx.goose.carriedItem?.hasTag(tag);

const isRunning = (ctx: GameContext): boolean => ctx.goose.speed > RUN_SPEED;
const chasers = (ctx: GameContext): Human[] => ctx.humans.filter((h) => h.state === "chase" && !h.hidden);

// A person to point at, or the neighborhood's middle when nobody is around (everybody asleep, for example).
function personOrPlace(ctx: GameContext, list: Human[], fallback: DistrictId): Spot {
  const h = nearestPerson(ctx, awake(list));
  return h ? atPerson(h) : atDistrict(fallback);
}

// Steps that start with "Go to <district>": the stage is 0 until the goose is there, then `inside` + 1.
const travel = (ctx: GameContext, id: DistrictId, inside: () => number): number => (currentDistrict(ctx) === id ? 1 + inside() : 0);

// "Stand near it, then act": 0 far, 1 close.
const closeTo = (distance: number, limit = NEAR * 2): number => (distance < limit ? 1 : 0);

// ---------- Places inside neighborhoods ----------

const hideSpots = (): { x: number; z: number }[] => [
  ...MAPLE_HOUSES.flatMap((h) => hedgeRects(h)).map((r) => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 })),
  { x: OUTHOUSE.x, z: OUTHOUSE.z },
];

// Houses whose owner is asleep right now (a sleeping person stands hidden at their own door).
function sleepingDoors(ctx: GameContext): { x: number; z: number }[] {
  const sleepers = ctx.humans.filter((h) => h.hidden && h.name.startsWith("suburbs_"));
  return MAPLE_HOUSES.filter((house) => {
    const stand = doorStand(house);
    return sleepers.some((h) => hypot(h.position.x, h.position.z, stand.x, stand.z) < 0.8);
  }).map((house) => frontPoint(house, 0, 0));
}

const ALTAR = { x: 0, z: -97.2 }; // where the couple stands (see pranks/park.ts)
const LUNCH_PEOPLE = ["park_lunchLou", "park_lunchMia", "park_lunchRay"];
const LUNCH_FOOD = ["park_lunchSandwich", "park_lunchApple", "park_lunchWrap"];
const WALKERS = ["downtown_ped1", "downtown_ped2", "downtown_businessman", "downtown_phoneWalker"];

// People with a hat on their head (for the Hat Collector).
const hatWearers = (ctx: GameContext): Human[] => awake(ctx.humans).filter((h) => !!h.heldItem("head")?.hasTag("hat"));

// Where to point while the goose has not yet made somebody chase it (Outrun, Fake Escape): somebody's belongings.
function somethingToSteal(ctx: GameContext): Spot {
  const owned: Item[] = [];
  for (const h of ctx.humans) {
    const item = h.ownedItem;
    if (item && !item.held && !h.hidden) owned.push(item);
  }
  const item = nearestItem(ctx, owned);
  return item ? atItem(item, `the ${prettyItem(item.name)}`) : atDistrict("village");
}

// "suburbs_shoe_higgins" -> "shoe", "downtown_alarmHandle" -> "alarm handle". Used for prompts too.
export function prettyItem(name: string): string {
  const base = name.split("_")[name.includes("_") ? 1 : 0];
  return base.replace(/\d+$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^lunch /, "");
}

// ---------- The guides ----------

export const GUIDES: Record<string, PrankGuide> = {
  // ===== The Village =====
  sandwich: {
    steps: (c) => ["Walk to the market stall on the east side of the plaza", "Find the sandwich on the ground near the vendor", `${sentence(c.press("grab"))} next to it to grab it. The vendor will chase you!`],
    where: (ctx) => {
      const sandwich = itemNamed(ctx, "sandwich");
      return sandwich && !sandwich.held ? atItem(sandwich, "the sandwich") : null;
    },
    stage: (ctx) => {
      const d = distToItem(ctx, itemNamed(ctx, "sandwich"));
      return d < 2.5 ? 2 : d < 10 ? 1 : 0;
    },
  },
  newspaper: {
    steps: (c) => ["Go to the plaza, the open square in the middle", "Find the newspaper (white with a red top) near the old man", `${sentence(c.press("grab"))} next to it to grab it`],
    where: (ctx) => {
      const paper = itemNamed(ctx, "newspaper");
      return paper && !paper.held ? atItem(paper, "the newspaper") : null;
    },
    stage: (ctx) => {
      const d = distToItem(ctx, itemNamed(ctx, "newspaper"));
      return d < 2.5 ? 2 : d < 10 ? 1 : 0;
    },
  },
  honk10: {
    steps: (c) => ["Walk up to any person (closer than 10 m)", `${sentence(c.press("honk"))} to honk. Hold it for a long, loud honk`, "Keep honking until the counter says 10/10"],
    where: (ctx) => personOrPlace(ctx, ctx.humans, "village"),
    stage: (ctx) => (distToPerson(ctx, nearestPerson(ctx, awake(ctx.humans))) < 10 ? 1 : 0),
  },
  hatInPond: {
    steps: (c) => ["Find the purple hat lying near the plaza", `${sentence(c.press("grab"))} next to it to pick it up`, "Carry it to the pond on the west side of the village", `${sentence(c.press("drop"))} over the water to drop it in`],
    where: (ctx) => {
      if (carryingName(ctx, "hat")) return point(ctx.pond.x, ctx.pond.z, "the pond");
      const hat = itemNamed(ctx, "hat");
      return hat && !hat.held && !hat.attachedTo ? atItem(hat, "the purple hat") : point(ctx.pond.x, ctx.pond.z, "the pond");
    },
    stage: (ctx) => {
      if (carryingName(ctx, "hat")) return ctx.pond.contains(ctx.goose.position.x, ctx.goose.position.z) ? 3 : 2;
      return distToItem(ctx, itemNamed(ctx, "hat")) < 2.5 ? 1 : 0;
    },
  },
  gardenerChase: {
    steps: (c) => ["Find the gardener (green shirt) in the fenced garden", `${sentence(c.press("grab"))} to steal his shovel, or honk at him a lot`, `When he chases you, the prank is done. Run (${c.run})!`],
    where: (ctx) => {
      const gardener = personNamed(ctx, "gardener");
      const shovel = itemNamed(ctx, "shovel");
      if (shovel && !shovel.held && !shovel.attachedTo && !carryingName(ctx, "shovel")) return atItem(shovel, "his shovel");
      return gardener ? atPerson(gardener, "the gardener") : null;
    },
    stage: (ctx) => (carryingName(ctx, "shovel") ? 2 : closeTo(distToPerson(ctx, personNamed(ctx, "gardener")), 9)),
  },
  outrun: {
    steps: (c) => ["Make someone chase you: steal the vendor's sandwich or the old man's newspaper", `Run away (${c.run}): a person cannot catch a running goose`, "Keep going until they give up and stop chasing"],
    where: (ctx) => {
      const chaser = nearestPerson(ctx, chasers(ctx));
      return chaser ? atPerson(chaser, "your chaser") : somethingToSteal(ctx);
    },
    stage: (ctx) => (chasers(ctx).length === 0 ? 0 : isRunning(ctx) ? 2 : 1),
  },
  redHanded: {
    steps: (c) => [`Grab something that belongs to someone (${c.press("grab")}): the vendor's sandwich works well`, "Carry it near its owner so they chase you", "Let them catch you while you still hold it"],
    where: (ctx) => {
      const loot = ctx.goose.carriedItem;
      if (loot) {
        const owner = ctx.humans.find((h) => h.ownedItem === loot && !h.hidden);
        return atPerson(owner ?? nearestPerson(ctx, awake(ctx.humans)) ?? ctx.humans[0], owner ? `${owner.label}` : "someone");
      }
      return somethingToSteal(ctx);
    },
    stage: (ctx) => (ctx.goose.carriedItem ? (chasers(ctx).length > 0 ? 2 : 1) : 0),
  },
  village_staring: {
    steps: () => ["Walk up to a calm person, closer than 3 m", "Face them and stand perfectly still", "Keep staring for 6 seconds without moving: they get uncomfortable"],
    where: (ctx) => personOrPlace(ctx, ctx.humans.filter((h) => h.isCalm), "village"),
    stage: (ctx) => (distToPerson(ctx, nearestPerson(ctx, awake(ctx.humans))) < 3 ? (ctx.goose.speed < 0.3 ? 2 : 1) : 0),
  },
  village_hatCollector: {
    steps: (c) => ["Find a person wearing a hat (the tourist in orange has a sun hat)", `Walk up and ${c.press("grab")}: your long neck takes the hat off their head`, "Collect 3 hats. The owners will chase you"],
    where: (ctx) => {
      const wearer = nearestPerson(ctx, hatWearers(ctx));
      return wearer ? atPerson(wearer, `${wearer.label}'s hat`) : null;
    },
    stage: (ctx) => closeTo(distToPerson(ctx, nearestPerson(ctx, hatWearers(ctx))), 3),
  },

  // ===== Maple Street =====
  suburbs_shoe: {
    steps: (c) => [goTo("suburbs"), `Find a shoe on a doormat. ${sentence(c.press("grab"))} to take it (its owner will chase you!)`, `Hide it: ${c.press("drop")} in a hedge, the outhouse or the pond`],
    where: (ctx) => {
      if (carryingTag(ctx, "shoe")) {
        const spot = nearest(ctx, hideSpots(), (s) => s);
        return spot ? point(spot.x, spot.z, "a hiding place") : null;
      }
      const shoes = ctx.items.filter((i) => i.hasTag("shoe") && i.name.startsWith("suburbs_") && !i.held && !i.attachedTo);
      const shoe = nearestItem(ctx, shoes);
      return shoe ? atItem(shoe, "a shoe") : atDistrict("suburbs");
    },
    stage: (ctx) => travel(ctx, "suburbs", () => (carryingTag(ctx, "shoe") ? 1 : 0)),
  },
  suburbs_alarm: {
    steps: (c, ctx) =>
      ctx.clock.isSleepTime
        ? [goTo("suburbs"), "Walk up to a front door: everyone is asleep until 7 AM", `${sentence(c.press("honk"))} next to the door (hold it for a longer, louder honk)`, "Wake up 3 different houses"]
        : ["It is daytime and the street is awake. Wait until night (10 PM)", goTo("suburbs"), `Then ${c.press("honk")} next to the front doors of 3 sleeping houses`],
    where: (ctx) => {
      const door = nearest(ctx, sleepingDoors(ctx), (d) => d) ?? nearest(ctx, MAPLE_HOUSES.filter((h) => h.occupied).map((h) => frontPoint(h, 0, 0)), (d) => d);
      return door ? point(door.x, door.z, "a front door") : atDistrict("suburbs");
    },
    stage: (ctx) => {
      if (!ctx.clock.isSleepTime) return currentDistrict(ctx) === "suburbs" ? 1 : 0;
      const door = nearest(ctx, sleepingDoors(ctx), (d) => d);
      return travel(ctx, "suburbs", () => (door && gooseDist(ctx, door.x, door.z) < 7 ? 1 : 0));
    },
    available: (ctx) => ctx.clock.isSleepTime,
  },
  suburbs_chair: {
    steps: (c) => [goTo("suburbs"), "Find a porch chair (Mrs. Higgins, Grandpa Walt and Mr. Dobbs have one)", "Wait until its owner walks up to sit down", `${sentence(c.press("grab"))} the chair and pull it away just before they sit`],
    where: (ctx) => {
      const held = ctx.goose.carriedItem;
      if (held?.name.startsWith("suburbs_chair_")) {
        const owner = personNamed(ctx, `suburbs_${held.name.slice("suburbs_chair_".length)}`);
        if (owner) return atPerson(owner);
      }
      const chair = nearestItem(ctx, ctx.items.filter((i) => i.name.startsWith("suburbs_chair_") && !i.held));
      return chair ? atItem(chair, "a porch chair") : atDistrict("suburbs");
    },
    stage: (ctx) => travel(ctx, "suburbs", () => (carrying(ctx, (i) => i.hasTag("chair")) ? 2 : closeTo(distToItem(ctx, nearestItem(ctx, ctx.items.filter((i) => i.hasTag("chair")))), 7))),
  },
  suburbs_tp: {
    steps: (c) => [goTo("suburbs"), "Find the little outhouse in the back yard behind the north houses", `${sentence(c.press("grab"))} the toilet paper roll next to it`, "Run with it: the paper unrolls behind you. Carry it 25 m"],
    where: (ctx) => {
      const roll = itemNamed(ctx, "suburbs_toiletPaper");
      if (!roll || roll.held) return null;
      return atItem(roll, "the toilet paper");
    },
    stage: (ctx) => travel(ctx, "suburbs", () => (carryingName(ctx, "suburbs_toiletPaper") ? 2 : closeTo(distToItem(ctx, itemNamed(ctx, "suburbs_toiletPaper"))))),
  },
  suburbs_follow: {
    steps: () => [goTo("suburbs"), "Walk up to a person (closer than 6 m)", "Stay with the same person for 25 seconds without losing them"],
    where: (ctx) => personOrPlace(ctx, ctx.humans.filter((h) => h.name.startsWith("suburbs_")), "suburbs"),
    stage: (ctx) => travel(ctx, "suburbs", () => closeTo(distToPerson(ctx, nearestPerson(ctx, awake(ctx.humans.filter((h) => h.name.startsWith("suburbs_"))))), 6)),
  },
  suburbs_silent: {
    steps: (c) => [goTo("suburbs"), `Sneak (${c.press("sneak")}) up to a person: stay within 5 m`, "Keep sneaking for 20 seconds. No honking, and stay out of their sight"],
    where: (ctx) => personOrPlace(ctx, ctx.humans.filter((h) => h.name.startsWith("suburbs_")), "suburbs"),
    stage: (ctx) => travel(ctx, "suburbs", () => closeTo(distToPerson(ctx, nearestPerson(ctx, awake(ctx.humans.filter((h) => h.name.startsWith("suburbs_"))))), 5)),
  },
  suburbs_bodyguard: {
    steps: () => [goTo("suburbs"), "Find someone walking along the sidewalk", "Stand right in front of them so they have to stop: 5 seconds in total"],
    where: (ctx) => personOrPlace(ctx, ctx.humans.filter((h) => h.name.startsWith("suburbs_")), "suburbs"),
    stage: (ctx) => travel(ctx, "suburbs", () => closeTo(distToPerson(ctx, nearestPerson(ctx, awake(ctx.humans.filter((h) => h.name.startsWith("suburbs_"))))), 3)),
  },
  suburbs_delivery: {
    steps: (c) => [goTo("suburbs", ": the delivery van is on the south side of the street"), `${sentence(c.press("grab"))} a parcel from the stack behind the van`, "Do it before Courier Carl delivers them: steal 3 parcels"],
    where: (ctx) => {
      const parcel = nearestItem(ctx, ctx.items.filter((i) => i.name.startsWith("suburbs_parcel_") && !i.held && !i.attachedTo));
      return parcel ? atItem(parcel, "a parcel") : point(PARCEL_STACK.x, PARCEL_STACK.z, "the parcel stack");
    },
    stage: (ctx) => travel(ctx, "suburbs", () => (carrying(ctx, (i) => i.hasTag("package")) ? 1 : closeTo(gooseDist(ctx, PARCEL_STACK.x, PARCEL_STACK.z), 9))),
  },

  // ===== Fountain Park =====
  park_sandwich: {
    steps: (c) => [goTo("park"), "Find a bench sitter eating lunch (the benches by the fountain)", `${sentence(c.press("grab"))} next to them to take the food out of their hand`, `Run (${c.run}) 15 m away with it`],
    where: (ctx) => (LUNCH_FOOD.some((n) => carryingName(ctx, n)) ? null : personOrPlace(ctx, peopleNamed(ctx, LUNCH_PEOPLE), "park")),
    stage: (ctx) => travel(ctx, "park", () => (LUNCH_FOOD.some((n) => carryingName(ctx, n)) ? 2 : closeTo(distToPerson(ctx, nearestPerson(ctx, peopleNamed(ctx, LUNCH_PEOPLE)))))),
  },
  park_fakeFriend: {
    steps: (c) => [goTo("park"), "Walk slowly up to someone eating, within 2.5 m", "Stay calm for 4 seconds (no honking, no running) until they say Aww", `Then steal their food (${c.press("grab")}) within 8 seconds`],
    where: (ctx) => personOrPlace(ctx, peopleNamed(ctx, LUNCH_PEOPLE), "park"),
    stage: (ctx) => travel(ctx, "park", () => closeTo(distToPerson(ctx, nearestPerson(ctx, peopleNamed(ctx, LUNCH_PEOPLE))), 3)),
  },
  park_picnic: {
    steps: (c) => [goTo("park"), "Find the picnic blanket on the lawn in the south-east", `Run (${c.run}) through the blanket`, "Scatter 4 things: the basket, cake, cups, fruit..."],
    where: () => point(PICNIC.x, PICNIC.z, "the picnic"),
    stage: (ctx) => travel(ctx, "park", () => closeTo(gooseDist(ctx, PICNIC.x, PICNIC.z), 9)),
  },
  park_imposter: {
    steps: (c) => [goTo("park"), "Find the stone plinth west of the fountain (two stone geese stand by it)", `Climb onto it: ${c.press("jump")}`, "Stand perfectly still for 10 seconds while someone looks at you"],
    where: () => point(PLINTH.x, PLINTH.z, "the statue plinth"),
    stage: (ctx) => {
      const g = ctx.goose.position;
      const on = Math.abs(g.x - PLINTH.x) < PLINTH.half && Math.abs(g.z - PLINTH.z) < PLINTH.half && g.y > 0.05;
      return travel(ctx, "park", () => (on ? 2 : closeTo(gooseDist(ctx, PLINTH.x, PLINTH.z), 9)));
    },
  },
  park_garden: {
    steps: () => [goTo("park"), "Find the flower beds (patches of colourful flowers)", "Walk back and forth through the flowers to trample 12 of them"],
    where: (ctx) => {
      const bed = nearest(ctx, BEDS, (b) => b);
      return bed ? point(bed.x, bed.z, "the flower bed", 2.2) : null;
    },
    stage: (ctx) => travel(ctx, "park", () => (BEDS.some((b) => Math.abs(ctx.goose.position.x - b.x) < b.w / 2 + 1 && Math.abs(ctx.goose.position.z - b.z) < b.d / 2 + 1) ? 1 : 0)),
  },
  park_swimmer: {
    steps: (c) => [goTo("park"), "Find the fountain in the middle of the park", `Hop over the wall into the water (${c.press("jump")})`, `${sentence(c.press("flap"))} in the water to splash 3 people nearby`],
    where: () => point(FOUNTAIN.x, FOUNTAIN.z, "the fountain"),
    stage: (ctx) => travel(ctx, "park", () => (gooseDist(ctx, FOUNTAIN.x, FOUNTAIN.z) < FOUNTAIN.waterRadius ? 2 : closeTo(gooseDist(ctx, FOUNTAIN.x, FOUNTAIN.z), 9))),
  },
  park_takeover: {
    steps: (c) => [goTo("park"), "Find the three bench sitters (two by the fountain, one by the statue)", `${sentence(c.press("honk"))} near each one to chase them off their bench`, "All three benches must be empty at the same time"],
    where: (ctx) => {
      const seated = peopleNamed(ctx, LUNCH_PEOPLE).filter((h) => h.pose === "sit");
      return seated.length > 0 ? atPerson(nearestPerson(ctx, seated) as Human) : point(FOUNTAIN.x, FOUNTAIN.z, "the benches");
    },
    stage: (ctx) => travel(ctx, "park", () => (peopleNamed(ctx, LUNCH_PEOPLE).some((h) => h.pose !== "sit") ? 2 : closeTo(distToPerson(ctx, nearestPerson(ctx, peopleNamed(ctx, LUNCH_PEOPLE))), 6))),
  },
  park_wedding: {
    steps: (c) => [goTo("park", ": the wedding is at the far south end"), "Wait for the ceremony: the couple stands at the altar under the arch", `${sentence(c.press("honk"))} within 3.5 m of the altar`],
    where: () => point(ALTAR.x, ALTAR.z, "the wedding altar"),
    stage: (ctx) => {
      if (currentDistrict(ctx) !== "park" || gooseDist(ctx, ALTAR.x, ALTAR.z) > 8) return 0;
      const bride = personNamed(ctx, "park_bride");
      return bride && hypot(bride.position.x, bride.position.z, ALTAR.x, ALTAR.z) < 3 ? 2 : 1; // is the ceremony on?
    },
  },

  // ===== Downtown =====
  downtown_honkAttack: {
    steps: (c) => [goTo("downtown"), "Walk up right behind a pedestrian (closer than 2.5 m)", `${sentence(c.press("honk"))} 5 times in a row, each from right behind the same person`, "Honk again within 2 seconds, or the streak is lost"],
    where: (ctx) => personOrPlace(ctx, peopleNamed(ctx, WALKERS), "downtown"),
    stage: (ctx) => travel(ctx, "downtown", () => closeTo(distToPerson(ctx, nearestPerson(ctx, peopleNamed(ctx, WALKERS))), 5)),
  },
  downtown_marketRobbery: {
    steps: (c) => [goTo("downtown", ": the farmers' market is in the south"), `${sentence(c.press("grab"))} a vegetable from a stall counter`, "Carry it out of the market, then come back for more: 5 in total. The vendor will chase you!"],
    where: (ctx) => {
      const m = DT.market;
      if (carryingTag(ctx, "vegetable")) {
        const g = ctx.goose.position;
        return point(m.minX - 3, Math.min(m.maxZ, Math.max(m.minZ, g.z)), "outside the market");
      }
      const veg = nearestItem(ctx, ctx.items.filter((i) => i.hasTag("vegetable") && !i.held));
      return veg ? atItem(veg, "a vegetable") : point((m.minX + m.maxX) / 2, (m.minZ + m.maxZ) / 2, "the market");
    },
    stage: (ctx) => (carryingTag(ctx, "vegetable") ? 2 : currentDistrict(ctx) === "downtown" && gooseDist(ctx, DT.stallXs[1], DT.stallZ) < 16 ? 1 : 0),
  },
  downtown_trafficController: {
    steps: (c) => [goTo("downtown", ": the zebra crossing on the road"), "Stand on the white stripes of the crosswalk", `When people try to cross, block them or ${c.press("honk")} to turn them back (4 times)`],
    where: () => point(DT.crosswalk.x, DT.crosswalk.z, "the crosswalk"),
    stage: (ctx) => {
      const c = DT.crosswalk;
      const g = ctx.goose.position;
      const on = g.x > c.minX && g.x < c.maxX && g.z > c.minZ && g.z < c.maxZ;
      return on ? 2 : currentDistrict(ctx) === "downtown" ? 1 : 0;
    },
  },
  downtown_garbageExplosion: {
    steps: (c) => [goTo("downtown", ": the trash bins stand along the road"), `Run (${c.run}) straight into a bin at full speed`, "Knock over 4 bins"],
    where: (ctx) => {
      const bins = ctx.items.filter((i) => i.hasTag("bin") && i.root.getDirection(UP).y > 0.5);
      const bin = nearestItem(ctx, bins);
      return bin ? atItem(bin, "a trash bin") : null;
    },
    stage: (ctx) => travel(ctx, "downtown", () => (isRunning(ctx) ? 1 : 0)),
  },
  downtown_cartThief: {
    steps: () => [goTo("downtown", ": the shopping carts stand in front of the supermarket"), "Walk into a cart to push it", "Keep pushing until it is 30 m away from the cart park"],
    where: (ctx) => {
      const cart = nearestItem(ctx, ctx.items.filter((i) => i.hasTag("cart")));
      return cart ? atItem(cart, "a shopping cart") : point(DT.cartPark.x, DT.cartPark.z, "the cart park");
    },
    stage: (ctx) => travel(ctx, "downtown", () => closeTo(gooseDist(ctx, DT.cartPark.x, DT.cartPark.z), 14)),
  },
  downtown_phoneSnatcher: {
    steps: (c) => [goTo("downtown"), "Find Texting Tom (blue shirt) by the crosswalk: he stares at his phone", `${sentence(c.press("grab"))} next to him to take the phone`, "Run 20 m away before he catches you"],
    where: (ctx) => {
      if (carryingName(ctx, "downtown_phone")) return null;
      const tom = personNamed(ctx, "downtown_phoneWalker");
      return tom ? atPerson(tom, "Texting Tom") : atDistrict("downtown");
    },
    stage: (ctx) => travel(ctx, "downtown", () => (carryingName(ctx, "downtown_phone") ? 2 : closeTo(distToPerson(ctx, personNamed(ctx, "downtown_phoneWalker")), 6))),
  },
  downtown_fireAlarm: {
    steps: (c) => [goTo("downtown", ": the tall office tower is in the north"), "Find the red fire alarm box on the tower wall, next to the door", `${sentence(c.press("grab"))} next to it to pull the handle. Everyone runs out!`],
    where: () => point(DT.alarmBox.x, DT.alarmBox.z, "the fire alarm", DT.alarmBox.y + 1.6),
    stage: (ctx) => travel(ctx, "downtown", () => closeTo(gooseDist(ctx, DT.alarmBox.x, DT.alarmBox.z), 3)),
  },
  downtown_fakePolice: {
    steps: (c) => [goTo("downtown", ": the blue police station is west of the road"), `${sentence(c.press("grab"))} the police hat from the desk outside: it goes on your head`, `${sentence(c.press("honk"))} at 5 people nearby: they put their hands up`],
    where: (ctx) => {
      if (ctx.goose.wornItem?.hasTag("policeHat")) {
        const others = awake(ctx.humans).filter((h) => h.name !== "downtown_officer" && h.state !== "chase");
        const h = nearestPerson(ctx, others);
        return h ? atPerson(h) : null;
      }
      const hat = itemNamed(ctx, "downtown_policeHat");
      return hat && !hat.held ? atItem(hat, "the police hat") : point(DT.policeDesk.x, DT.policeDesk.z, "the police desk");
    },
    stage: (ctx) => (ctx.goose.wornItem?.hasTag("policeHat") ? 2 : currentDistrict(ctx) === "downtown" && gooseDist(ctx, DT.policeDesk.x, DT.policeDesk.z) < 14 ? 1 : 0),
  },

  // ===== Whispering Woods =====
  forest_invisible: {
    steps: (c) => [goTo("forest", ": the campsite"), "Get within 10 m of a camper but out of their sight: stand behind them, hide behind a tent, or sneak", `${sentence(c.press("honk"))} 3 times while they cannot see you`],
    where: (ctx) => {
      const camper = nearestPerson(ctx, awake(ctx.humans.filter((h) => h.name.startsWith("forest_camper"))));
      return camper ? atPerson(camper) : point(CLEARING.x, CLEARING.z, "the campsite");
    },
    stage: (ctx) => travel(ctx, "forest", () => (ctx.humans.some((h) => h.name.startsWith("forest_camper") && !h.seesGoose && h.gooseDistance < 10) ? 1 : 0)),
  },
  forest_fakeEscape: {
    steps: (c) => ["Make someone chase you: steal something of theirs", `Run away (${c.run}) until they give up and stand 5 m or more away`, `Then sneak (${c.press("sneak")}) back to within 3 m of them within 15 seconds`],
    where: (ctx) => {
      const chaser = nearestPerson(ctx, chasers(ctx));
      return chaser ? atPerson(chaser, "your chaser") : somethingToSteal(ctx);
    },
    stage: (ctx) => (chasers(ctx).length === 0 ? 0 : isRunning(ctx) ? 1 : 0),
  },

  // ===== City Zoo =====
  zoo_escape: {
    steps: (c) => [goTo("zoo"), "Get locked in the goose pen: take the keeper's green bucket so he catches you, or wait near the pen at feeding time", `Inside, ${c.press("honk")} at the loose board in the west fence 3 times, or slip out when the gate opens`],
    where: (ctx) => {
      if (insidePen(ctx)) return point(PEN_PLANK.x, PEN_PLANK.z, "the loose board", 1.8);
      const bucket = itemNamed(ctx, "zoo_feedBucket");
      if (bucket && !bucket.held) return atItem(bucket, "the keeper's bucket");
      const keeper = personNamed(ctx, "zoo_keeper");
      return keeper ? atPerson(keeper, "the zookeeper") : atDistrict("zoo");
    },
    stage: (ctx) => (insidePen(ctx) ? 2 : currentDistrict(ctx) === "zoo" ? 1 : 0),
  },
  zoo_mafia: {
    steps: (c) => [goTo("zoo"), "Find the zoo geese in the east paddock", `${sentence(c.press("honk"))} next to them (within 4 m) to recruit 3 geese`, `With 3 geese close by, ${c.press("honk")} near 3 different people: they run away`],
    where: (ctx) => {
      const geese = wilds?.geese ?? [];
      const recruits = geese.filter((g) => g.recruited).length;
      if (recruits >= 3) {
        const person = nearestPerson(ctx, awake(ctx.humans.filter((h) => h.name.startsWith("zoo_"))));
        return person ? atPerson(person) : atDistrict("zoo");
      }
      const goose = nearest(ctx, geese.filter((g) => !g.recruited), (g) => g.position);
      return goose ? point(goose.position.x, goose.position.z, "a zoo goose", 1.9) : point((PADDOCK.minX + PADDOCK.maxX) / 2, (PADDOCK.minZ + PADDOCK.maxZ) / 2, "the goose paddock");
    },
    stage: (ctx) => {
      const geese = wilds?.geese ?? [];
      return travel(ctx, "zoo", () => ((geese.filter((g) => g.recruited).length >= 3 ? 2 : closeTo(gooseDist(ctx, (PADDOCK.minX + PADDOCK.maxX) / 2, (PADDOCK.minZ + PADDOCK.maxZ) / 2), 20))));
    },
  },
};

function insidePen(ctx: GameContext): boolean {
  const g = ctx.goose.position;
  return g.x > PEN.minX && g.x < PEN.maxX && g.z > PEN.minZ && g.z < PEN.maxZ;
}

// Used for a prank somebody else defined that has no guide yet: show its own hint, point at nothing.
export function guideOf(task: { id: string; hint: string }): PrankGuide {
  return GUIDES[task.id] ?? { steps: () => (task.hint ? [task.hint] : ["Try it and see what happens"]), where: () => null };
}

// A short, constant list of the neighborhoods (for the "How to play" map overview).
export const NEIGHBORHOODS = DISTRICTS.map((d) => ({ id: d.id, name: d.name, where: PLACE[d.id], color: d.color }));

// What "How to play" says about the endings and the nest (the text names the right key or button for the device).
export function endingsGuide(c: Controls): string[] {
  return [
    `The day ends at 10 PM, or when you sleep in your nest: the hay ring by the pond in the Village. It opens after 5 minutes of play. Stand in it and ${c.press("grab")} with an empty beak${c.touch ? ", or tap the Sleep button" : " (if something lies in the nest, press Z instead)"}.`,
    "There are 30 endings. How you played the day decides which one you get, and some happen on the spot: you can watch them or keep playing. The Endings button in the menus keeps your collection and gives a hint for every ending you have not found.",
  ];
}
