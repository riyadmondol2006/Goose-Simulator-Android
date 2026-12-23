import "./meters.css";
import type { Human } from "../entities/Human";
import type { Goose } from "../entities/Goose";
import type { WorldLabels } from "./WorldLabels";

const SHOW_DISTANCE = 16; // people closer than this get meters above their head
const HIDE_DISTANCE = 18; // ...and lose them again beyond this (a bit further, so they don't flicker)
const METER_HEIGHT = 2.35; // meters above the feet (speech bubbles float a bit higher)
const MIN_CHANGE = 0.03; // a bar is only redrawn when its value moved by this much
const ANGER_VISIBLE = 0.02;

interface Meter {
  element: HTMLElement;
  suspicionFill: HTMLElement;
  angerBar: HTMLElement;
  angerFill: HTMLElement;
  suspicion: number; // what is drawn right now
  anger: number;
  chasing: boolean;
}

// Two small bars above the heads of people near the goose: suspicion (yellow) and anger (red).
// It also works out how noticed the goose is, for the eye in the HUD.
export class NpcMeters {
  // How noticed the goose is: the highest suspicion of everybody nearby (0..1).
  noticed = 0;

  private meters = new Map<Human, Meter>();

  constructor(
    private labels: WorldLabels,
    private humans: Human[],
    private goose: Goose,
  ) {}

  get visibleCount(): number {
    return this.meters.size;
  }

  // The meter element above a person, or null. (Used by tests.)
  elementOf(human: Human): HTMLElement | null {
    return this.meters.get(human)?.element ?? null;
  }

  // Call once per frame while playing.
  update(): void {
    const gx = this.goose.position.x;
    const gz = this.goose.position.z;
    let noticed = 0;

    for (const human of this.humans) {
      const meter = this.meters.get(human);
      const dist = Math.hypot(human.position.x - gx, human.position.z - gz);
      const near = !human.hidden && !human.culled && dist < (meter ? HIDE_DISTANCE : SHOW_DISTANCE);

      if (!near) {
        if (meter) this.remove(human, meter);
        continue;
      }
      noticed = Math.max(noticed, Math.min(1, human.suspicion));
      this.draw(human, meter ?? this.add(human));
    }
    this.noticed = noticed;
  }

  // Removes every meter (for example when the game is not being played).
  clear(): void {
    for (const [human, meter] of this.meters) this.remove(human, meter);
    this.noticed = 0;
  }

  private add(human: Human): Meter {
    const element = document.createElement("div");
    element.className = "npc-meter";
    element.innerHTML = `
      <div class="npc-bar suspicion" title="Suspicion"><i></i></div>
      <div class="npc-bar anger" title="Anger"><i></i></div>
    `;
    const meter: Meter = {
      element,
      suspicionFill: element.querySelector(".suspicion i") as HTMLElement,
      angerBar: element.querySelector(".anger") as HTMLElement,
      angerFill: element.querySelector(".anger i") as HTMLElement,
      suspicion: -1,
      anger: -1,
      chasing: false,
    };
    this.labels.track(human.root, element, METER_HEIGHT);
    this.meters.set(human, meter);
    return meter;
  }

  private remove(human: Human, meter: Meter): void {
    this.labels.untrack(meter.element);
    this.meters.delete(human);
  }

  // Only touches the page when something changed noticeably.
  private draw(human: Human, meter: Meter): void {
    const chasing = human.state === "chase";
    const suspicion = chasing ? 1 : Math.min(1, Math.max(0, human.suspicion));
    if (Math.abs(suspicion - meter.suspicion) >= MIN_CHANGE || (suspicion === 0 && meter.suspicion !== 0) || (suspicion === 1 && meter.suspicion !== 1)) {
      meter.suspicion = suspicion;
      meter.suspicionFill.style.width = `${Math.round(suspicion * 100)}%`;
    }
    if (chasing !== meter.chasing) {
      meter.chasing = chasing;
      meter.element.classList.toggle("chasing", chasing);
    }

    const anger = Math.min(1, Math.max(0, human.anger));
    if (Math.abs(anger - meter.anger) >= MIN_CHANGE || (anger <= ANGER_VISIBLE) !== (meter.anger <= ANGER_VISIBLE)) {
      meter.anger = anger;
      meter.angerBar.classList.toggle("show", anger > ANGER_VISIBLE);
      meter.angerFill.style.width = `${Math.round(anger * 100)}%`;
    }
  }
}
