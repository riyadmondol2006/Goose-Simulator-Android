import { Scene } from "@babylonjs/core/scene";
import { flatMaterial } from "../utils/materials";

// All colors used by the village, created once. Using the SAME material object everywhere
// lets Builder join many boxes into a single mesh.
export function createPalette(scene: Scene) {
  const m = (name: string, hex: string) => flatMaterial(scene, name, hex);
  return {
    plaza: m("plaza", "#cfc8b4"),
    path: m("path", "#b8a98a"),
    wood: m("wood", "#9a6b3c"),
    darkWood: m("darkWood", "#6b4423"),
    trunk: m("trunk", "#7a4e2d"),
    leaf: m("leaf", "#2f7d3a"),
    leafLight: m("leafLight", "#3f9448"),
    rock: m("rock", "#8c8c94"),
    stone: m("stone", "#a7a7ad"),
    wallCream: m("wallCream", "#efe3c2"),
    wallBrick: m("wallBrick", "#c4684a"),
    wallBlue: m("wallBlue", "#8fb4d9"),
    roofRed: m("roofRed", "#a8432f"),
    roofBlue: m("roofBlue", "#3f5f8f"),
    roofBrown: m("roofBrown", "#6e4a35"),
    door: m("door", "#5a3a22"),
    window: m("window", "#8fb6ca"), // glass (it glows warm at night, see Builder's GLOW)
    windowDark: m("windowDark", "#262d33"), // the dark opening around the glass
    windowFrame: m("windowFrame", "#f1ebdc"),
    chimney: m("chimney", "#8a5a48"),
    gold: m("gold", "#e8b923"),
    soil: m("soil", "#5a3b24"),
    crop: m("crop", "#3f9e3f"),
    cabbage: m("cabbage", "#8bd873"),
    orange: m("orange", "#f08a1c"),
    red: m("red", "#d63a3a"),
    awningRed: m("awningRed", "#d9453a"),
    awningWhite: m("awningWhite", "#f4f1e8"),
    reed: m("reed", "#5f8f3a"),
    lily: m("lily", "#2e8f4d"),
    flowerPink: m("flowerPink", "#ff7eb6"),
    flowerYellow: m("flowerYellow", "#ffd93b"),
    flowerWhite: m("flowerWhite", "#ffffff"),
    flowerPurple: m("flowerPurple", "#a06be0"),
    straw: m("straw", "#e6c65a"),
    // Forest and border
    leafDark: m("leafDark", "#23602f"),
    leafAutumn: m("leafAutumn", "#d98a2b"),
    birchTrunk: m("birchTrunk", "#e8e4d8"),
    forestFloor: m("forestFloor", "#4e8f43"),
    forestFloorLight: m("forestFloorLight", "#6aa352"),
    clearing: m("clearing", "#a39062"),
    ash: m("ash", "#3a3532"),
    flame: m("flame", "#ffc23e"),
    tentRed: m("tentRed", "#d9453a"),
    tentBlue: m("tentBlue", "#3f77c4"),
    tentDoor: m("tentDoor", "#2b2018"),
    coolerBlue: m("coolerBlue", "#3b7dd8"),
    white: m("white", "#f4f1e8"),
    bush: m("bush", "#2c7a3a"),
    mushroomRed: m("mushroomRed", "#d63a3a"),
    borderWall: m("borderWall", "#1d4a2a"),
  };
}

export type Palette = ReturnType<typeof createPalette>;

// A tiny seeded random generator, so the village looks the same every time you load it.
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
