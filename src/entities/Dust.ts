import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";

const POOL_SIZE = 18; // puffs alive at once (the oldest is reused)
const LIFE = 0.55; // seconds a puff lasts
const DRIFT_DRAG = 6.3; // how quickly a puff's drift slows down (per second; the same as 10% per frame at 60 fps)

interface Puff {
  mesh: Mesh;
  age: number;
  size: number;
  vx: number;
  vz: number;
}

// Little dust clouds kicked up by running feet and hard landings. A small pool of low-poly
// balls that grow, drift and shrink away; hidden puffs are not drawn at all.
export class Dust {
  private puffs: Puff[] = [];
  private next = 0;

  constructor(scene: Scene) {
    const material = new StandardMaterial("dustMat", scene);
    material.diffuseColor = new Color3(0.86, 0.8, 0.68);
    material.specularColor = Color3.Black();
    material.emissiveColor = new Color3(0.25, 0.23, 0.2);
    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = MeshBuilder.CreateSphere("dust", { diameter: 1, segments: 3 }, scene);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.puffs.push({ mesh, age: LIFE, size: 0, vx: 0, vz: 0 });
    }
  }

  // One puff at (x, z) on the ground. `size` in meters; (vx, vz) is a drift speed.
  spawn(x: number, z: number, size = 0.35, vx = 0, vz = 0): void {
    const puff = this.puffs[this.next];
    this.next = (this.next + 1) % POOL_SIZE;
    puff.age = 0;
    puff.size = size;
    puff.vx = vx;
    puff.vz = vz;
    puff.mesh.position.set(x, size * 0.3, z);
    puff.mesh.setEnabled(true);
  }

  // A ring of puffs, for landings.
  burst(x: number, z: number, strength: number): void {
    const count = 4 + Math.round(strength * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      this.spawn(x + Math.cos(angle) * 0.3, z + Math.sin(angle) * 0.3, 0.3 + strength * 0.25, Math.cos(angle) * 1.6, Math.sin(angle) * 1.6);
    }
  }

  update(dt: number): void {
    for (const puff of this.puffs) {
      if (puff.age >= LIFE) continue;
      puff.age += dt;
      const t = puff.age / LIFE;
      if (t >= 1) {
        puff.mesh.setEnabled(false);
        continue;
      }
      // Grow quickly, then shrink away while rising a little.
      const scale = puff.size * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t * t);
      puff.mesh.scaling.setAll(Math.max(0.001, scale));
      puff.mesh.position.x += puff.vx * dt;
      puff.mesh.position.z += puff.vz * dt;
      puff.mesh.position.y += dt * 0.5;
      const drag = Math.exp(-DRIFT_DRAG * dt);
      puff.vx *= drag;
      puff.vz *= drag;
    }
  }
}
