import { Observable } from "@babylonjs/core/Misc/observable";
import type { Input } from "../core/Input";
import type { Item } from "../entities/Item";
import type { GameContext } from "./GameContext";
import { Controls, sentence } from "./Controls";
import { readTutorialDone, writeTutorialDone } from "./GuideStorage";
import { Spot, atItem, atPerson } from "./PrankGuide";

const MOVE_DISTANCE = 3; // meters walked before "move" is done
const LOOK_PIXELS = 90; // mouse (or finger drag) movement before "look" is done
const RUN_SPEED = 6.6; // faster than a walk (4) plus a flap boost (6.4)
const RUN_TIME = 0.35; // seconds of running
const MAX_STEP = 1.5; // a bigger jump between two frames is a teleport, not walking
const SUCCESS_TIME = 0.9; // seconds the green tick shows before the next step
const FINISH_TIME = 5; // seconds the "you are ready" card stays
const FIRST_PRANK_GIVE_UP = 4; // seconds after the grab: if nobody chases, there is nothing to run from
const FIRST_PRANK_MAX_CHASE = 30; // ...and the chase part never waits longer than this

export type TutorialPhase = "doing" | "success" | "finished";

// What the first prank of the tutorial is. The sandwich, or the newspaper if the sandwich was already stolen.
interface FirstPrank {
  taskId: string;
  itemName: string;
  who: string; // the person who chases you
  itemLabel: string;
  whoLabel: string;
}

const FIRST_PRANKS: FirstPrank[] = [
  { taskId: "sandwich", itemName: "sandwich", who: "vendor", itemLabel: "sandwich", whoLabel: "the vendor" },
  { taskId: "newspaper", itemName: "newspaper", who: "oldMan", itemLabel: "newspaper", whoLabel: "the old man" },
];

interface Step {
  id: string;
  title: string;
  // The instruction. `variant` changes while the step runs (sneak on, then off), so the text can follow.
  line(c: Controls, variant: number): string;
  variant?(): number;
  spot?(): Spot | null; // a marker in the world
  start?(): void;
  // Called every frame while the step is current. Returns true when the player did it.
  check(dt: number): boolean;
}

// The first-run tutorial: ten short steps. Every step finishes by DETECTING what the player does (the goose moved,
// honked, grabbed the apple...), never by a timer, and never blocks the game: it only watches. The card on screen
// is drawn by ui/Coach.ts. "Skip" ends it at any time and the choice is remembered in local storage.
export class Tutorial {
  active: boolean;
  phase: TutorialPhase = "doing";
  index = 0;

  readonly onChange = new Observable<void>(); // the card needs redrawing
  readonly onFirstPrank = new Observable<string>(); // the last step starts: sends the id of the prank to steal

  // The story teaches the controls only: its own first step takes the place of the "first prank" step.
  controlsOnly = false;

  private readonly steps: Step[];
  private readonly controls: Controls;
  private timer = 0;
  private lastVariant = 0;

  // Counters of what the goose did. A step remembers the value when it started and finishes when it grows.
  private honks = 0;
  private caught = 0;
  private flaps = 0;

  // Per-step scratch values (reset in start()).
  private lastX = 0;
  private lastZ = 0;
  private moved = 0;
  private looked = 0;
  private runTime = 0;
  private wasGrounded = true;
  private sneakedOn = false;
  private baseHonks = 0;
  private baseFlaps = 0;
  private baseCaught = 0;
  private stage = 0; // the first prank has two parts: steal, then run
  private stageTime = 0;
  private chaseSeen = false;
  private firstPrank: FirstPrank | null = null;

  constructor(
    private ctx: GameContext,
    private input: Input,
    controls: Controls,
  ) {
    this.controls = controls;
    this.active = !readTutorialDone();
    const { goose } = ctx;
    goose.onHonk.add(() => this.honks++);
    goose.onFlap.add(() => this.flaps++);
    goose.onCaught.add(() => this.caught++);
    this.steps = this.buildSteps();
    this.beginStep();
  }

  get stepCount(): number {
    return this.steps.length - (this.controlsOnly ? 1 : 0);
  }

  get title(): string {
    return this.phase === "finished" ? "You are ready!" : this.steps[this.index]?.title ?? "";
  }

