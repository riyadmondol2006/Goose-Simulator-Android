// The time of day. One real second is one game minute, so a full day takes 24 real minutes.
// A run starts just before dawn (4:40 AM), so the "Morning Alarm" prank is possible right away:
// the people of Maple Street sleep until 7 AM. If you miss it, the next night comes around later.
export const MINUTES_PER_SECOND = 1;
const RUSH_MINUTES = 60; // extra game minutes per second while the hours fly by
export const START_MINUTE = 4 * 60 + 40;
export const WAKE_HOUR = 7; // sleepers get up at this hour
export const SLEEP_HOUR = 22; // and go back to bed at this hour

export class GameClock {
  // Minutes since midnight of day 1. Keeps counting past 1440 (day 2, day 3...).
  totalMinutes = START_MINUTE;

  // The story decides how late it gets (see game/story/). The clock stops at `holdHour` of the current day, so a player who
  // takes their time never misses a chapter; `rushHour` makes the hours fly by until then ("later that morning...").
  holdHour: number | null = null;
  rushHour: number | null = null;

  // 0..1440, minutes since midnight today.
  get minutes(): number {
    return this.totalMinutes % 1440;
  }

  get hour(): number {
    return this.minutes / 60;
  }

  get day(): number {
    return Math.floor(this.totalMinutes / 1440) + 1;
  }

  // True between SLEEP_HOUR and WAKE_HOUR (the sleepers are in bed).
  get isSleepTime(): boolean {
    const h = this.hour;
    return h >= SLEEP_HOUR || h < WAKE_HOUR;
  }

  // "4:40 AM"
  get label(): string {
    const m = Math.floor(this.minutes);
    const h24 = Math.floor(m / 60);
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m % 60).padStart(2, "0")} ${h24 < 12 ? "AM" : "PM"}`;
  }

  // How bright the day is: 0 at night, 1 in full daylight, with a smooth dawn and dusk.
  get daylight(): number {
    const h = this.hour;
    const ramp = (from: number, to: number) => Math.min(1, Math.max(0, (h - from) / (to - from)));
    // Dawn comes early, so a new run (4:40 AM) opens in a soft blue-pink twilight instead of darkness.
    if (h < 12) return smooth(ramp(3.4, 6.6));
    return 1 - smooth(ramp(18.5, 21.5));
  }

  update(dt: number): void {
    const before = this.totalMinutes;
    this.totalMinutes += dt * MINUTES_PER_SECOND;
    if (this.rushHour !== null) {
      const goal = (this.day - 1) * 1440 + this.rushHour * 60;
      if (this.totalMinutes >= goal) this.rushHour = null;
      else this.totalMinutes = Math.min(goal, this.totalMinutes + dt * RUSH_MINUTES);
    }
    if (this.holdHour !== null) {
      const latest = Math.floor(before / 1440) * 1440 + this.holdHour * 60;
      this.totalMinutes = Math.max(before, Math.min(this.totalMinutes, latest)); // (never backwards)
    }
  }

  // For tests and debug: jump to a time of day (hours, e.g. 5.5 = 5:30 AM) on the current day.
  setHour(hour: number): void {
    this.totalMinutes = (this.day - 1) * 1440 + hour * 60;
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
