import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Material } from "@babylonjs/core/Materials/material";
import "@babylonjs/core/Meshes/thinInstanceMesh"; // flowers are thin instances (one draw call for all of them)
import type { Builder } from "../Builder";
import { Palette, seededRandom } from "../palette";
import { addTree, TreeKind } from "../Trees";
import { flatMaterial } from "../../utils/materials";
import { roundedBox } from "../../utils/shapes";
import { signMaterial } from "../Signs";

// Fountain Park: x -34..40, z -106..-16 (see Layout.ts). The village path arrives from the north at (0, -9).
// The numbers below are shared with src/game/pranks/park.ts, so the people and the pranks use the same spots.

export const FOUNTAIN = { x: 0, z: -40, wallRadius: 3.6, waterRadius: 3.0, wallHeight: 0.45, waterHeight: 0.28 };

// The statue plinth: a flat slab you can walk onto. Two stone geese stand beside it.
export const PLINTH = { x: -20, z: -40, half: 1.3 };

export const ARCH = { x: 0, z: -99 }; // the wedding arch; the aisle runs north from it
export const MAZE = { minX: -30, maxX: -18, minZ: -84, maxZ: -72 };

// A place to sit. (x, z) is the seat, (frontX, frontZ) is where a person stands before sitting down and after getting up
// (it is in front of the bench, because the bench itself is solid).
export interface Seat {
  x: number;
  z: number;
  yaw: number; // the way the person looks while sitting
  frontX: number;
  frontZ: number;
}

function seatAt(x: number, z: number, fx: number, fz: number, reach: number): Seat {
  return { x: x + fx * 0.05, z: z + fz * 0.05, yaw: Math.atan2(fx, fz), frontX: x + fx * reach, frontZ: z + fz * reach };
}

type Facing = "N" | "S" | "E" | "W"; // the way the bench looks (N = +z)
const FACING: Record<Facing, [number, number]> = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };

// The benches. The ones with `sitter: true` get somebody eating lunch (see pranks/park.ts).
export const BENCHES: { id: string; x: number; z: number; facing: Facing; sitter: boolean; seat: Seat }[] = [
  { id: "west", x: -7.5, z: -40, facing: "E", sitter: true },
  { id: "east", x: 7.5, z: -40, facing: "W", sitter: true },
  { id: "southWest", x: -3.6, z: -47.6, facing: "N", sitter: false },
  { id: "southEast", x: 3.6, z: -47.6, facing: "N", sitter: false },
  { id: "statue", x: -20, z: -47, facing: "N", sitter: true }, // faces the plinth, 7 m away
].map((bench) => ({ ...bench, facing: bench.facing as Facing, seat: seatAt(bench.x, bench.z, FACING[bench.facing as Facing][0], FACING[bench.facing as Facing][1], 0.95) }));

// The picnic lawn: a blanket with a stool on each side.
export const PICNIC = {
  x: 17,
  z: -68,
  size: 3.6,
  seats: [
    { ...seatAt(13.3, -68, 1, 0, 0.9), x: 13.3, z: -68 },
    { ...seatAt(20.7, -68, -1, 0, 0.9), x: 20.7, z: -68 },
  ] as Seat[],
};

// Flower beds (x, z = center). The flowers inside can be trampled.
export const BEDS = [
  { x: -8, z: -26, w: 6, d: 2 },
  { x: 8, z: -26, w: 6, d: 2 },
  { x: 11, z: -54, w: 7, d: 2 },
  { x: -12, z: -58, w: 6, d: 2 },
];

type Pt = [number, number];

