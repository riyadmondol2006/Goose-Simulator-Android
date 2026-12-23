import { Observable } from "@babylonjs/core/Misc/observable";

const COMBO_WINDOW = 6; // seconds you have to do the next chaotic thing to keep the combo alive
const EVENTS_PER_LEVEL = 3; // every 3 chaotic things in a row raise the multiplier by one
const MAX_MULTIPLIER = 5;
const CHAIN_WINDOW = 45; // seconds after a finished prank in which the next prank continues the chain
const CHAIN_BONUS = 50; // bonus points for each step of the chain after the first

export interface ChainBonus {
  chain: number; // how many pranks in a row (2 or more)
  bonus: number;
}

export interface ChaosGain {
  points: number; // points actually added (already multiplied)
  label: string;
  multiplier: number;
  big: boolean; // true for completed pranks, so the HUD can show them bigger
}

// Keeps the chaos score and the combo.
//
// Every chaotic thing (a honk near a human, a stolen item, a chase, a finished prank...)
// calls add(). Doing them in quick succession builds a combo, and the combo multiplies the points:
//   1-2 things in a row = x1,  3-5 = x2,  6-8 = x3,  9-11 = x4,  12 or more = x5
// If 6 seconds pass without anything chaotic, or the goose gets caught, the combo is lost.
export class ChaosSystem {
  score = 0;
  combo = 0;
  bestCombo = 0; // the longest combo of the whole run

  readonly onGain = new Observable<ChaosGain>();
  // The prank chain: finishing pranks within 45 s of each other. It is separate from the combo.
  chain = 0;
  bestChain = 0; // the longest chain of the whole run
  pranksDone = 0; // pranks finished this run
  prankPoints = 0; // points from pranks this run (their base points plus chain bonuses)
  readonly onChain = new Observable<ChainBonus>(); // fires for every chain step of 2 or more

  readonly onComboBreak = new Observable<number>(); // sends the size of the combo that was lost

  private comboTimer = 0;
  private chainTimer = 0;

  get multiplier(): number {
    return Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.combo / EVENTS_PER_LEVEL));
  }

  // How much of the combo window is left, from 1 (just refreshed) down to 0 (about to be lost).
  get comboFraction(): number {
    return this.combo > 0 ? this.comboTimer / COMBO_WINDOW : 0;
  }

  add(basePoints: number, label: string, big = false): void {
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.comboTimer = COMBO_WINDOW;

    const multiplier = this.multiplier;
    const points = Math.round(basePoints * multiplier);
    this.score += points;
    this.onGain.notifyObservers({ points, label, multiplier, big });
  }

  breakCombo(): void {
    if (this.combo === 0) return;
    const lost = this.combo;
    this.combo = 0;
    this.comboTimer = 0;
    this.onComboBreak.notifyObservers(lost);
  }

  // How much of the chain window is left, from 1 down to 0 (0 when there is no chain).
  get chainFraction(): number {
    return this.chain > 0 ? Math.max(0, this.chainTimer / CHAIN_WINDOW) : 0;
  }

  // A prank was finished (its normal points were already given through add()). Extends the chain
  // and gives the bonus: 50 x (chain - 1), so the second prank in a row gives 50, the third 100...
  registerPrank(basePoints: number): void {
    this.pranksDone++;
    this.prankPoints += basePoints;
    this.chain = this.chainTimer > 0 ? this.chain + 1 : 1;
    this.chainTimer = CHAIN_WINDOW;
    this.bestChain = Math.max(this.bestChain, this.chain);
    if (this.chain < 2) return;

    const bonus = CHAIN_BONUS * (this.chain - 1);
    this.score += bonus;
    this.prankPoints += bonus;
    this.onChain.notifyObservers({ chain: this.chain, bonus });
  }

  update(dt: number): void {
    if (this.chainTimer > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) this.chain = 0;
    }
    if (this.combo === 0) return;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.breakCombo();
  }
}
