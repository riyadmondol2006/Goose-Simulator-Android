import { Observable } from "@babylonjs/core/Misc/observable";
import type { Input } from "../core/Input";
import type { Human } from "../entities/Human";
import { PLINTH } from "../world/districts/Park";
import type { DistrictId } from "../world/Layout";
import {
  DAY_END_HOUR, EndingBook, EndingDef, EndingId, MIN_PLAY_SECONDS, NEST_UNLOCK_SECONDS, TOTAL_ENDINGS,
  closeTo, eligibleDayEndings, endingById, FLAWLESS_MAX_CAUGHT, pickDayEnding,
} from "./Endings";
import type { EndingTracker } from "./EndingTracker";
import type { GameContext } from "./GameContext";
import { wilds } from "./pranks/wilds";

const CHECK_INTERVAL = 0.1; // seconds between looks at the world (the counters in EndingTracker run every frame)
const OFFER_DELAY_ALL = 2.5; // seconds the "ALL PRANKS DONE!" banner has to itself before the offer (the old results delay)
const MAX_CLOCK_STEP = 5; // game minutes: the clock moving more than this between two looks was set by hand, not played
const STILL_SPEED = 0.3; // slower than this is "standing still"

const PARADE_CHASERS = 4;
const ZOO_CAUGHT = 10;
const TP_METERS = 100;
const NAP_SECONDS = 180;
const ROOSTER_HOUR = 6.5;

const PROMOTED_SECONDS = 5;
const PROMOTED_RANGE = 4;
const ARREST_RANGE = 5;
const DEMO_WORKERS = 3;
const DEMO_WINDOW = 30; // seconds in which the workers must be put into the hands-up pose
const MONUMENT_SECONDS = 45;
const MONUMENT_SEEN_SECONDS = 20;
const RING_SECONDS = 8;
const RING_RANGE = 2;
const FAMILY_GEESE = 3;
const FAMILY_RANGE = 6;
const SWAN_SECONDS = 30;
const SWAN_VIEWERS = 2;
const SWAN_RANGE = 15;

// The four district endings: finishing all pranks of a neighborhood.
const DISTRICT_ENDINGS: [EndingId, DistrictId][] = [
  ["villageLegend", "village"],
  ["mapleWorstNeighbour", "suburbs"],
  ["parkClosed", "park"],
  ["downtownShutdown", "downtown"],
];

export type EndingHow = "dayEnd" | "instant" | "completion";

// What the ending scene and the results screen need to know.
export interface EndingResult {
  ending: EndingDef;
  how: EndingHow;
  isNew: boolean; // not collected before this moment
  name: string | null; // the person who suffered the most pranks (fills {Name})
  closeTo: EndingDef[]; // other endings the day qualified for and the player has not seen
}

export interface UnlockEvent {
  ending: EndingDef;
  isNew: boolean;
  count: number; // endings collected, including this one
}

// What the director cannot find out by itself.
export interface EndingDeps {
  skin: () => string; // the id of the goose's skin ("white")
  hatWorn: () => boolean; // a wardrobe hat or a worn item
  grabTarget: () => unknown; // something the goose could pick up right now (then E grabs it instead of going to sleep)
}

// Watches the game and decides when an ending happens:
//  - instant endings fire the moment their condition comes true (checked 10 times a second), once per run, and are
//    collected at once; the game then stops and offers "Watch ending" or "Keep playing";
//  - the day ends at 10 PM or when the goose sleeps in the nest, and the day-end picker chooses the ending;
//  - finishing all pranks gives a completion ending.
// The numbers of the rules are in docs/ENDINGS.md and the top of this file and Endings.ts.
export class EndingDirector {
  readonly onUnlock = new Observable<UnlockEvent>();
  readonly onOffer = new Observable<EndingDef>(); // the game is stopped: ask Watch ending / Keep playing
  readonly onFinale = new Observable<EndingResult>(); // the ending scene should start

  readonly fired = new Set<EndingId>(); // endings that happened this run (each only once)
  offered: EndingDef | null = null; // the ending the open offer is about
  offerOpen = false;
  dayEnded = false;
  enabled = true; // the story switches the endings (and the end of the day) off: it has its own finale
  result: EndingResult | null = null; // the ending of this run, once the scene started

  // The nest: the goose is in it, and 5 minutes of play have passed.
  inNest = false;
  nestReady = false;
  sleepKey: "E" | "Z" = "E"; // E sleeps when nothing is in reach, else Z (the sleep button shows the one that works)

  // Counters of the instant endings that need time (public for the tests).
  readonly timers = { promoted: 0, monument: 0, monumentSeen: 0, ring: 0, swan: 0 };

