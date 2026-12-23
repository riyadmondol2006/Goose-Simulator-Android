import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Builder } from "../Builder";
import type { Palette } from "../palette";
import { addTree } from "../Trees";
import { flatMaterial } from "../../utils/materials";
import { SignAtlas } from "../Signs";

// Maple Street: a village path leads north to an east-west street with houses on both sides.
//
//   z 106  back yards (trees, the outhouse)
//   z  89  +----------+   north houses (front doors face south, towards the street)
//   z  83  | N houses |   porch, doormat, chair, front yard with two hedges, mailbox
//   z  78  sidewalk
//   z  72  ======== street (asphalt, the delivery van parks on the south side) ========
//   z  66  sidewalk
//   z  61  | S houses |   front doors face north
//   z  55  +----------+
//   z  28  the village path, along x = 0
//
// Everything stands on the ground: the goose cannot climb, and doorsteps are never blocked.
// The numbers below are shared with src/game/pranks/suburbs.ts, so people and items stand in the right places.

export const STREET = { z: 72, minZ: 68.5, maxZ: 75.5, minX: -34, maxX: 74 };
export const SIDEWALK = { southZ: 67.25, northZ: 76.75, minX: -32, maxX: 72 };
export const VILLAGE_PATH = { x: 0, fromZ: 37, toZ: 66.05, width: 3 };

export type StreetSide = "south" | "north";

// The roof: four-sided ("hip"), or two-sided with the ridge along x or along z (then the gable faces the street).
export type RoofShape = "hip" | "gableX" | "gableZ";

export interface HouseDef {
  id: string;
  x: number; // center
  z: number;
  w: number;
  d: number;
  h: number;
  side: StreetSide; // south houses are at z < street (door faces +z), north houses at z > street (door faces -z)
  dir: 1 | -1; // the way the front door looks: +1 = towards +z, -1 = towards -z
  wallZ: number; // z of the front wall
  wall: string; // colors (hex)
  roof: string;
  door: string;
  mailbox: string;
  occupied: boolean; // false = empty house ("For Sale"), nobody lives there
  roofShape: RoofShape;
}

function house(id: string, x: number, side: StreetSide, wall: string, roof: string, door: string, mailbox: string, occupied = true, w = 8, roofShape: RoofShape = "hip"): HouseDef {
  const d = 6;
  const z = side === "south" ? 58 : 86;
  const dir = side === "south" ? 1 : -1;
  return { id, x, z, w, d, h: 3.8, side, dir, wallZ: z + (dir * d) / 2, wall, roof, door, mailbox, occupied, roofShape };
}

// Walls are all different. Roofs, doors and mailboxes repeat a few colors, so the district needs fewer merged meshes.
export const MAPLE_HOUSES: HouseDef[] = [
  house("S1", -24, "south", "#e9c46a", "#8c3b2f", "#2a6f97", "#d63a3a"),
  house("S2", -9, "south", "#8fb4d9", "#3f5f8f", "#c1443a", "#f2f2f2", true, 7, "gableZ"),
  house("S3", 14, "south", "#e5989b", "#6e4a35", "#3a7d44", "#2a6f97"),
  house("S4", 44, "south", "#a7c957", "#6e4a35", "#c1443a", "#d63a3a", true, 8, "gableX"),
  house("N1", -14, "north", "#f1ece0", "#3a3a40", "#2a6f97", "#f2f2f2", true, 8, "gableZ"),
  house("N2", 22, "north", "#c4684a", "#3a3a40", "#3a7d44", "#2a6f97"),
  house("N3", 54, "north", "#b8a1d9", "#3f5f8f", "#e9c46a", "#d63a3a", false, 8, "gableX"),
];

// Where things stand, relative to a house: `t` meters from the front wall towards the street, `dx` sideways.
export function frontPoint(h: HouseDef, dx: number, t: number): { x: number; z: number } {
  return { x: h.x + dx, z: h.wallZ + h.dir * t };
}

export const PORCH_DEPTH = 2;
export const SIDEWALK_T = 6.25; // the middle of the sidewalk, measured from the front wall

