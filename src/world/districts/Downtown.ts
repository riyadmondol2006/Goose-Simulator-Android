import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Builder } from "../Builder";
import { Palette } from "../palette";
import { addTree } from "../Trees";
import { flatMaterial } from "../../utils/materials";
import { signMaterial } from "../Signs";

// Downtown: x 46..106, z -42..46 (see Layout.ts). A path from the village arrives along z = 4 and meets a
// north-south road at x = 66. West of the road: the police station and a bus stop. East of the road:
// the supermarket with its cart park, the farmers' market (south) and the office tower (north).
//
// These numbers are shared with the prank module (src/game/pranks/downtown.ts) and the test,
// so the props and the people always agree about where things are.
export const DT = {
  road: { x: 66, minX: 62, maxX: 70, minZ: -42, maxZ: 46 },
  westWalkX: 60.4, // the middle of the west sidewalk (x 58.8 .. 62)
  eastWalkX: 71.6, // the middle of the east sidewalk (x 70 .. 73.2)
  crosswalk: { x: 66, z: 4, minX: 62, maxX: 70, minZ: 2.4, maxZ: 5.6 }, // the zebra crossing, where the path arrives
  pathFromX: 29,
  pathZ: 5.8, // the first part of the path (x 29 .. pathBendX) runs along this z
  pathBendX: 48,
  pathToX: 59,
  supermarket: { x: 94, z: 10, w: 20, d: 14, h: 6.2 }, // x 84..104, z 3..17, entrance on the west face
  supermarketDoor: { x: 84, z: 10 },
  cartPark: { x: 78, z: 10 },
  market: { minX: 76, maxX: 105, minZ: -27, maxZ: -9 }, // the farmers' market area
  stallXs: [80, 87.5, 95, 102.5],
  stallZ: -22, // back wall at stallZ - 1.2, counter at stallZ + 0.4
  counterTop: 1.0,
  police: { x: 51.5, z: 25, w: 10, d: 10, h: 4.5 }, // x 46.5..56.5, z 20..30, door on the east face
  policeDesk: { x: 57.7, z: 22, top: 1.0 }, // the police hat lies on it
  tower: { x: 94, z: 36, w: 14, d: 12, h: 30 }, // x 87..101, z 30..42, door on the west face
  towerDoor: { x: 87, z: 36 },
  alarmBox: { x: 86.82, y: 0.85, z: 33.2 }, // the red box on the tower wall, at beak height
  assembly: { x: 78, z: 36 }, // where the office workers gather after the alarm
  busStop: { x: 58.2, z: -12 },
};

export function buildDowntown(b: Builder, p: Palette): void {
  const m = (name: string, hex: string) => flatMaterial(b.scene, name, hex);
  const mats = {
    asphalt: m("dtAsphalt", "#3a3d43"),
    line: m("dtLine", "#f2f2ec"),
    yellow: m("dtYellow", "#e6c03a"),
    sidewalk: m("dtSidewalk", "#bdb9b0"),
    kerb: m("dtKerb", "#8d8d94"),
    concrete: m("dtConcrete", "#a9a9a3"),
    gravel: m("dtGravel", "#cdbb8c"),
    metal: m("dtMetal", "#3d4046"),
    lampLight: m("dtLampLight", "#ffe9a0"),
    glass: m("dtGlass", "#9fd3ea"),
    roof: m("dtRoof", "#4d4f55"),
    superWall: m("dtSuperWall", "#eadfc7"),
    superTrim: m("dtSuperTrim", "#2f8f4a"),
    policeWall: m("dtPoliceWall", "#3a64b0"),
    policeTrim: m("dtPoliceTrim", "#e9eef7"),
    policeDoor: m("dtPoliceDoor", "#1f2f4f"),
    towerWall: m("dtTowerWall", "#6b7d94"),
    towerTrim: m("dtTowerTrim", "#46515f"),
    towerGlass: m("dtTowerGlass", "#a9d6ee"),
    fireRed: m("dtFireRed", "#d3202a"),
    stallGreen: m("dtStallGreen", "#3f9e5a"),
    stallYellow: m("dtStallYellow", "#e8c53a"),
    stallBlue: m("dtStallBlue", "#3f77c4"),
    crateTop: m("dtCrateTop", "#7bbf4e"),
    tomatoTop: m("dtTomatoTop", "#d84a3a"),
    carRed: m("dtCarRed", "#b3392f"),
    carBlue: m("dtCarBlue", "#3a5f9c"),
    carYellow: m("dtCarYellow", "#d9b43a"),
    carGrey: m("dtCarGrey", "#8b9199"),
    tyre: m("dtTyre", "#1c1c1f"),
    cartRail: m("dtCartRail", "#a9b2bb"),
    busBlue: m("dtBusBlue", "#2e6fb5"),
    sign: m("dtSignYellow", "#f0c92a"),
    windowDark: m("dtWindowDark", "#22282e"),
    hub: m("dtHub", "#b9bcc2"),
  };

  // ---------- Ground: path, road, sidewalks, plazas ----------
  b.beginDistrict("downtown");
  buildGround(b, p, mats);
  buildCrosswalk(b, mats);
  buildStreetFurniture(b, p, mats);
  buildBusStop(b, p, mats);

  // ---------- West of the road ----------
  b.beginDistrict("downtown_west");
  buildPoliceStation(b, p, mats);
  buildTrees(b, p);

  // ---------- East of the road ----------
  b.beginDistrict("downtown_east");
  buildSupermarket(b, p, mats);
  buildParking(b, mats);
  buildFarmersMarket(b, p, mats);
  buildOfficeTower(b, mats);
}

