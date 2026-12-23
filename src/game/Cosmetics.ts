import { Observable } from "@babylonjs/core/Misc/observable";
import type { Goose, GooseSkin, HatPart } from "../entities/Goose";
import type { HonkVoice } from "../core/AudioManager";
import type { Progression } from "./Progression";
import { readStory } from "./story/StorySave";

const KEY = "goose.cosmetics";

// ---------- Unlock rules ----------
//   pranks: total pranks done in all runs     score: best chaos score ever
//   runs: runs where every prank was done      all: every prank of the game done in one run
//   story: the story was finished
export interface UnlockRule {
  kind: "none" | "pranks" | "score" | "runs" | "all" | "story";
  value: number;
}

export type CosmeticKind = "skin" | "hat" | "voice";

export interface CosmeticDef {
  id: string;
  name: string; // shown on the tile
  label: string; // shown in "Unlocked: ..."
  unlock: UnlockRule;
  swatch: string; // a CSS background for the tile preview
}

export interface SkinDef extends CosmeticDef {
  skin: GooseSkin;
}
export interface HatDef extends CosmeticDef {
  parts: HatPart[];
}
export interface VoiceDef extends CosmeticDef {
  id: HonkVoice;
}

const NONE: UnlockRule = { kind: "none", value: 0 };
const pranks = (value: number): UnlockRule => ({ kind: "pranks", value });

function plain(color: string, wings = "#d6d6cf"): GooseSkin {
  return { body: color, wings, head: color, tail: color };
}

export const SKINS: SkinDef[] = [
  { id: "white", name: "White goose", label: "White goose", unlock: NONE, swatch: "#f5f5f0", skin: plain("#f5f5f0") },
  { id: "grey", name: "Grey goose", label: "Grey goose", unlock: pranks(5), swatch: "#a7a7a0", skin: plain("#a7a7a0", "#85857f") },
  { id: "shadow", name: "Shadow goose", label: "Shadow goose", unlock: pranks(15), swatch: "#2b2b30", skin: plain("#2b2b30", "#1b1b1f") },
  { id: "golden", name: "Golden goose", label: "Golden goose", unlock: { kind: "score", value: 2000 }, swatch: "#ffcf2e", skin: plain("#ffcf2e", "#e0a810") },
  {
    id: "rainbow",
    name: "Pastel goose",
    label: "Rainbow goose",
    unlock: { kind: "all", value: 0 },
    swatch: "linear-gradient(135deg, #ff9ec7, #ffd27a, #8fe3c0, #a6c8ff)",
    skin: { body: "#c9a6ff", wings: "#8fe3c0", head: "#ffd27a", tail: "#ff9ec7" },
  },
];

