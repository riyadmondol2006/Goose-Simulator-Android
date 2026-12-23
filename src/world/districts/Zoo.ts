import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Material } from "@babylonjs/core/Materials/material";
import { flatMaterial } from "../../utils/materials";
import type { Builder } from "../Builder";
import type { Palette } from "../palette";
import { addTree } from "../Trees";
import { signMaterial } from "../Signs";

// The City Zoo (x 40..106, z -106..-42): a white perimeter fence, a main avenue from the park, a goose pen with a HIGH fence
// and a gate, a goose paddock with a low fence, a flamingo pond, a turtle pen, a bear den, a zookeeper hut and a kiosk.
// The pieces that move (the pen gate and the loose board) are made in src/game/pranks/wilds.ts from the numbers below.

export const ZOO_FENCE = { minX: 44, maxX: 104, minZ: -104, maxZ: -44 };
export const AVENUE_Z = -50; // the main path runs east along this line, from the park through the entrance arch
export const SPINE_X = 76; // a path runs north-south here; its north end is the opening toward downtown

// The goose pen. The fence is 2.2 m high: the goose jumps about 1.45 m, so it can never hop over. It can't stand on things either.
export const PEN = { minX: 52, maxX: 64, minZ: -70, maxZ: -60 };
export const PEN_FENCE_HEIGHT = 2.2;
export const PEN_FENCE_THICKNESS = 0.7; // a thick collider, so a goose that is thrown or flaps at full speed can't tunnel through
export const PEN_GATE = { hingeX: 57, width: 2.4, z: PEN.maxZ, height: 2.0 }; // the leaf is closed along +x from the hinge
export const PEN_PLANK = { x: PEN.minX, z: -65, width: 1.3, height: 2.1 }; // a loose board in the west fence

// The paddock where the zoo geese live (low fence the goose can hop, plus an opening on the north side).
export const PADDOCK = { minX: 81, maxX: 99, minZ: -72, maxZ: -58, gapMinX: 88, gapMaxX: 91 };

export const KEEPER_HUT = { x: 52, z: -97 };
export const KIOSK = { x: 68, z: -55.2 };
export const BENCH_SPOTS: [number, number][] = [[54, -46], [64, -46], [86, -46], [96, -46], [89, -75]]; // benches face south (-z)

// The words on the signs. The index is the cell of the sign atlas (2 columns, 4 rows).
const SIGN_WORDS = ["CITY ZOO", "GOOSE PEN", "GEESE PADDOCK", "ZOOKEEPER", "SNACKS", "FLAMINGOS", "TURTLES", "BEARS"];

interface FenceStyle {
  height: number;
  post: Material;
  rail: Material;
  slat?: Material; // vertical boards between the rails (for the solid pen fence)
  thick: number; // thickness of the invisible collider
}

type Mats = ReturnType<typeof makeMaterials>;

function makeMaterials(b: Builder, p: Palette) {
  const m = (name: string, hex: string) => flatMaterial(b.scene, `zoo_${name}`, hex);
  return {
    path: m("path", "#d8c9a0"),
    lawn: m("lawn", "#6cba5c"),
    fenceWhite: m("fenceWhite", "#f1eee3"),
    penPost: m("penPost", "#4a3626"),
    penSlat: m("penSlat", "#7a5a3c"),
    bearFence: m("bearFence", "#5b6b5b"),
    sand: m("sand", "#d6c58d"),
    mud: m("mud", "#8a7350"),
    dirt: m("dirt", "#86694a"),
    straw: m("straw", "#d9bf62"),
    water: m("water", "#5bb5e3"),
    flamingo: m("flamingo", "#ff7aa8"),
    flamingoDark: m("flamingoDark", "#d9457d"),
    beak: m("beak", "#2a2a2a"),
    shell: m("shell", "#4b7a3a"),
    shellDark: m("shellDark", "#2f5a2b"),
    turtleSkin: m("turtleSkin", "#8fae5a"),
    bear: m("bear", "#6b4a32"),
    bearLight: m("bearLight", "#9a7656"),
    gold: m("gold", "#e8b923"),
    kioskRed: m("kioskRed", "#d9453a"),
    kioskWhite: m("kioskWhite", "#f6f2e6"),
    signs: makeSignAtlas(b),
    p,
  };
}