  // The text of the current step, for the card.
  get line(): string {
    if (this.phase === "finished") {
      const c = this.controls;
      return c.touch ? `Tap ${c.key("hint")} next to your goal for a hint. Have fun!` : `Press ${c.key("hint")} for a hint and ${c.key("track")} for the next goal. Have fun!`;
    }
    const step = this.steps[this.index];
    return step ? step.line(this.controls, step.variant?.() ?? 0) : "";
  }

  // Where the marker should point right now, or null.
  get spot(): Spot | null {
    if (!this.active || this.phase !== "doing") return null;
    return this.steps[this.index]?.spot?.() ?? null;
  }

  // Ends the tutorial (the "Skip tutorial" button). It is remembered.
  skip(): void {
    writeTutorialDone(true);
    this.active = false;
    this.onChange.notifyObservers();
  }

  // The "Next" button: this step counts as done.
  next(): void {
    if (!this.active || this.phase !== "doing") return;
    this.complete();
  }

  // Starts over from step 1 ("Replay tutorial"). The apple and the sandwich go back where they were.
  restart(): void {
    for (const name of ["apple", "sandwich", "newspaper"]) this.ctx.items.find((i) => i.name === name)?.resetToStart();
    this.active = true;
    this.phase = "doing";
    this.index = 0;
    this.beginStep();
    this.onChange.notifyObservers();
  }

  // Call every frame while the game is played.
  update(dt: number): void {
    if (!this.active) return;
    const g = this.ctx.goose.position;
    const walked = Math.hypot(g.x - this.lastX, g.z - this.lastZ);
    if (walked < MAX_STEP) this.moved += walked;
    this.lastX = g.x;
    this.lastZ = g.z;
    this.looked += Math.abs(this.input.mouseDX) + Math.abs(this.input.mouseDY);
    this.runTime = this.ctx.goose.speed > RUN_SPEED ? this.runTime + dt : this.runTime;

    if (this.phase === "success" || this.phase === "finished") {
      this.timer -= dt;
      if (this.timer > 0) return;
      if (this.phase === "finished") {
        this.active = false;
      } else if (this.index + 1 >= this.stepCount) {
        writeTutorialDone(true);
        this.timer = FINISH_TIME;
        this.phase = "finished";
      } else {
        this.index++;
        this.phase = "doing";
        this.beginStep();
      }
      this.onChange.notifyObservers();
      return;
    }

    const step = this.steps[this.index];
    if (!step) return;
    if (step.check(dt)) {
      this.complete();
      return;
    }
    const variant = step.variant?.() ?? 0;
    if (variant !== this.lastVariant) {
      this.lastVariant = variant;
      this.onChange.notifyObservers();
    }
  }

  // ---------- Internals ----------

  private complete(): void {
    this.phase = "success";
    this.timer = SUCCESS_TIME;
    this.onChange.notifyObservers();
  }

  // Resets the scratch values for the step that just became current.
  private beginStep(): void {
    const { goose } = this.ctx;
    this.lastX = goose.position.x;
    this.lastZ = goose.position.z;
    this.moved = 0;
    this.looked = 0;
    this.runTime = 0;
    this.wasGrounded = goose.isGrounded;
    this.sneakedOn = goose.stealth;
    this.baseHonks = this.honks;
    this.baseFlaps = this.flaps;
    this.baseCaught = this.caught;
    this.stage = 0;
    this.stageTime = 0;
    this.chaseSeen = false;
    this.lastVariant = 0;
    this.steps[this.index]?.start?.();
  }

  private item(name: string): Item | null {
    return this.ctx.items.find((i) => i.name === name) ?? null;
  }

