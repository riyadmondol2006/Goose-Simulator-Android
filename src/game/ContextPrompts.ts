import { Observable } from "@babylonjs/core/Misc/observable";
import type { Item } from "../entities/Item";
import type { GameContext } from "./GameContext";
import { Controls, sentence } from "./Controls";
import { SLEEP_HOUR, WAKE_HOUR } from "./GameClock";
import { NEST_UNLOCK_SECONDS } from "./Endings";
import { readTipsSeen, writeTipsSeen } from "./GuideStorage";
import { prettyItem } from "./PrankGuide";
import type { Tutorial } from "./Tutorial";

const REFRESH = 0.1; // seconds between checks: 10 per second is plenty for a hint bubble

// The same numbers as the goose's grab (Goose.tryGrab), so the prompt only shows when pressing grab really works.
const GRAB_RANGE = 1.8;
const ATTACHED_REACH = 0.3; // the long neck reaches this much further for things people hold
const GRAB_HEIGHT = 1.5;

const CHASE_RANGE = 26; // somebody chasing from further away is not worth a warning
const RUNNING = 6.6; // the goose runs above this speed (walking is 4); the "Run!" prompt leaves when it does
const RUN_PROMPT_BELOW = 5.5; // ...and comes back below this, so it does not flicker while speeding up

const SUSPICION_TIP_AT = 0.45; // somebody starts to wonder about the goose (they chase at 1)
const SUSPICION_RANGE = 12;
const TIP_SECONDS = 8;

const DUSK_HOUR = 21; // "Night is falling": the day ends at 10 PM
const NEST_HINT_RANGE = 9; // near the nest the hint says what it is for

export type PromptKind = "grab" | "drop" | "run" | "tip" | "nest";

export interface Prompt {
  kind: PromptKind;
  key: string | null; // a small key cap before the text ("E", "GRAB"), or none
  text: string;
}

// Small hints for the moment: "E Grab apple" next to something you can take, "E Drop" while you carry it, "Run!" when
// somebody chases you, and a few one-time tips (the first time you are caught, the first night...). The ones that stay
// (grab, drop, run) are checked ten times a second and only announce a change; the one-time tips are remembered in
// local storage ("goose.tipsSeen") so each shows only once, ever. The bubble itself is drawn by ui/Coach.ts.
export class ContextPrompts {
  current: Prompt | null = null;
  readonly onChange = new Observable<Prompt | null>();

  freeRoam = true; // false in the story: the nest is for paper there, and the tips about nights and endings would only confuse
  private seen = readTipsSeen();
  private tip: (Prompt & { until: number }) | null = null;
  private clock = 0; // seconds of play, to time the tips
  private timer = 0;
  private running = false;

  constructor(
    private ctx: GameContext,
    private controls: Controls,
    private tutorial: Tutorial,
  ) {
    ctx.goose.onCaught.add(() =>
      this.showTip("caught", `You got caught! You drop what you carry and get thrown back. Next time run (${controls.run}) or sneak (${controls.key("sneak")}).`),
    );
  }

  get tipsSeen(): string[] {
    return [...this.seen];
  }

  // Forget the one-time tips (so they show again).
  resetTips(): void {
    this.seen.clear();
    writeTipsSeen(this.seen);
  }

  // Call every frame while the game is played.
  update(dt: number): void {
    this.clock += dt;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = REFRESH;

    this.checkTips();
    const next = this.choose();
    const same = next?.kind === this.current?.kind && next?.text === this.current?.text && next?.key === this.current?.key;
    if (same) return;
    this.current = next;
    this.onChange.notifyObservers(next);
  }

  // ---------- Internals ----------

  private showTip(id: string, text: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    writeTipsSeen(this.seen);
    this.tip = { kind: "tip", key: null, text, until: this.clock + TIP_SECONDS };
    this.timer = 0; // show it right away
  }