// Hat shapes are placed relative to the top of the head (the origin is the hat anchor of the goose).
export const HATS: HatDef[] = [
  { id: "none", name: "No hat", label: "No hat", unlock: NONE, swatch: "transparent", parts: [] },
  {
    id: "cap",
    name: "Cap",
    label: "Cap",
    unlock: pranks(2),
    swatch: "#d9382f",
    parts: [
      { shape: "sphere", color: "#d9382f", size: [0.29, 0.2, 0.29], pos: [0, 0.02, 0] },
      { shape: "box", color: "#a82820", size: [0.2, 0.025, 0.16], pos: [0, 0.0, 0.17] },
    ],
  },
  {
    id: "party",
    name: "Party hat",
    label: "Party hat",
    unlock: pranks(4),
    swatch: "#ff6fb5",
    parts: [
      { shape: "cylinder", color: "#ff6fb5", size: [0.2, 0.3, 0], pos: [0, 0.14, 0] },
      { shape: "sphere", color: "#ffe14d", size: [0.07, 0.07, 0.07], pos: [0, 0.3, 0] },
    ],
  },
  {
    id: "flower",
    name: "Flower",
    label: "Flower hat",
    unlock: pranks(8),
    swatch: "#ff8fb8",
    parts: [
      { shape: "sphere", color: "#ffd23f", size: [0.06, 0.06, 0.06], pos: [0, 0.07, 0] },
      ...[0, 1, 2, 3, 4].map((i): HatPart => {
        const a = (i / 5) * Math.PI * 2;
        return { shape: "sphere", color: "#ff8fb8", size: [0.07, 0.04, 0.07], pos: [Math.sin(a) * 0.065, 0.065, Math.cos(a) * 0.065] };
      }),
    ],
  },
  {
    id: "tophat",
    name: "Top hat",
    label: "Top hat",
    unlock: pranks(12),
    swatch: "#222",
    parts: [
      { shape: "cylinder", color: "#1c1c1f", size: [0.34, 0.02, 0.34], pos: [0, 0.0, 0] },
      { shape: "cylinder", color: "#1c1c1f", size: [0.19, 0.22, 0.19], pos: [0, 0.12, 0] },
      { shape: "cylinder", color: "#b83a3a", size: [0.195, 0.04, 0.195], pos: [0, 0.05, 0] },
    ],
  },
  {
    id: "crown",
    name: "Crown",
    label: "Crown",
    unlock: { kind: "score", value: 3000 },
    swatch: "#ffcf2e",
    parts: [
      { shape: "cylinder", color: "#ffcf2e", size: [0.2, 0.08, 0.2], pos: [0, 0.05, 0] },
      ...[0, 1, 2, 3, 4].map((i): HatPart => {
        const a = (i / 5) * Math.PI * 2;
        return { shape: "cylinder", color: "#ffcf2e", size: [0.06, 0.08, 0], pos: [Math.sin(a) * 0.08, 0.13, Math.cos(a) * 0.08] };
      }),
    ],
  },
  {
    id: "mayor",
    name: "Mayor's hat",
    label: "The mayor's hat",
    unlock: { kind: "story", value: 0 },
    swatch: "linear-gradient(#2a1f38 55%, #ffcf2e 55% 75%, #2a1f38 75%)",
    parts: [
      { shape: "cylinder", color: "#2a1f38", size: [0.36, 0.025, 0.36], pos: [0, 0.0, 0] },
      { shape: "cylinder", color: "#2a1f38", size: [0.21, 0.24, 0.21], pos: [0, 0.13, 0] },
      { shape: "cylinder", color: "#ffcf2e", size: [0.218, 0.05, 0.218], pos: [0, 0.05, 0] },
    ],
  },
];

export const VOICES: VoiceDef[] = [
  { id: "classic", name: "Classic", label: "Classic honk", unlock: NONE, swatch: "#ff9a1f" },
  { id: "squeaky", name: "Squeaky", label: "Squeaky honk", unlock: pranks(3), swatch: "#7fd4ff" },
  { id: "deep", name: "Deep", label: "Deep honk", unlock: pranks(7), swatch: "#6a4cc9" },
  { id: "kazoo", name: "Kazoo", label: "Kazoo honk", unlock: pranks(10), swatch: "#ff6fb5" },
];

// "Do 5 pranks", "Score 2000"...
export function ruleText(rule: UnlockRule, pranksInGame: number): string {
  switch (rule.kind) {
    case "pranks":
      return `Do ${rule.value} pranks`;
    case "score":
      return `Score ${rule.value}`;
    case "runs":
      return rule.value === 1 ? "Finish a run" : `Finish ${rule.value} runs`;
    case "all":
      return `Do all ${pranksInGame} pranks`;
    case "story":
      return "Finish the story";
    default:
      return "";
  }
}

interface Selection {
  skin: string;
  hat: string;
  voice: HonkVoice;
}

// Which skin, hat and honk voice the goose uses, what is unlocked, and the saved choice.
// Applies the choice to the goose right away (so the wardrobe preview is live).
export class Cosmetics {
  readonly selected: Selection = { skin: "white", hat: "none", voice: "classic" };

  // Sends the name of something that was just unlocked ("Golden goose").
  readonly onUnlock = new Observable<{ kind: CosmeticKind; label: string }>();
  readonly onChange = new Observable<void>();

  private known = new Set<string>(); // everything that was unlocked already (so we announce only new things)

