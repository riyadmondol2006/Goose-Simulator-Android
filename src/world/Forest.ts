import type { Material } from "@babylonjs/core/Materials/material";
import { Builder } from "./Builder";
import { Palette, seededRandom } from "./palette";
import { addTree, TreeKind } from "./Trees";

// The forest fills the west side of the map. A sandy path leads to a clearing with a campsite.
export const FOREST = { minX: -104, maxX: -38, minZ: -72, maxZ: 72 };
export const CLEARING = { x: -70, z: 10, radius: 12 };
const PATH_Z = 10; // the path runs west along this line, from the plaza to the clearing

const TREE_COUNT = 190;
const MIN_TREE_DISTANCE = 4.2;

// Splits the forest into three slices from north to south, so far-away slices can be skipped when drawing.
function slice(z: number): string {
  return `forest_${Math.min(2, Math.max(0, Math.floor((z - FOREST.minZ) / ((FOREST.maxZ - FOREST.minZ) / 3))))}`;
}

export function buildForest(b: Builder, p: Palette): void {
  const random = seededRandom(2024);

  buildFloor(b, p, random);
  buildPath(b, p);
  buildTrees(b, p, random);
  buildUndergrowth(b, p, random);
  buildCampsite(b, p);
}

// Patches of darker and lighter ground, so the forest does not look like one flat green field. Soft-edged and
// irregular (Builder.patch). (The same random numbers as the old square patches, so the trees stay where they were.)
function buildFloor(b: Builder, p: Palette, random: () => number): void {
  for (let i = 0; i < 70; i++) {
    const x = FOREST.minX + random() * (FOREST.maxX - FOREST.minX);
    const z = FOREST.minZ + random() * (FOREST.maxZ - FOREST.minZ);
    if (Math.hypot(x - CLEARING.x, z - CLEARING.z) < CLEARING.radius) continue;
    b.beginDistrict(slice(z));
    const size = 5 + random() * 9;
    const material = random() < 0.6 ? p.forestFloor : p.forestFloorLight;
    const depth = size * (0.6 + random() * 0.6);
    b.patch(material, x, z, size * 0.6, depth * 0.6, (x * 0.37 + z * 0.11) % Math.PI, 0.9);
  }
}

function buildPath(b: Builder, p: Palette): void {
  b.beginDistrict(slice(PATH_Z));
  const from = -11;
  const to = CLEARING.x + CLEARING.radius * 0.5;
  b.deco(p.path, (from + to) / 2, 0, PATH_Z, from - to, 0.06, 3); // a little thicker than the floor patches, so they never flicker over it
}

function buildTrees(b: Builder, p: Palette, random: () => number): void {
  const placed: { x: number; z: number }[] = [];
  const kinds: TreeKind[] = ["pine", "pine", "pine", "round", "round", "birch", "autumn"];
  let attempts = 0;

  while (placed.length < TREE_COUNT && attempts < 4000) {
    attempts++;
    const x = FOREST.minX + random() * (FOREST.maxX - FOREST.minX);
    const z = FOREST.minZ + random() * (FOREST.maxZ - FOREST.minZ);

    if (Math.hypot(x - CLEARING.x, z - CLEARING.z) < CLEARING.radius + 1.5) continue; // keep the clearing open
    if (Math.abs(z - PATH_Z) < 3.5 && x > CLEARING.x) continue; // keep the path open
    if (placed.some((t) => Math.hypot(x - t.x, z - t.z) < MIN_TREE_DISTANCE)) continue;
    placed.push({ x, z });

    b.beginDistrict(slice(z));
    addTree(b, p, x, z, 0.9 + random() * 0.7, kinds[Math.floor(random() * kinds.length)], random());
  }
}