  // The tips that need to be noticed by looking at the world. They wait while the tutorial runs.
  private checkTips(): void {
    if (this.tutorial.active) return;
    const { goose, clock, humans } = this.ctx;

    // The day ends at 10 PM: an hour before, remind the player of the nest.
    if (this.freeRoam && !this.seen.has("dusk") && clock.hour >= DUSK_HOUR && clock.hour < SLEEP_HOUR) {
      this.showTip("dusk", "Night is falling: the day ends at 10 PM \u2014 head to your nest");
      return;
    }
    // The first time the goose comes near the nest: what it is for.
    if (this.freeRoam && !this.seen.has("nest") && this.nestDistance() < NEST_HINT_RANGE) {
      const c = this.controls;
      this.showTip(
        "nest",
        this.clock >= NEST_UNLOCK_SECONDS
          ? `Your nest: stand in it and ${c.press("grab")} to sleep and end the day`
          : "Your nest. After 5 minutes of play you can sleep here to end the day",
      );
      return;
    }

    // (Not in the last half hour before 7 AM: there is no time left to try it.)
    if (this.freeRoam && !this.seen.has("night") && clock.isSleepTime && (clock.hour >= SLEEP_HOUR || clock.hour < WAKE_HOUR - 0.5)) {
      this.showTip("night", "It's night: Maple Street is asleep. Try the Morning Alarm before 7 AM");
      return;
    }
    if (this.seen.has("suspicious") || goose.stealth) return;
    for (const h of humans) {
      if (h.hidden || h.culled || h.state === "chase" || h.suspicion < SUSPICION_TIP_AT) continue;
      if (h.gooseDistance > SUSPICION_RANGE) continue;
      this.showTip("suspicious", `${h.label} is getting suspicious: sneak (${this.controls.key("sneak")}) or back off`);
      return;
    }
  }

  // The prompt to show right now: a chase beats a tip, a tip beats the grab and drop reminders.
  private choose(): Prompt | null {
    const { goose, humans } = this.ctx;
    const c = this.controls;

    // 1. Somebody is chasing and the goose is not running yet.
    this.running = this.running ? goose.speed >= RUN_PROMPT_BELOW : goose.speed >= RUNNING;
    if (!this.running && humans.some((h) => h.state === "chase" && !h.hidden && !h.culled && h.gooseDistance < CHASE_RANGE)) {
      return { kind: "run", key: null, text: `Run! ${sentence(c.run)}` };
    }

    // 2. A one-time tip, for a few seconds.
    if (this.tip) {
      if (this.clock < this.tip.until) return this.tip;
      this.tip = null;
    }

    // 3. Carrying something: how to let go.
    const carried = goose.carriedItem;
    if (carried) {
      return c.touch
        ? { kind: "drop", key: c.key("drop"), text: `again to drop the ${prettyItem(carried.name)}` }
        : { kind: "drop", key: c.key("drop"), text: `Drop ${prettyItem(carried.name)}` };
    }

    // 4. Something in reach.
    const target = this.grabTarget();
    if (!target) return this.nestPrompt();
    const name = prettyItem(target.name);
    const verb = target.attachedTo ? "Snatch" : "Grab";
    return c.touch ? { kind: "grab", key: c.key("grab"), text: name } : { kind: "grab", key: c.key("grab"), text: `${verb} ${name}` };
  }

  private nestDistance(): number {
    const { goose, facts } = this.ctx;
    return Math.hypot(goose.position.x - facts.nest.x, goose.position.z - facts.nest.z);
  }

  // Close to the nest, with sleeping allowed: say how to get in (once inside, the Sleep button takes over).
  private nestPrompt(): Prompt | null {
    if (!this.freeRoam) return null;
    const d = this.nestDistance();
    if (this.clock < NEST_UNLOCK_SECONDS || d > NEST_HINT_RANGE || d < this.ctx.facts.nest.inside) return null;
    return { kind: "nest", key: null, text: "Your nest: step inside to sleep (ends the day)" };
  }

  // The item the goose would pick up if grab were pressed now (the same rule as Goose.tryGrab).
  grabTarget(): Item | null {
    const { goose, items } = this.ctx;
    const g = goose.position;
    let best: Item | null = null;
    let bestDist = GRAB_RANGE;
    for (const item of items) {
      if (item.held || !item.canGrab) continue;
      const attached = item.attachedTo !== null;
      const p = item.worldPosition; // (the item's own position unless somebody holds it)
      const dx = p.x - g.x;
      const dz = p.z - g.z;
      if (Math.abs(dx) > GRAB_RANGE + 1 || Math.abs(dz) > GRAB_RANGE + 1) continue; // quick reject: most things are far away
      const dist = Math.hypot(dx, dz) - (attached ? ATTACHED_REACH : 0);
      const height = attached ? 0 : Math.abs(p.y - g.y);
      if (dist < bestDist && height < GRAB_HEIGHT) {
        best = item;
        bestDist = dist;
      }
    }
    return best;
  }
}