// Gravel paths as lines of points. The trees keep away from them.
const PATHS: Pt[][] = [
  [[0, -9], [0, -20], [-1.5, -26], [0, -32.5]], // from the village signpost to the fountain
  [[-5.5, -35.5], [-11, -34.5], [-16, -36], [-19, -38.5]], // to the statue
  [[-20, -42], [-20, -46]], // from the statue to its bench
  [[5.5, -44.5], [14, -46], [22, -49], [30, -50], [40, -50]], // east, toward the zoo path along z = -50
  [[0, -47], [0, -58], [-3, -66], [-1, -72], [0, -78]], // south, to the wedding lawn
  [[0, -58], [7, -62], [11.5, -67]], // to the picnic
];
const PATH_WIDTH = 2.8;
const PATH_TREE_GAP = 3.4; // trees stay this far from the middle of a path

// Parts of the park are split in two groups of joined meshes, so the far half can be skipped when drawing.
const SPLIT_Z = -62;

// ---------- Flowers that can be trampled ----------

const FLOWER_STEM_HEIGHT = 0.45;
const FLOWER_SPACING = 0.55;

interface FlowerData {
  x: number;
  z: number;
  height: number; // size factor 0.8..1.2
  flat: boolean;
  bloom: Mesh;
  bloomIndex: number;
}

// Every flower of the park beds: one thin-instanced stem mesh plus one bloom mesh per color.
// Trampling a flower rewrites its instance matrices (squashed and sunk), so it costs nothing in the scene.
export class FlowerField {
  private flowers: FlowerData[] = [];
  private stems: Mesh;
  private blooms: Mesh[];
  private tmpScale = new Vector3();
  private tmpPos = new Vector3();
  private tmpMatrix = new Matrix();

  constructor(stems: Mesh, blooms: Mesh[]) {
    this.stems = stems;
    this.blooms = blooms;
  }

  get count(): number {
    return this.flowers.length;
  }

  get trampled(): number {
    let n = 0;
    for (const f of this.flowers) if (f.flat) n++;
    return n;
  }

  // Positions of the flowers that are still standing (used by tests).
  standing(): { x: number; z: number }[] {
    return this.flowers.filter((f) => !f.flat).map((f) => ({ x: f.x, z: f.z }));
  }

  // Called while the field is being built: collects the matrices, finish() uploads them.
  private stemMatrices: Matrix[] = [];
  private bloomMatrices = new Map<Mesh, Matrix[]>();

  add(x: number, z: number, bloomMesh: Mesh, height: number): void {
    const list = this.bloomMatrices.get(bloomMesh) ?? [];
    this.bloomMatrices.set(bloomMesh, list);
    this.flowers.push({ x, z, height, flat: false, bloom: bloomMesh, bloomIndex: list.length });
    this.stemMatrices.push(this.stemMatrix(x, z, height, false, new Matrix()));
    list.push(this.bloomMatrix(x, z, height, false, new Matrix()));
  }

  finish(): void {
    this.stems.thinInstanceAdd(this.stemMatrices, true);
    for (const [mesh, list] of this.bloomMatrices) mesh.thinInstanceAdd(list, true);
    for (const mesh of [this.stems, ...this.blooms]) mesh.doNotSyncBoundingInfo = true; // the bounds were set above and never change
    this.stemMatrices = [];
    this.bloomMatrices.clear();
  }

