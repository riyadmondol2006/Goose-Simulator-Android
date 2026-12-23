import { Scene } from "@babylonjs/core/scene";
import { Goose } from "./Goose";
import { Human } from "./Human";
import { Item } from "./Item";

// Creates the three humans. Each one "owns" an item: if the goose carries
// that item where the owner can see it, the owner chases right away.
export function createHumans(scene: Scene, goose: Goose, items: Item[]): Human[] {
  const find = (name: string): Item | null => items.find((item) => item.name === name) ?? null;

  return [
    new Human(scene, goose, {
      name: "gardener",
      label: "Mr. Moss",
      shirt: "#3f8f4f",
      pants: "#6b5a3a",
      hair: "#8a8a8a",
      x: 9,
      z: 13,
      wanderRadius: 6,
      ownedItem: find("shovel"),
    }),
    new Human(scene, goose, {
      name: "oldMan",
      label: "Old Ned",
      shirt: "#b5533c",
      pants: "#3d4a6b",
      hair: "#e8e8e8",
      x: -8,
      z: 13,
      wanderRadius: 6,
      ownedItem: find("newspaper"),
    }),
    new Human(scene, goose, {
      name: "vendor",
      label: "Pip",
      shirt: "#e0b030",
      pants: "#2f2f3a",
      hair: "#4a2c17",
      x: 15,
      z: 1.5,
      wanderRadius: 5,
      ownedItem: find("sandwich"),
    }),
  ];
}
