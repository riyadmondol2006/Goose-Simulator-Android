import { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { flatMaterial } from "../utils/materials";

// A round pond. TEMPORARY: it is only two flat discs, so the "drop the hat in the pond"
// prank can be tested. Step 8 builds the real pond into the village map.
export class Pond {
  constructor(
    scene: Scene,
    readonly x: number,
    readonly z: number,
    readonly radius: number,
  ) {
    // Sandy shore (slightly above the ground so the two do not flicker against each other).
    const shore = MeshBuilder.CreateDisc("pondShore", { radius: radius + 0.7, tessellation: 32 }, scene);
    shore.rotation.x = Math.PI / 2; // discs stand upright by default, so lay it flat
    shore.position.set(x, 0.03, z);
    const shoreMat = flatMaterial(scene, "pondShoreMat", "#cdb97a");
    shoreMat.backFaceCulling = false;
    shore.material = shoreMat;

    // Water, a little see-through so items lying in it stay visible.
    const water = MeshBuilder.CreateDisc("pondWater", { radius, tessellation: 32 }, scene);
    water.rotation.x = Math.PI / 2;
    water.position.set(x, 0.06, z);
    const waterMat = flatMaterial(scene, "pondWaterMat", "#3a8fd6");
    waterMat.backFaceCulling = false;
    waterMat.alpha = 0.82;
    // A glint of sunlight on the water.
    waterMat.specularColor.set(0.75, 0.8, 0.85);
    waterMat.specularPower = 90;
    water.material = waterMat;
  }

  // Is the point (px, pz) over the water?
  contains(px: number, pz: number): boolean {
    return Math.hypot(px - this.x, pz - this.z) < this.radius;
  }
}