  // Flattens every standing flower within `radius` of (x, z). Returns how many were flattened now.
  trample(x: number, z: number, radius: number): number {
    let count = 0;
    const r2 = radius * radius;
    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      if (f.flat) continue;
      const dx = f.x - x;
      const dz = f.z - z;
      if (dx * dx + dz * dz > r2) continue;
      f.flat = true;
      this.stems.thinInstanceSetMatrixAt(i, this.stemMatrix(f.x, f.z, f.height, true, this.tmpMatrix), true);
      f.bloom.thinInstanceSetMatrixAt(f.bloomIndex, this.bloomMatrix(f.x, f.z, f.height, true, this.tmpMatrix), true);
      count++;
    }
    return count;
  }

  // Stands every flower up again (used by tests and could be used for a "garden regrows" effect).
  reset(): void {
    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      if (!f.flat) continue;
      f.flat = false;
      this.stems.thinInstanceSetMatrixAt(i, this.stemMatrix(f.x, f.z, f.height, false, this.tmpMatrix), true);
      f.bloom.thinInstanceSetMatrixAt(f.bloomIndex, this.bloomMatrix(f.x, f.z, f.height, false, this.tmpMatrix), true);
    }
  }

  private stemMatrix(x: number, z: number, height: number, flat: boolean, out: Matrix): Matrix {
    const sy = flat ? 0.15 : height;
    this.tmpScale.set(1, sy, 1);
    this.tmpPos.set(x, (FLOWER_STEM_HEIGHT / 2) * sy, z);
    return Matrix.ComposeToRef(this.tmpScale, Quaternion.Identity(), this.tmpPos, out);
  }

  private bloomMatrix(x: number, z: number, height: number, flat: boolean, out: Matrix): Matrix {
    if (flat) {
      this.tmpScale.set(1.3, 0.5, 1.3);
      this.tmpPos.set(x, 0.07, z);
    } else {
      this.tmpScale.set(1, 1, 1);
      this.tmpPos.set(x, FLOWER_STEM_HEIGHT * height + 0.05, z);
    }
    return Matrix.ComposeToRef(this.tmpScale, Quaternion.Identity(), this.tmpPos, out);
  }
}

// Set by buildPark(), read by the pranks (pranks/park.ts is installed after the world is built).
export let parkFlowers: FlowerField | null = null;

// ---------- The builder ----------

