import { Observable } from "@babylonjs/core/Misc/observable";
import type { DistrictId } from "../world/Layout";

// The 30 endings, written down as data (the rules and the texts are in docs/ENDINGS.md), the saved collection and the
// day-end picker. Nothing here looks at the game: EndingDirector.ts watches the game and calls into this file.

// ---------- Rules (numbers from docs/ENDINGS.md) ----------
export const TOTAL_ENDINGS = 30;
export const DAY_END_HOUR = 22; // the day ends at 10 PM...
export const NEST_UNLOCK_SECONDS = 300; // ...or when the goose goes to sleep in the nest, once this much has been played
export const MIN_PLAY_SECONDS = 120; // instant endings never fire before this (so none happens by accident in the first minutes)

const SILENT_PRANKS = 10;
const EARLY_PRANKS = 10;
const EARLY_HOUR = 12;
const CITIZEN_DISTRICTS = 3;
const CITIZEN_SECONDS = 30;
const CITIZEN_HONK_RANGE = 10; // "honks within 10 m of a person" is counted by the tracker
const UNCONFIRMED_PRANKS = 6;
const UNCONFIRMED_SNEAK = 180;
const UNTOUCHABLE_PRANKS = 15;
const NEST_EGG_ITEMS = 6;
const NEMESIS_PRANKS = 5;
const TOWN_MEETING_VICTIMS = 10;
const CHAIN_LENGTH = 5;
const NOISE_HONKS = 80;
const NOISE_LONG_HONKS = 20;
const NOISE_PRANKS = 4;
const TOUR_SECONDS = 45;
export const FLAWLESS_MAX_CAUGHT = 2;

export type EndingId =
  | "silentTreatment" | "earlyToBed" | "modelCitizen" | "unconfirmedGoose" | "untouchable" | "nestEgg"
  | "archNemesis" | "townMeeting" | "chainReaction" | "noiseComplaint" | "grandTour" | "justAnotherDay"
  | "zooExhibit" | "parade" | "roosterRetired" | "promoted" | "underArrest" | "safetyDemonstrator"
  | "monumentToMischief" | "ringBearer" | "uninvitedFamily" | "fluffyTown" | "mistakenIdentity"
  | "napTime"
  | "flawlessFowl" | "gooseOfTheYear" | "villageLegend" | "mapleWorstNeighbour" | "parkClosed" | "downtownShutdown";

export type EndingKind = "dayEnd" | "instant" | "silly" | "completion";
export type EndingCategory = "loud" | "sneaky" | "kind" | "speedy" | "completionist" | "silly";
// What the epilogue is printed on in the ending scene.
export type CardStyle = "newspaper" | "postcard" | "poster" | "plain";
// The eight ways the ending scene can be staged (see ui/EndingScene.ts).
export type StagingId = "silhouette" | "sleep" | "orbit" | "gather" | "photo" | "high" | "parade" | "dispersal";

export interface EndingDef {
  id: EndingId;
  number: number; // 1..30, as in the docs
  title: string;
  kind: EndingKind;
  category: EndingCategory;
  secret: boolean; // a secret ending (the gallery still shows its hint)
  card: CardStyle;
  staging: StagingId;
  epilogue: string[]; // {Name} is replaced by the name of the person (Arch-Nemesis)
  hint: string; // the gallery hint of a locked ending
}

export const CATEGORY_NAMES: Record<EndingCategory, string> = {
  loud: "Loud",
  sneaky: "Sneaky",
  kind: "Kind",
  speedy: "Speedy",
  completionist: "Completionist",
  silly: "Silly",
};

function ending(
  number: number, id: EndingId, title: string, kind: EndingKind, category: EndingCategory, card: CardStyle, staging: StagingId,
  epilogue: string[], hint: string, secret = false,
): EndingDef {
  return { id, number, title, kind, category, secret, card, staging, epilogue, hint };
}