export const doorStand = (h: HouseDef) => frontPoint(h, 0, 1.2); // where a person stands to ring the bell
export const doormat = (h: HouseDef) => frontPoint(h, 0, 0.9);
export const chairSpot = (h: HouseDef) => frontPoint(h, 1.05, 1.0);
export const mailboxPost = (h: HouseDef) => frontPoint(h, 2.4, 4.6);
export const waterSpot = (h: HouseDef) => frontPoint(h, -3.0, 2.2); // where the gardener stands, facing the flower bed
export const flowerBed = (h: HouseDef) => frontPoint(h, -3.0, 0.7);
export const doorstepSpot = (h: HouseDef) => frontPoint(h, -0.9, 1.5); // parcels are put down around here
export const sidewalkZ = (side: StreetSide): number => (side === "south" ? SIDEWALK.southZ : SIDEWALK.northZ);

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// The two hedge pieces in front of a house (there is a gap for the front walk in the middle).
export function hedgeRects(h: HouseDef): Rect[] {
  const z = h.wallZ + h.dir * 3.3;
  return [
    { minX: h.x - 3.5, maxX: h.x - 1.6, minZ: z - 0.35, maxZ: z + 0.35 },
    { minX: h.x + 1.6, maxX: h.x + 3.5, minZ: z - 0.35, maxZ: z + 0.35 },
  ];
}

export const HEDGE_HEIGHT = 0.9; // the goose can hop over it
export const HEDGE_ZONE_SIDE = 1.0; // a "hiding spot" reaches this far around the hedge
export const HEDGE_ZONE_FRONT = 1.2;

// The outhouse in the back yard of house N2. Its door faces -z (towards the house). (x, z) is the center.
export const OUTHOUSE = { x: 31.5, z: 96, size: 1.8, doorWidth: 1.1, height: 2.3, ownerHouse: "N2" };
export const outhouseZone: Rect = { minX: OUTHOUSE.x - 1.0, maxX: OUTHOUSE.x + 1.0, minZ: OUTHOUSE.z - 1.2, maxZ: OUTHOUSE.z + 1.0 };
export const TOILET_PAPER_SPOT = { x: OUTHOUSE.x + 0.35, z: OUTHOUSE.z - 0.1 };

// The delivery van: nose to the west, back doors to the east. The parcels wait in a row behind it.
export const VAN = { x: 34, z: 70.4, length: 5, width: 2.2, height: 2.3 };
export const PARCEL_STACK = { x: 37.4, z: 69.8, spacing: 0.75, count: 6 };
export const COURIER_WAIT = { x: 38.5, z: 68.9 };

// Street trees and lamp posts stand in the yards and along the sidewalks, never on a path.
const TREES: [number, number][] = [
  [-16.5, 63.5], [29, 63.5], [58, 63], [-31, 62.5], [4, 80.5], [38, 80.5], [-29, 80.5], [68, 80.5],
  [-14, 99], [2, 96], [50, 99], [68, 94], [-28, 96], [14, 101],
];
const LAMPS: [number, number][] = [
  [-27, 68.2], [-8, 68.2], [18, 68.2], [45, 68.2], [64, 68.2],
  [-22, 75.8], [4, 75.8], [28, 75.8], [52, 75.8],
];

export function buildSuburbs(b: Builder, p: Palette): void {
  b.beginDistrict("suburbs");
  const m = materials(b);
  const signs = new SignAtlas(b.scene, "suburbSigns", [
    { key: "street", text: "MAPLE ST", width: 1.22, height: 0.37, style: { background: "#2f7d4a", color: "#ffffff", border: "#e8f2ea" } },
    { key: "sale", text: "FOR SALE", width: 0.96, height: 0.56, style: { background: "#f6f3ea", color: "#c62f2f", border: "#c62f2f" } },
  ]);
  const board = (key: string, x: number, y: number, z: number, w: number, hgt: number, yaw: number) => {
    const plane = signs.plane(key, w, hgt);
    plane.position.set(x, y, z);
    plane.rotation.y = yaw;
    b.batch(signs.material, plane);
  };

  buildStreet(b, p, m);
  for (const h of MAPLE_HOUSES) buildHouse(b, p, m, h, board);
  buildVan(b, p, m);
  buildOuthouse(b, p, m);

  for (const [x, z] of LAMPS) {
    b.deco(p.darkWood, x, 0, z, 0.14, 3.3, 0.14);
    b.deco(p.flame, x, 3.3, z, 0.4, 0.4, 0.4);
    b.solidPole(x, z, 0.12, 3.3);
  }
  TREES.forEach(([x, z], i) => addTree(b, p, x, z, 0.9 + (i % 3) * 0.15, i % 4 === 0 ? "pine" : i % 4 === 1 ? "round" : i % 4 === 2 ? "birch" : "autumn", (i % 5) / 5));

  // A street sign where the village path meets the sidewalk
  b.deco(p.darkWood, 2.4, 0, 65.4, 0.12, 2.4, 0.12);
  b.deco(m.signGreen, 2.4, 1.7, 65.4, 1.3, 0.45, 0.06);
  b.solidPole(2.4, 65.4, 0.1, 2.4);
  board("street", 2.4, 1.925, 65.4 - 0.035, 1.22, 0.37, 0);
  board("street", 2.4, 1.925, 65.4 + 0.035, 1.22, 0.37, Math.PI);
}