type Mats = Record<string, Material>;

// ---------- Ground ----------

function buildGround(b: Builder, p: Palette, mats: Mats): void {
  const { road, westWalkX, eastWalkX } = DT;
  const length = road.maxZ - road.minZ;
  const midZ = (road.maxZ + road.minZ) / 2;

  // The path from the village. Two village trees stand right on z = 4 (at about x = 30.7 and 37), so the path
  // runs a little further north (z = 5.8) and bends back to z = 4 before the crosswalk.
  b.deco(p.path, (DT.pathFromX + DT.pathBendX) / 2, 0, DT.pathZ, DT.pathBendX - DT.pathFromX, 0.05, 2.4);
  b.deco(p.path, DT.pathBendX - 0.5, 0, (DT.pathZ + DT.crosswalk.z) / 2, 2.4, 0.05, DT.pathZ - DT.crosswalk.z + 2.4);
  b.deco(p.path, (DT.pathBendX - 0.5 + DT.pathToX) / 2, 0, DT.crosswalk.z, DT.pathToX - DT.pathBendX + 0.5, 0.05, 3);

  // Asphalt, sidewalks (a bit raised) and kerbs
  b.deco(mats.asphalt, road.x, 0, midZ, road.maxX - road.minX, 0.05, length);
  b.deco(mats.sidewalk, westWalkX, 0, midZ, 3.2, 0.1, length);
  b.deco(mats.sidewalk, eastWalkX, 0, midZ, 3.2, 0.1, length);
  b.deco(mats.kerb, road.minX - 0.1, 0, midZ, 0.2, 0.13, length);
  b.deco(mats.kerb, road.maxX + 0.1, 0, midZ, 0.2, 0.13, length);

  // Lane markings: solid edge lines and a dashed middle line (with a gap at the crosswalk)
  b.deco(mats.line, road.minX + 0.5, 0.05, midZ, 0.12, 0.02, length);
  b.deco(mats.line, road.maxX - 0.5, 0.05, midZ, 0.12, 0.02, length);
  for (let z = road.minZ + 2; z < road.maxZ - 2; z += 6) {
    if (Math.abs(z + 1.5 - DT.crosswalk.z) < 6) continue;
    b.deco(mats.line, road.x, 0.05, z + 1.5, 0.14, 0.02, 3);
  }

  // Paving in front of the buildings
  b.deco(mats.concrete, 80.1, 0, 36, 13.8, 0.04, 16); // in front of the office tower
  b.deco(mats.concrete, 79, 0, 10, 10, 0.04, 14); // the cart park and the supermarket entrance
  b.deco(mats.gravel, (DT.market.minX + DT.market.maxX) / 2, 0, (DT.market.minZ + DT.market.maxZ) / 2, DT.market.maxX - DT.market.minX, 0.04, DT.market.maxZ - DT.market.minZ);
  b.deco(mats.concrete, 57.8, 0, 25, 3.8, 0.04, 12); // the yard in front of the police station
}