// In the order of the docs: the 12 day-end endings (in priority order), the instant ones, the silly one, the completion ones.
export const ENDINGS: EndingDef[] = [
  ending(1, "silentTreatment", "The Silent Treatment", "dayEnd", "sneaky", "poster", "silhouette",
    ["Ten pranks. Not one honk.", "The town is more frightened than ever.", "\"It's the quiet ones,\" says Grandpa Walt."],
    "Sometimes the loudest thing a goose can say is nothing.", true),
  ending(2, "earlyToBed", "Early to Bed", "dayEnd", "speedy", "plain", "sleep",
    ["Up at 4:40, done by lunch.", "The goose calls it work-life balance.", "The town calls it a short day of chaos, thankfully."],
    "Work hard, then nap early. Before lunch, even."),
  ending(3, "modelCitizen", "Model Citizen", "dayEnd", "kind", "poster", "gather",
    ["The town awarded its best-behaved resident a certificate.", "The goose looked disappointed to discover it was not edible."],
    "Try giving the town absolutely nothing to complain about."),
  ending(4, "unconfirmedGoose", "The Unconfirmed Goose", "dayEnd", "sneaky", "newspaper", "dispersal",
    ["Six complaints arrived without a reliable description.", "The official suspect is \"possibly a breeze with feet.\""],
    "Leave evidence of mischief, but very little evidence of yourself."),
  ending(5, "untouchable", "The Untouchable", "dayEnd", "sneaky", "poster", "sleep",
    ["Fifteen pranks. Zero arrests. One goose.", "The officer pinned a photo to his corkboard. It is a blur.", "He looks at it every night."],
    "Make plenty of trouble, but never let a hand touch your feathers."),
  ending(6, "nestEgg", "Nest Egg", "dayEnd", "kind", "plain", "orbit",
    ["The goose has a sandwich, a shoe and a few things nobody can name.", "It cannot use any of them.", "It has never been happier."],
    "Bring your trophies home. A goose needs a decorated nest."),
  ending(7, "archNemesis", "Arch-Nemesis", "dayEnd", "loud", "poster", "gather",
    ["{Name} vs. The Goose: the rivalry continues.", "{Name} has started training at dawn.", "The goose has started sleeping in."],
    "Pick on one person. Really commit to it."),
  ending(8, "townMeeting", "Town Meeting", "dayEnd", "loud", "newspaper", "gather",
    ["An emergency meeting was held in the plaza.", "The motion \"Do something about the goose\" passed unanimously.", "Nobody knows what \"something\" is."],
    "Make sure lots of different people have a story about you."),
  ending(9, "chainReaction", "Chain Reaction", "dayEnd", "speedy", "newspaper", "parade",
    ["Witnesses describe the day as \"one long scream\".", "Investigators traced it back to a single honk.", "They are still looking for the goose."],
    "Don't stop between pranks. Keep the chain alive."),
  ending(10, "noiseComplaint", "Noise Complaint", "dayEnd", "loud", "newspaper", "gather",
    ["Town council passes Honk Ordinance 7B.", "The ordinance is 40 pages long.", "The goose ate page 12."],
    "Honk. Then honk longer. Then keep honking."),
  ending(11, "grandTour", "The Grand Tour", "dayEnd", "completionist", "postcard", "high",
    ["Six neighbourhoods. One goose. Zero souvenirs paid for.", "Postcards arrive at every house: \"Wish you were here. Honk.\""],
    "See the whole town in one day, and leave your mark everywhere."),
  ending(12, "justAnotherDay", "Just Another Day", "dayEnd", "silly", "newspaper", "sleep",
    ["Local goose has a perfectly normal day.", "Some sandwiches went missing. Some people screamed.", "Experts call it \"Tuesday\". It was Thursday."],
    "Every day ends somehow. Just finish one."),

  ending(13, "zooExhibit", "Zoo Exhibit", "instant", "loud", "poster", "gather",
    ["After the tenth arrest, the town gave up.", "The goose now has a pen, a plaque and a fan club.", "Visiting hours: 9 to 5. Honking hours: always."],
    "Get caught. A lot. They'll find a permanent home for you."),
  ending(14, "parade", "The Parade", "instant", "loud", "poster", "parade",
    ["The town held its first parade in years.", "It was not planned.", "The goose was the float."],
    "One chaser is a problem. Four is a celebration."),
  ending(15, "roosterRetired", "Rooster Retired", "instant", "speedy", "postcard", "silhouette",
    ["The Maple Street rooster has been let go.", "\"We found someone more reliable,\" said Mrs. Higgins.", "The goose starts at 4:40 sharp."],
    "Wake up the whole street, not just part of it. Before 6:30."),
  ending(16, "promoted", "Promoted", "instant", "kind", "plain", "gather",
    ["The officer studied the new recruit for a long moment.", "\"Good posture. Strong voice. Sharp hat.\"", "Sergeant Goose starts Monday."],
    "If you're going to wear the uniform, report for duty."),
  ending(17, "underArrest", "Under Arrest", "instant", "loud", "plain", "gather",
    ["The officer put his hands up.", "Out of habit, he read himself his rights.", "The goose let him off with a warning."],
    "An officer without his cap is just a man. A goose with one is the law.", true),
  ending(18, "safetyDemonstrator", "Safety Demonstrator", "instant", "loud", "newspaper", "gather",
    ["The evacuation drill received mixed feedback.", "Everyone left promptly.", "Nobody understood the goose's instructions."],
    "Combine an urgent announcement with questionable authority."),
  ending(19, "monumentToMischief", "Monument to Mischief", "instant", "sneaky", "plain", "orbit",
    ["The park committee voted to keep the new statue.", "It is \"bold\". It is \"modern\".", "Every so often, it steals a sandwich."],
    "Pretending to be a statue is a prank. Committing to it is art."),
  ending(20, "ringBearer", "Ring Bearer", "instant", "kind", "postcard", "photo",
    ["The bride looked down at the goose. The goose looked up.", "\"...Does it have the rings?\"", "It did not. Everyone agreed it was still the best part."],
    "Weddings need a guest in a fine hat. Try not to crash it."),
  ending(21, "uninvitedFamily", "Uninvited Family", "instant", "loud", "postcard", "photo",
    ["The groom's side had geese.", "Nobody knew the groom had geese.", "The cake did not survive."],
    "A wedding is about family. Bring yours.", true),
  ending(22, "fluffyTown", "Fluffy Town", "instant", "silly", "newspaper", "high",
    ["Maple Street woke up to a gentle white blanket.", "Children built snowmen. The snowmen unrolled.", "The outhouse has filed a missing-roll report."],
    "25 metres is a prank. 100 metres is a lifestyle."),
  ending(23, "mistakenIdentity", "Mistaken Identity", "instant", "sneaky", "postcard", "orbit",
    ["\"What a lovely swan,\" said a passer-by.", "The goose did not correct them.", "It has been a swan ever since. It honks gracefully."],
    "Sit very still on the pond. Let them think you're something fancier."),

  ending(24, "napTime", "Nap Time", "silly", "silly", "plain", "sleep",
    ["The goose closed its eyes. Just for a second.", "The town tiptoed past for three hours.", "It was the best day they'd had all year."],
    "Even villains need a rest. Put the controller down."),

  ending(25, "flawlessFowl", "Flawless Fowl", "completion", "completionist", "poster", "parade",
    ["Thirty-seven pranks. Hardly a feather out of place.", "Historians will argue over whether the goose was ever really caught,", "or whether the town was caught by the goose."],
    "Do everything, and only get caught when the prank asks for it."),
  ending(26, "gooseOfTheYear", "Goose of the Year", "completion", "completionist", "poster", "gather",
    ["GOOSE OF THE YEAR. The vote was 0 to 1.", "The goose voted for itself.", "The trophy was stolen during the ceremony, by the winner."],
    "Do everything. Every last thing."),
  ending(27, "villageLegend", "Village Legend", "completion", "completionist", "postcard", "gather",
    ["The vendor has a new sign: \"Sandwiches. Guarded.\"", "The old man reads his paper in a locked room.", "The plaza has never been so peaceful. Or so suspicious."],
    "Master the village where it all began."),
  ending(28, "mapleWorstNeighbour", "Maple Street's Worst Neighbour", "completion", "completionist", "newspaper", "gather",
    ["Property listings on Maple Street now say:", "\"Charming. Quiet. Goose nearby.\"", "Nobody is moving in."],
    "Be the neighbour the whole street talks about."),
  ending(29, "parkClosed", "Park Closed for Renovation", "completion", "completionist", "poster", "high",
    ["Fountain Park is temporarily closed.", "Reason given: \"Goose.\"", "The goose was not consulted, and has continued to visit."],
    "Spoil every pleasure the park has to offer."),
  ending(30, "downtownShutdown", "Downtown Shutdown", "completion", "completionist", "newspaper", "dispersal",
    ["Shops shut early. The office went home.", "Downtown's new opening hours: whenever the goose is asleep."],
    "Bring the busy part of town to a standstill."),
];

