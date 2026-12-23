import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Material } from "@babylonjs/core/Materials/material";
import { Builder } from "./Builder";
import { Palette } from "./palette";

export type TreeKind = "pine" | "round" | "autumn" | "birch";

// One low-poly tree: a trunk and a crown, joined into the current district by the Builder.
// The trunk is solid (it blocks the goose and the humans). The leaves are just for looks.
// `shade` (0 to 1) picks a darker or lighter green, so a forest is not all one color.
// `poleRadius` sets the size of the solid trunk (by default a little thinner than it looks).
export function addTree(b: Builder, p: Palette, x: number, z: number, scale: number, kind: TreeKind, shade: number, poleRadius = 0.25 * scale): void {
  const trunkHeight = (kind === "birch" ? 2.6 : 2) * scale;
  const trunk = MeshBuilder.CreateCylinder("trunk", { diameter: 0.5 * scale, height: trunkHeight, tessellation: 6 }, b.scene);
  trunk.position.set(x, trunkHeight / 2, z);
  b.batch(kind === "birch" ? p.birchTrunk : p.trunk, trunk);

  if (kind === "pine") {
    // Two cones on top of each other
    const leaves = shade < 0.5 ? p.leafDark : p.leaf;
    cone(b, leaves, x, 1.6 * scale, z, 3.4 * scale, 3.4 * scale);
    cone(b, leaves, x, 3.6 * scale, z, 2.4 * scale, 3 * scale);
  } else {
    // A rounded crown
    const leaves = kind === "autumn" ? p.leafAutumn : shade < 0.5 ? p.leafLight : p.leaf;
    const radius = (kind === "birch" ? 1.3 : 1.7) * scale;
    const crown = MeshBuilder.CreateIcoSphere("crown", { radius, subdivisions: 1 }, b.scene);
    crown.position.set(x, trunkHeight + radius * 0.6, z);
    b.batch(leaves, crown);
  }

  b.solidPole(x, z, poleRadius, trunkHeight);
}

// A cone standing on `baseY`.
export function cone(b: Builder, material: Material, x: number, baseY: number, z: number, diameter: number, height: number, tessellation = 7): void {
  const mesh = MeshBuilder.CreateCylinder("cone", { diameterTop: 0, diameterBottom: diameter, height, tessellation }, b.scene);
  mesh.position.set(x, baseY + height / 2, z);
  b.batch(material, mesh);
}