export function buildPark(b: Builder, p: Palette): void {
  const scene = b.scene;
  const mat = (name: string, hex: string) => flatMaterial(scene, `park${name}`, hex);
  const gravel = mat("Gravel", "#cdbd96");
  const lawnA = mat("LawnA", "#6fb856");
  const lawnB = mat("LawnB", "#86c767");
  const lawnDark = mat("LawnDark", "#4f9645");
  const hedge = mat("Hedge", "#2a6b32");
  const rug = mat("Rug", "#b23a48");
  const basinFloor = mat("BasinFloor", "#9fb9c9");
  const spray = mat("Spray", "#d4efff");
  const water = mat("Water", "#4fa8dc");
  water.alpha = 0.8;
  const skin = mat("Skin", "#f0c39a");
  const hair = mat("Hair", "#4a2c17");
  const shirts = [mat("ShirtA", "#5b7fc4"), mat("ShirtB", "#c4685b"), mat("ShirtC", "#6bb07a"), mat("ShirtD", "#d9b84a")];
  const hairs = [hair, mat("HairLight", "#d9c27a"), mat("HairGrey", "#b8b8b8")];

  const random = seededRandom(1717);

  // The districts used for joining: the north half and the south half.
  const at = (z: number) => b.beginDistrict(z >= SPLIT_Z ? "park" : "park_south");
  const deco = (m: Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    at(z);
    b.deco(m, x, y, z, w, h, d);
  };
  const put = (m: Material, mesh: Mesh, z: number) => {
    at(z);
    b.batch(m, mesh);
  };
  // A box turned around the y axis (for the bench of a bench that looks east, the round basin wall...).
  const turnedBox = (m: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => {
    const mesh = roundedBox("deco", { width: w, height: h, depth: d }, scene);
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.y = yaw;
    put(m, mesh, z);
  };
  const disc = (m: Material, x: number, y: number, z: number, diameter: number, h: number, sides = 24) => {
    const mesh = MeshBuilder.CreateCylinder("deco", { diameter, height: h, tessellation: sides }, scene);
    mesh.position.set(x, y + h / 2, z);
    put(m, mesh, z);
  };

  const patch: Patch = (m, x, z, rx, rz, angle, alpha) => {
    at(z);
    b.patch(m, x, z, rx, rz, angle, alpha);
  };
  buildLawns(patch, lawnA, lawnB, lawnDark, random);
  buildPaths(disc, turnedBox, gravel);
  buildFountain(b, p, deco, put, turnedBox, disc, { water, basinFloor, spray });
  buildBenches(b, p, turnedBox);
  buildStatue(b, p, deco);
  buildPicnicLawn(b, p, deco);
  buildFlowerBeds(b, p, deco, random);
  buildWedding(b, p, deco, hedge, rug, { skin, hairs, shirts });
  buildMaze(b, hedge, deco);
  buildLamps(b, p, deco);
  buildTrees(b, p, random);
}

type Deco = (m: Material, x: number, y: number, z: number, w: number, h: number, d: number) => void;
type TurnedBox = (m: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => void;
type Disc = (m: Material, x: number, y: number, z: number, diameter: number, h: number, sides?: number) => void;
type Put = (m: Material, mesh: Mesh, z: number) => void;
type Patch = (m: Material, x: number, z: number, rx: number, rz: number, angle: number, alpha: number) => void;

// Big patches of lighter and darker grass, so the park does not look like one green carpet. Soft-edged and irregular
// (Builder.patch), all at one height, so they never flicker where they overlap.
function buildLawns(patch: Patch, lawnA: Material, lawnB: Material, lawnDark: Material, random: () => number): void {
  patch(lawnB, 17, -68, 10.5, 9.5, 0.2, 0.85); // picnic lawn
  patch(lawnB, 0, -88, 13.5, 17.5, 0, 0.85); // wedding lawn
  patch(lawnA, -3, -27, 17, 10.5, 0.1, 0.8); // in front of the fountain
  patch(lawnA, 0, -40, 17, 10.5, -0.1, 0.8);
  for (let i = 0; i < 26; i++) {
    const x = -30 + random() * 66;
    const z = -100 + random() * 76;
    const size = 4 + random() * 7;
    const depth = size * (0.6 + random() * 0.6);
    patch(i % 2 ? lawnA : lawnDark, x, z, size * 0.62, depth * 0.62, (x * 0.31 - z * 0.17) % Math.PI, 0.75);
  }
}

// A path made of straight pieces with a round blob at each corner, so it winds smoothly.
function buildPaths(disc: Disc, turnedBox: TurnedBox, gravel: Material): void {
  for (const line of PATHS) {
    for (let i = 0; i < line.length; i++) {
      const [x, z] = line[i];
      disc(gravel, x, 0, z, PATH_WIDTH, 0.05, 14);
      if (i === 0) continue;
      const [px, pz] = line[i - 1];
      const length = Math.hypot(x - px, z - pz);
      turnedBox(gravel, (x + px) / 2, 0, (z + pz) / 2, PATH_WIDTH, 0.05, length, Math.atan2(x - px, z - pz));
    }
  }
}

// A round fountain: a paved square, a low wall, water, and a column with a spout in the middle.
// The wall is low (0.45 m) so the goose can hop over it and land in the water.
function buildFountain(
  b: Builder,
  p: Palette,
  deco: Deco,
  put: Put,
  turnedBox: TurnedBox,
  disc: Disc,
  m: { water: Material; basinFloor: Material; spray: Material },
): void {
  const { x: fx, z: fz, wallRadius, wallHeight, waterHeight } = FOUNTAIN;

  disc(p.plaza, fx, 0, fz, 17, 0.07, 36); // paving around the fountain
  disc(m.basinFloor, fx, 0.07, fz, wallRadius * 2, 0.02, 28);
  disc(m.water, fx, 0.07, fz, wallRadius * 2 - 0.6, waterHeight - 0.07, 28);

  const segments = 20;
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const x = fx + Math.cos(angle) * wallRadius;
    const z = fz + Math.sin(angle) * wallRadius;
    turnedBox(p.stone, x, 0, z, 1.3, wallHeight, 0.5, -angle - Math.PI / 2); // along the circle
    turnedBox(p.rock, x, wallHeight, z, 1.3, 0.05, 0.62, -angle - Math.PI / 2); // a darker cap on top
  }
  // The solid wall is built from many small blocks, because colliders are straight boxes.
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    b.blocker(fx + Math.cos(angle) * wallRadius, fz + Math.sin(angle) * wallRadius, 0.9, 0.9, wallHeight);
  }

  // Column and spout in the middle
  deco(p.stone, fx, 0, fz, 0.8, 1.1, 0.8);
  deco(p.rock, fx, 1.1, fz, 1.1, 0.12, 1.1);
  deco(m.spray, fx, 1.22, fz, 0.18, 1.1, 0.18);
  const top = MeshBuilder.CreateSphere("deco", { diameter: 0.5, segments: 6 }, b.scene);
  top.position.set(fx, 2.45, fz);
  put(m.spray, top, fz);
  b.solidPole(fx, fz, 0.45, 2.4);
}