export const ENDING_BY_ID = new Map<string, EndingDef>(ENDINGS.map((e) => [e.id, e]));

export function endingById(id: string): EndingDef | null {
  return ENDING_BY_ID.get(id) ?? null;
}

// The epilogue with {Name} filled in.
export function epilogueLines(e: EndingDef, name: string | null): string[] {
  return e.epilogue.map((line) => line.replace(/\{Name\}/g, name ?? "Your nemesis"));
}

// ---------- The collection (saved in local storage) ----------

const KEY = "goose.endings";

// The endings the player has seen, in the order they were collected. Saved at once, so closing the tab never loses one.
export class EndingBook {
  readonly onChange = new Observable<void>();
  private ids: string[] = [];

  constructor(private storage: Storage | null = safeStorage()) {
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(KEY) ?? "[]");
      if (Array.isArray(saved)) this.ids = saved.filter((id): id is string => typeof id === "string" && ENDING_BY_ID.has(id));
    } catch {
      // Broken save data: start with an empty collection.
    }
    this.ids = [...new Set(this.ids)];
  }

  get count(): number {
    return this.ids.length;
  }

  get list(): readonly string[] {
    return this.ids;
  }

  has(id: string): boolean {
    return this.ids.includes(id);
  }

  // Collects an ending. Returns true when it is new.
  add(id: string): boolean {
    if (!ENDING_BY_ID.has(id) || this.has(id)) return false;
    this.ids.push(id);
    this.save();
    this.onChange.notifyObservers();
    return true;
  }

  clear(): void {
    this.ids = [];
    this.save();
    this.onChange.notifyObservers();
  }

  private save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.ids));
    } catch {
      // Storage full or blocked (private mode): the collection only lasts for this visit.
    }
  }
}