// One texture holding every sign, so all the signs join into a single mesh.
function makeSignAtlas(b: Builder): StandardMaterial {
  const texture = new DynamicTexture("zoo_signAtlas", { width: 1024, height: 512 }, b.scene, false);
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#24432b";
  ctx.fillRect(0, 0, 1024, 512);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  SIGN_WORDS.forEach((word, i) => {
    const x = (i % 2) * 512;
    const y = Math.floor(i / 2) * 128;
    ctx.fillStyle = "#f4ecd0";
    ctx.fillRect(x + 6, y + 6, 500, 116);
    ctx.fillStyle = "#2b4f31";
    ctx.fillRect(x + 12, y + 12, 488, 104);
    ctx.fillStyle = "#f6e27a";
    ctx.font = `bold ${word.length > 9 ? 62 : 76}px Arial, sans-serif`;
    ctx.fillText(word, x + 256, y + 68);
  });
  texture.update();
  return signMaterial(b.scene, "zoo_signs", texture); // (lit evenly, dims at night like every sign, see Signs.ts)
}

// A rounded lump (a squashed sphere) centered at (x, y, z), sx x sy x sz in size. For the animals.
function blob(b: Builder, m: Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, segments = 6): void {
  const mesh = MeshBuilder.CreateSphere("blob", { diameter: 1, segments }, b.scene);
  mesh.scaling.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  b.batch(m, mesh);
}

// A sign (width x width/4) whose front points toward `facing`: "west" means it is read by someone standing west of it.
function sign(b: Builder, mats: Mats, word: string, x: number, y: number, z: number, width: number, facing: "north" | "south" | "east" | "west"): void {
  const i = SIGN_WORDS.indexOf(word);
  const col = i % 2;
  const row = Math.floor(i / 2);
  const plane = MeshBuilder.CreatePlane("sign", { width, height: width / 4 }, b.scene);
  // Squeeze the plane's texture coordinates (0..1) into this word's cell of the atlas.
  const uvs = plane.getVerticesData(VertexBuffer.UVKind) as number[];
  const cell = new Vector4(col / 2, 1 - (row + 1) / 4, (col + 1) / 2, 1 - row / 4); // u0, v0, u1, v1
  for (let k = 0; k < uvs.length; k += 2) {
    uvs[k] = cell.x + uvs[k] * (cell.z - cell.x);
    uvs[k + 1] = cell.y + uvs[k + 1] * (cell.w - cell.y);
  }
  plane.setVerticesData(VertexBuffer.UVKind, uvs);
  // A plane is seen from the south by default (its front faces -z).
  plane.rotation.y = { south: 0, west: Math.PI / 2, north: Math.PI, east: -Math.PI / 2 }[facing];
  plane.position.set(x, y, z);
  b.batch(mats.signs, plane);
}

// A fence along one axis. Looks come from deco boxes; blocking (if wanted) from one invisible box.
function fence(b: Builder, st: FenceStyle, x1: number, z1: number, x2: number, z2: number, solid = true): void {
  const alongX = Math.abs(z2 - z1) < 0.001;
  const length = Math.abs(alongX ? x2 - x1 : z2 - z1);
  const cx = (x1 + x2) / 2;
  const cz = (z1 + z2) / 2;
  const h = st.height;

  const box = (m: Material, along: number, y: number, w: number, hh: number, d: number): void => {
    // `along` is the position along the fence; w is the size along it, d the size across it.
    const x = alongX ? Math.min(x1, x2) + along : cx;
    const z = alongX ? cz : Math.min(z1, z2) + along;
    b.deco(m, x, y, z, alongX ? w : d, hh, alongX ? d : w);
  };

  const posts = Math.max(1, Math.ceil(length / 2));
  for (let i = 0; i <= posts; i++) box(st.post, (i / posts) * length, 0, 0.14, h + 0.08, 0.14);
  box(st.rail, length / 2, h * 0.28, length, 0.07, 0.06);
  box(st.rail, length / 2, h - 0.14, length, 0.08, 0.07);
  if (h > 1.5) box(st.rail, length / 2, h * 0.62, length, 0.07, 0.06);
  if (st.slat) {
    const count = Math.floor(length / 0.42);
    for (let i = 0; i < count; i++) box(st.slat, (i + 0.5) * (length / count), 0.08, 0.1, h - 0.1, 0.05);
  }
  if (solid) b.blocker(cx, cz, alongX ? length : st.thick, alongX ? st.thick : length, h);
}