// Benches that face a spot. The seat is 0.4 m high, the back is on the side away from where they look.
function buildBenches(b: Builder, p: Palette, turnedBox: TurnedBox): void {
  for (const bench of BENCHES) {
    const [fx, fz] = FACING[bench.facing];
    const yaw = Math.atan2(fx, fz);
    // Local (lx, lz): lx runs along the bench, lz toward the way it looks.
    const world = (lx: number, lz: number): [number, number] => [bench.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), bench.z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
    const piece = (m: Material, lx: number, lz: number, y: number, w: number, h: number, d: number) => {
      const [x, z] = world(lx, lz);
      turnedBox(m, x, y, z, w, h, d, yaw);
    };
    piece(p.wood, 0, 0, 0.4, 1.8, 0.08, 0.5); // seat
    piece(p.wood, 0, -0.22, 0.6, 1.8, 0.4, 0.07); // back
    piece(p.darkWood, -0.75, 0, 0, 0.1, 0.4, 0.4); // legs
    piece(p.darkWood, 0.75, 0, 0, 0.1, 0.4, 0.4);
    const alongX = Math.abs(fx) < 0.5;
    b.blocker(bench.x, bench.z, alongX ? 1.8 : 0.5, alongX ? 0.5 : 1.8, 0.5);
  }
}

// A stone plinth (a flat slab to stand on), a small paved square, two stone geese and a sign.
function buildStatue(b: Builder, p: Palette, deco: Deco): void {
  const { x, z, half } = PLINTH;
  deco(p.plaza, x, 0, z - 1, 8, 0.045, 7);
  deco(p.stone, x, 0, z, half * 2, 0.06, half * 2);
  deco(p.rock, x, 0.06, z, half * 2 - 0.3, 0.01, half * 2 - 0.3);

  // Two stone geese on pedestals, looking at the plinth
  for (const side of [-1, 1]) {
    const gx = x + side * 3.2;
    deco(p.stone, gx, 0, z, 0.9, 0.7, 0.9);
    deco(p.rock, gx, 0.7, z, 0.5, 0.4, 0.8); // body
    deco(p.rock, gx, 1.0, z + 0.3, 0.14, 0.55, 0.14); // neck
    deco(p.rock, gx, 1.5, z + 0.34, 0.22, 0.2, 0.24); // head
    deco(p.stone, gx, 1.5, z + 0.5, 0.1, 0.06, 0.14); // beak
    deco(p.rock, gx, 0.95, z - 0.45, 0.2, 0.1, 0.3); // tail
    b.blocker(gx, z, 0.9, 0.9, 1.4);
  }

  // The sign: a post and a board that says STATUE (a small textured plane, one extra mesh).
  deco(p.darkWood, x - 2, 0, z + 2.8, 0.1, 1.0, 0.1);
  const board = MeshBuilder.CreatePlane("parkStatueSign", { width: 0.9, height: 0.4 }, b.scene);
  board.position.set(x - 2, 1.2, z + 2.77);
  board.rotation.y = Math.PI; // faces north, toward the path
  const texture = new DynamicTexture("parkStatueSignTexture", { width: 256, height: 112 }, b.scene, false);
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#e9dcb8";
  ctx.fillRect(0, 0, 256, 112);
  ctx.strokeStyle = "#6b4423";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 104);
  ctx.fillStyle = "#3a2a18";
  ctx.font = "bold 52px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("STATUE", 128, 58);
  texture.update();
  const material = signMaterial(b.scene, "parkStatueSignMat", texture); // (dims at night like every sign, see Signs.ts)
  board.material = material; // (one-sided: from behind you see the wood, not mirrored letters)
  deco(p.wood, x - 2, 1.0, z + 2.74, 0.9, 0.4, 0.04);
  board.isPickable = false;
}