// A zebra crossing with stop lines and two warning signs.
function buildCrosswalk(b: Builder, mats: Mats): void {
  const c = DT.crosswalk;
  for (let i = 0; i < 6; i++) b.deco(mats.line, 62.8 + i * 1.2, 0.05, c.z, 0.7, 0.025, c.maxZ - c.minZ);
  b.deco(mats.line, 64, 0.05, c.maxZ + 1.2, 3.8, 0.025, 0.35); // stop line for the lane that goes south
  b.deco(mats.line, 68, 0.05, c.minZ - 1.2, 3.8, 0.025, 0.35); // stop line for the lane that goes north

  for (const [x, z] of [[61.3, c.maxZ + 0.6], [70.7, c.minZ - 0.6]]) {
    b.deco(mats.metal, x, 0, z, 0.08, 2.3, 0.08);
    b.deco(mats.sign, x, 2.0, z, 0.6, 0.6, 0.06);
    b.deco(mats.metal, x, 2.15, z, 0.25, 0.3, 0.08); // a dark walking figure (just a bar and a head)
    b.solidPole(x, z, 0.08, 2.3);
  }
}

// Street lamps, benches along the sidewalks.
function buildStreetFurniture(b: Builder, p: Palette, mats: Mats): void {
  for (const z of [-38, -26, -14, 12, 24, 38]) {
    lamp(b, mats, 61.7, z, 1);
    lamp(b, mats, 70.3, z + 6, -1);
  }
  // Benches on the sidewalk edge (the walkers use the middle of the sidewalk)
  bench(b, p, 59.2, 18, -1);
  bench(b, p, 59.2, -26, -1);
  bench(b, p, 72.9, 20, 1);
  bench(b, p, 72.9, -32, 1);
  bench(b, p, 72.9, 44, 1);
}

// `arm` is the side the lamp head leans to (+1 east, -1 west).
function lamp(b: Builder, mats: Mats, x: number, z: number, arm: number): void {
  b.deco(mats.metal, x, 0, z, 0.14, 3.8, 0.14);
  b.deco(mats.metal, x + arm * 0.35, 3.7, z, 0.7, 0.08, 0.08);
  b.deco(mats.lampLight, x + arm * 0.7, 3.5, z, 0.45, 0.18, 0.3);
  b.solidPole(x, z, 0.12, 3.8);
}

// A bench along z. `back` is the side the backrest is on (+1 east, -1 west). Solid but low enough to hop over.
function bench(b: Builder, p: Palette, x: number, z: number, back: number): void {
  b.deco(p.wood, x, 0.4, z, 0.5, 0.1, 1.8);
  b.deco(p.wood, x + back * 0.22, 0.7, z, 0.08, 0.4, 1.8);
  b.deco(p.darkWood, x, 0, z - 0.75, 0.4, 0.4, 0.1);
  b.deco(p.darkWood, x, 0, z + 0.75, 0.4, 0.4, 0.1);
  b.blocker(x, z, 0.5, 1.8, 0.5);
}

// A glass shelter on the west sidewalk, a bench inside and a "BUS" sign.
function buildBusStop(b: Builder, p: Palette, mats: Mats): void {
  const { x, z } = DT.busStop;
  b.deco(mats.glass, x - 0.8, 0, z, 0.06, 2.2, 3.2); // back panel
  b.deco(mats.roof, x, 2.2, z, 2.4, 0.12, 3.4);
  for (const dz of [-1.5, 1.5]) {
    b.deco(mats.metal, x + 0.95, 0, z + dz, 0.1, 2.2, 0.1);
    b.solidPole(x + 0.95, z + dz, 0.07, 2.2);
  }
  b.blocker(x - 0.8, z, 0.12, 3.2, 2.2);
  b.deco(p.wood, x - 0.35, 0.4, z, 0.5, 0.1, 1.8);
  b.deco(p.darkWood, x - 0.35, 0, z - 0.75, 0.4, 0.4, 0.1);
  b.deco(p.darkWood, x - 0.35, 0, z + 0.75, 0.4, 0.4, 0.1);
  b.blocker(x - 0.35, z, 0.5, 1.8, 0.5);

  // Sign on a pole at the curb
  b.deco(mats.metal, 61.5, 0, z - 2.6, 0.08, 2.6, 0.08);
  b.solidPole(61.5, z - 2.6, 0.08, 2.6);
  signPlane(b, "BUS", "#2e6fb5", "#ffffff", 0.9, 0.9, 61.58, 2.3, z - 2.6, -Math.PI / 2); // readable from the road
}

