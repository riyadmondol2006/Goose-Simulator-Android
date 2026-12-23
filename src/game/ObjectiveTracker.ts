import { Observable } from "@babylonjs/core/Misc/observable";
import type { GameContext } from "./GameContext";
import type { Task } from "./TaskManager";
import { Controls } from "./Controls";
import { PrankGuide, Spot, guideOf } from "./PrankGuide";
import { districtAt } from "../world/Layout";

const REFRESH = 0.1; // seconds between updates (the target, the distance and the steps change slowly)
const HINT_SECONDS = 6; // how long the goose's hint bubble stays
const HINT_HEIGHT = 2.2; // meters above the goose's feet
const NO_DISTANCE = -1;

export interface GuideInfo {
  steps: string[];
  stage: number;
  spot: Spot | null;
}

// What the story asks for right now (see game/story/StoryDirector.ts). While there is one, the goal panel, the marker, the
// map and the hint all show it instead of a prank.
export interface StoryGoal {
  title: string;
  count: string; // "2/5", or ""
  steps: string[];
  stage: number;
  spot: Spot | null;
}

// Decides which prank the player is working on right now (the "current goal") and keeps its target, its distance and
// its steps up to date. All the knowledge about each prank lives in PrankGuide.ts; this class only picks and polls.
//
// The tracked prank is picked automatically: the nearest unfinished prank of the neighborhood the goose is in, else the
// nearest unfinished one anywhere. The player can pin another one (the prank book, or the T key); it then stays until
// it is done.
export class ObjectiveTracker {
  trackedId: string | null = null;
  pinned = false; // chosen by the player (or the tutorial): the tracker does not change it by itself
  spot: Spot | null = null;
  distance = NO_DISTANCE; // meters on the ground to the spot, or -1 when there is nothing to point at
  stage = 0; // which step the goose is on
  steps: string[] = [];
  // Counts every visible change (another prank, other steps or stage), so the screen only redraws when it must.
  version = 0;

  // A tracked prank was completed: `next` is what the tracker picks now.
  readonly onComplete = new Observable<{ done: Task; next: Task | null }>();
  readonly onPing = new Observable<void>(); // the hint was asked for: flash the marker

  // Set in story mode: the current step of the story (or null between two steps).
  story: (() => StoryGoal | null) | null = null;
  private storyKey = "";
  private storyGoal: StoryGoal | null = null;

  private timer = 0;
  private lastDistrict: string;
  private stepsKey = "";

  constructor(
    private ctx: GameContext,
    private controls: Controls,
  ) {
    this.lastDistrict = this.district();
    ctx.tasks.onTaskComplete.add((task) => {
      if (this.story || task.id !== this.trackedId) return;
      this.pinned = false;
      const next = this.pick();
      this.onComplete.notifyObservers({ done: task, next });
    });
    this.pick();
  }

  get task(): Task | null {
    return this.trackedId ? this.ctx.tasks.get(this.trackedId) ?? null : null;
  }

  // The headline of the goal panel, and "2/5" for goals that are done several times.
  get title(): string | null {
    return this.story ? this.storyGoal?.title ?? "" : this.task?.title ?? null;
  }

  get count(): string {
    if (this.story) return this.storyGoal?.count ?? "";
    const task = this.task;
    return task && task.target > 1 && !task.done ? `${task.progress}/${task.target}` : "";
  }

  // What the guide says about any prank right now (steps, which step, the target). Also used by tests.
  guideFor(id: string): GuideInfo | null {
    const task = this.ctx.tasks.get(id);
    if (!task) return null;
    const guide = guideOf(task);
    const steps = guide.steps(this.controls, this.ctx);
    return { steps, stage: Math.max(0, Math.min(steps.length - 1, this.stageOf(guide))), spot: guide.where(this.ctx) };
  }

  // The player (or the tutorial) chooses a prank to follow.
  track(id: string): boolean {
    if (this.story) return false;
    const task = this.ctx.tasks.get(id);
    if (!task || task.done) return false;
    this.pinned = true;
    this.set(id);
    return true;
  }

  // The T key: the next unfinished prank of this neighborhood (or of the whole town when it is finished here).
  cycle(): Task | null {
    if (this.story) {
      this.hint();
      return null;
    }
    const open = this.ctx.tasks.tasks.filter((t) => !t.done);
    if (open.length === 0) return null;
    const here = this.district();
    let list = open.filter((t) => t.district === here && this.isAvailable(t));
    if (list.length === 0) list = open.filter((t) => this.isAvailable(t)).sort((a, b) => this.distanceTo(a) - this.distanceTo(b));
    if (list.length === 0) list = open;
    const index = list.findIndex((t) => t.id === this.trackedId);
    const next = list[(index + 1) % list.length];
    this.track(next.id);
    this.ctx.popup(`Goal: ${next.title}`);
    return next;
  }