// The picnic lawn: a red and white checkered blanket and a stool on each side.
function buildPicnicLawn(b: Builder, p: Palette, deco: Deco): void {
  const { x, z, size } = PICNIC;
  const cells = 6;
  const cell = size / cells;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      deco((i + j) % 2 ? p.white : p.red, x - size / 2 + cell * (i + 0.5), 0.03, z - size / 2 + cell * (j + 0.5), cell, 0.02, cell);
    }
  }
  for (const seat of PICNIC.seats) {
    deco(p.darkWood, seat.x, 0, seat.z, 0.45, 0.4, 0.45);
    deco(p.red, seat.x, 0.4, seat.z, 0.55, 0.06, 0.55);
    b.blocker(seat.x, seat.z, 0.55, 0.55, 0.45);
  }
}

// Flower beds with low edging. The flowers are not built here: they are thin instances (see FlowerField).
function buildFlowerBeds(b: Builder, p: Palette, deco: Deco, random: () => number): void {
  const stem = roundedBox("parkFlowerStem", { width: 0.05, height: FLOWER_STEM_HEIGHT, depth: 0.05 }, b.scene);
  stem.material = p.crop;
  const blooms = [p.flowerPink, p.flowerYellow, p.flowerWhite, p.flowerPurple].map((color, i) => {
    const bloom = roundedBox(`parkFlowerBloom${i}`, { width: 0.2, height: 0.12, depth: 0.2 }, b.scene);
    bloom.material = color;
    return bloom;
  });
  const field = new FlowerField(stem, blooms);

  for (const bed of BEDS) {
    deco(p.soil, bed.x, 0, bed.z, bed.w, 0.05, bed.d);
    // Edging stones (walk-through, so the goose can step into the bed)
    deco(p.stone, bed.x, 0, bed.z - bed.d / 2 - 0.1, bed.w + 0.4, 0.12, 0.2);
    deco(p.stone, bed.x, 0, bed.z + bed.d / 2 + 0.1, bed.w + 0.4, 0.12, 0.2);
    deco(p.stone, bed.x - bed.w / 2 - 0.1, 0, bed.z, 0.2, 0.12, bed.d);
    deco(p.stone, bed.x + bed.w / 2 + 0.1, 0, bed.z, 0.2, 0.12, bed.d);

    const cols = Math.floor(bed.w / FLOWER_SPACING);
    const rows = Math.floor(bed.d / FLOWER_SPACING);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = bed.x - bed.w / 2 + (i + 0.5) * (bed.w / cols) + (random() - 0.5) * 0.12;
        const z = bed.z - bed.d / 2 + (j + 0.5) * (bed.d / rows) + (random() - 0.5) * 0.12;
        field.add(x, z, blooms[(i + j * 2) % blooms.length], 0.8 + random() * 0.4);
      }
    }
  }
  field.finish();
  for (const mesh of [stem, ...blooms]) {
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
  }
  parkFlowers = field;
}