// A rectangle of fence. `gaps` lists openings: side ("n", "s", "e", "w"), where they start and end along the side.
function fenceRect(b: Builder, st: FenceStyle, minX: number, maxX: number, minZ: number, maxZ: number, gaps: { side: "n" | "s" | "e" | "w"; from: number; to: number }[] = []): void {
  const sides = [
    { side: "n" as const, x1: minX, z1: maxZ, x2: maxX, z2: maxZ },
    { side: "s" as const, x1: minX, z1: minZ, x2: maxX, z2: minZ },
    { side: "w" as const, x1: minX, z1: minZ, x2: minX, z2: maxZ },
    { side: "e" as const, x1: maxX, z1: minZ, x2: maxX, z2: maxZ },
  ];
  for (const s of sides) {
    const alongX = s.side === "n" || s.side === "s";
    const lo = alongX ? s.x1 : s.z1;
    const hi = alongX ? s.x2 : s.z2;
    const side = gaps.filter((g) => g.side === s.side).sort((a, c) => a.from - c.from);
    let start = lo;
    for (const g of side) {
      if (g.from > start) segment(b, st, alongX, alongX ? s.z1 : s.x1, start, g.from);
      start = g.to;
    }
    if (hi > start) segment(b, st, alongX, alongX ? s.z1 : s.x1, start, hi);
  }
  // Square pieces at the corners, so the invisible blockers overlap there.
  if (st.thick > 0.3) for (const [x, z] of [[minX, minZ], [minX, maxZ], [maxX, minZ], [maxX, maxZ]]) b.blocker(x, z, st.thick, st.thick, st.height);
}

function segment(b: Builder, st: FenceStyle, alongX: boolean, fixed: number, from: number, to: number): void {
  if (alongX) fence(b, st, from, fixed, to, fixed);
  else fence(b, st, fixed, from, fixed, to);
}

export function buildZoo(b: Builder, p: Palette): void {
  b.beginDistrict("zoo");
  const mats = makeMaterials(b, p);

  const lowFence: FenceStyle = { height: 0.9, post: mats.fenceWhite, rail: mats.fenceWhite, thick: 0.25 };
  const paddockFence: FenceStyle = { height: 0.8, post: p.darkWood, rail: p.wood, thick: 0.25 };
  const penFence: FenceStyle = { height: PEN_FENCE_HEIGHT, post: mats.penPost, rail: mats.penPost, slat: mats.penSlat, thick: PEN_FENCE_THICKNESS };
  const bearFence: FenceStyle = { height: 1.6, post: mats.bearFence, rail: mats.bearFence, slat: mats.bearFence, thick: 0.5 };

  buildGround(b, mats);
  buildEntrance(b, mats);
  buildPerimeter(b, mats, lowFence);
  buildPen(b, mats, penFence);
  buildPaddock(b, mats, paddockFence);
  buildFlamingoPond(b, mats, lowFence);
  buildTurtlePen(b, mats, { ...lowFence, height: 0.7 });
  buildBearDen(b, mats, bearFence);
  buildHut(b, mats);
  buildKiosk(b, mats);
  buildBenches(b, mats);
  buildTrees(b, p);
}

// The lawn and the paths. Paths are flat, thin boxes, a little thicker than the lawn so they never flicker.
function buildGround(b: Builder, m: Mats): void {
  b.deco(m.lawn, (ZOO_FENCE.minX + ZOO_FENCE.maxX) / 2, 0, (ZOO_FENCE.minZ + ZOO_FENCE.maxZ) / 2, ZOO_FENCE.maxX - ZOO_FENCE.minX, 0.02, ZOO_FENCE.maxZ - ZOO_FENCE.minZ);

  const pathY = 0.05;
  b.deco(m.path, 68, 0, AVENUE_Z, 68, pathY, 4); // x 34..102: from the park's path, through the arch, along the whole zoo
  b.deco(m.path, SPINE_X, 0, -70, 4, pathY, 56); // z -98..-42: from the downtown opening to the south end
  b.deco(m.path, 58.2, 0, -56, 4, pathY, 8); // to the pen gate
  b.deco(m.path, 89.5, 0, -55, 3.6, pathY, 6); // to the paddock opening
}