  // The G key or the "?" button: the goose says what to do next and the marker pings.
  hint(): string {
    const task = this.task;
    if (!task && !this.story) return "";
    const step = this.steps[Math.min(this.stage, this.steps.length - 1)] ?? task?.hint ?? "";
    if (!step) return "";
    const text = this.distance > 3 ? `${step} (${Math.round(this.distance)} m)` : step;
    this.ctx.labels.say(this.ctx.goose.root, text, HINT_SECONDS, HINT_HEIGHT, "hint");
    this.onPing.notifyObservers();
    return text;
  }

  // Call every frame while the game is played.
  update(dt: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = REFRESH;

    if (this.story) {
      this.refreshStory(this.story());
      return;
    }
    const task = this.task;
    if (!task || task.done || (!this.pinned && !this.isAvailable(task))) this.pick();
    const here = this.district();
    if (here !== this.lastDistrict) {
      this.lastDistrict = here;
      if (!this.pinned) this.pick();
    }
    this.refresh();
  }

  // ---------- Internals ----------

  private district(): string {
    return districtAt(this.ctx.goose.position.x, this.ctx.goose.position.z).id;
  }

  private isAvailable(task: Task): boolean {
    return guideOf(task).available?.(this.ctx) !== false;
  }

  private distanceTo(task: Task): number {
    const spot = guideOf(task).where(this.ctx);
    if (!spot) return Infinity;
    return Math.hypot(spot.x - this.ctx.goose.position.x, spot.z - this.ctx.goose.position.z);
  }

  // The nearest unfinished prank in the current neighborhood, else the nearest one anywhere.
  private pick(): Task | null {
    const open = this.ctx.tasks.tasks.filter((t) => !t.done && this.isAvailable(t));
    const here = this.district();
    const local = open.filter((t) => t.district === here);
    const pool = local.length > 0 ? local : open;
    let best: Task | null = null;
    let bestDistance = Infinity;
    for (const task of pool) {
      const d = this.distanceTo(task);
      if (best === null || d < bestDistance) {
        best = task;
        bestDistance = d;
      }
    }
    this.set(best?.id ?? null);
    return best;
  }

  private set(id: string | null): void {
    if (id !== this.trackedId) {
      this.trackedId = id;
      this.version++;
    }
    this.timer = REFRESH;
    this.refresh();
  }

  private stageOf(guide: PrankGuide): number {
    return guide.stage?.(this.ctx) ?? 0;
  }

  // The same for the story: copy what it asks for, and count a change when the panel must be redrawn.
  private refreshStory(goal: StoryGoal | null): void {
    this.storyGoal = goal;
    this.spot = goal?.spot ?? null;
    this.distance = this.spot ? Math.hypot(this.spot.x - this.ctx.goose.position.x, this.spot.z - this.ctx.goose.position.z) : NO_DISTANCE;
    this.steps = goal?.steps ?? [];
    this.stage = Math.max(0, Math.min(this.steps.length - 1, goal?.stage ?? 0));
    const key = goal ? `${goal.title}|${goal.count}|${goal.steps.join("|")}|${this.stage}` : "";
    if (key === this.storyKey) return;
    this.storyKey = key;
    this.version++;
  }

  // Looks the target, the distance and the steps up again.
  private refresh(): void {
    const task = this.task;
    if (!task) {
      this.spot = null;
      this.distance = NO_DISTANCE;
      if (this.steps.length > 0) {
        this.steps = [];
        this.stepsKey = "";
        this.version++;
      }
      return;
    }
    const guide = guideOf(task);
    const spot = guide.where(this.ctx);
    this.spot = spot;
    this.distance = spot ? Math.hypot(spot.x - this.ctx.goose.position.x, spot.z - this.ctx.goose.position.z) : NO_DISTANCE;

    const steps = guide.steps(this.controls, this.ctx);
    const stage = Math.max(0, Math.min(steps.length - 1, this.stageOf(guide)));
    const key = `${task.id}|${steps.join("|")}`;
    if (key !== this.stepsKey || stage !== this.stage) {
      this.stepsKey = key;
      this.steps = steps;
      this.stage = stage;
      this.version++;
    }
  }
}
