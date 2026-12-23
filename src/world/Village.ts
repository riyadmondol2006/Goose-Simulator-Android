import { Scene } from "@babylonjs/core/scene";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Colliders } from "./Colliders";
import { Builder } from "./Builder";
import { createPalette, Palette, seededRandom } from "./palette";
import { buildBuildings, HOUSES } from "./Buildings";
import { buildMarketStall, STALL } from "./Market";
import { buildGarden, GARDEN } from "./Garden";
import { Pond } from "./Pond";
import { buildNest, NEST } from "./Nest";
import { buildForest } from "./Forest";
import { buildBorder } from "./Border";
import { buildSuburbs } from "./districts/Suburbs";
import { buildPark } from "./districts/Park";
import { buildDowntown } from "./districts/Downtown";
import { buildZoo } from "./districts/Zoo";
import { districtAt } from "./Layout";
import { addTree, TreeKind } from "./Trees";
import { SignAtlas } from "./Signs";
import { flatMaterial } from "../utils/materials";

// The village: a plaza in the middle, a pond on the west, the market stall on the east,
// a fenced garden in the north-east, and houses along the north edge.
// The goose starts in the plaza at (0, 0).
export const POND = { x: -16, z: 3, radius: 3.5 };

// Spots that must stay free of trees (x, z, radius): start area, human homes, item area.
const KEEP_CLEAR = [
  { x: 0, z: 5, r: 14 }, // plaza and item area
  { x: STALL.x, z: STALL.z + 2, r: 7 },
  { x: GARDEN.x, z: GARDEN.z, r: 9 },
  { x: POND.x, z: POND.z, r: POND.radius + 3 },
  { x: NEST.x, z: NEST.z, r: 3.5 }, // the goose's nest
  { x: -8, z: 13, r: 5 }, // old man
  { x: 18, z: 17, r: 4 }, // gardener
];

// The stone plaza is a hard surface; everything else is grass. Used for footstep sounds.
export function isPaved(x: number, z: number): boolean {
  return Math.abs(x) < 11 && z > -4 && z < 16;
}

export interface Village {
  colliders: Colliders;
  pond: Pond;
}

export function buildVillage(scene: Scene, shadows: ShadowGenerator): Village {
  const colliders = new Colliders();
  const b = new Builder(scene, shadows, colliders);
  const p = createPalette(scene);

  b.beginDistrict("village");
  buildGroundDetails(b, p);
  buildBuildings(b, p);
  buildMarketStall(b, p);
  buildGarden(b, p);
  const pond = buildPond(scene, b, p);
  buildNest(b, p);
  buildProps(b, p);
  buildTrees(b, p);
  buildForest(b, p);
  buildSuburbs(b, p);
  buildPark(b, p);
  buildDowntown(b, p);
  buildZoo(b, p);
  buildBorder(b, p);

  b.finish(); // joins all the small boxes into a few big meshes
  return { colliders, pond };
}

// The plaza (stone square) and sandy paths. They are thin, flat and only for looks.
// Soft patches of worn, trodden grass where the paths end and where people stand, so the paths don't stop dead
// at a hard line in the lawn.
function buildGroundDetails(b: Builder, p: Palette): void {
  b.deco(p.plaza, 0, 0, 6, 22, 0.04, 20);
  b.deco(p.path, 9, 0, 22, 3, 0.03, 14); // plaza -> shop
  b.deco(p.path, -8, 0, 22, 3, 0.03, 14); // plaza -> north-west houses
  b.deco(p.path, 15, 0, 17, 10, 0.03, 3); // plaza -> garden gate
  b.deco(p.path, 12.5, 0, 0.5, 5, 0.03, 3); // plaza -> market stall
  b.deco(p.path, -8, 0, 3, 8, 0.03, 3); // plaza -> pond

  const worn = flatMaterial(b.scene, "wornGrass", "#9a9a62");
  for (const [x, z, rx, rz, alpha] of [
    [9, 29.6, 2.6, 1.8, 0.8], [-8, 29.6, 2.6, 1.8, 0.8], // at the house doors
    [20.6, 17, 1.8, 2.6, 0.75], [-12.4, 3, 1.8, 2.5, 0.75], // at the garden gate and the pond
    [15.2, 0.6, 3.2, 2.2, 0.7], // where the vendor stands
    [0, -5.6, 2.6, 2.0, 0.6], // around the signpost
    [11.3, 8, 1.6, 4.5, 0.45], [-11.3, 9, 1.6, 4.5, 0.45], // the plaza's edges
  ] as const) b.patch(worn, x, z, rx, rz, 0, alpha);
}

