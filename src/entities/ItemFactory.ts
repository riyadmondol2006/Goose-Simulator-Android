import { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Item } from "./Item";
import { flatMaterial } from "../utils/materials";
import { foldedPaperMesh, roundedBox } from "../utils/shapes";

// Builds the 10 items scattered in front of the goose's starting point.
// Each item has a simple physics shape plus a few flat-colored meshes for its looks.
// Every mesh is positioned relative to the item's origin, which is its bottom center.
export function createItems(scene: Scene): Item[] {
  const mat = (name: string, hex: string) => flatMaterial(scene, name, hex);
  const items: Item[] = [];

  // 1. Apple (light, easy to carry)
  const apple = new Item(scene, { name: "apple", shape: { kind: "sphere", diameter: 0.28 }, mass: 0.2 }, 2, 4);
  apple.addPart(MeshBuilder.CreateSphere("appleBody", { diameter: 0.28, segments: 8 }, scene), mat("appleRed", "#d63a3a"), 0, 0.14, 0);
  apple.addPart(roundedBox("appleStem", { width: 0.03, height: 0.08, depth: 0.03 }, scene), mat("stemBrown", "#5a3a1e"), 0, 0.3, 0);
  items.push(apple);

  // 2. Bucket
  const bucket = new Item(scene, { name: "bucket", shape: { kind: "cylinder", diameter: 0.36, height: 0.35 }, mass: 1, friction: 0.4 }, -2.5, 5);
  bucket.addPart(
    MeshBuilder.CreateCylinder("bucketBody", { diameterTop: 0.4, diameterBottom: 0.3, height: 0.35, tessellation: 12 }, scene),
    mat("bucketBlue", "#3b7dd8"),
    0,
    0.175,
    0,
  );
  items.push(bucket);

  // 3. Hat
  const hat = new Item(scene, { name: "hat", shape: { kind: "cylinder", diameter: 0.5, height: 0.22 }, mass: 0.3 }, 0, 7);
  const hatMat = mat("hatPurple", "#5b3a8c");
  hat.addPart(MeshBuilder.CreateCylinder("hatBrim", { diameter: 0.55, height: 0.03, tessellation: 16 }, scene), hatMat, 0, 0.015, 0);
  hat.addPart(MeshBuilder.CreateCylinder("hatCrown", { diameter: 0.3, height: 0.19, tessellation: 16 }, scene), hatMat, 0, 0.125, 0);
  items.push(hat);

  // 4. Sandwich
  const sandwich = new Item(scene, { name: "sandwich", shape: { kind: "box", width: 0.3, height: 0.13, depth: 0.25 }, mass: 0.3 }, 4, 8);
  const bread = mat("breadTan", "#e3b878");
  sandwich.addPart(roundedBox("breadBottom", { width: 0.3, height: 0.04, depth: 0.25 }, scene), bread, 0, 0.02, 0);
  sandwich.addPart(roundedBox("filling", { width: 0.28, height: 0.05, depth: 0.23 }, scene), mat("lettuceGreen", "#7ac15a"), 0, 0.065, 0);
  sandwich.addPart(roundedBox("breadTop", { width: 0.3, height: 0.04, depth: 0.25 }, scene), bread, 0, 0.11, 0);
  items.push(sandwich);

  // 5. Newspaper (flat and light, perfect for a prank later)
  // It is bigger than it looks "realistic" and has a red header, because off-white paper
  // was almost invisible on the cream-colored plaza.
  const newspaper = new Item(scene, { name: "newspaper", shape: { kind: "box", width: 0.64, height: 0.05, depth: 0.46 }, mass: 0.1 }, -4, 8);
  newspaper.addPart(foldedPaperMesh("paper", 0.64, 0.05, 0.46, scene), mat("paperGrey", "#f4f1e6"), 0, 0.025, 0); // folded, with a round spine
  newspaper.addPart(roundedBox("header", { width: 0.58, height: 0.012, depth: 0.12 }, scene), mat("inkRed", "#d62f2f"), 0, 0.054, -0.14);
  newspaper.addPart(roundedBox("text", { width: 0.5, height: 0.012, depth: 0.2 }, scene), mat("inkBlack", "#2a2a2a"), 0, 0.054, 0.1);
  items.push(newspaper);

  // 6. Pumpkin (too heavy to lift, but you can shove it around)
  const pumpkin = new Item(scene, { name: "pumpkin", shape: { kind: "sphere", diameter: 0.6 }, mass: 3, friction: 0.6 }, -7, 2);
  pumpkin.addPart(MeshBuilder.CreateSphere("pumpkinBody", { diameter: 0.6, segments: 10 }, scene), mat("pumpkinOrange", "#f08a1c"), 0, 0.3, 0);
  pumpkin.addPart(roundedBox("pumpkinStem", { width: 0.07, height: 0.1, depth: 0.07 }, scene), mat("pumpkinStem", "#4f7a2a"), 0, 0.62, 0);
  items.push(pumpkin);

  // 7. Rubber duck
  const duck = new Item(scene, { name: "duck", shape: { kind: "box", width: 0.24, height: 0.3, depth: 0.32 }, mass: 0.15 }, -1, 10);
  const yellow = mat("duckYellow", "#ffd93b");
  const body = MeshBuilder.CreateSphere("duckBody", { diameter: 1, segments: 8 }, scene);
  body.scaling.set(0.24, 0.2, 0.32);
  duck.addPart(body, yellow, 0, 0.1, 0);
  duck.addPart(MeshBuilder.CreateSphere("duckHead", { diameter: 0.14, segments: 8 }, scene), yellow, 0, 0.22, 0.1);
  duck.addPart(roundedBox("duckBeak", { width: 0.06, height: 0.025, depth: 0.06 }, scene), mat("duckOrange", "#ff8a1f"), 0, 0.21, 0.19);
  items.push(duck);

  // 8. Garden shovel
  const shovel = new Item(scene, { name: "shovel", shape: { kind: "box", width: 0.12, height: 0.06, depth: 0.8 }, mass: 0.6 }, 7, 9);
  shovel.addPart(roundedBox("shovelHandle", { width: 0.04, height: 0.04, depth: 0.55 }, scene), mat("woodBrown", "#9a6b3c"), 0, 0.03, -0.125);
  shovel.addPart(roundedBox("shovelBlade", { width: 0.12, height: 0.02, depth: 0.25 }, scene), mat("metalGrey", "#9aa3ad"), 0, 0.01, 0.28);
  items.push(shovel);

  // 9. Watering can
  const can = new Item(scene, { name: "wateringCan", shape: { kind: "box", width: 0.26, height: 0.24, depth: 0.4 }, mass: 0.6 }, 3, 11);
  const green = mat("canGreen", "#3fae6a");
  can.addPart(MeshBuilder.CreateCylinder("canBody", { diameter: 0.24, height: 0.22, tessellation: 12 }, scene), green, 0, 0.11, 0);
  const spout = MeshBuilder.CreateCylinder("canSpout", { diameter: 0.04, height: 0.25, tessellation: 8 }, scene);
  spout.rotation.x = 1.0;
  can.addPart(spout, green, 0, 0.19, 0.2);
  items.push(can);

  // 10. Beach ball (bouncy and rolls away easily)
  const ball = new Item(scene, { name: "ball", shape: { kind: "sphere", diameter: 0.5 }, mass: 0.25, friction: 0.3, restitution: 0.75 }, -3, 3);
  ball.addPart(MeshBuilder.CreateSphere("ballBody", { diameter: 0.5, segments: 12 }, scene), mat("ballPink", "#ff5ea8"), 0, 0.25, 0);
  ball.addPart(roundedBox("ballPatch", { width: 0.2, height: 0.2, depth: 0.2 }, scene), mat("ballWhite", "#ffffff"), 0, 0.25, 0);
  items.push(ball);

  return items;
}