  private timer = 0;
  private lastMinutes = Infinity; // the clock at the last look (to see it reach 10 PM)
  private offerAt = 0; // playTime when the offer opens
  private wasNew = new Map<string, boolean>(); // was the ending new when it happened (for the results screen)
  private handsUpAt = new Map<string, number>();
  private wasHandsUp = new Map<string, boolean>();
  private grabbedThisFrame = false; // the goose grabbed or dropped something in this frame (that was the E press)

  constructor(
    private ctx: GameContext,
    private tracker: EndingTracker,
    readonly book: EndingBook,
    private input: Input,
    private deps: EndingDeps,
  ) {
    const { goose, tasks, facts } = ctx;
    goose.onGrab.add(() => (this.grabbedThisFrame = true));
    goose.onDrop.add(() => (this.grabbedThisFrame = true));
    goose.onHonk.add(() => this.onHonk());
    tasks.onAllComplete.add(() => this.allDone());
    facts.onWeddingCrash.add(() => this.onWeddingCrash());
    ctx.onUpdate.add((dt) => this.update(dt));
  }

  // The nest button and the E key may be used.
  get canSleep(): boolean {
    return this.enabled && this.nestReady && this.inNest && !this.dayEnded && !this.offerOpen;
  }

  get playTime(): number {
    return this.tracker.playTime;
  }

  // ---------- Public actions (the UI and the tests use these) ----------

  // Collects an ending right away (saved), tells the UI, and offers it. Each ending happens once per run.
  trigger(id: EndingId | string, how: EndingHow = "instant"): EndingDef | null {
    const ending = endingById(id);
    if (!ending) return null;
    if (this.fired.has(ending.id)) return ending;
    this.fired.add(ending.id);
    const isNew = this.book.add(ending.id);
    this.wasNew.set(ending.id, isNew);
    this.onUnlock.notifyObservers({ ending, isNew, count: this.book.count });
    if (this.dayEnded) return ending;

    // Several at once (the last prank of a neighborhood is also the last prank of the game): offer the biggest.
    const before = this.offered;
    if (!this.offered || weight(ending) > weight(this.offered)) this.offered = ending;
    this.offerAt = Math.max(this.offerAt, this.tracker.playTime + (how === "completion" ? OFFER_DELAY_ALL : 0));
    if (this.offerOpen && this.offered !== before) this.onOffer.notifyObservers(this.offered); // the open offer changes its mind
    return ending;
  }

  // "Watch ending": the ending scene starts and the run is over.
  watch(): EndingResult | null {
    if (!this.offerOpen || !this.offered) return null;
    const ending = this.offered;
    this.offerOpen = false;
    this.offered = null;
    const how: EndingHow = ending.kind === "completion" ? "completion" : "instant";
    return this.begin(this.makeResult(ending, how, this.wasNew.get(ending.id) ?? false, eligibleDayEndings(this.tracker.facts("clock"))));
  }

  // "Keep playing": back into the game. The ending stays collected.
  keep(): void {
    if (!this.offerOpen) return;
    this.offerOpen = false;
    this.offered = null;
    this.ctx.flow.keepPlaying();
  }

  // The day ends: pick the ending of the day, collect it and start the scene.
  endDay(how: "clock" | "nest"): EndingResult | null {
    if (this.dayEnded) return this.result;
    this.dayEnded = true;
    this.offerOpen = false;
    this.offered = null;

    const eligible = eligibleDayEndings(this.tracker.facts(how));
    const seen = (id: string) => this.book.has(id);
    const picked = pickDayEnding(eligible, seen);
    const isNew = !seen(picked.id);
    const result = this.makeResult(picked, "dayEnd", isNew, eligible, seen);
    this.fired.add(picked.id);
    this.book.add(picked.id);
    this.onUnlock.notifyObservers({ ending: picked, isNew, count: this.book.count });
    return this.begin(result);
  }

  // ---------- Every frame ----------

  private update(dt: number): void {
    if (!this.enabled) return;
    const { flow, goose } = this.ctx;
    this.timer += dt;
    const nestWas = this.canSleep;

    // The nest: close enough to its middle, after 5 minutes of play.
    const nest = this.ctx.facts.nest;
    this.inNest = goose.isGrounded && Math.hypot(goose.position.x - nest.x, goose.position.z - nest.z) < nest.inside;
    this.nestReady = this.tracker.playTime >= NEST_UNLOCK_SECONDS;
    if (this.canSleep !== nestWas) this.sleepKey = "E";
    if (this.canSleep) {
      this.sleepKey = this.deps.grabTarget() ? "Z" : "E";
      // E with an empty beak (and nothing in reach, and not the press that just grabbed or dropped something) goes to sleep.
      // Z always does, for the times something lies in the nest.
      const ePressed = this.input.wasPressed("KeyE") && !goose.carriedItem && !this.grabbedThisFrame && !this.deps.grabTarget();
      if (ePressed || this.input.wasPressed("KeyZ")) {
        this.grabbedThisFrame = false;
        this.endDay("nest");
        return;
      }
    }
    this.grabbedThisFrame = false;

    if (flow.playing && this.offered && !this.offerOpen && !this.dayEnded && this.tracker.playTime >= this.offerAt) {
      this.offerOpen = true;
      flow.offer();
      this.onOffer.notifyObservers(this.offered);
      return;
    }

    if (this.timer < CHECK_INTERVAL) return;
    const step = this.timer;
    this.timer = 0;
    this.check(step);
  }

