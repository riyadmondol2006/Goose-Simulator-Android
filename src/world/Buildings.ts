import type { Material } from "@babylonjs/core/Materials/material";
import { Builder } from "./Builder";
import { Palette } from "./palette";

// Where the houses stand (x, z is the center). Village.ts keeps trees away from these.
export const HOUSES = [
  { x: -24, z: 27, w: 8, d: 6 },
  { x: -8, z: 31, w: 7, d: 6 },
  { x: 9, z: 31, w: 10, d: 6 }, // the shop
  { x: 31, z: 33, w: 8, d: 6 },
];

// A simple house: solid walls, a roof, a door and two windows on the side that faces the plaza (-z).
// The roof is a four-sided one, or a two-sided (gable) one whose ridge runs along x or along z.
type RoofShape = "hip" | "gableX" | "gableZ";

function house(b: Builder, p: Palette, x: number, z: number, w: number, d: number, h: number, wall: Material, roof: Material, shape: RoofShape = "hip"): void {
  b.solidBox("house", x, z, w, h, d, wall);
  if (shape === "hip") b.pyramid("roof", x, h, z, w + 1, d + 1, 2.2, roof);
  else b.gableRoof(roof, wall, x, h, z, w, d, shape === "gableZ" ? 2.5 : 2.1, shape === "gableX");

  const frontZ = z - d / 2;
  b.deco(p.windowFrame, x, 0, frontZ - 0.02, 1.4, 2.25, 0.04); // door frame
  b.deco(p.door, x, 0, frontZ - 0.03, 1.2, 2.1, 0.08);
  const glass = { frame: p.windowFrame, dark: p.windowDark, glass: p.window };
  b.window(glass, x - w / 2 + 1.5, 1.2, frontZ, 1.1, 1.0, 0, -1);
  b.window(glass, x + w / 2 - 1.5, 1.2, frontZ, 1.1, 1.0, 0, -1);
  b.deco(p.chimney, x + w / 4, h, z + d / 4, 0.7, 2.4, 0.7);
}

export function buildBuildings(b: Builder, p: Palette): void {
  const [a, c, shop, e] = HOUSES;
  house(b, p, a.x, a.z, a.w, a.d, 4, p.wallCream, p.roofRed, "gableZ"); // the gable faces the plaza
  house(b, p, c.x, c.z, c.w, c.d, 3.6, p.wallBrick, p.roofBlue);
  house(b, p, e.x, e.z, e.w, e.d, 4, p.wallCream, p.roofBlue, "gableX");

  // The shop is bigger, with a name board (Village.ts writes the name on it) and a striped awning over the door.
  house(b, p, shop.x, shop.z, shop.w, shop.d, 4, p.wallBlue, p.roofBrown);
  const frontZ = shop.z - shop.d / 2 - 0.1;
  b.deco(p.darkWood, shop.x, 2.5, frontZ, 3.0, 0.6, 0.12);
  for (let i = 0; i < 4; i++) {
    b.deco(i % 2 === 0 ? p.awningRed : p.awningWhite, shop.x - 1.5 + i * 0.75 + 0.375, 2.2, frontZ - 0.5, 0.75, 0.08, 1.0);
  }
}