type Board = (key: string, x: number, y: number, z: number, w: number, h: number, yaw: number) => void;

// All colors used here. The same material object is shared, so the Builder can merge boxes of one color.
function materials(b: Builder) {
  const cache = new Map<string, Material>();
  const color = (name: string, hex: string): Material => {
    let mat = cache.get(hex);
    if (!mat) {
      mat = flatMaterial(b.scene, name, hex);
      cache.set(hex, mat);
    }
    return mat;
  };
  return {
    color,
    asphalt: color("subAsphalt", "#44474d"),
    roadLine: color("subRoadLine", "#e8e2c8"),
    sidewalk: color("subSidewalk", "#a9a9a1"),
    kerb: color("subKerb", "#8f9096"),
    walk: color("subWalk", "#cdbf9d"),
    porch: color("subPorch", "#a98558"),
    mat: color("subMat", "#7a2f2f"),
    hedge: color("subHedge", "#2a6e34"),
    hedgeLight: color("subHedgeLight", "#3b8a3f"),
    vanBody: color("subVan", "#f2f2f2"),
    vanStripe: color("subVanStripe", "#ee8c1f"),
    vanDark: color("subVanDark", "#25272b"),
    signGreen: color("subSign", "#2f7d4a"),
    signWhite: color("subSignWhite", "#f4f1e8"),
    outhouseWall: color("subOuthouse", "#8c6239"),
    outhouseRoof: color("subOuthouseRoof", "#4a3b2e"),
    moon: color("subMoon", "#ffe27a"),
    dark: color("subDarkHole", "#1e1a16"),
    paper: color("subPaperWhite", "#f6f3ea"),
  };
}

type Mats = ReturnType<typeof materials>;

// The street: asphalt with a dashed line, a kerb and a sidewalk on each side, and the sandy path from the village.
function buildStreet(b: Builder, p: Palette, m: Mats): void {
  const length = STREET.maxX - STREET.minX;
  const cx = (STREET.minX + STREET.maxX) / 2;

  b.deco(m.asphalt, cx, 0, STREET.z, length, 0.04, STREET.maxZ - STREET.minZ);
  for (let x = STREET.minX + 3; x < STREET.maxX - 2; x += 5) b.deco(m.roadLine, x, 0.04, STREET.z, 2.2, 0.012, 0.18);

  const sidewalkLength = SIDEWALK.maxX - SIDEWALK.minX;
  const swX = (SIDEWALK.minX + SIDEWALK.maxX) / 2;
  for (const side of ["south", "north"] as const) {
    const sign = side === "south" ? -1 : 1;
    b.deco(m.sidewalk, swX, 0, sidewalkZ(side), sidewalkLength, 0.07, 2.5);
    b.deco(m.kerb, swX, 0, STREET.z + sign * (STREET.maxZ - STREET.z + 0.075), sidewalkLength, 0.1, 0.15); // the kerb sits between road and sidewalk
  }

  // The path from the village: x = 0, from just north of the village houses to the south sidewalk
  const pathLength = VILLAGE_PATH.toZ - VILLAGE_PATH.fromZ;
  b.deco(p.path, VILLAGE_PATH.x, 0, VILLAGE_PATH.fromZ + pathLength / 2, VILLAGE_PATH.width, 0.035, pathLength);
}