// The wedding lawn: a rug down the aisle, 40 chairs in rows (some with guests made of boxes), an arch with flowers.
function buildWedding(
  b: Builder,
  p: Palette,
  deco: Deco,
  hedge: Material,
  rug: Material,
  look: { skin: Material; hairs: Material[]; shirts: Material[] },
): void {
  deco(rug, 0, 0.03, -88, 2, 0.02, 21);
  deco(p.white, 0, 0.03, -98, 3, 0.03, 1.6); // little step under the arch

  // Chairs face south (toward the arch). Rows 2.5 m apart, four chairs on each side of the aisle.
  const rowZ = [-80, -82.5, -85, -87.5, -90];
  const chairX = [-4.5, -3.6, -2.7, -1.8, 1.8, 2.7, 3.6, 4.5];
  let guestNumber = 0;
  for (const z of rowZ) {
    for (const x of chairX) {
      deco(p.white, x, 0.42, z, 0.5, 0.06, 0.5); // seat
      deco(p.white, x, 0.48, z + 0.22, 0.5, 0.5, 0.06); // back
      deco(p.darkWood, x, 0, z, 0.3, 0.42, 0.3); // leg block
      // Roughly half the chairs have a guest
      guestNumber++;
      if ((guestNumber * 7 + Math.floor(Math.abs(z))) % 11 < 5) {
        const shirt = look.shirts[guestNumber % look.shirts.length];
        deco(look.skin, x, 1.0, z - 0.02, 0.24, 0.22, 0.24); // head
        deco(look.hairs[guestNumber % look.hairs.length], x, 1.2, z + 0.02, 0.26, 0.1, 0.26);
        deco(shirt, x, 0.5, z + 0.04, 0.44, 0.5, 0.26); // body
        deco(shirt, x, 0.42, z - 0.3, 0.36, 0.12, 0.4); // legs, stretched forward
      }
    }
    // The chairs of one row on one side are solid together (low, so a goose can hop over them).
    b.blocker(-3.15, z, 3.9, 0.55, 0.5);
    b.blocker(3.15, z, 3.9, 0.55, 0.5);
  }

  // The arch: two white posts, a bar on top, flowers.
  for (const side of [-1, 1]) {
    deco(p.white, ARCH.x + side * 1.5, 0, ARCH.z, 0.2, 2.8, 0.2);
    b.solidPole(ARCH.x + side * 1.5, ARCH.z, 0.16, 2.8);
    for (let i = 0; i < 5; i++) {
      deco(i % 2 ? p.flowerPink : p.flowerWhite, ARCH.x + side * 1.5, 0.4 + i * 0.5, ARCH.z - 0.05, 0.3, 0.3, 0.3);
    }
  }
  deco(p.white, ARCH.x, 2.8, ARCH.z, 3.4, 0.2, 0.25);
  for (let i = 0; i < 7; i++) {
    deco(i % 2 ? p.flowerPink : p.flowerYellow, ARCH.x - 1.4 + i * 0.47, 3.0, ARCH.z - 0.02, 0.3, 0.3, 0.3);
  }

  // Hedge behind the arch
  for (const [x1, x2] of [[-9, -3.5], [3.5, 9]]) {
    deco(hedge, (x1 + x2) / 2, 0, ARCH.z - 0.5, x2 - x1, 1.4, 1);
    b.blocker((x1 + x2) / 2, ARCH.z - 0.5, x2 - x1, 1, 1.1);
  }
}