function buildPond(scene: Scene, b: Builder, p: Palette): Pond {
  const pond = new Pond(scene, POND.x, POND.z, POND.radius);
  const random = seededRandom(7);

  // Stones around the shore (a gap is left on the east side where the path arrives)
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2;
    if (Math.abs(angle) < 0.5 || angle > Math.PI * 2 - 0.5) continue;
    const r = POND.radius + 0.9 + random() * 0.3;
    const size = 0.35 + random() * 0.3;
    b.rock(p.stone, POND.x + Math.cos(angle) * r, 0, POND.z + Math.sin(angle) * r, size, size * 0.7, size * (0.8 + random() * 0.4));
  }

  // Reeds on the north-west side
  for (let i = 0; i < 12; i++) {
    const angle = Math.PI * 0.6 + random() * 1.4;
    const r = POND.radius - 0.1 + random() * 0.6;
    b.deco(p.reed, POND.x + Math.cos(angle) * r, 0, POND.z + Math.sin(angle) * r, 0.08, 0.9 + random() * 0.6, 0.08);
  }

  // Lily pads and a few flowers floating on the water
  for (let i = 0; i < 7; i++) {
    const angle = random() * Math.PI * 2;
    const r = random() * (POND.radius - 0.8);
    const x = POND.x + Math.cos(angle) * r;
    const z = POND.z + Math.sin(angle) * r;
    b.deco(p.lily, x, 0.07, z, 0.5, 0.02, 0.5);
    if (i % 3 === 0) b.deco(p.flowerPink, x, 0.09, z, 0.12, 0.08, 0.12);
  }
  return pond;
}

// Benches, lamp posts, flower beds and the signpost.
function buildProps(b: Builder, p: Palette): void {
  // Two benches in the plaza. Solid, but low enough to hop over.
  for (const [x, z] of [[-5, 10], [5, 12]]) {
    b.deco(p.wood, x, 0.4, z, 1.8, 0.1, 0.5);
    b.deco(p.wood, x, 0.7, z + 0.22, 1.8, 0.4, 0.08);
    b.deco(p.darkWood, x - 0.75, 0, z, 0.1, 0.4, 0.4);
    b.deco(p.darkWood, x + 0.75, 0, z, 0.1, 0.4, 0.4);
    b.blocker(x, z, 1.8, 0.5, 0.5);
  }

  // Lamp posts at the corners of the plaza
  for (const [x, z] of [[-10, -3], [10, -3], [-10, 15], [10, 15]]) {
    b.deco(p.darkWood, x, 0, z, 0.15, 3.2, 0.15);
    b.deco(p.gold, x, 3.2, z, 0.4, 0.4, 0.4);
    b.solidPole(x, z, 0.12, 3.2);
  }

  // Flower beds beside the shop
  const flowers = [p.flowerPink, p.flowerYellow, p.flowerWhite, p.flowerPurple];
  for (const x of [0, 18]) {
    b.solidBox("flowerBed", x, 26, 3.5, 0.45, 1.2, p.soil);
    for (let i = 0; i < 6; i++) {
      b.deco(flowers[(i + x) % flowers.length], x - 1.4 + i * 0.56, 0.45, 26, 0.22, 0.3, 0.22);
    }
  }

  // Signpost at the plaza entrance: the top board points east to downtown, the lower one west to the woods.
  // The words are on both faces, with the arrow turned the right way for each side.
  b.deco(p.darkWood, 0, 0, -6, 0.16, 2.2, 0.16);
  b.deco(p.wood, 0.5, 1.5, -6, 1.2, 0.35, 0.06);
  b.deco(p.wood, -0.5, 1.1, -6, 1.2, 0.35, 0.06);
  b.solidPole(0, -6, 0.15, 2.2);
  const signs = villageSigns(b);
  const board = (key: string, x: number, y: number, z: number, w: number, h: number, yaw: number) => {
    const plane = signs.plane(key, w, h);
    plane.position.set(x, y, z);
    plane.rotation.y = yaw;
    b.batch(signs.material, plane);
  };
  board("downtownS", 0.52, 1.675, -6.035, 1.08, 0.27, 0); // read from the south (the park path)
  board("downtownN", 0.52, 1.675, -5.965, 1.08, 0.27, Math.PI); // read from the plaza
  board("woodsS", -0.52, 1.275, -6.035, 1.08, 0.27, 0);
  board("woodsN", -0.52, 1.275, -5.965, 1.08, 0.27, Math.PI);

  // The shop's name board, over the awning
  const shop = HOUSES[2];
  board("shop", shop.x, 2.8, shop.z - shop.d / 2 - 0.17, 2.9, 0.52, 0);

  // Rocks (they used to be test landmarks)
  for (const [x, z, size] of [[-12, 20, 1.2], [14, 10, 0.9], [-20, -6, 1.5], [24, -8, 1.1], [-30, 18, 1.4], [3, -14, 1.0]]) {
    b.solidRock(x, z, size, size * 0.8, size, p.rock);
  }
}