// The big arch over the entrance: two pillars, a beam and a sign that can be read from both sides.
function buildEntrance(b: Builder, m: Mats): void {
  const x = ZOO_FENCE.minX;
  for (const z of [AVENUE_Z - 2.35, AVENUE_Z + 2.35]) {
    b.deco(m.fenceWhite, x, 0, z, 0.7, 3.6, 0.7);
    b.deco(m.gold, x, 3.6, z, 0.9, 0.2, 0.9);
    b.blocker(x, z, 0.7, 0.7, 3.6);
  }
  b.deco(m.fenceWhite, x, 3.2, AVENUE_Z, 0.6, 1.2, 5.6);
  b.deco(m.gold, x, 4.4, AVENUE_Z, 0.8, 0.12, 5.9);
  sign(b, m, "CITY ZOO", x - 0.33, 3.8, AVENUE_Z, 4.4, "west");
  sign(b, m, "CITY ZOO", x + 0.33, 3.8, AVENUE_Z, 4.4, "east");
}

// A white picket fence all around, 0.9 m high (the goose can hop it). Openings: the entrance arch and the way north to downtown.
function buildPerimeter(b: Builder, m: Mats, st: FenceStyle): void {
  const { minX, maxX, minZ, maxZ } = ZOO_FENCE;
  fenceRect(b, st, minX, maxX, minZ, maxZ, [
    { side: "w", from: AVENUE_Z - 2, to: AVENUE_Z + 2 },
    { side: "n", from: SPINE_X - 3, to: SPINE_X + 3 },
  ]);
  for (const x of [SPINE_X - 3, SPINE_X + 3]) {
    b.deco(m.fenceWhite, x, 0, maxZ, 0.4, 1.5, 0.4);
    b.deco(m.gold, x, 1.5, maxZ, 0.5, 0.1, 0.5);
  }
}

// The goose pen: a high solid fence, a gate on the north side, a loose board on the west side, a crate, hay and a little pool.
function buildPen(b: Builder, m: Mats, st: FenceStyle): void {
  const { minX, maxX, minZ, maxZ } = PEN;
  const gateFrom = PEN_GATE.hingeX;
  const gateTo = PEN_GATE.hingeX + PEN_GATE.width;
  const plankFrom = PEN_PLANK.z - PEN_PLANK.width / 2;
  const plankTo = PEN_PLANK.z + PEN_PLANK.width / 2;
  fenceRect(b, st, minX, maxX, minZ, maxZ, [
    { side: "n", from: gateFrom, to: gateTo },
    { side: "w", from: plankFrom, to: plankTo },
  ]);

  // Straw floor, a little pool, a crate and hay bales inside (all low, so the goose can hop over them but never stand on them)
  b.deco(m.straw, (minX + maxX) / 2, 0, (minZ + maxZ) / 2, maxX - minX - 0.8, 0.04, maxZ - minZ - 0.8);
  b.deco(m.water, 60.6, 0.04, -66.5, 3.2, 0.03, 2.4);
  b.crate(m.p.wood, m.p.darkWood, 54.6, 0, -67.8, 1.3, 1.0, 1.3);
  b.deco(m.p.darkWood, 54.6, 1.0, -67.8, 1.4, 0.08, 1.4);
  b.blocker(54.6, -67.8, 1.3, 1.3, 1.0);
  b.deco(m.p.straw, 56.4, 0, -61.8, 1.6, 0.6, 0.8);
  b.blocker(56.4, -61.8, 1.6, 0.8, 0.6);
  b.deco(m.p.straw, 62.2, 0, -68.6, 0.9, 0.6, 1.6);
  b.blocker(62.2, -68.6, 0.9, 1.6, 0.6);

  // Strong posts at the gate
  for (const x of [gateFrom - 0.12, gateTo + 0.12]) b.deco(m.penPost, x, 0, maxZ, 0.28, 2.5, 0.28);
  sign(b, m, "GOOSE PEN", 55.2, 1.7, maxZ + 0.1, 2.2, "north");
}