// ---------- Police station ----------

function buildPoliceStation(b: Builder, p: Palette, mats: Mats): void {
  const s = DT.police;
  const faceX = s.x + s.w / 2; // the east face, towards the road
  b.deco(mats.policeWall, s.x, 0, s.z, s.w, s.h, s.d);
  b.deco(mats.policeTrim, s.x, 0.4, s.z, s.w + 0.1, 0.25, s.d + 0.1); // a white stripe
  b.deco(mats.roof, s.x, s.h, s.z, s.w + 0.8, 0.4, s.d + 0.8);
  b.blocker(s.x, s.z, s.w, s.d, s.h + 0.4);

  // Door and windows on the east face (windows: a white frame, the dark opening, the glass, a bar and a sill)
  b.deco(mats.policeDoor, faceX + 0.04, 0, s.z, 0.1, 2.5, 1.8);
  b.deco(mats.policeTrim, faceX + 0.03, 2.5, s.z, 0.12, 0.15, 2.2);
  const glass = { frame: mats.policeTrim, dark: mats.windowDark, glass: mats.glass };
  for (const dz of [-3, 3]) b.window(glass, faceX, 1.3, s.z + dz, 1.6, 1.2, 1, 0);
  // Windows on the north and south faces
  for (const dx of [-2.5, 2.5]) {
    b.window(glass, s.x + dx, 1.3, s.z - s.d / 2, 1.6, 1.2, 0, -1);
    b.window(glass, s.x + dx, 1.3, s.z + s.d / 2, 1.6, 1.2, 0, 1);
  }
  // Blue and red lights on the roof
  b.deco(mats.stallBlue, s.x - 0.4, s.h + 0.4, s.z, 0.5, 0.3, 0.4);
  b.deco(mats.fireRed, s.x + 0.4, s.h + 0.4, s.z, 0.5, 0.3, 0.4);
  signPlane(b, "POLICE", "#1b3a78", "#ffffff", 5, 0.95, faceX + 0.1, 3.5, s.z, -Math.PI / 2);

  // The desk outside where the spare police hat lies, and a bench to wait on
  const d = DT.policeDesk;
  b.deco(p.darkWood, d.x, 0, d.z, 0.7, d.top - 0.08, 1.8);
  b.deco(p.wood, d.x, d.top - 0.08, d.z, 0.8, 0.08, 1.9);
  b.blocker(d.x, d.z, 0.8, 1.9, d.top);
  bench(b, p, 57.7, 28, 1);
  // Two traffic cones by the door, for the look
  for (const dz of [-1.6, 1.6]) {
    b.deco(p.orange, 58.1, 0, s.z + dz, 0.3, 0.55, 0.3);
    b.deco(mats.line, 58.1, 0.3, s.z + dz, 0.32, 0.1, 0.32);
  }
}

// ---------- Trees on the west lawn ----------

function buildTrees(b: Builder, p: Palette): void {
  const spots: [number, number, number][] = [
    [50, -34, 1.1], [54, -27, 0.95], [48, -19, 1.2], [53, -12, 1.0], [49, -5, 1.1],
    [50, 11, 1.0], [54, 15, 0.9], [48, 37, 1.1], [54, 41, 1.0], [47.5, 44, 1.2], [52, -40, 1.0],
  ];
  spots.forEach(([x, z, scale], i) => addTree(b, p, x, z, scale, i % 3 === 0 ? "pine" : "round", (i * 0.37) % 1));
}

// ---------- Supermarket and cart park ----------