// One house: solid walls, a hip roof, a front door and windows, a porch with a doormat and posts,
// a flower bed, a hedge on each side of the front walk, a mailbox, and a path from the door to the sidewalk.
function buildHouse(b: Builder, p: Palette, m: Mats, h: HouseDef, board: Board): void {
  const wall = m.color(`subWall${h.id}`, h.wall);
  const roof = m.color(`subRoof${h.id}`, h.roof);
  const door = m.color(`subDoor${h.id}`, h.door);

  b.solidBox(`house${h.id}`, h.x, h.z, h.w, h.h, h.d, wall);
  if (h.roofShape === "hip") hipRoof(b, roof, h.x, h.h, h.z, h.w + 0.9, h.d + 0.9, 2.1);
  else b.gableRoof(roof, wall, h.x, h.h, h.z, h.w, h.d, h.roofShape === "gableZ" ? 2.4 : 2.0, h.roofShape === "gableX");
  b.deco(p.chimney, h.x + h.w / 4, h.h, h.z - h.dir * h.d / 4, 0.7, 2.6, 0.7);

  // Door and windows on the front wall (they stick out a few centimeters)
  const front = (dx: number, y: number, w: number, hgt: number, mat: Material, depth = 0.1, t = 0.0) => {
    const at = frontPoint(h, dx, t);
    b.deco(mat, at.x, y, at.z + h.dir * depth / 2, w, hgt, depth);
  };
  front(0, 0, 1.3, 2.2, p.windowFrame, 0.05); // door frame
  front(0, 0, 1.1, 2.1, door);
  front(0.4, 1.0, 0.1, 0.1, p.gold, 0.16); // door knob
  // Windows: frame, dark opening, glass, cross bars and a sill (Builder.window)
  const glass = { frame: p.windowFrame, dark: p.windowDark, glass: p.window };
  for (const dx of [-2.6, 2.6]) {
    const at = frontPoint(h, dx, 0);
    b.window(glass, at.x, 1.3, at.z, 1.3, 1.0, 0, h.dir);
  }

  // Porch: a thin deck, two posts, a little roof, and the doormat
  const deck = frontPoint(h, 0, PORCH_DEPTH / 2);
  b.deco(m.porch, deck.x, 0, deck.z, 3.8, 0.03, PORCH_DEPTH);
  const matPos = doormat(h);
  b.deco(m.mat, matPos.x, 0, matPos.z, 1.0, 0.045, 0.6);
  for (const dx of [-1.7, 1.7]) {
    const post = frontPoint(h, dx, PORCH_DEPTH - 0.1);
    b.deco(p.white, post.x, 0, post.z, 0.16, 2.5, 0.16);
    b.solidPole(post.x, post.z, 0.1, 2.5);
  }
  const roofCenter = frontPoint(h, 0, PORCH_DEPTH / 2 + 0.1);
  b.deco(roof, roofCenter.x, 2.5, roofCenter.z, 4.2, 0.14, PORCH_DEPTH + 0.3);

  // The front walk, from the porch to the sidewalk
  const walk = frontPoint(h, 0, (PORCH_DEPTH + 5) / 2);
  b.deco(m.walk, walk.x, 0, walk.z, 1.4, 0.035, 5 - PORCH_DEPTH + 0.1);

  // Flower bed beside the porch
  const bed = flowerBed(h);
  b.deco(p.soil, bed.x, 0, bed.z, 1.8, 0.2, 0.6);
  const blooms = [p.flowerPink, p.flowerYellow, p.flowerWhite, p.flowerPurple];
  for (let i = 0; i < 5; i++) b.deco(blooms[(i + Math.abs(h.x)) % 4], bed.x - 0.7 + i * 0.35, 0.2, bed.z, 0.2, 0.28, 0.2);

  // Two hedges with a gap for the walk. Low enough to hop over, and a good place to hide a stolen shoe.
  for (const r of hedgeRects(h)) {
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    b.deco(m.hedge, cx, 0, cz, w, HEDGE_HEIGHT, d);
    b.deco(m.hedgeLight, cx, HEDGE_HEIGHT, cz, w - 0.2, 0.12, d - 0.1);
    b.blocker(cx, cz, w, d, HEDGE_HEIGHT);
  }

  // Mailbox on a post, between the hedge and the sidewalk
  const mb = mailboxPost(h);
  b.deco(p.darkWood, mb.x, 0, mb.z, 0.1, 1.0, 0.1);
  b.deco(m.color(`subMailbox${h.id}`, h.mailbox), mb.x, 1.0, mb.z, 0.45, 0.28, 0.24);
  b.solidPole(mb.x, mb.z, 0.1, 1.2);

  if (!h.occupied) {
    // A "For Sale" sign in the front yard, readable from the street
    const sign = frontPoint(h, -2.4, 4.4);
    b.deco(p.darkWood, sign.x, 0, sign.z, 0.1, 1.3, 0.1);
    b.deco(m.signWhite, sign.x, 0.8, sign.z, 1.0, 0.6, 0.06);
    board("sale", sign.x, 1.1, sign.z + h.dir * 0.035, 0.96, 0.56, h.dir === 1 ? Math.PI : 0);
    b.solidPole(sign.x, sign.z, 0.1, 1.3);
  }
}

// A four-sided roof, joined into the district's merged meshes (Builder.pyramid would make a separate mesh each).
function hipRoof(b: Builder, material: Material, x: number, baseY: number, z: number, w: number, d: number, height: number): void {
  const roof = MeshBuilder.CreateCylinder("roof", { diameterTop: 0, diameterBottom: Math.SQRT2, height, tessellation: 4 }, b.scene);
  roof.rotation.y = Math.PI / 4; // corners line up with the walls
  roof.bakeCurrentTransformIntoVertices();
  roof.scaling.set(w, 1, d);
  roof.bakeCurrentTransformIntoVertices();
  roof.convertToFlatShadedMesh(); // flat faces (a 4-sided cylinder is shaded round)
  roof.position.set(x, baseY + height / 2, z);
  b.batch(material, roof);
}