// The goose paddock: sand, a pond, a goose house and a hay bale inside a low fence.
function buildPaddock(b: Builder, m: Mats, st: FenceStyle): void {
  const { minX, maxX, minZ, maxZ, gapMinX, gapMaxX } = PADDOCK;
  fenceRect(b, st, minX, maxX, minZ, maxZ, [{ side: "n", from: gapMinX, to: gapMaxX }]);
  b.deco(m.sand, (minX + maxX) / 2, 0, (minZ + maxZ) / 2, maxX - minX - 0.6, 0.04, maxZ - minZ - 0.6);
  b.deco(m.water, 92.5, 0.04, -66, 6.4, 0.03, 4.4);
  b.deco(m.water, 94.4, 0.04, -63.4, 3, 0.03, 1.6);
  for (const [dx, dz] of [[-3.4, 0.2], [3.4, -1.2], [0.3, 2.5], [-0.4, -2.5]]) b.rock(m.p.stone, 92.5 + dx, 0.04, -66 + dz, 0.4, 0.25, 0.4);

  // The goose house
  b.deco(m.p.wood, 84.2, 0, -70, 2.0, 1.1, 1.6);
  b.deco(m.p.roofBrown, 84.2, 1.1, -70, 2.3, 0.12, 1.9);
  b.deco(m.p.tentDoor, 84.2, 0, -69.17, 0.7, 0.8, 0.06);
  b.blocker(84.2, -70, 2.0, 1.6, 1.1);
  b.deco(m.p.straw, 96.8, 0, -60.8, 1.1, 0.6, 0.8);
  b.blocker(96.8, -60.8, 1.1, 0.8, 0.6);
  sign(b, m, "GEESE PADDOCK", gapMinX - 0.1, 1.0, maxZ + 0.1, 1.9, "north");
}

// The flamingo pond: water, stones and pink flamingos standing on one leg.
function buildFlamingoPond(b: Builder, m: Mats, st: FenceStyle): void {
  const box = { minX: 61, maxX: 73, minZ: -92, maxZ: -78 };
  fenceRect(b, st, box.minX, box.maxX, box.minZ, box.maxZ);
  b.deco(m.mud, 67, 0, -85, 11.4, 0.04, 13.4);
  b.deco(m.water, 67, 0.04, -85, 8.6, 0.03, 9.6);
  b.deco(m.water, 67, 0.04, -85, 10.4, 0.03, 6.8);
  for (const [x, z] of [[63.6, -88.4], [70.4, -81.6], [64, -81.4], [70.6, -88.6]]) b.rock(m.p.stone, x, 0.04, z, 0.6, 0.35, 0.5);
  for (const [x, z, flip] of [[65, -84, 1], [67.4, -86.6, -1], [69.2, -83.6, 1], [66, -88, -1]] as const) flamingo(b, m, x, z, flip);
  sign(b, m, "FLAMINGOS", 63.6, 1.0, box.maxZ + 0.1, 1.9, "north");
}

function flamingo(b: Builder, m: Mats, x: number, z: number, flip: number): void {
  b.deco(m.flamingoDark, x, 0.04, z, 0.04, 0.85, 0.04); // the one leg it stands on
  b.solidPole(x, z, 0.3, 1.8); // the body is at goose height, so the goose bumps into it
  blob(b, m.flamingo, x, 1.05, z, 0.58, 0.34, 0.3); // body
  blob(b, m.flamingo, x - 0.27 * flip, 1.1, z, 0.2, 0.1, 0.18, 4); // tail
  // An S-curved neck: forward out of the body, back over it, and forward again under the head.
  const neck = [[0.22, 1.08], [0.3, 1.2], [0.31, 1.33], [0.24, 1.45], [0.22, 1.56], [0.28, 1.66]].map(([dx, y]) => new Vector3(x + dx * flip, y, z));
  const tube = MeshBuilder.CreateTube("neck", { path: neck, radius: 0.036, tessellation: 6, cap: 0 }, b.scene);
  b.batch(m.flamingo, tube);
  blob(b, m.flamingo, x + 0.33 * flip, 1.7, z, 0.17, 0.13, 0.13, 4); // head
  b.deco(m.beak, x + 0.45 * flip, 1.66, z, 0.12, 0.06, 0.06); // beak
}

