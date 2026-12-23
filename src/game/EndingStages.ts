import type { HumanPose } from "../entities/Human";
import { DT } from "../world/districts/Downtown";
import { PLINTH } from "../world/districts/Park";
import { MAPLE_HOUSES, doormat, doorStand, hedgeRects } from "../world/districts/Suburbs";
import { PEN } from "../world/districts/Zoo";
import { NEST } from "../world/Nest";
import { POND } from "../world/Village";
import type { EndingId } from "./Endings";

// How each ending is staged in the finale (ui/EndingScene.ts plays it). The eight staging ids of Endings.ts decide the camera
// and the general idea; this table says where it happens, who is in it and what they do. All of it is plain data.

// Where the scene happens. `yaw` is the way the goose faces, and the way the crowd stands (in front of it).
export type PlaceId = "here" | "nest" | "plaza" | "pond" | "pen" | "altar" | "tower" | "station" | "mapleDoor" | "street" | "plinth" | "cartPark" | "hedge";

export interface Place {
  x: number;
  z: number;
  yaw: number;
}

// Fixed places. ("here" is wherever the goose is, see EndingScene.)
export function placeOf(id: Exclude<PlaceId, "here">): Place {
  switch (id) {
    case "nest": return { x: NEST.x, z: NEST.z, yaw: Math.PI / 2 };
    case "plaza": return { x: 0, z: 7, yaw: 0 };
    case "pond": return { x: POND.x, z: POND.z, yaw: Math.PI / 2 };
    case "pen": return { x: (PEN.minX + PEN.maxX) / 2, z: (PEN.minZ + PEN.maxZ) / 2, yaw: 0 };
    case "altar": return { x: 0, z: -96.3, yaw: 0 };
    case "tower": return { x: DT.assembly.x, z: DT.assembly.z, yaw: Math.PI / 2 };
    case "station": return { x: 59.6, z: 25.4, yaw: Math.PI / 2 }; // outside the station door, facing the street
    case "mapleDoor": {
      const mat = doormat(MAPLE_HOUSES[0]);
      return { x: mat.x, z: mat.z + 0.5, yaw: 0 };
    }
    case "street": return { x: -6, z: 69.5, yaw: Math.PI };
    case "plinth": return { x: PLINTH.x, z: PLINTH.z, yaw: 0 };
    case "cartPark": return { x: DT.cartPark.x, z: DT.cartPark.z, yaw: Math.PI };
    case "hedge": {
      const rect = hedgeRects(MAPLE_HOUSES[0])[0];
      return { x: (rect.minX + rect.maxX) / 2, z: (rect.minZ + rect.maxZ) / 2, yaw: Math.PI };
    }
  }
}

// The Maple Street people who live on the south side (their doors face the street), for the sunrise scene.
export const SOUTH_RESIDENTS = ["suburbs_higgins", "suburbs_okafor", "suburbs_walt", "suburbs_rivera"];
export const SOUTH_DOORS = MAPLE_HOUSES.filter((h) => h.side === "south" && h.occupied).map((h) => doorStand(h));

// Who is in the scene.
export type Who =
  | { near: number } // the nearest people to the place
  | { names: string[] } // these people (even when they are indoors)
  | { victims: number } // the people pranked most this run (filled up with the nearest)
  | { nemesis: true } // the person pranked most
  | { chasers: number }; // the people chasing right now (filled up with the nearest)

// What the goose does.
export type GooseAct =
  | "idle" // stands there
  | "yawnSleep" // yawns, then sleeps
  | "turnThrice" // turns around three times, then plops down asleep
  | "spin" // slowly turns around (preening)
  | "honk" // opens its beak once: everybody flinches
  | "honkLoud" // honks again and again
  | "sit" // crouches proudly
  | "run" // runs along a line
  | "circle" // walks around the officer, then waddles off
  | "sneakOut" // creeps out from behind the hedge
  | "swan"; // arches its neck, then sneezes

// What the people do.
export type CrowdAct = "stand" | "tiptoe" | "walkAway" | "talk" | "beside"; // "beside": next to the goose, facing the same way

export type DecorId = "hearts" | "certificate" | "corkboard" | "vs" | "plaque" | "postcards" | "chain" | "confetti" | "photo" | "zzz";

export interface StageSpec {
  place: PlaceId;
  hour?: number; // the sky of the scene (evening 20.1 is the sunset glow, 4.9 the sunrise)
  who?: Who;
  pose?: HumanPose; // the people's pose
  crowd?: CrowdAct; // default "stand"
  say?: string[]; // what the people say (one bubble each, cycling)
  sayAt?: number[]; // when each person says it (seconds into the scene; default one after the other, 0.9 s apart)
  goose?: GooseAct;
  decor?: DecorId[];
  mono?: boolean; // black and white
  slowmo?: number; // time runs at this speed (1 = normal)
  empty?: number; // hide everybody else within this many meters (an empty park, a closed town)
  radius?: number; // how far the crowd stands from the goose
  front?: boolean; // the camera looks at the goose and the people from the front
  side?: boolean; // ...or from the side
  geese?: boolean; // the recruited zoo geese stand in the front row (Uninvited Family)
}

