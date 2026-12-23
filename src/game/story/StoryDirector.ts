import { Observable } from "@babylonjs/core/Misc/observable";
import type { Controls } from "../Controls";
import type { GameContext } from "../GameContext";
import type { ObjectiveTracker, StoryGoal } from "../ObjectiveTracker";
import type { Tutorial } from "../Tutorial";
import { PEN_PLANK } from "../../world/districts/Zoo";
import { point } from "../PrankGuide";
import { wilds } from "../pranks/wilds";
import { CHAPTERS, type Chapter, LATEST_HOUR, type Line, NARRATOR, type StoryStep } from "./Chapters";
import { readStory, type StorySaveData, type StoryStart, type Treaty, writeStory } from "./StorySave";
import { StoryWorld } from "./StoryWorld";

const STEP_GAP = 1.1; // seconds between finishing a step and the next one
const LAST_GAP = 0.8; // ...and between everything being said and the newspaper
const CHECK = 0.1; // seconds between looks at whether a prank step is done

// Runs one chapter of the story: which step the player is on, when it is done, what is said, and the save. The chapters are
// data (Chapters.ts). The scenes before and after a chapter are played by ui/StoryScene.ts; MainScene connects the two.
export class StoryDirector {
  chapter: Chapter | null = null;
  number = 0; // the chapter, 0-based
  index = 0; // the step
  replay = false; // an old chapter played again: the saved place in the story does not move
  world: StoryWorld | null = null;

  readonly onLine = new Observable<{ who: string; text: string }>(); // somebody says something while the game is played
  readonly onChange = new Observable<void>(); // another step: the to-do list needs redrawing
  readonly onStepDone = new Observable<StoryStep>();
  readonly onChapterDone = new Observable<Chapter>();

  // Set by MainScene: true while something that was said is still on screen (the newspaper waits for it).
  talking: () => boolean = () => false;

  save: StorySaveData = readStory();

  private started = false; // the current step was started
  private gap = 0;
  private finished = false;
  private checkTimer = 0;

  constructor(
    private ctx: GameContext,
    private guide: ObjectiveTracker,
    private tutorial: Tutorial,
    private controls: Controls,
  ) {
    ctx.goose.onHonk.add((position) => {
      if (this.running) this.step?.honk?.(this.world as StoryWorld, position, ctx.goose.honkKind === "long", this.say);
    });
  }

  get active(): boolean {
    return this.chapter !== null;
  }

  get step(): StoryStep | null {
    return this.chapter?.steps[this.index] ?? null;
  }

  // Which chapter "Continue" goes to. A finished story starts again from the first page.
  get nextChapter(): number {
    return this.save.chapter < CHAPTERS.length ? this.save.chapter : 0;
  }

  get hasProgress(): boolean {
    return this.save.chapter > 0 || this.save.step > 0 || this.save.finished;
  }

  // Sets the town up for a chapter. The opening scene plays first; the steps run once the game is played.
  begin(number: number, step = 0, replay = false): Chapter {
    const n = Math.min(Math.max(0, number), CHAPTERS.length - 1);
    const chapter = CHAPTERS[n];
    this.number = n;
    this.replay = replay;
    this.chapter = chapter;
    this.index = Math.min(step, chapter.steps.length - 1);
    this.started = false;
    this.finished = false;
    this.gap = 0.6;

    const { goose, clock } = this.ctx;
    // (The first step's own limit counts right away: a long tutorial must not let the morning pass.)
    clock.holdHour = chapter.steps[this.index].holdHour ?? LATEST_HOUR;
    this.placeGoose();
    goose.setStealth(false);
    this.world = new StoryWorld(this.ctx);
    chapter.setUp?.(this.world);
    for (const done of chapter.steps.slice(0, this.index)) done.restore?.(this.world);
    this.guide.story = () => this.goal();
    this.tutorial.controlsOnly = true;
    this.checkpoint(n, this.index);
    this.onChange.notifyObservers();
    return chapter;
  }

  // Where the chapter starts (also after its opening scene, which moves the goose around).
  placeGoose(): void {
    if (!this.chapter) return;
    const { x, z, yaw } = this.chapter.start;
    // (Continuing halfway: it is as late as the steps so far made it.)
    const hour = Math.max(this.chapter.start.hour, ...this.chapter.steps.slice(0, this.index + 1).map((s) => s.fromHour ?? 0));
    this.ctx.goose.root.position.set(x, 0, z);
    this.ctx.goose.root.rotation.y = yaw;
    this.ctx.clock.setHour(hour);
  }

  // The newspaper was read: the next chapter is the one to continue with.
  // (After an old chapter: the one that follows it, until the player is back where the story was left.)
  chapterRead(): StoryStart {
    const next = this.number + 1;
    if (!this.replay) {
      this.checkpoint(next, 0);
      return { chapter: next, step: 0, replay: false };
    }
    return next === this.save.chapter ? { chapter: next, step: this.save.step, replay: false } : { chapter: next, step: 0, replay: true };
  }

  // The save was changed in another tab, or may have been.
  refresh(): void {
    if (!this.active) this.save = readStory();
  }

