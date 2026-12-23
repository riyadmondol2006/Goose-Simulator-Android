import type { Input } from "../core/Input";
import type { Human } from "../entities/Human";
import type { Item } from "../entities/Item";
import { DISTRICTS, DistrictId, districtAt } from "../world/Layout";
import { CITIZEN_HONK_RANGE, DayFacts } from "./Endings";
import type { GameContext } from "./GameContext";

const NEST_ITEM_RANGE = 5; // grabbed items this close to the nest count for Nest Egg
const MAX_STEP = 3; // a bigger jump between two frames is a teleport, not carrying the toilet paper
const REFRESH = 0.5; // seconds between looks for new people (people created after the tracker)

// Everything the endings need to know about the run so far, in plain counters. It watches the goose, the people and the
// pranks; it decides nothing (that is EndingDirector.ts). All numbers are public so the tests can set them up.
export class EndingTracker {
  playTime = 0; // seconds of play (the pause menu and the offer do not count)

  honks = 0;
  longHonks = 0;
  nearHonks = 0; // honks within 10 m of a person
  lastHonkAt = -Infinity; // playTime of the last honk
  caught = 0;
  sneakSeconds = 0;
  idleSeconds = 0; // seconds without any input (and nobody chasing)

  grabs = 0;
  readonly grabbed = new Set<Item>(); // every different item the goose picked up
  tpDistance = 0; // meters carried with the toilet paper roll (it unrolls behind the goose)
  chasers = 0; // people chasing the goose right now
  maxChasers = 0;

  readonly districtSeconds = emptyCounts();
  readonly prankDoneAt = new Map<string, number>(); // prank id -> playTime when it was finished
  readonly victims = new Map<string, number>(); // person name -> pranks done to them (finished pranks)

  // True while the first-run tutorial is teaching the controls (before its real first prank). Practice honks and
  // grabs don't count, so "The Silent Treatment" and "Model Citizen" stay possible on a first game. Set by MainScene.
  practice: () => boolean = () => false;

  private watched = new WeakSet<Human>();
  private refresh = 0;
  private lastX = NaN;
  private lastZ = NaN;

  constructor(
    private ctx: GameContext,
    private input: Input,
  ) {
    const { goose, tasks } = ctx;
    goose.onHonk.add((position) => {
      if (this.practice()) return;
      this.honks++;
      if (goose.honkKind === "long") this.longHonks++;
      this.lastHonkAt = this.playTime;
      const near = ctx.humans.some((h) => !h.hidden && Math.hypot(h.position.x - position.x, h.position.z - position.z) < CITIZEN_HONK_RANGE);
      if (near) this.nearHonks++;
    });
    goose.onCaught.add(() => this.caught++);
    goose.onGrab.add((item) => {
      if (this.practice()) return;
      this.grabs++;
      this.grabbed.add(item);
    });
    tasks.onTaskComplete.add((task) => this.prankDoneAt.set(task.id, this.playTime));
    this.watchPeople();
  }

  // Call every frame while the game is played.
  update(dt: number): void {
    this.playTime += dt;
    const { goose } = this.ctx;
    const g = goose.position;

    this.districtSeconds[districtAt(g.x, g.z).id] += dt;
    if (goose.stealth) this.sneakSeconds += dt;

    // The toilet paper: the goose carries the roll and the paper unrolls behind it.
    const step = Number.isNaN(this.lastX) ? 0 : Math.hypot(g.x - this.lastX, g.z - this.lastZ);
    this.lastX = g.x;
    this.lastZ = g.z;
    if (goose.carriedItem?.hasTag("toiletPaper") && step < MAX_STEP) this.tpDistance += step;

    // Who chases right now.
    let chasing = 0;
    for (const h of this.ctx.humans) if (h.state === "chase" && !h.hidden) chasing++;
    this.chasers = chasing;
    this.maxChasers = Math.max(this.maxChasers, chasing);

    // Nap Time: nobody touches the controls, and nobody is after the goose. (The idle time starts again at any input.)
    if (this.input.isActive || chasing > 0) this.idleSeconds = 0;
    else this.idleSeconds += dt;

    this.refresh -= dt;
    if (this.refresh <= 0) {
      this.refresh = REFRESH;
      this.watchPeople();
    }
  }

  get pranks(): number {
    return this.ctx.tasks.doneCount;
  }

  // The person who suffered the most pranks (and how many), or null when nobody was pranked.
  get nemesis(): { human: Human | null; name: string; label: string; count: number } | null {
    let best: { name: string; count: number } | null = null;
    for (const [name, count] of this.victims) if (!best || count > best.count) best = { name, count };
    if (!best) return null;
    const human = this.ctx.humans.find((h) => h.name === best?.name) ?? null;
    return { human, name: best.name, label: human?.label ?? best.name, count: best.count };
  }

  // The items the goose picked up that now lie (not held, not worn by somebody) near the nest.
  get nestItems(): Item[] {
    const { x, z } = this.ctx.facts.nest;
    return [...this.grabbed].filter((item) => !item.held && !item.attachedTo && Math.hypot(item.position.x - x, item.position.z - z) < NEST_ITEM_RANGE);
  }

  // How the day went, for the day-end picker.
  facts(how: "clock" | "nest"): DayFacts {
    const districtPranks = emptyCounts();
    for (const t of this.ctx.tasks.tasks) if (t.done) districtPranks[t.district]++;
    return {
      how,
      hour: this.ctx.clock.hour,
      pranks: this.pranks,
      honks: this.honks,
      longHonks: this.longHonks,
      nearHonks: this.nearHonks,
      grabs: this.grabs,
      caught: this.caught,
      sneakSeconds: this.sneakSeconds,
      districtSeconds: { ...this.districtSeconds },
      districtPranks,
      nemesisPranks: this.nemesis?.count ?? 0,
      victims: this.victims.size,
      bestChain: this.ctx.chaos.bestChain,
      nestItems: this.nestItems.length,
    };
  }

  // Every person who is pranked counts (a prank is finished: Human.onWronged). New people are picked up as they appear.
  private watchPeople(): void {
    for (const h of this.ctx.humans) {
      if (this.watched.has(h)) continue;
      this.watched.add(h);
      h.onWronged.add(() => this.victims.set(h.name, (this.victims.get(h.name) ?? 0) + 1));
    }
  }
}

function emptyCounts(): Record<DistrictId, number> {
  return Object.fromEntries(DISTRICTS.map((d) => [d.id, 0])) as Record<DistrictId, number>;
}