// A parked delivery van: a white box with an orange stripe. Solid, and too tall to hop over.
function buildVan(b: Builder, _p: Palette, m: Mats): void {
  const { x, z, length, width, height } = VAN;
  b.solidBox("deliveryVan", x, z, length, height, width, m.vanBody);
  b.deco(m.vanBody, x + 0.9, height, z, length - 1.8, 0.1, width - 0.2); // a slightly raised roof over the cargo area

  const hub = m.color("subHub", "#b9bcc2");
  for (const side of [-1, 1]) {
    b.deco(m.vanStripe, x + 0.4, 0.9, z + side * (width / 2 + 0.02), 3.2, 0.5, 0.05); // stripe along each side
    for (const wx of [x - 1.6, x + 1.5]) b.wheel(m.vanDark, hub, wx, z + side * (width / 2 + 0.05), 0.9, 0.3, false); // wheels
    b.deco(m.vanDark, x - 1.55, 1.35, z + side * (width / 2 + 0.02), 1.1, 0.7, 0.05); // cab windows
  }
  b.deco(m.vanDark, x - length / 2 - 0.02, 1.2, z, 0.05, 0.8, width - 0.5); // windshield
  b.deco(m.vanDark, x + length / 2 + 0.02, 0.1, z, 0.05, 0.3, width - 0.3); // rear bumper
  b.deco(m.vanStripe, x + length / 2 + 0.03, 1.0, z, 0.05, 0.6, 1.4); // a logo patch on the back doors
  b.deco(m.vanBody, x - length / 2 - 0.1, 0.4, z, 0.2, 0.3, width); // front bumper
}

// The outhouse: a small wooden shed with the door open (so the goose can get in), a seat, a roof and a crescent moon window.
function buildOuthouse(b: Builder, _p: Palette, m: Mats): void {
  const { x, z, size, doorWidth, height } = OUTHOUSE;
  const thick = 0.12;
  const half = size / 2;
  const piece = (cx: number, cz: number, w: number, d: number) => {
    b.deco(m.outhouseWall, cx, 0, cz, w, height, d);
    b.blocker(cx, cz, w, d, height);
  };
  piece(x, z + half - thick / 2, size, thick); // back wall
  piece(x - half + thick / 2, z, thick, size); // left wall
  piece(x + half - thick / 2, z, thick, size); // right wall
  const sidePiece = (size - doorWidth) / 2;
  piece(x - half + sidePiece / 2, z - half + thick / 2, sidePiece, thick); // the front wall is split by the door opening
  piece(x + half - sidePiece / 2, z - half + thick / 2, sidePiece, thick);
  b.deco(m.outhouseWall, x, 1.9, z - half + thick / 2, doorWidth, height - 1.9, thick); // above the door opening

  // Roof, a slightly longer slab that leans forward
  b.deco(m.outhouseRoof, x, height, z - 0.05, size + 0.4, 0.14, size + 0.5);

  // The open door swings out to the left of the opening
  b.deco(m.color("subOuthouseDoor", "#a5733f"), x - doorWidth / 2 - 0.05, 0, z - half - doorWidth / 2 + 0.1, 0.06, 1.9, doorWidth - 0.1);

  // The seat: a low box at the back with a dark hole
  b.deco(m.outhouseWall, x, 0, z + 0.5, 0.9, 0.42, 0.5);
  b.deco(m.dark, x, 0.42, z + 0.5, 0.4, 0.02, 0.3);
  b.blocker(x, z + 0.5, 0.9, 0.5, 0.42);

  // Crescent moon window above the door: a yellow disc with a wall-colored disc nudged over it
  const frontZ = z - half - 0.02;
  const moon = MeshBuilder.CreateCylinder("moon", { diameter: 0.34, height: 0.03, tessellation: 16 }, b.scene);
  moon.rotation.x = Math.PI / 2;
  moon.position.set(x, 2.1, frontZ);
  b.batch(m.moon, moon);
  const bite = MeshBuilder.CreateCylinder("moonBite", { diameter: 0.3, height: 0.03, tessellation: 16 }, b.scene);
  bite.rotation.x = Math.PI / 2;
  bite.position.set(x + 0.09, 2.14, frontZ - 0.015);
  b.batch(m.outhouseWall, bite);
}
