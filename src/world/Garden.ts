import { Builder } from "./Builder";
import { Palette } from "./palette";

// A fenced vegetable garden. The fence is 0.9 m high: humans cannot cross it,
// but a goose that jumps can hop right over it. The gate is a gap in the west side.
export const GARDEN = { x: 25, z: 17, width: 10, depth: 10 };

// A fence along a straight line (either along x or along z): posts, two rails and an invisible blocker.
function fence(b: Builder, p: Palette, x1: number, z1: number, x2: number, z2: number): void {
  const alongX = z1 === z2;
  const length = Math.abs(alongX ? x2 - x1 : z2 - z1);
  const centerX = (x1 + x2) / 2;
  const centerZ = (z1 + z2) / 2;

  const posts = Math.max(1, Math.round(length / 1.5));
  for (let i = 0; i <= posts; i++) {
    const t = i / posts;
    b.deco(p.wood, x1 + (x2 - x1) * t, 0, z1 + (z2 - z1) * t, 0.14, 1.0, 0.14);
  }
  for (const y of [0.3, 0.65]) {
    b.deco(p.wood, centerX, y, centerZ, alongX ? length : 0.06, 0.1, alongX ? 0.06 : length);
  }
  b.blocker(centerX, centerZ, alongX ? length : 0.2, alongX ? 0.2 : length, 0.9);
}

export function buildGarden(b: Builder, p: Palette): void {
  const left = GARDEN.x - GARDEN.width / 2;
  const right = GARDEN.x + GARDEN.width / 2;
  const back = GARDEN.z - GARDEN.depth / 2;
  const front = GARDEN.z + GARDEN.depth / 2;

  // Fence on all four sides. The west side has a 2 m gate gap in the middle.
  fence(b, p, left, back, right, back);
  fence(b, p, left, front, right, front);
  fence(b, p, right, back, right, front);
  fence(b, p, left, back, left, GARDEN.z - 1);
  fence(b, p, left, GARDEN.z + 1, left, front);

  // Taller gate posts
  b.deco(p.darkWood, left, 0, GARDEN.z - 1, 0.22, 1.5, 0.22);
  b.deco(p.darkWood, left, 0, GARDEN.z + 1, 0.22, 1.5, 0.22);

  // Three planting beds with crops
  const crops = [
    { material: p.cabbage, w: 0.42, h: 0.35 },
    { material: p.crop, w: 0.25, h: 0.7 },
    { material: p.orange, w: 0.4, h: 0.3 },
  ];
  crops.forEach((crop, i) => {
    const bedX = GARDEN.x - 2.5 + i * 3;
    b.deco(p.soil, bedX, 0, GARDEN.z, 1.6, 0.2, 8);
    for (let z = back + 1; z < front - 0.5; z += 1) {
      b.deco(crop.material, bedX - 0.35, 0.2, z, crop.w, crop.h, crop.w);
      b.deco(crop.material, bedX + 0.35, 0.2, z + 0.4, crop.w, crop.h, crop.w);
    }
  });

  // A scarecrow between the first two beds
  const sx = GARDEN.x - 1;
  b.deco(p.darkWood, sx, 0, GARDEN.z, 0.12, 2.0, 0.12);
  b.solidPole(sx, GARDEN.z, 0.25, 2.0); // a bit wider than the pole: the goose bumps into the scarecrow's body
  b.deco(p.darkWood, sx, 1.4, GARDEN.z, 1.3, 0.1, 0.1);
  b.deco(p.wallBrick, sx, 1.0, GARDEN.z, 0.5, 0.6, 0.3);
  b.deco(p.straw, sx, 1.9, GARDEN.z, 0.34, 0.34, 0.34);
  b.deco(p.roofBrown, sx, 2.2, GARDEN.z, 0.6, 0.08, 0.6);
  b.deco(p.roofBrown, sx, 2.28, GARDEN.z, 0.34, 0.2, 0.34);
}