// A small hedge maze, low enough for a jumping goose to hop over (1.1 m).
function buildMaze(b: Builder, hedge: Material, deco: Deco): void {
  const { minX, maxX, minZ, maxZ } = MAZE;
  const wall = (x1: number, z1: number, x2: number, z2: number) => {
    const w = Math.max(0.8, Math.abs(x2 - x1));
    const d = Math.max(0.8, Math.abs(z2 - z1));
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    deco(hedge, cx, 0, cz, w, 1.1, d);
    b.blocker(cx, cz, w, d, 1.1);
  };
  wall(minX, minZ, maxX, minZ); // south
  wall(minX, minZ, minX, maxZ); // west
  wall(minX, maxZ, -26, maxZ); // north, with a gap
  wall(-22, maxZ, maxX, maxZ);
  wall(maxX, minZ, maxX, -80); // east, with a gap
  wall(maxX, -76, maxX, maxZ);
  wall(-26, minZ, -26, -78); // inside
  wall(-26, -78, -22, -78);
  wall(-22, -82, -22, -76);
  wall(-24, -75, -18, -75);
}

// Lamp posts along the paths and around the fountain.
function buildLamps(b: Builder, p: Palette, deco: Deco): void {
  const spots: Pt[] = [
    [2.6, -18], [-2.6, -18], [2.8, -30], [-3, -30],
    [6.4, -33.6], [-6.4, -33.6], [6.4, -46.4], [-6.4, -46.4],
    [18, -44.8], [27, -47],
    [3, -62], [-5, -68],
    [-6, -78], [6, -78], [-7, -96], [7, -96],
    [-24.5, -37], [-15.5, -37],
  ];
  for (const [x, z] of spots) {
    deco(p.darkWood, x, 0, z, 0.15, 3.2, 0.15);
    deco(p.gold, x, 3.2, z, 0.4, 0.4, 0.4);
    b.solidPole(x, z, 0.12, 3.2);
  }
}

function distanceToPaths(x: number, z: number): number {
  let best = Infinity;
  for (const line of PATHS) {
    for (let i = 1; i < line.length; i++) {
      const [x1, z1] = line[i - 1];
      const [x2, z2] = line[i];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t)));
    }
  }
  return best;
}

// Can a tree stand here? Keeps the paths, the fountain, the lawns, the beds and the zoo path clear.
function treeAllowed(x: number, z: number): boolean {
  if (x < -31.5 || x > 37.5 || z < -103 || z > -21) return false;
  if (distanceToPaths(x, z) < PATH_TREE_GAP) return false;
  if (Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) < 13) return false; // the fountain square and the stroller's loop
  if (Math.hypot(x - PLINTH.x, z - (PLINTH.z - 1)) < 10) return false;
  if (Math.hypot(x - PICNIC.x, z - PICNIC.z) < 9) return false;
  if (Math.abs(x) < 3.5 && z > -36) return false; // the way in from the village
  if (x > -12 && x < 12 && z > -104 && z < -72) return false; // the wedding lawn
  if (x > MAZE.minX - 2 && x < MAZE.maxX + 2 && z > MAZE.minZ - 2 && z < MAZE.maxZ + 2) return false;
  if (x > 18 && z > -56 && z < -44) return false; // keep the way to the zoo open
  for (const bed of BEDS) {
    if (Math.abs(x - bed.x) < bed.w / 2 + 2.5 && Math.abs(z - bed.z) < bed.d / 2 + 2.5) return false;
  }
  return true;
}

// Trees: placed at random but with the clear areas kept free. Their trunks are solid (see addTree).
function buildTrees(b: Builder, p: Palette, random: () => number): void {
  const placed: Pt[] = [];
  const kinds: TreeKind[] = ["round", "round", "pine", "birch", "autumn"];
  let attempts = 0;
  while (placed.length < 70 && attempts < 4000) {
    attempts++;
    const x = -31.5 + random() * 69;
    const z = -103 + random() * 82;
    if (!treeAllowed(x, z)) continue;
    if (placed.some(([px, pz]) => Math.hypot(x - px, z - pz) < 4.5)) continue;
    placed.push([x, z]);
    b.beginDistrict(z >= SPLIT_Z ? "park" : "park_south");
    addTree(b, p, x, z, 0.9 + random() * 0.6, kinds[Math.floor(random() * kinds.length)], random());
  }
}