// ---------- The day-end picker ----------

// How the day went. EndingTracker.facts() fills it in.
export interface DayFacts {
  how: "clock" | "nest"; // the clock ran out (10 PM), or the goose went to sleep in the nest
  hour: number; // the time of day when it ended
  pranks: number;
  honks: number;
  longHonks: number;
  nearHonks: number; // honks within 10 m of a person
  grabs: number; // times the goose picked something up
  caught: number;
  sneakSeconds: number;
  districtSeconds: Record<DistrictId, number>;
  districtPranks: Record<DistrictId, number>;
  nemesisPranks: number; // pranks suffered by the person who suffered the most
  victims: number; // different people who were pranked
  bestChain: number;
  nestItems: number; // grabbed items lying within 5 m of the nest
}

const DISTRICT_IDS: DistrictId[] = ["village", "suburbs", "park", "downtown", "forest", "zoo"];

// The tests of the 12 day-end endings, in priority order (the first eligible one wins, unseen ones first).
const DAY_END_RULES: [EndingId, (f: DayFacts) => boolean][] = [
  ["silentTreatment", (f) => f.honks === 0 && f.pranks >= SILENT_PRANKS],
  ["earlyToBed", (f) => f.how === "nest" && f.hour < EARLY_HOUR && f.pranks >= EARLY_PRANKS],
  ["modelCitizen", (f) =>
    f.pranks === 0 && f.grabs === 0 && f.nearHonks === 0 && f.caught === 0 &&
    DISTRICT_IDS.filter((d) => f.districtSeconds[d] >= CITIZEN_SECONDS).length >= CITIZEN_DISTRICTS],
  ["unconfirmedGoose", (f) => f.pranks >= UNCONFIRMED_PRANKS && f.sneakSeconds >= UNCONFIRMED_SNEAK && f.caught === 0],
  ["untouchable", (f) => f.pranks >= UNTOUCHABLE_PRANKS && f.caught === 0],
  ["nestEgg", (f) => f.nestItems >= NEST_EGG_ITEMS],
  ["archNemesis", (f) => f.nemesisPranks >= NEMESIS_PRANKS],
  ["townMeeting", (f) => f.victims >= TOWN_MEETING_VICTIMS],
  ["chainReaction", (f) => f.bestChain >= CHAIN_LENGTH],
  ["noiseComplaint", (f) => f.honks >= NOISE_HONKS && f.longHonks >= NOISE_LONG_HONKS && f.pranks >= NOISE_PRANKS],
  ["grandTour", (f) => DISTRICT_IDS.every((d) => f.districtPranks[d] >= 1 && f.districtSeconds[d] >= TOUR_SECONDS)],
  ["justAnotherDay", () => true], // the fallback: any day ends somehow
];

export const FALLBACK_ENDING: EndingId = "justAnotherDay";
export { CITIZEN_HONK_RANGE };

// Every day-end ending whose test passes, in priority order (the fallback is always last).
export function eligibleDayEndings(f: DayFacts): EndingDef[] {
  return DAY_END_RULES.filter(([, test]) => test(f)).map(([id]) => ENDING_BY_ID.get(id) as EndingDef);
}

// The ending of the day: the first eligible one the player has not seen yet, else simply the first eligible one.
export function pickDayEnding(eligible: EndingDef[], seen: (id: string) => boolean): EndingDef {
  return eligible.find((e) => !seen(e.id)) ?? eligible[0];
}

// The other eligible endings the player has not collected, to tease on the results screen ("You were close to: ???").
// The fallback is not a tease: every day qualifies for it.
export function closeTo(eligible: EndingDef[], picked: EndingDef, seen: (id: string) => boolean): EndingDef[] {
  return eligible.filter((e) => e !== picked && e.id !== FALLBACK_ENDING && !seen(e.id));
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
