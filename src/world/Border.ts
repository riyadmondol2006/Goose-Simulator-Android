import { Builder } from "./Builder";
import { Palette, seededRandom } from "./palette";
import { cone } from "./Trees";
import { WORLD_SIZE } from "./WorldConfig";

const HALF = WORLD_SIZE / 2;
// Distance of each tree row from the center line. A tree can lean 1.2 m either way and is up to 2.3 m wide on each side,
// so the first row's inner edge is at 110.5 - 1.2 - 2.3 = 107, which is beyond the goose's limit of 106.
const ROWS = [110.5, 114.5, 118.5];
const SPACING = 3.4; // meters between trees along a row
const SEGMENT_LENGTH = 80; // each side is cut into pieces this long, so far-away pieces can be skipped

type Side = "north" | "south" | "east" | "west";
const SIDES: Side[] = ["north", "south", "east", "west"];

// A wall of tall pine trees around the whole map, with a dark green wall behind them so that
// no sky shows through the gaps. These trees are decoration only: the goose is stopped by
// WORLD_LIMIT before it reaches them, so they need no collision.
export function buildBorder(b: Builder, p: Palette): void {
  const random = seededRandom(99);
  const greens = [p.leafDark, p.leaf, p.leafDark, p.leafLight];

  for (const side of SIDES) {
    // The dark backing wall, just outside the ground
    b.beginDistrict(`border_${side}_wall`);
    const alongX = side === "north" || side === "south";
    const sign = side === "north" || side === "east" ? 1 : -1;
    const wallX = alongX ? 0 : sign * (HALF + 0.5);
    const wallZ = alongX ? sign * (HALF + 0.5) : 0;
    b.deco(p.borderWall, wallX, 0, wallZ, alongX ? WORLD_SIZE + 4 : 1, 24, alongX ? 1 : WORLD_SIZE + 4);

    for (const row of ROWS) {
      for (let t = -HALF; t <= HALF; t += SPACING) {
        const along = t + (random() - 0.5) * 1.6;
        const distance = row + (random() - 0.5) * 2.4;
        const segment = Math.min(2, Math.floor((t + HALF) / SEGMENT_LENGTH));
        b.beginDistrict(`border_${side}_${segment}`);

        const x = alongX ? along : sign * distance;
        const z = alongX ? sign * distance : along;
        const height = 7 + random() * 5;
        const width = 3 + random() * 1.6;
        cone(b, greens[Math.floor(random() * greens.length)], x, -0.2, z, width, height, 6);
      }
    }
  }
}