  private buildSteps(): Step[] {
    const { goose, tasks } = this.ctx;

    return [
      {
        id: "move",
        title: "Move around",
        line: (c) => (c.touch ? "Put your left thumb on the screen and drag to walk." : "Use W A S D to walk around."),
        check: () => this.moved >= MOVE_DISTANCE,
      },
      {
        id: "look",
        title: "Look around",
        line: (c) => (c.touch ? "Drag your right thumb on the screen to turn the camera." : "Move the mouse to turn the camera. (Click the game first if the mouse is not captured.)"),
        check: () => this.looked >= LOOK_PIXELS,
      },
      {
        id: "run",
        title: "Run",
        line: (c) => (c.touch ? "Push the stick all the way to run. Nobody catches a running goose." : "Hold Shift while you walk to run. Nobody catches a running goose."),
        check: () => this.runTime >= RUN_TIME,
      },
      {
        id: "honk",
        title: "Honk!",
        line: (c) => `${sentence(c.press("honk"))}${c.touch ? "" : " (or click)"}. Hold it for a long, loud HOOONK.`,
        check: () => this.honks > this.baseHonks,
      },
      {
        id: "grab",
        title: "Grab the apple",
        line: (c, v) => (v === 1 ? `You carry something. ${sentence(c.press("drop"))} to drop it, then grab the apple.` : `Walk to the apple (look for the marker) and ${c.press("grab")}.`),
        variant: () => (goose.carriedItem && goose.carriedItem.name !== "apple" ? 1 : 0),
        spot: () => {
          const apple = this.item("apple");
          return apple && !apple.held ? atItem(apple, "the apple") : null;
        },
        check: () => goose.carriedItem?.name === "apple",
      },
      {
        id: "drop",
        title: "Drop it",
        line: (c) => `${sentence(c.press("drop"))} again to drop what you carry.`,
        check: () => !goose.carriedItem,
      },
      {
        id: "jump",
        title: "Jump",
        line: (c) => `${sentence(c.press("jump"))}. Hold it a bit longer to jump higher.`,
        check: () => {
          const grounded = goose.isGrounded;
          const jumped = this.wasGrounded && !grounded;
          this.wasGrounded = grounded;
          return jumped;
        },
      },
      {
        id: "flap",
        title: "Flap your wings",
        line: (c) => `${sentence(c.press("flap"))} for a short burst of speed. Flap in the air to glide.`,
        check: () => this.flaps > this.baseFlaps,
      },
      {
        id: "sneak",
        title: "Sneak",
        line: (c, v) => (v === 1 ? `Now ${c.press("sneak")} again to stand up.` : `${sentence(c.press("sneak"))} to sneak: slower and quieter. People notice you less.`),
        variant: () => (this.sneakedOn ? 1 : 0),
        check: () => {
          if (goose.stealth) this.sneakedOn = true;
          return this.sneakedOn && !goose.stealth;
        },
      },
      {
        id: "prank",
        title: "Your first prank",
        line: (c, v) => {
          const p = this.firstPrank;
          if (!p) return "You have done the first pranks already. Pick any prank from the list on the left.";
          return v === 1
            ? `${sentence(p.whoLabel)} is chasing you! Run (${c.run}) until they give up.`
            : `Steal ${p.whoLabel}'s ${p.itemLabel}: walk to the marker and ${c.press("grab")}. They will chase you.`;
        },
        variant: () => this.stage,
        spot: () => {
          const p = this.firstPrank;
          if (!p) return null;
          if (this.stage === 1) {
            const who = this.ctx.humans.find((h) => h.name === p.who);
            return who && who.state === "chase" ? atPerson(who, "run away!") : null;
          }
          const item = this.item(p.itemName);
          return item && !item.held ? atItem(item, `the ${p.itemLabel}`) : null;
        },
        start: () => {
          this.firstPrank = FIRST_PRANKS.find((p) => !tasks.isDone(p.taskId)) ?? null;
          if (this.firstPrank) this.onFirstPrank.notifyObservers(this.firstPrank.taskId);
        },
        check: (dt) => {
          const p = this.firstPrank;
          if (!p) return true;
          if (this.stage === 0) {
            if (!tasks.isDone(p.taskId)) return false;
            this.stage = 1; // stolen: now run
            this.stageTime = 0;
            this.baseCaught = this.caught;
            return false;
          }
          // Part two ends when the chase is over, when the goose got caught (that is fine too), or when nobody chases.
          this.stageTime += dt;
          const chaser = this.ctx.humans.find((h) => h.name === p.who);
          const chasing = chaser?.state === "chase";
          if (chasing) this.chaseSeen = true;
          if (this.chaseSeen && !chasing) return true;
          if (this.caught > this.baseCaught) return true;
          return this.stageTime > (this.chaseSeen ? FIRST_PRANK_MAX_CHASE : FIRST_PRANK_GIVE_UP);
        },
      },
    ];
  }
}