function buildSupermarket(b: Builder, p: Palette, mats: Mats): void {
  const s = DT.supermarket;
  const faceX = s.x - s.w / 2; // the west face, towards the road
  b.deco(mats.superWall, s.x, 0, s.z, s.w, s.h, s.d);
  b.deco(mats.superTrim, s.x, 0, s.z, s.w + 0.1, 0.6, s.d + 0.1);
  b.deco(mats.superTrim, s.x, s.h - 1.0, s.z, s.w + 0.1, 1.0, s.d + 0.1);
  b.deco(mats.roof, s.x, s.h, s.z, s.w + 0.8, 0.4, s.d + 0.8);
  b.blocker(s.x, s.z, s.w, s.d, s.h + 0.4);

  // Glass storefront (on a dark opening, with metal mullions and a top rail) and a striped awning over the entrance
  b.deco(mats.windowDark, faceX - 0.04, 0.5, s.z, 0.08, 2.8, 7.3);
  b.deco(mats.glass, faceX - 0.05, 0.6, s.z, 0.12, 2.6, 7);
  for (let i = 0; i <= 5; i++) b.deco(mats.metal, faceX - 0.08, 0.5, s.z - 3.6 + i * 1.44, 0.08, 2.8, 0.08);
  b.deco(mats.metal, faceX - 0.08, 3.22, s.z, 0.1, 0.1, 7.3);
  b.deco(mats.metal, faceX - 0.08, 0.5, s.z, 0.1, 0.12, 7.3);
  for (let i = 0; i < 8; i++) b.deco(i % 2 === 0 ? p.awningRed : p.awningWhite, faceX - 0.9, 3.2, s.z - 3.5 + 0.5 + i * 1.0 - 0.5, 1.8, 0.18, 1.0);
  for (const dz of [-4, 4]) b.deco(mats.metal, faceX - 1.7, 0, s.z + dz, 0.1, 3.3, 0.1);
  signPlane(b, "FRESH MART", "#2f8f4a", "#ffffff", 9, 1.3, faceX - 0.08, s.h - 0.55, s.z, Math.PI / 2);
  // Rooftop machines
  b.deco(mats.concrete, s.x + 3, s.h + 0.4, s.z + 2, 2.2, 1.0, 2);
  b.deco(mats.concrete, s.x - 4, s.h + 0.4, s.z - 2, 2.2, 1.0, 2);

  // The cart park: low rails on three sides (the west side is open), so carts can be pushed out.
  const c = DT.cartPark;
  b.deco(mats.cartRail, c.x + 0.5, 0.85, c.z - 5.3, 6.4, 0.08, 0.08);
  b.deco(mats.cartRail, c.x + 0.5, 0.5, c.z - 5.3, 6.4, 0.06, 0.06);
  b.deco(mats.cartRail, c.x + 0.5, 0.85, c.z + 5.3, 6.4, 0.08, 0.08);
  b.deco(mats.cartRail, c.x + 0.5, 0.5, c.z + 5.3, 6.4, 0.06, 0.06);
  b.deco(mats.cartRail, c.x + 3.7, 0.85, c.z, 0.08, 0.08, 10.6);
  b.deco(mats.cartRail, c.x + 3.7, 0.5, c.z, 0.06, 0.06, 10.6);
  for (const [px, pz] of [[c.x - 2.7, c.z - 5.3], [c.x + 0.5, c.z - 5.3], [c.x + 3.7, c.z - 5.3], [c.x - 2.7, c.z + 5.3], [c.x + 0.5, c.z + 5.3], [c.x + 3.7, c.z + 5.3], [c.x + 3.7, c.z]]) {
    b.deco(mats.metal, px, 0, pz, 0.1, 1.0, 0.1);
  }
  b.blocker(c.x + 0.5, c.z - 5.3, 6.4, 0.1, 0.9);
  b.blocker(c.x + 0.5, c.z + 5.3, 6.4, 0.1, 0.9);
  b.blocker(c.x + 3.7, c.z, 0.1, 10.6, 0.9);
  // A sign on a pole
  b.deco(mats.metal, c.x - 2.7, 0, c.z - 6.2, 0.08, 2.4, 0.08);
  b.solidPole(c.x - 2.7, c.z - 6.2, 0.08, 2.4);
  signPlane(b, "CARTS", "#2f8f4a", "#ffffff", 1.4, 0.55, c.x - 2.7, 2.1, c.z - 6.2 - 0.06, 0);
}

// A little car park between the supermarket and the tower, with a few parked cars (solid, a bit too tall to hop over).
function buildParking(b: Builder, mats: Mats): void {
  b.deco(mats.asphalt, 92, 0, 23.5, 28, 0.045, 9);
  for (let i = 0; i < 9; i++) b.deco(mats.line, 80 + i * 3.1, 0.05, 23.5, 0.12, 0.02, 5);
  const parked: [number, number, Material][] = [[81.5, 25, mats.carRed], [87.7, 22, mats.carBlue], [96, 25, mats.carYellow], [102.2, 22, mats.carGrey]];
  for (const [x, z, color] of parked) {
    b.deco(color, x, 0.25, z, 2.0, 0.75, 4.2);
    b.deco(mats.glass, x, 1.0, z - 0.1, 1.7, 0.55, 2.2);
    for (const wx of [-0.93, 0.93]) for (const wz of [-1.3, 1.3]) b.wheel(mats.tyre, mats.hub, x + wx, z + wz, 0.56, 0.24, true);
    b.blocker(x, z, 2.0, 4.2, 1.5);
  }
}