// Bushes, mushrooms and rocks between the trees. The bushes are solid but low, so a jump clears them.
function buildUndergrowth(b: Builder, p: Palette, random: () => number): void {
  for (let i = 0; i < 40; i++) {
    const x = FOREST.minX + random() * (FOREST.maxX - FOREST.minX);
    const z = FOREST.minZ + random() * (FOREST.maxZ - FOREST.minZ);
    if (Math.hypot(x - CLEARING.x, z - CLEARING.z) < CLEARING.radius) continue;
    if (Math.abs(z - PATH_Z) < 3 && x > CLEARING.x) continue;
    b.beginDistrict(slice(z));

    if (i % 4 === 0) {
      b.deco(p.mushroomRed, x, 0.22, z, 0.3, 0.12, 0.3);
      b.deco(p.white, x, 0, z, 0.1, 0.22, 0.1);
    } else if (i % 4 === 1) {
      b.rock(p.rock, x, 0, z, 0.9, 0.6, 0.8);
      b.blocker(x, z, 0.9, 0.8, 0.6);
    } else {
      const size = 1.2 + random() * 0.8;
      b.deco(p.bush, x, 0, z, size, size * 0.7, size);
      b.blocker(x, z, size * 0.9, size * 0.9, size * 0.6);
    }
  }
}

// The clearing: bare ground, a campfire with log seats, two tents, a cooler and a stack of firewood.
function buildCampsite(b: Builder, p: Palette): void {
  b.beginDistrict(slice(CLEARING.z));
  const { x: cx, z: cz } = CLEARING;

  // Bare ground in a rough circle with a soft edge, and darker trodden earth around the fire
  b.patch(p.clearing, cx, cz, 12.6, 12.2, 0.4);
  b.patch(p.soil, cx, cz, 4.4, 4.0, 1.1, 0.45);

  // Campfire: ash, a ring of stones, and a small flame
  b.deco(p.ash, cx, 0.04, cz, 1.3, 0.02, 1.3);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    b.rock(p.stone, cx + Math.cos(angle) * 0.85, 0, cz + Math.sin(angle) * 0.85, 0.36, 0.26, 0.32);
  }
  b.deco(p.darkWood, cx - 0.2, 0.05, cz, 0.7, 0.16, 0.14);
  b.deco(p.darkWood, cx + 0.2, 0.05, cz + 0.1, 0.14, 0.16, 0.7);
  b.deco(p.flame, cx, 0.2, cz, 0.32, 0.5, 0.32);
  b.deco(p.orange, cx, 0.35, cz, 0.18, 0.4, 0.18);
  b.solidPole(cx, cz, 0.9, 0.35); // low enough to hop over, but not to walk through

  // Four log seats around the fire
  for (const [dx, dz, turned] of [[-2.6, 0, false], [2.6, 0, false], [0, -2.6, true], [0, 2.6, true]] as const) {
    const w = turned ? 2 : 0.5;
    const d = turned ? 0.5 : 2;
    b.solidBox("logSeat", cx + dx, cz + dz, w, 0.45, d, p.wood);
  }

  // Two tents on the north side, with their doors facing the fire
  tent(b, p, cx - 5, cz - 6.5, p.tentRed);
  tent(b, p, cx + 4.5, cz - 7, p.tentBlue);

  // Cooler and firewood
  b.solidBox("cooler", cx + 6.5, cz + 3, 1.0, 0.6, 0.65, p.coolerBlue);
  b.deco(p.white, cx + 6.5, 0.6, cz + 3, 1.05, 0.08, 0.7);
  for (let i = 0; i < 3; i++) b.deco(p.darkWood, cx - 6.5, i * 0.22, cz + 4, 1.6, 0.22, 0.22 + (i % 2) * 0.01);
  b.blocker(cx - 6.5, cz + 4, 1.6, 0.7, 0.66);

  // A tree stump to hop on, and a lantern post
  b.solidBox("stump", cx + 3.5, cz + 7, 0.8, 0.5, 0.8, p.trunk);
  b.deco(p.darkWood, cx - 3.5, 0, cz + 7, 0.14, 2.4, 0.14);
  b.deco(p.flame, cx - 3.5, 2.4, cz + 7, 0.3, 0.3, 0.3);
  b.solidPole(cx - 3.5, cz + 7, 0.12, 2.4);
}

// A tent: a pyramid-shaped roof over a solid base, and a dark door on the side that faces the fire (+z).
function tent(b: Builder, p: Palette, x: number, z: number, cloth: Material): void {
  b.pyramid("tent", x, 0, z, 3, 3.4, 2, cloth);
  b.deco(p.tentDoor, x, 0, z + 1.72, 0.9, 1.1, 0.06);
  b.blocker(x, z, 2.4, 2.8, 1.2);
}
