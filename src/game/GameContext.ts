import { Observable } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Goose } from "../entities/Goose";
import { Human, HumanSettings } from "../entities/Human";
import type { Item } from "../entities/Item";
import type { AudioManager } from "../core/AudioManager";
import type { Colliders } from "../world/Colliders";
import type { Pond } from "../world/Pond";
import type { ChaosSystem } from "./ChaosSystem";
import type { TaskManager } from "./TaskManager";
import type { GameClock } from "./GameClock";
import type { NpcMemory } from "./NpcMemory";
import type { GameFlow } from "./GameFlow";
import type { WorldLabels } from "../ui/WorldLabels";
import type { Hud } from "../ui/Hud";
import { NEST } from "../world/Nest";

// A few facts about the world that the endings need and only the prank modules know (the fire alarm, the wedding, the
// sleepers of Maple Street). A module that owns the thing replaces the matching function when it is installed.
export interface WorldFacts {
  nest: { x: number; z: number; radius: number; inside: number };
  fireAlarmActive: () => boolean; // downtown: the alarm is ringing and the office workers are out
  // Fountain Park: the wedding repeats (a ceremony, then a break). `elapsed` is seconds since this ceremony began.
  wedding: () => { running: boolean; elapsed: number; altar: { x: number; z: number } };
  onWeddingCrash: Observable<void>; // a honk at the altar during the ceremony (the Wedding Crasher honk)
  sleepers: () => { total: number; woken: number }; // Maple Street: houses with a sleeper, and how many a honk woke tonight
}

// Everything a prank module or a mechanic needs, in one object. Created once in MainScene.
//
// A prank module (src/game/pranks/*.ts) exports `install(ctx)`. In it, it:
//   1. creates its props, items (ctx.addItem) and people (ctx.addHuman),
//   2. defines its pranks (ctx.tasks.define),
//   3. listens to events (ctx.goose.onHonk, human.onRobbed...) and/or ctx.onUpdate,
//   4. reports progress with ctx.tasks.progress(id, 1, victim) / ctx.tasks.complete(id, victim),
//   5. gives small chaos points for little things with ctx.chaos.add(points, label).
export interface GameContext {
  scene: Scene;
  shadows: ShadowGenerator;
  colliders: Colliders;
  pond: Pond;
  goose: Goose;
  humans: Human[]; // every person, from every module
  items: Item[]; // every item the goose can push or grab
  chaos: ChaosSystem;
  tasks: TaskManager;
  clock: GameClock;
  memory: NpcMemory;
  audio: AudioManager;
  flow: GameFlow;
  labels: WorldLabels;
  hud: Hud;
  facts: WorldFacts;
  // Fires every frame while the game is being played (not in menus or while paused). Sends dt in seconds.
  onUpdate: Observable<number>;
  // Registers an item: it gets shadows, physics updates and can be grabbed.
  addItem(item: Item): Item;
  // Creates a person: shadows, collisions, catching the goose, speech bubbles and memory are all wired up.
  addHuman(settings: Omit<HumanSettings, "grudge">): Human;
  // A short floating message in the HUD (like "+10 Honk"), without points.
  popup(text: string): void;
}

export function createContext(base: Omit<GameContext, "addItem" | "addHuman" | "popup" | "onUpdate" | "facts">): GameContext {
  const ctx: GameContext = {
    ...base,
    onUpdate: new Observable<number>(),
    facts: {
      nest: NEST,
      fireAlarmActive: () => false,
      wedding: () => ({ running: false, elapsed: 0, altar: { x: 0, z: 0 } }),
      onWeddingCrash: new Observable<void>(),
      sleepers: () => ({ total: 0, woken: 0 }),
    },
    addItem(item) {
      ctx.items.push(item);
      for (const mesh of item.meshes) ctx.shadows.addShadowCaster(mesh);
      return item;
    },
    addHuman(settings) {
      const human = new Human(ctx.scene, ctx.goose, { ...settings, grudge: ctx.memory.grudgeFromEarlierRuns(settings.name) });
      registerHuman(ctx, human);
      return human;
    },
    popup(text) {
      ctx.hud.popup(text);
    },
  };
  return ctx;
}

// Wires up a person created elsewhere (the three village people are made by HumanFactory).
export function registerHuman(ctx: GameContext, human: Human): void {
  if (!ctx.humans.includes(human)) ctx.humans.push(human);
  for (const mesh of human.meshes) ctx.shadows.addShadowCaster(mesh);
  human.colliders = ctx.colliders;
  // When a human reaches the goose, the goose drops its item and gets shoved away.
  human.onCatch.add((h) => ctx.goose.getCaught(h.position.x, h.position.z));
  human.onSay.add(({ human: h, text, seconds }) => ctx.labels.say(h.root, text, seconds));
}