// ---------- Farmers' market ----------

function buildFarmersMarket(b: Builder, p: Palette, mats: Mats): void {
  const colors: [Material, Material][] = [
    [p.awningRed, p.awningWhite],
    [mats.stallGreen, p.awningWhite],
    [mats.stallYellow, p.awningWhite],
    [mats.stallBlue, p.awningWhite],
  ];
  DT.stallXs.forEach((sx, i) => stall(b, p, mats, sx, DT.stallZ, colors[i]));

  // Produce crates in the aisle (solid, low)
  const crateSpots: [number, number][] = [[83.5, -15], [91, -14.5], [98.5, -15.5], [90, -11]];
  crateSpots.forEach(([x, z], i) => {
    b.crate(p.wood, p.darkWood, x, 0, z, 0.9, 0.55, 0.9);
    b.deco(i % 2 === 0 ? mats.crateTop : mats.tomatoTop, x, 0.47, z, 0.8, 0.2, 0.8); // the produce, heaped up inside
    b.blocker(x, z, 0.9, 0.9, 0.6);
  });

  // The entrance banner on two poles (on the road side)
  for (const z of [-16.5, -10.5]) {
    b.deco(p.darkWood, 76.6, 0, z, 0.16, 3.0, 0.16);
    b.solidPole(76.6, z, 0.12, 3.0);
  }
  signPlane(b, "FARMERS' MARKET", "#3f9e5a", "#fff8d8", 6, 1.1, 76.5, 2.5, -13.5, Math.PI / 2);
}

// One stall facing north (+z): a back wall, a solid counter, four posts and a striped awning.
function stall(b: Builder, p: Palette, mats: Mats, sx: number, sz: number, stripes: [Material, Material]): void {
  b.deco(p.darkWood, sx, 0, sz - 1.2, 3.4, 2.2, 0.08);
  b.blocker(sx, sz - 1.2, 3.4, 0.1, 2.2);
  b.deco(p.wood, sx, 0, sz + 0.4, 3.2, 1.0, 1.0);
  b.deco(p.darkWood, sx, 1.0, sz + 0.4, 3.3, 0.05, 1.1);
  b.blocker(sx, sz + 0.4, 3.2, 1.0, 1.0);
  for (const dx of [-1.7, 1.7]) {
    b.deco(p.darkWood, sx + dx, 0, sz - 1.2, 0.14, 2.6, 0.14);
    b.deco(p.darkWood, sx + dx, 0, sz + 1.0, 0.14, 2.3, 0.14);
    b.solidPole(sx + dx, sz - 1.2, 0.1, 2.6);
    b.solidPole(sx + dx, sz + 1.0, 0.1, 2.3);
  }
  for (let i = 0; i < 6; i++) b.deco(stripes[i % 2], sx - 1.5 + i * 0.6, 2.4, sz - 0.1, 0.6, 0.1, 2.6);
  b.deco(stripes[0], sx, 2.35, sz + 1.2, 3.6, 0.3, 0.06); // the front valance
  // Two crates beside the stall
  b.crate(p.wood, p.darkWood, sx + 2.5, 0, sz + 0.3, 0.8, 0.55, 0.8);
  b.deco(mats.crateTop, sx + 2.5, 0.47, sz + 0.3, 0.7, 0.18, 0.7);
  b.blocker(sx + 2.5, sz + 0.3, 0.8, 0.8, 0.6);
}

// ---------- Office tower ----------