  // The day-end clock and every instant ending that is a state of the world.
  private check(dt: number): void {
    const { clock, tasks, goose, humans, facts } = this.ctx;
    const t = this.tracker;
    if (this.dayEnded) return;
    // The day ends when the clock reaches 10 PM. (Reaching it: a debug jump of the clock past 10 PM is not the end of the day,
    // so tests of the night can set the clock to any late hour.)
    const minutes = clock.totalMinutes;
    const reached = this.lastMinutes < DAY_END_HOUR * 60 && minutes >= DAY_END_HOUR * 60 && minutes - this.lastMinutes < MAX_CLOCK_STEP;
    this.lastMinutes = minutes;
    if (reached) {
      this.endDay("clock");
      return;
    }

    const allowed = t.playTime >= MIN_PLAY_SECONDS; // instant endings need two minutes of play
    const g = goose.position;
    const still = goose.speed < STILL_SPEED;
    const hat = !!goose.wornItem?.hasTag("policeHat");
    const dist = (h: Human) => Math.hypot(h.position.x - g.x, h.position.z - g.z);
    const officer = humans.find((h) => h.name === "downtown_officer") ?? null;

    // 15 Rooster Retired (no wait: it happens in the first minutes): every sleeping house on Maple Street has been woken by a honk.
    const sleepers = facts.sleepers();
    if (clock.hour < ROOSTER_HOUR && sleepers.total > 0 && sleepers.woken >= sleepers.total) this.maybe("roosterRetired");
    // 24 Nap Time (no wait either).
    if (t.idleSeconds >= NAP_SECONDS) this.maybe("napTime");

    // Completion: every prank (also when it happened while the game was stopped).
    if (tasks.tasks.length > 0 && tasks.tasks.every((task) => task.done)) this.allDone();

    if (!allowed) return;

    if (t.caught >= ZOO_CAUGHT) this.maybe("zooExhibit"); // 13
    if (t.chasers >= PARADE_CHASERS) this.maybe("parade"); // 14
    if (t.tpDistance >= TP_METERS) this.maybe("fluffyTown"); // 22
    for (const [id, district] of DISTRICT_ENDINGS) {
      const list = tasks.tasks.filter((task) => task.district === district);
      if (list.length > 0 && list.every((task) => task.done)) this.maybe(id); // 27 to 30
    }

    // 16 Promoted: the prank is done; in the police hat, standing still next to the officer who sees it and has his own cap.
    const proud =
      !!officer && hat && still && tasks.isDone("downtown_fakePolice") && dist(officer) < PROMOTED_RANGE && officer.seesGoose &&
      officer.heldItem("head")?.name === "downtown_policeCap";
    this.timers.promoted = proud ? this.timers.promoted + dt : 0;
    if (this.timers.promoted >= PROMOTED_SECONDS) this.maybe("promoted");

    // 18 Safety Demonstrator: while the fire alarm rings, the police hat puts 3 office workers into the hands-up pose within 30 s.
    if (facts.fireAlarmActive() && hat) {
      for (const w of humans.filter((h) => /^downtown_worker\d/.test(h.name))) {
        const up = !w.hidden && w.pose === "handsUp";
        if (up && !this.wasHandsUp.get(w.name)) this.handsUpAt.set(w.name, t.playTime);
        this.wasHandsUp.set(w.name, up);
      }
      const recent = [...this.handsUpAt.values()].filter((at) => t.playTime - at <= DEMO_WINDOW);
      if (recent.length >= DEMO_WORKERS) this.maybe("safetyDemonstrator");
    } else {
      this.handsUpAt.clear();
      this.wasHandsUp.clear();
    }

    // 19 Monument to Mischief: the goose stands on the plinth like a statue for 45 s, and somebody saw it for 20 s of that.
    const onPlinth = g.y < 0.3 && Math.abs(g.x - PLINTH.x) < PLINTH.half && Math.abs(g.z - PLINTH.z) < PLINTH.half;
    if (tasks.isDone("park_imposter") && onPlinth && still) {
      this.timers.monument += dt;
      if (humans.some((h) => !h.hidden && !h.culled && h.seesGoose)) this.timers.monumentSeen += dt;
    } else {
      this.timers.monument = 0;
      this.timers.monumentSeen = 0;
    }
    if (this.timers.monument >= MONUMENT_SECONDS && this.timers.monumentSeen >= MONUMENT_SEEN_SECONDS) this.maybe("monumentToMischief");

    // 20 Ring Bearer: in a hat, still, at the altar during the ceremony, and no honk since the ceremony began.
    const wedding = facts.wedding();
    const quiet = t.lastHonkAt < t.playTime - wedding.elapsed;
    const atAltar = Math.hypot(g.x - wedding.altar.x, g.z - wedding.altar.z) < RING_RANGE;
    this.timers.ring = wedding.running && atAltar && still && quiet && this.deps.hatWorn() ? this.timers.ring + dt : 0;
    if (this.timers.ring >= RING_SECONDS) this.maybe("ringBearer");

    // 23 Mistaken Identity: a white goose sits still in the pond (no honks) while 2 or more people watch it.
    if (this.deps.skin() === "white" && this.ctx.pond.contains(g.x, g.z) && still) {
      this.timers.swan += humans.filter((h) => !h.hidden && !h.culled && h.gooseDistance < SWAN_RANGE && h.seesGoose).length >= SWAN_VIEWERS ? dt : 0;
    } else {
      this.timers.swan = 0;
    }
    if (this.timers.swan >= SWAN_SECONDS) this.maybe("mistakenIdentity");
  }