// The words on the village signs (one texture, see Signs.ts). The names are made up for this game.
function villageSigns(b: Builder): SignAtlas {
  const post = { background: "#c08a52", color: "#2e1d10", border: "#7a4e2d" };
  return new SignAtlas(b.scene, "villageSigns", [
    { key: "shop", text: "PIP'S PANTRY", width: 2.9, height: 0.52, style: { background: "#f3e6c0", color: "#3b5f8f", border: "#c99a3c" } },
    { key: "downtownS", text: "DOWNTOWN", width: 1.08, height: 0.27, style: { ...post, arrow: "right" } },
    { key: "downtownN", text: "DOWNTOWN", width: 1.08, height: 0.27, style: { ...post, arrow: "left" } },
    { key: "woodsS", text: "WOODS", width: 1.08, height: 0.27, style: { ...post, arrow: "left" } },
    { key: "woodsN", text: "WOODS", width: 1.08, height: 0.27, style: { ...post, arrow: "right" } },
  ]);
}

// Scattered trees. Each trunk is solid, and the leaves are just for looks.
function buildTrees(b: Builder, p: Palette): void {
  const random = seededRandom(42);
  const placed: { x: number; z: number }[] = [];
  let attempts = 0;

  while (placed.length < 45 && attempts < 800) {
    attempts++;
    const x = (random() - 0.5) * 92;
    const z = (random() - 0.5) * 92;

    if (KEEP_CLEAR.some((area) => Math.hypot(x - area.x, z - area.z) < area.r)) continue;
    if (x < -36) continue; // the forest starts here and has its own trees
    if (districtAt(x, z).id !== "village") continue; // the other neighborhoods place their own trees
    // Keep the paths into the new neighborhoods clear.
    if (Math.abs(x) < 3 && (z > 30 || z < -6)) continue; // north to Maple Street, south to the park
    if (x > 27 && z > 1 && z < 9) continue; // east to downtown
    if (x < -11 && Math.abs(z - 10) < 3.5) continue; // the path to the forest campsite
    if (HOUSES.some((h) => Math.abs(x - h.x) < h.w / 2 + 3 && Math.abs(z - h.z) < h.d / 2 + 3)) continue;
    if (placed.some((t) => Math.hypot(x - t.x, z - t.z) < 4)) continue;
    placed.push({ x, z });

    // The same species as the forest and the other neighborhoods (Trees.ts), mostly broad-leaved in the village.
    // The trunk blocks like the old village trees did (0.3 m per unit of scale, 2 m per unit high).
    const scale = 0.8 + random() * 0.6;
    const pick = random();
    const kind: TreeKind = pick < 0.42 ? "round" : pick < 0.68 ? "pine" : pick < 0.84 ? "birch" : "autumn";
    addTree(b, p, x, z, scale, kind, random(), 0.3 * scale);
  }
}