  finishStory(treaty: Treaty): void {
    this.store({ ...this.save, chapter: CHAPTERS.length, step: 0, unlocked: CHAPTERS.length - 1, finished: true, treaty });
  }

  // The zookeeper caught the goose and shut it in the pen. Whatever the story wants has to wait.
  private get locked(): boolean {
    return !!wilds?.isLocked() && wilds.insidePen();
  }

  // Call every frame while the game is played.
  update(dt: number): void {
    const world = this.world;
    if (!world || !this.chapter) return;
    world.update(dt);
    if (this.finished || this.tutorial.active) return; // (the first time, the controls come first)

    if (this.gap > 0) {
      this.gap -= dt;
      if (this.gap > 0) return;
      if (this.index >= this.chapter.steps.length) {
        // The last words of the chapter are read in peace.
        if (this.talking()) this.gap = LAST_GAP;
        else {
          this.finished = true;
          this.onChapterDone.notifyObservers(this.chapter);
        }
        return;
      }
    }

    const step = this.step;
    if (!step) return;
    if (!this.started) this.startStep(step, world);
    if (this.locked && !world.flags.has("locked")) {
      world.flags.add("locked");
      this.say(NARRATOR, "The pen had a strong lock on the gate. It also had a loose board.");
    }
    step.update?.(world, dt, this.say);

    this.checkTimer -= dt;
    if (step.prank && this.checkTimer > 0) return;
    this.checkTimer = CHECK;
    if (!this.isDone(step, world)) return;
    step.finish?.(world);
    for (const line of step.after ?? []) this.say(...line);
    this.started = false;
    this.index++;
    this.gap = this.index >= this.chapter.steps.length ? LAST_GAP : STEP_GAP;
    this.checkpoint(this.number, Math.min(this.index, this.chapter.steps.length - 1));
    this.onStepDone.notifyObservers(step);
    this.onChange.notifyObservers();
  }

  // For the tests: finishes the current step the way the player would see it (its effects and lines happen).
  skipStep(): void {
    const step = this.step;
    if (!step || !this.world) return;
    if (!this.started) this.startStep(step, this.world);
    if (step.prank) this.ctx.tasks.complete(step.prank);
    else this.forced = step;
    this.checkTimer = 0;
  }

  // ---------- Internals ----------

  private forced: StoryStep | null = null;

  private get running(): boolean {
    return this.active && this.started && !this.finished && !this.tutorial.active && this.ctx.flow.playing;
  }

  private readonly say = (...[who, text]: Line): void => {
    this.onLine.notifyObservers({ who, text });
  };

  private startStep(step: StoryStep, world: StoryWorld): void {
    const { clock } = this.ctx;
    this.started = true;
    this.checkTimer = 0;
    clock.holdHour = step.holdHour ?? LATEST_HOUR;
    clock.rushHour = step.fromHour !== undefined && clock.hour < step.fromHour ? step.fromHour : null;
    step.start?.(world);
    for (const line of step.before ?? []) this.say(...line);
  }

  private isDone(step: StoryStep, world: StoryWorld): boolean {
    if (this.forced === step) {
      this.forced = null;
      return true;
    }
    return step.prank ? this.ctx.tasks.isDone(step.prank) : step.done?.(world) ?? false;
  }

  // What the goal panel, the marker and the map show.
  private goal(): StoryGoal | null {
    const step = this.step;
    const world = this.world;
    if (!step || !world || !this.started || this.finished) return null;
    if (this.locked) {
      return {
        title: "Break out of the goose pen",
        count: `${wilds?.plank.hits ?? 0}/3`,
        steps: ["Go to the loose board in the fence", `Honk at it three times (${this.controls.press("honk")})`],
        stage: Math.hypot(PEN_PLANK.x - this.ctx.goose.position.x, PEN_PLANK.z - this.ctx.goose.position.z) < 2.2 ? 1 : 0,
        spot: wilds?.plank.broken ? point(PEN_PLANK.x - 3, PEN_PLANK.z, "out!") : point(PEN_PLANK.x, PEN_PLANK.z, "the loose board"),
      };
    }
    if (step.prank) {
      const info = this.guide.guideFor(step.prank);
      const task = this.ctx.tasks.get(step.prank);
      return {
        title: step.title,
        count: task && task.target > 1 ? `${task.progress}/${task.target}` : "",
        steps: info?.steps ?? [],
        stage: info?.stage ?? 0,
        spot: info?.spot ?? null,
      };
    }
    return {
      title: step.title,
      count: step.count?.(world) ?? "",
      steps: step.steps?.(this.controls, world) ?? [],
      stage: step.stage?.(world) ?? 0,
      spot: step.spot?.(world) ?? null,
    };
  }

  private checkpoint(chapter: number, step: number): void {
    if (this.replay) return;
    this.store({ ...this.save, chapter, step, unlocked: Math.max(this.save.unlocked, Math.min(chapter, CHAPTERS.length - 1)) });
  }

  // What was reached once is never lost, also when another tab of the game got further.
  private store(data: StorySaveData): void {
    const latest = readStory();
    this.save = { ...data, unlocked: Math.max(data.unlocked, latest.unlocked), finished: data.finished || latest.finished, treaty: data.treaty ?? latest.treaty };
    writeStory(this.save);
  }
}