  constructor(
    private goose: Goose,
    private progression: Progression,
    // How many pranks the game has in total, for the "do all pranks" rule.
    private pranksInGame: number,
    private storage: Storage | null = safeStorage(),
  ) {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) ?? "{}") as Partial<Selection>;
      if (typeof saved.skin === "string") this.selected.skin = saved.skin;
      if (typeof saved.hat === "string") this.selected.hat = saved.hat;
      if (typeof saved.voice === "string") this.selected.voice = saved.voice as HonkVoice;
    } catch {
      // Broken save data: use the defaults.
    }
    // A saved choice that is not unlocked (or no longer exists) falls back to the default.
    if (!this.isUnlocked("skin", this.selected.skin)) this.selected.skin = "white";
    if (!this.isUnlocked("hat", this.selected.hat)) this.selected.hat = "none";
    if (!this.isUnlocked("voice", this.selected.voice)) this.selected.voice = "classic";

    this.forEachDef((kind, def) => {
      if (this.isUnlocked(kind, def.id)) this.known.add(`${kind}:${def.id}`);
    });

    // The cosmetic hat would clip through a worn item (the police hat), so it hides meanwhile.
    goose.onWear.add(() => goose.setHatHidden(true));
    goose.onTakeOff.add(() => goose.setHatHidden(false));
    this.apply();
  }

  get voice(): HonkVoice {
    return this.selected.voice;
  }

  list(kind: CosmeticKind): CosmeticDef[] {
    return kind === "skin" ? SKINS : kind === "hat" ? HATS : VOICES;
  }

  isUnlocked(kind: CosmeticKind, id: string): boolean {
    const def = this.list(kind).find((d) => d.id === id);
    if (!def) return false;
    const { kind: rule, value } = def.unlock;
    const p = this.progression;
    switch (rule) {
      case "none":
        return true;
      case "pranks":
        return p.totalPranks >= value;
      case "score":
        return p.bestScore >= value;
      case "runs":
        return p.runsFinished >= value;
      case "all":
        return this.pranksInGame > 0 && p.bestRunPranks >= this.pranksInGame;
      case "story":
        return readStory().finished;
    }
  }

  ruleText(def: CosmeticDef): string {
    return ruleText(def.unlock, this.pranksInGame);
  }

  // Chooses something. Locked things cannot be chosen. Returns true if it worked.
  select(kind: CosmeticKind, id: string): boolean {
    if (!this.isUnlocked(kind, id)) return false;
    this.selected[kind] = id as never;
    this.apply();
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.selected));
    } catch {
      // Storage blocked: the choice only lasts for this visit.
    }
    this.onChange.notifyObservers();
    return true;
  }

  // Switches to the next unlocked honk voice. Returns its name.
  cycleVoice(): VoiceDef {
    const unlocked = VOICES.filter((v) => this.isUnlocked("voice", v.id));
    const index = unlocked.findIndex((v) => v.id === this.selected.voice);
    const next = unlocked[(index + 1) % unlocked.length];
    this.select("voice", next.id);
    return next;
  }

  // Announces everything that became unlocked since the last check.
  checkUnlocks(): void {
    this.forEachDef((kind, def) => {
      const key = `${kind}:${def.id}`;
      if (this.known.has(key) || !this.isUnlocked(kind, def.id)) return;
      this.known.add(key);
      this.onUnlock.notifyObservers({ kind, label: def.label });
    });
  }

  private apply(): void {
    const skin = SKINS.find((s) => s.id === this.selected.skin) ?? SKINS[0];
    const hat = HATS.find((h) => h.id === this.selected.hat) ?? HATS[0];
    this.goose.setSkin(skin.skin);
    this.goose.setHat(hat.parts.length > 0 ? hat.parts : null);
    this.goose.setHatHidden(this.goose.wornItem !== null);
  }

  private forEachDef(callback: (kind: CosmeticKind, def: CosmeticDef) => void): void {
    for (const kind of ["skin", "hat", "voice"] as const) for (const def of this.list(kind)) callback(kind, def);
  }
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
