import { Builder } from "./Builder";
import { Palette } from "./palette";

// The market stall: a solid counter, four posts, a striped roof and crates of fruit.
// The vendor stands in front of it (on the +z side).
export const STALL = { x: 15, z: -2 };

export function buildMarketStall(b: Builder, p: Palette): void {
  const { x, z } = STALL;

  // Counter (solid) with fruit on top
  b.solidBox("stallCounter", x, z, 3.4, 1.0, 1.1, p.wood);
  const fruit = [p.red, p.orange, p.cabbage, p.red, p.orange];
  fruit.forEach((material, i) => b.deco(material, x - 1.2 + i * 0.6, 1.0, z + 0.1 * (i % 2), 0.3, 0.3, 0.3));

  // Four posts and a striped roof
  for (const dx of [-1.8, 1.8]) {
    for (const dz of [-0.9, 1.2]) {
      b.deco(p.darkWood, x + dx, 0, z + dz, 0.16, 2.5, 0.16);
      b.solidPole(x + dx, z + dz, 0.12, 2.5);
    }
  }
  for (let i = 0; i < 6; i++) {
    const stripe = i % 2 === 0 ? p.awningRed : p.awningWhite;
    b.deco(stripe, x - 1.5 + i * 0.6, 2.5, z + 0.15, 0.6, 0.1, 2.6);
  }

  // Back wall of the stall so it looks like a real stall
  b.deco(p.darkWood, x, 0.2, z - 0.9, 3.4, 2.0, 0.08);
  b.blocker(x, z - 0.9, 3.4, 0.12, 2.2);

  // Slatted crates beside the stall (solid, the goose can hop on top of the short one)
  b.crate(p.wood, p.darkWood, x + 2.8, 0, z + 0.2, 0.8, 0.8, 0.8);
  b.blocker(x + 2.8, z + 0.2, 0.8, 0.8, 0.8);
  b.crate(p.darkWood, p.soil, x + 2.8, 0, z + 1.1, 0.7, 0.5, 0.7);
  b.blocker(x + 2.8, z + 1.1, 0.7, 0.7, 0.5);
  b.deco(p.orange, x + 2.8, 0.72, z + 0.2, 0.5, 0.2, 0.5); // oranges heaped in the tall one
}
