import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Builder } from "./Builder";
import type { Palette } from "./palette";
import { seededRandom } from "./palette";
import { flatMaterial } from "../utils/materials";

// The goose's nest: a ring of hay on the grass just south of the village pond, away from the paths.
// Standing in it (after 5 minutes of play) lets the goose go to sleep and end the day (see game/EndingDirector.ts).
// It has no collider: the goose walks right in. The numbers are shared with the ending code.
export const NEST = { x: -15, z: -4.5, radius: 1.7, inside: 1.45 }; // `inside`: how close to the middle counts as "in the nest"

const RING_DIAMETER = 2.9; // the middle of the hay ring
const RING_THICKNESS = 0.5;
const STICKS = 16;

// A low hay ring with a soft bed inside, and some sticks poking out. Everything is joined into the village's painted mesh.
export function buildNest(b: Builder, p: Palette): void {
  const darkHay = flatMaterial(b.scene, "nestDarkHay", "#b88a3a");
  const lightHay = flatMaterial(b.scene, "nestLightHay", "#f0dc9a");
  const random = seededRandom(11);

  const ring = MeshBuilder.CreateTorus("nestRing", { diameter: RING_DIAMETER, thickness: RING_THICKNESS, tessellation: 18 }, b.scene);
  ring.position.set(NEST.x, 0.2, NEST.z);
  ring.scaling.y = 0.7;
  b.batch(p.straw, ring);

  // The bed: a flat disc of pale hay, a little above the grass.
  const bed = MeshBuilder.CreateCylinder("nestBed", { diameter: RING_DIAMETER - 0.2, height: 0.12, tessellation: 18 }, b.scene);
  bed.position.set(NEST.x, 0.06, NEST.z);
  b.batch(lightHay, bed);

  // Sticks and straws sticking out of the ring, in two colors.
  for (let i = 0; i < STICKS; i++) {
    const angle = (i / STICKS) * Math.PI * 2 + random() * 0.3;
    const reach = RING_DIAMETER / 2 + (random() - 0.4) * 0.35;
    const stick = MeshBuilder.CreateBox("nestStick", { width: 0.07, height: 0.05, depth: 0.55 + random() * 0.35 }, b.scene);
    stick.position.set(NEST.x + Math.cos(angle) * reach, 0.28 + random() * 0.12, NEST.z + Math.sin(angle) * reach);
    stick.rotation.y = -angle + (random() - 0.5) * 1.2;
    stick.rotation.x = (random() - 0.5) * 0.5;
    b.batch(i % 2 === 0 ? darkHay : p.straw, stick);
  }
}