export const STAGES: Record<EndingId, StageSpec> = {
  silentTreatment: { place: "here", hour: 20.1, who: { near: 4 }, goose: "honk", radius: 3.2 },
  earlyToBed: { place: "nest", hour: 11, who: { near: 3 }, crowd: "tiptoe", goose: "yawnSleep", decor: ["zzz"] },
  modelCitizen: { place: "here", who: { near: 4 }, say: ["Lovely goose!", "So well behaved."], goose: "idle", decor: ["hearts", "certificate"], radius: 3.4 },
  unconfirmedGoose: { place: "hedge", who: { names: ["suburbs_higgins"] }, goose: "sneakOut" },
  untouchable: { place: "nest", hour: 21, goose: "yawnSleep", decor: ["corkboard", "zzz"] },
  nestEgg: { place: "nest", goose: "sit" },
  archNemesis: { place: "here", who: { nemesis: true }, pose: "handsUp", goose: "spin", decor: ["vs"], radius: 3 },
  townMeeting: { place: "plaza", who: { victims: 8 }, crowd: "talk", say: ["Blah blah!", "Something must be done!", "Honk honk honk!"], goose: "honk", radius: 4.4 },
  chainReaction: { place: "here", goose: "run", decor: ["chain"] },
  noiseComplaint: { place: "here", who: { near: 5 }, pose: "cower", goose: "honkLoud", radius: 3.2 },
  grandTour: { place: "plaza", goose: "spin", decor: ["postcards"] },
  justAnotherDay: { place: "nest", hour: 20.1, goose: "turnThrice" },
  zooExhibit: { place: "pen", who: { near: 6 }, say: ["Look at it!", "So rude!", "I love it."], goose: "idle", decor: ["plaque"], radius: 7 },
  parade: { place: "here", who: { chasers: 6 }, goose: "run", slowmo: 0.5, decor: ["confetti"] },
  roosterRetired: { place: "street", hour: 5.3, who: { names: SOUTH_RESIDENTS }, say: ["MY SLEEP!!", "It's 5 AM!", "That GOOSE!", "Honestly!"], sayAt: [0.5, 4.3, 8, 11], goose: "idle" },
  promoted: { place: "station", who: { names: ["downtown_officer"] }, pose: "salute", crowd: "beside", goose: "idle", front: true },
  underArrest: { place: "station", who: { names: ["downtown_officer"] }, pose: "handsUp", goose: "circle", radius: 2.6 },
  safetyDemonstrator: { place: "tower", who: { names: ["downtown_worker1", "downtown_worker2", "downtown_worker3"] }, pose: "handsUp", goose: "idle", radius: 3.6 },
  monumentToMischief: { place: "plinth", who: { near: 1 }, say: ["Bold.", "Very modern."], goose: "idle", radius: 3.4 },
  ringBearer: { place: "altar", who: { names: ["park_bride", "park_groom", "park_officiant"] }, goose: "idle", decor: ["photo"] },
  uninvitedFamily: { place: "altar", who: { names: ["park_bride", "park_groom", "park_officiant"] }, pose: "handsUp", goose: "idle", geese: true, decor: ["photo"] },
  fluffyTown: { place: "here", goose: "idle" },
  mistakenIdentity: { place: "pond", who: { near: 1 }, say: ["What a lovely swan!"], goose: "swan", radius: 5.4 },
  napTime: { place: "here", who: { near: 4 }, crowd: "tiptoe", goose: "yawnSleep", decor: ["zzz"] },
  flawlessFowl: { place: "here", goose: "run", mono: true, slowmo: 0.4 },
  gooseOfTheYear: { place: "plaza", who: { near: 12 }, say: ["Hooray!", "Goose! Goose!"], goose: "idle", decor: ["confetti"], radius: 5.4 },
  villageLegend: { place: "plaza", hour: 18.2, who: { names: ["vendor", "oldMan", "gardener"] }, pose: "cower", say: ["...", "Is it gone?"], goose: "idle", radius: 6 },
  mapleWorstNeighbour: { place: "mapleDoor", who: { near: 5 }, say: ["Hmph.", "That goose again."], goose: "sit", radius: 4.2, side: true },
  parkClosed: { place: "plinth", empty: 45, goose: "idle" },
  downtownShutdown: { place: "cartPark", who: { near: 8 }, crowd: "walkAway", goose: "idle", empty: 0 },
};