// The turtle pen: a mud floor and a few shells with heads. All low and decorative.
function buildTurtlePen(b: Builder, m: Mats, st: FenceStyle): void {
  const box = { minX: 46, maxX: 60, minZ: -84, maxZ: -74 };
  fenceRect(b, st, box.minX, box.maxX, box.minZ, box.maxZ);
  b.deco(m.mud, 53, 0, -79, 13.4, 0.04, 9.4);
  b.deco(m.water, 56.2, 0.04, -80.6, 4.4, 0.03, 3.4);
  for (const [x, z, s] of [[49.4, -77.6, 1], [52.4, -81.4, 1.3], [57.6, -76.8, 0.8], [48.8, -82, 0.7]] as const) turtle(b, m, x, z, s);
  sign(b, m, "TURTLES", 48.2, 0.95, box.maxZ + 0.1, 1.9, "north");
}

function turtle(b: Builder, m: Mats, x: number, z: number, s: number): void {
  // A round, domed shell on a darker rim, a round head poking out, and four stubby legs.
  const rim = MeshBuilder.CreateCylinder("rim", { diameter: 1, height: 1, tessellation: 14 }, b.scene);
  rim.scaling.set(0.8 * s, 0.07 * s, 0.62 * s);
  rim.position.set(x, 0.04 + 0.06 * s, z);
  b.batch(m.shellDark, rim);
  const dome = MeshBuilder.CreateSphere("shell", { diameter: 1, segments: 6, slice: 0.5 }, b.scene);
  dome.scaling.set(0.72 * s, 0.5 * s, 0.56 * s);
  dome.position.set(x, 0.04 + 0.08 * s, z);
  b.batch(m.shell, dome);
  blob(b, m.turtleSkin, x + 0.46 * s, 0.04 + 0.1 * s, z, 0.2 * s, 0.15 * s, 0.16 * s, 4); // head
  for (const [dx, dz] of [[-0.25, -0.3], [0.25, -0.3], [-0.25, 0.3], [0.25, 0.3]]) blob(b, m.turtleSkin, x + dx * s, 0.04 + 0.05 * s, z + dz * s, 0.16 * s, 0.1 * s, 0.13 * s, 3);
}

// The bear den: a taller fence (1.6 m, too high to hop, no gate), rocks, a dead tree and two bears.
function buildBearDen(b: Builder, m: Mats, st: FenceStyle): void {
  const box = { minX: 82, maxX: 100, minZ: -94, maxZ: -78 };
  fenceRect(b, st, box.minX, box.maxX, box.minZ, box.maxZ);
  b.deco(m.dirt, 91, 0, -86, 17.4, 0.04, 15.4);
  for (const [x, z, w, h, d] of [[85, -90, 2.6, 1.4, 2], [86.2, -89.4, 1.6, 2.2, 1.4], [96.4, -81.6, 2.2, 1.2, 1.8], [96, -91.8, 1.6, 0.8, 1.4]] as const) {
    b.rock(m.p.rock, x, 0, z, w, h, d);
    b.blocker(x, z, w, d, h);
  }
  b.deco(m.p.trunk, 92, 0, -90.4, 0.5, 3.2, 0.5); // a dead tree to scratch
  b.solidPole(92, -90.4, 0.3, 3.2);
  b.deco(m.p.trunk, 92.8, 2.2, -90.4, 1.6, 0.25, 0.25);
  bear(b, m, 90, -84.4, 1);
  bear(b, m, 94.2, -87.4, -1);
  sign(b, m, "BEARS", 85.2, 1.0, box.maxZ + 0.1, 1.9, "north");
}

function bear(b: Builder, m: Mats, x: number, z: number, flip: number): void {
  // Round shapes: a big oval body with a hump over the shoulders, a round head with a muzzle, ears, a nose and eyes.
  blob(b, m.bear, x, 0.52, z, 1.55, 0.86, 0.86); // body
  blob(b, m.bear, x + 0.38 * flip, 0.7, z, 0.8, 0.62, 0.74); // shoulder hump
  b.blocker(x + 0.2 * flip, z, 2.0, 0.8, 1.0);
  blob(b, m.bear, x + 0.95 * flip, 0.76, z, 0.56, 0.52, 0.54); // head
  blob(b, m.bearLight, x + 1.2 * flip, 0.68, z, 0.26, 0.2, 0.26, 4); // muzzle
  blob(b, m.beak, x + 1.33 * flip, 0.72, z, 0.08, 0.07, 0.1, 3); // nose
  for (const dz of [-0.13, 0.13]) blob(b, m.beak, x + 1.13 * flip, 0.86, z + dz, 0.06, 0.07, 0.06, 3); // eyes
  for (const dz of [-0.2, 0.2]) blob(b, m.bear, x + 0.85 * flip, 1.0, z + dz, 0.15, 0.15, 0.1, 4); // ears
  for (const [dx, dz] of [[-0.5, -0.28], [0.5, -0.28], [-0.5, 0.28], [0.5, 0.28]]) blob(b, m.bear, x + dx, 0.17, z + dz, 0.3, 0.3, 0.26, 4); // paws
}