  // ---------- Events ----------

  private onHonk(): void {
    if (!this.enabled) return;
    this.timers.swan = 0; // a swan does not honk (and a goose that honked is a goose)
    const { goose, humans } = this.ctx;
    if (goose.honkKind !== "long" || this.tracker.playTime < MIN_PLAY_SECONDS) return;

    // 17 Under Arrest: the officer lost his cap, the goose wears the police hat, and it honks long and loud at him.
    const officer = humans.find((h) => h.name === "downtown_officer");
    const hat = !!goose.wornItem?.hasTag("policeHat");
    if (!officer || !hat || officer.heldItem("head")) return;
    if (officer.gooseDistance < ARREST_RANGE && officer.seesGoose) this.maybe("underArrest");
  }

  // 21 Uninvited Family: the Wedding Crasher honk, with 3 or more recruited zoo geese beside the goose.
  private onWeddingCrash(): void {
    if (!this.enabled) return;
    if (this.tracker.playTime < MIN_PLAY_SECONDS) return;
    const g = this.ctx.goose.position;
    const family = (wilds?.geese ?? []).filter((x) => x.recruited && Math.hypot(x.position.x - g.x, x.position.z - g.z) <= FAMILY_RANGE);
    if (family.length >= FAMILY_GEESE) this.maybe("uninvitedFamily");
  }

  // Every prank is done: Flawless Fowl (caught 2 times or fewer) beats Goose of the Year. The offer waits for the banner.
  private allDone(): void {
    if (!this.enabled) return;
    if (this.fired.has("flawlessFowl") || this.fired.has("gooseOfTheYear")) return;
    this.trigger(this.tracker.caught <= FLAWLESS_MAX_CAUGHT ? "flawlessFowl" : "gooseOfTheYear", "completion");
  }

  private maybe(id: EndingId): void {
    if (!this.fired.has(id)) this.trigger(id);
  }

  // ---------- Internals ----------

  private makeResult(ending: EndingDef, how: EndingHow, isNew: boolean, eligible: EndingDef[], seen = (id: string) => this.book.has(id)): EndingResult {
    return {
      ending,
      how,
      isNew,
      name: this.tracker.nemesis?.label ?? null,
      closeTo: closeTo(eligible, ending, seen),
    };
  }

  private begin(result: EndingResult): EndingResult {
    this.result = result;
    this.ctx.flow.beginEnding();
    this.onFinale.notifyObservers(result);
    return result;
  }

  // For the tests: what the day-end picker would choose right now.
  preview(how: "clock" | "nest" = "clock"): { picked: string; eligible: string[]; closeTo: string[] } {
    const eligible = eligibleDayEndings(this.tracker.facts(how));
    const picked = pickDayEnding(eligible, (id) => this.book.has(id));
    return { picked: picked.id, eligible: eligible.map((e) => e.id), closeTo: closeTo(eligible, picked, (id) => this.book.has(id)).map((e) => e.id) };
  }

  get total(): number {
    return TOTAL_ENDINGS;
  }
}

// Which ending to offer when several happen at once: finishing the game, then a neighborhood, then the rest.
function weight(e: EndingDef): number {
  if (e.id === "flawlessFowl" || e.id === "gooseOfTheYear") return 3;
  return e.kind === "completion" ? 2 : 1;
}
