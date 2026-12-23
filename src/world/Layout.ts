// The map is split into neighborhoods ("districts"). This file is the single source of truth for
// where each one is, so the world builders, the pranks, the HUD and the minimap all agree.
// Every district builder keeps its buildings, props, NPCs and pranks inside its own rectangle.
//
//                 north (+z)
//          +-----------------------+
//          |      MAPLE STREET     |   suburbs  (houses, porches, the outhouse)
//   +------+-----------+-----------+------+
//   |      |                       |      |
//   |FOREST|        VILLAGE        | DOWN-|   downtown (road, supermarket, market, police, office)
//   |      |                       | TOWN |
//   +------+-----------+-----------+------+
//          |   FOUNTAIN PARK       |  ZOO |   park (fountain, benches, picnic, flowers, wedding)
//          +-----------------------+------+
//                 south (-z)

export type DistrictId = "village" | "forest" | "suburbs" | "park" | "downtown" | "zoo";

export interface District {
  id: DistrictId;
  name: string; // shown in the HUD and the "now entering" banner
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  color: string; // used by the minimap
}

// Order matters for districtAt(): the first rectangle that contains the point wins.
export const DISTRICTS: District[] = [
  { id: "suburbs", name: "Maple Street", minX: -34, maxX: 74, minZ: 46, maxZ: 106, color: "#c9a26b" },
  { id: "downtown", name: "Downtown", minX: 46, maxX: 106, minZ: -42, maxZ: 46, color: "#8a8f99" },
  { id: "zoo", name: "City Zoo", minX: 40, maxX: 106, minZ: -106, maxZ: -42, color: "#6fa36a" },
  { id: "park", name: "Fountain Park", minX: -34, maxX: 40, minZ: -106, maxZ: -16, color: "#78c060" },
  { id: "forest", name: "Whispering Woods", minX: -106, maxX: -36, minZ: -106, maxZ: 106, color: "#2f6b3a" },
  { id: "village", name: "The Village", minX: -36, maxX: 46, minZ: -16, maxZ: 46, color: "#e8d9a8" },
];

export function districtById(id: DistrictId): District {
  return DISTRICTS.find((d) => d.id === id) as District;
}

export function districtAt(x: number, z: number): District {
  for (const d of DISTRICTS) {
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) return d;
  }
  // Corners not covered by a rectangle (the far north-west and so on) count as the forest.
  return districtById("forest");
}

export function inDistrict(id: DistrictId, x: number, z: number): boolean {
  return districtAt(x, z).id === id;
}

// Where the paths from the village arrive in each new district. Each district builder draws the
// path from the village edge to its own streets, starting at these points.
export const ENTRANCES = {
  suburbs: { x: 0, z: 40 }, // path north along x = 0, between the houses at x = -8 and x = 9
  park: { x: 0, z: -8 }, // path south along x = 0, from the plaza signpost
  downtown: { x: 30, z: 4 }, // path east along z = 4, south of the fenced garden
  zoo: { x: 34, z: -50 }, // path east from the park along z = -50 (the zoo is also reachable from downtown)
} as const;