// The zookeeper's hut: a cream house with a red roof and a door facing the path.
function buildHut(b: Builder, m: Mats): void {
  const { x, z } = KEEPER_HUT;
  b.deco(m.p.wallCream, x, 0, z, 5, 2.4, 4);
  b.blocker(x, z, 5, 4, 2.4);
  b.deco(m.p.windowFrame, x, 0, z + 2.02, 1.2, 2.0, 0.04); // door frame
  b.deco(m.p.door, x, 0, z + 2.02, 1, 1.9, 0.06);
  const glass = { frame: m.p.windowFrame, dark: m.p.windowDark, glass: m.p.window };
  b.window(glass, x - 1.6, 1.0, z + 2, 0.9, 0.8, 0, 1);
  b.window(glass, x + 1.6, 1.0, z + 2, 0.9, 0.8, 0, 1);
  b.gableRoof(m.p.roofRed, m.p.wallCream, x, 2.4, z, 5, 4, 1.5, false, 0.4); // the gable faces the path
  b.deco(m.p.chimney, x + 1.5, 2.6, z - 1, 0.5, 1.4, 0.5);
  sign(b, m, "ZOOKEEPER", x, 2.15, z + 2.06, 1.6, "north");
}

// The snack kiosk next to the avenue: a counter, a striped awning and a sign.
function buildKiosk(b: Builder, m: Mats): void {
  const { x, z } = KIOSK;
  b.deco(m.kioskWhite, x, 0, z, 3, 1.2, 2.2);
  b.deco(m.p.wallBlue, x, 1.2, z, 3, 0.9, 2.2);
  b.blocker(x, z, 3, 2.2, 2.1);
  b.deco(m.kioskRed, x, 2.1, z, 3.5, 0.12, 2.8);
  for (let i = 0; i < 5; i++) b.deco(i % 2 === 0 ? m.kioskRed : m.kioskWhite, x - 1.4 + i * 0.7, 1.95, z + 1.45, 0.7, 0.18, 0.1); // awning fringe on the front
  b.deco(m.p.wood, x, 1.1, z + 1.2, 2.8, 0.08, 0.5); // counter
  sign(b, m, "SNACKS", x, 2.5, z + 1.15, 1.6, "north");
}

// Benches along the avenue. Solid but low (0.5 m), so the goose can hop over them. They face south.
function buildBenches(b: Builder, m: Mats): void {
  for (const [x, z] of BENCH_SPOTS) {
    b.deco(m.p.wood, x, 0.4, z, 1.8, 0.1, 0.5);
    b.deco(m.p.wood, x, 0.7, z + 0.22, 1.8, 0.4, 0.08);
    b.deco(m.p.darkWood, x - 0.75, 0, z, 0.1, 0.4, 0.4);
    b.deco(m.p.darkWood, x + 0.75, 0, z, 0.1, 0.4, 0.4);
    b.blocker(x, z, 1.8, 0.5, 0.5);
  }
}

// Trees along the edges, away from the paths and the enclosures.
function buildTrees(b: Builder, p: Palette): void {
  const spots: [number, number, number][] = [
    [47, -101, 1.1], [58, -100, 1.0], [66, -101, 1.2], [72, -99, 0.9], [88, -100, 1.1], [97, -101, 1.2], [102, -97, 1.0],
    [102, -84, 1.1], [102, -74, 0.9], [102, -62, 1.2], [101, -53, 1.0], [47, -64, 1.0], [47, -90, 1.2], [79, -100, 1.0],
  ];
  const kinds = ["round", "pine", "round", "autumn"] as const;
  spots.forEach(([x, z, s], i) => addTree(b, p, x, z, s, kinds[i % kinds.length], (i * 0.37) % 1));
}