function buildOfficeTower(b: Builder, mats: Mats): void {
  const t = DT.tower;
  const faceX = t.x - t.w / 2; // west face (towards the road, where the door is)
  b.deco(mats.towerWall, t.x, 0, t.z, t.w, t.h, t.d);
  b.deco(mats.towerTrim, t.x, 0, t.z, t.w + 0.2, 0.8, t.d + 0.2); // the base
  b.deco(mats.towerTrim, t.x, t.h, t.z, t.w + 0.6, 0.6, t.d + 0.6); // the roof edge
  b.blocker(t.x, t.z, t.w, t.d, t.h + 0.6);
  // Rooftop: antenna and machines
  b.deco(mats.metal, t.x + 2, t.h + 0.6, t.z, 0.2, 5, 0.2);
  b.deco(mats.concrete, t.x - 3, t.h + 0.6, t.z + 2, 3, 1.4, 2.4);

  // Windows: 8 floors of four windows on each face (thin boxes, merged into one mesh)
  for (let floor = 0; floor < 8; floor++) {
    const y = 3.4 + floor * 3.2;
    for (let c = 0; c < 4; c++) {
      const alongZ = t.z - 4.5 + c * 3; // z centers on the east and west faces
      const alongX = t.x - 4.5 + c * 3; // x centers on the north and south faces
      b.deco(mats.towerGlass, faceX - 0.04, y, alongZ, 0.08, 1.7, 1.6);
      b.deco(mats.towerGlass, t.x + t.w / 2 + 0.04, y, alongZ, 0.08, 1.7, 1.6);
      b.deco(mats.towerGlass, alongX, y, t.z - t.d / 2 - 0.04, 1.6, 1.7, 0.08);
      b.deco(mats.towerGlass, alongX, y, t.z + t.d / 2 + 0.04, 1.6, 1.7, 0.08);
    }
  }
  // Lobby windows next to the door
  for (const z of [31.4, 40.6]) b.deco(mats.towerGlass, faceX - 0.04, 0.9, z, 0.08, 1.8, 1.8);

  // The door, a canopy and the sign
  b.deco(mats.policeDoor, faceX - 0.04, 0, DT.towerDoor.z, 0.1, 2.6, 2.4);
  b.deco(mats.towerTrim, faceX - 0.9, 3.0, DT.towerDoor.z, 1.8, 0.15, 4.2);
  for (const dz of [-1.9, 1.9]) b.deco(mats.metal, faceX - 1.7, 0, DT.towerDoor.z + dz, 0.1, 3.0, 0.1);
  signPlane(b, "OFFICES", "#2b3340", "#ffffff", 3.4, 0.7, faceX - 0.1, 3.9, DT.towerDoor.z, Math.PI / 2);

  // The fire alarm box on the wall, at beak height (a red box with a white label strip)
  const a = DT.alarmBox;
  b.deco(mats.fireRed, a.x + 0.02, a.y - 0.2, a.z, 0.12, 0.4, 0.28);
  b.deco(mats.line, a.x - 0.045, a.y + 0.12, a.z, 0.02, 0.07, 0.2);
  // The assembly point: a green sign on a pole
  const s = DT.assembly;
  b.deco(mats.metal, s.x, 0, s.z, 0.08, 2.2, 0.08);
  b.solidPole(s.x, s.z, 0.08, 2.2);
  signPlane(b, "ASSEMBLY POINT", "#2f8f4a", "#ffffff", 1.7, 0.7, s.x, 2.0, s.z - 0.06, 0);
}

// ---------- Signs ----------

// A flat sign with text drawn into a texture. Not merged (the texture is its own material), but there are only a few.
// `faceYaw` turns the sign: 0 = readable from the south (looking north, +z), PI/2 = readable from the west,
// -PI/2 = readable from the east, PI = readable from the north.
function signPlane(b: Builder, text: string, background: string, color: string, width: number, height: number, x: number, y: number, z: number, faceYaw: number): void {
  const pxW = 512;
  const pxH = Math.max(64, Math.round((512 * height) / width));
  const texture = new DynamicTexture(`dtSign_${text}`, { width: pxW, height: pxH }, b.scene, true);
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, pxW, pxH);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, pxW - 16, pxH - 16);
  let fontSize = Math.floor(pxH * 0.6);
  ctx.font = `bold ${fontSize}px Arial, sans-serif`;
  while (ctx.measureText(text).width > pxW - 40 && fontSize > 12) {
    fontSize -= 4;
    ctx.font = `bold ${fontSize}px Arial, sans-serif`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, pxW / 2, pxH / 2 + 3);
  texture.update();

  const material = signMaterial(b.scene, `dtSignMat_${text}`, texture); // (dims at night like every sign, see Signs.ts)

  const plane = MeshBuilder.CreatePlane(`dtSign_${text}`, { width, height }, b.scene);
  plane.material = material;
  plane.position.set(x, y, z);
  plane.rotation.y = faceYaw;
  plane.isPickable = false;
  plane.freezeWorldMatrix();
}
