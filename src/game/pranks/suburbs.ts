import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/instancedMesh"; // needed for createInstance (the toilet paper trail)
import type { Material } from "@babylonjs/core/Materials/material";
import type { GameContext } from "../GameContext";
import type { Human, HumanBehavior } from "../../entities/Human";
import { Item } from "../../entities/Item";
import { flatMaterial } from "../../utils/materials";
import { SLEEP_HOUR, WAKE_HOUR } from "../GameClock";
import {
  chairSpot, COURIER_WAIT, doormat, doorStand, doorstepSpot, flowerBed, frontPoint, HEDGE_ZONE_FRONT, HEDGE_ZONE_SIDE, hedgeRects,
  HouseDef, MAPLE_HOUSES, mailboxPost, outhouseZone, PARCEL_STACK, Rect, SIDEWALK, sidewalkZ, STREET, StreetSide,
  TOILET_PAPER_SPOT, VAN, waterSpot,
} from "../../world/districts/Suburbs";
import { parcelBandMesh, roundedBox } from "../../utils/shapes";

// ---------- Settings ----------

// Morning Alarm
const ALARM_RANGE = 6; // a honk this close to a front door wakes the house
const ALARM_CHASE_CHANCE = 0.5; // woken people sometimes run after the goose
const ALARM_TARGET = 3;

// Chair Thief
const CHAIR_FINAL_APPROACH = 2.5; // meters from the chair spot where the "final approach" starts
const CHAIR_SIT_DOWN_TIME = 1.2; // how long the sit-down takes (the chair must still be there at the end)
const CHAIR_MOVED = 0.8; // the chair counts as "pulled away" when it is further than this from its spot
const FALL_TIME = 2.5;

// Toilet Paper Disaster
const PAPER_DISTANCE = 25; // meters of carried path
const TRAIL_MAX = 90; // paper pieces in the pool (the oldest are reused)
const TRAIL_SPACING = 0.7;
const MAX_STEP = 3; // a bigger jump between two frames is a teleport, not a walk

// Shoe Thief
const SHOE_MIN_MOVE = 2.5; // the shoe must be hidden further than this from its doormat

// Follow Me / The Silent Goose / Personal Bodyguard
const FOLLOW_RANGE = 6;
const FOLLOW_TIME = 25;
const FOLLOW_GAP = 1; // seconds the goose may drop out of range without resetting
const SILENT_RANGE = 5;
const SILENT_TIME = 20;
const SILENT_SUSPICION = 0.3;
const BODYGUARD_TIME = 5;

// The Delivery Thief
const DELIVERY_TARGET = 3;
const DOORSTEP_RADIUS = 2.1; // a parcel lying this close to a doorstep spot counts as delivered
const RESTOCK_AFTER = 40; // seconds with nothing left to deliver before the van is restocked

const JOG_SPEED = 3.0;
const JOG_LOOP = [
  { x: -31, z: SIDEWALK.southZ }, { x: 71, z: SIDEWALK.southZ }, { x: 71, z: SIDEWALK.northZ }, { x: -31, z: SIDEWALK.northZ },
];

// ---------- Routes ----------
// People stay on lanes: sidewalks, front walks and porches. A "route" is a list of waypoints.
// This keeps them out of the houses and hedges without a real path finder.

interface Pt {
  x: number;
  z: number;
}

// A place to be, described by the sidewalk point in front of it and the walk from there.
interface Anchor {
  side: StreetSide;
  x: number; // where the walk starts, along the sidewalk
  tail: Pt[]; // waypoints from the sidewalk to the place (the last one is the place itself)
}

interface Nav {
  pts: Pt[];
  i: number;
  checkT: number;
  checkX: number;
  checkZ: number;
}

const newNav = (): Nav => ({ pts: [], i: 0, checkT: 0, checkX: 0, checkZ: 0 });

function setRoute(nav: Nav, pts: Pt[], h: Human): void {
  nav.pts = pts;
  nav.i = 0;
  nav.checkT = 0;
  nav.checkX = h.position.x;
  nav.checkZ = h.position.z;
}

// Walks along the route. Returns true once the last point is reached.
// If a person makes no progress for 3 s (stuck behind something), they hop to the next waypoint.
function walkRoute(h: Human, nav: Nav, dt: number, speed?: number, keepMoving = false): boolean {
  if (nav.i >= nav.pts.length) return true;
  const p = nav.pts[nav.i];
  const last = nav.i === nav.pts.length - 1;
  const left = h.moveTo(p.x, p.z, dt, speed);

  nav.checkT += dt;
  if (h.blockedTime > 0) nav.checkT = 0; // held up by the goose: not stuck, just waiting
  if (nav.checkT > 3) {
    nav.checkT = 0;
    const moved = Math.hypot(h.position.x - nav.checkX, h.position.z - nav.checkZ);
    nav.checkX = h.position.x;
    nav.checkZ = h.position.z;
    if (moved < 0.3 && h.blockedTime === 0 && left > 0.5) h.teleport(p.x, p.z);
  }

  if (left < (last && !keepMoving ? 0.3 : 0.6)) {
    nav.i++;
    if (nav.i >= nav.pts.length) {
      if (!keepMoving) h.stop();
      return true;
    }
  }
  return false;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sidewalkEntry = (a: Anchor): Pt => ({ x: a.x, z: sidewalkZ(a.side) });

// Crossing the street straight through the parked van is not possible, so cross beside it.
function crossingX(x: number): number {
  const west = VAN.x - VAN.length / 2 - 2.5;
  const east = VAN.x + VAN.length / 2 + PARCEL_STACK.spacing * PARCEL_STACK.count + 1.5;
  if (x < west || x > east) return x;
  return x < (west + east) / 2 ? west : east;
}

function route(from: Anchor, to: Anchor): Pt[] {
  const pts: Pt[] = [];
  for (let i = from.tail.length - 2; i >= 0; i--) pts.push(from.tail[i]); // walk back out to the sidewalk
  pts.push(sidewalkEntry(from));
  if (from.side !== to.side) {
    const x = crossingX(to.x);
    pts.push({ x, z: sidewalkZ(from.side) }, { x, z: sidewalkZ(to.side) });
  }
  pts.push(sidewalkEntry(to));
  for (const p of to.tail) pts.push(p);
  return pts;
}

// Used after an interruption (a chase, a scare): the closest sidewalk spot to where the person is now.
function nearestAnchor(p: Pt): Anchor {
  return { side: p.z < STREET.z ? "south" : "north", x: clamp(p.x, SIDEWALK.minX + 1, SIDEWALK.maxX - 1), tail: [] };
}

const doorAnchor = (h: HouseDef): Anchor => ({ side: h.side, x: h.x, tail: [doorStand(h)] });
const chairAnchor = (h: HouseDef): Anchor => ({ side: h.side, x: chairSpot(h).x, tail: [chairSpot(h)] });
const stepsAnchor = (h: HouseDef): Anchor => ({ side: h.side, x: h.x, tail: [frontPoint(h, -0.9, 1.9)] });
const waterAnchor = (h: HouseDef): Anchor => ({ side: h.side, x: h.x, tail: [frontPoint(h, 0, 2.6), waterSpot(h)] });
const deliveryAnchor = (h: HouseDef): Anchor => ({ side: h.side, x: h.x, tail: [frontPoint(h, -0.9, 1.8)] });
function mailboxAnchor(h: HouseDef): Anchor {
  const post = mailboxPost(h);
  return { side: h.side, x: post.x, tail: [{ x: post.x, z: h.side === "south" ? SIDEWALK.southZ - 0.7 : SIDEWALK.northZ + 0.7 }] };
}

// ---------- The people of Maple Street ----------

type StepName = "chair" | "water" | "mailbox" | "stroll" | "chat" | "porch";

interface ResidentConfig {
  id: string;
  label: string;
  house: string;
  shirt: string;
  pants: string;
  hair: string;
  steps: StepName[];
  chair?: boolean;
  shoe: string; // color of the shoe on the doormat
  chat?: { x: number; partner: string };
  walkSpeed?: number;
  canChase?: boolean;
}

const RESIDENTS: ResidentConfig[] = [
  { id: "higgins", label: "Mrs. Higgins", house: "S1", shirt: "#b5477a", pants: "#4a4a6a", hair: "#d8d8d8", steps: ["chair", "water", "porch", "mailbox"], chair: true, shoe: "#c0392b" },
  { id: "okafor", label: "Mr. Okafor", house: "S2", shirt: "#3f8f4f", pants: "#2f3b52", hair: "#1c1c1c", steps: ["stroll", "mailbox", "chat", "porch"], shoe: "#2d3a8c", chat: { x: 2, partner: "walt" } },
  { id: "walt", label: "Grandpa Walt", house: "S3", shirt: "#8a6d3b", pants: "#5b5b5b", hair: "#f0f0f0", steps: ["chair", "mailbox", "chat", "stroll"], chair: true, shoe: "#6b4423", chat: { x: 4, partner: "okafor" }, walkSpeed: 1.2, canChase: false },
  { id: "rivera", label: "Ms. Rivera", house: "S4", shirt: "#d98a2b", pants: "#3a3a40", hair: "#5a3a22", steps: ["water", "stroll", "porch", "mailbox"], shoe: "#e9c46a" },
  { id: "penny", label: "Penny", house: "N1", shirt: "#7a5fd0", pants: "#2a6f97", hair: "#e0a33a", steps: ["water", "chat", "mailbox", "stroll"], shoe: "#ff7eb6", chat: { x: 3, partner: "dobbs" } },
  { id: "dobbs", label: "Mr. Dobbs", house: "N2", shirt: "#c4684a", pants: "#35485d", hair: "#6b4a2a", steps: ["chair", "mailbox", "chat", "porch"], chair: true, shoe: "#1f7a4d", chat: { x: 5, partner: "penny" } },
];

const CHAT_LINES = ["Lovely weather today!", "Did you hear a goose?", "My knees are acting up.", "Another parcel is late, I bet.", "Have you seen my shoes?", "Honk honk, all night long!"];
const WATER_LINES = ["Grow, little ones!", "Such lovely petunias.", "A little drink for you."];
const MAILBOX_LINES = ["Bills, bills, bills...", "Nothing but junk mail.", "Where is my catalog?"];
const PORCH_LINES = ["Lovely morning.", "What a quiet street.", "Hmm, what was that noise?"];

type Mode = "asleep" | "toBed" | "plan" | "walk" | "do" | "chairWalk" | "sitDown" | "seated" | "fall" | "confused" | "fetch" | "fetchBack" | "stepsWalk" | "stepsSit" | "grumble";

interface Resident {
  cfg: ResidentConfig;
  h: Human;
  house: HouseDef;
  chair: Item | null;
  shoe: Item;
  nav: Nav;
  anchor: Anchor;
  mode: Mode;
  modeT: number;
  stepIdx: number;
  forced: StepName | null;
  asleep: boolean;
  woken: boolean; // woken by the alarm: stays up until the next morning
  wakeDelay: number; // hours after 7 AM, so the street does not wake all at once
  bedDelay: number; // hours after 10 PM
  lastUpdate: number;
  onArrive: (() => void) | null;
  doSeconds: number;
  face: Pt;
  lines: string[];
  nextLine: number;
  finalChecked: boolean;
  seatSeconds: number;
  stage: number; // small counter for one-time speech in a mode
}

export function install(ctx: GameContext): void {
  const { tasks, goose, clock, scene } = ctx;
  const colors = new Map<string, Material>();
  const mat = (hex: string): Material => {
    let m = colors.get(hex);
    if (!m) {
      m = flatMaterial(scene, `sub_${hex}`, hex);
      colors.set(hex, m);
    }
    return m;
  };
  const box = (w: number, h: number, d: number) => roundedBox("part", { width: w, height: h, depth: d }, scene);

  defineTasks(ctx);

  // ---------- Items ----------
  const houseById = new Map(MAPLE_HOUSES.map((h) => [h.id, h]));
  const shoeOwner = new Map<Item, Human>();
  const residents: Resident[] = [];
  const behaviors = new Map<Resident, HumanBehavior>();

  RESIDENTS.forEach((cfg, index) => {
    const house = houseById.get(cfg.house) as HouseDef;
    const mt = doormat(house);

    // A shoe on the doormat: a dark sole with a colored top
    const shoe = new Item(scene, { name: `suburbs_shoe_${cfg.id}`, shape: { kind: "box", width: 0.14, height: 0.1, depth: 0.32 }, mass: 0.2, tags: ["shoe"] }, mt.x - 0.25, mt.z);
    shoe.addPart(box(0.13, 0.04, 0.3), mat("#2b2b2b"), 0, 0.02, 0);
    shoe.addPart(box(0.12, 0.07, 0.17), mat(cfg.shoe), 0, 0.075, -0.06);
    ctx.addItem(shoe);

    let chair: Item | null = null;
    if (cfg.chair) {
      const spot = chairSpot(house);
      chair = new Item(scene, { name: `suburbs_chair_${cfg.id}`, shape: { kind: "box", width: 0.5, height: 0.95, depth: 0.5 }, mass: 1.2, friction: 0.6, tags: ["chair"] }, spot.x, spot.z);
      const wood = mat("#b07a45");
      chair.addPart(box(0.5, 0.06, 0.5), wood, 0, 0.43, 0); // seat
      chair.addPart(box(0.5, 0.5, 0.06), wood, 0, 0.72, -0.22 * house.dir); // backrest, on the house side
      chair.addPart(box(0.44, 0.43, 0.05), wood, 0, 0.215, 0.2); // leg frames
      chair.addPart(box(0.44, 0.43, 0.05), wood, 0, 0.215, -0.2);
      ctx.addItem(chair);
    }

    const start = doorStand(house);
    const h = ctx.addHuman({
      name: `suburbs_${cfg.id}`, label: cfg.label, shirt: cfg.shirt, pants: cfg.pants, hair: cfg.hair, x: start.x, z: start.z,
      wanderRadius: 3, ownedItem: shoe, walkSpeed: cfg.walkSpeed, canChase: cfg.canChase,
    });
    shoeOwner.set(shoe, h);

    const r: Resident = {
      cfg, h, house, chair, shoe, nav: newNav(), anchor: doorAnchor(house), mode: "plan", modeT: 0, stepIdx: index, forced: null,
      asleep: false, woken: false, wakeDelay: index * 0.04, bedDelay: index * 0.08, lastUpdate: performance.now(), onArrive: null,
      doSeconds: 0, face: { x: 0, z: 0 }, lines: [], nextLine: 0, finalChecked: false, seatSeconds: 12, stage: 0,
    };
    residents.push(r);
    const behavior: HumanBehavior = { update: (_h, dt) => updateResident(r, dt) };
    h.behavior = behavior;
    behaviors.set(r, behavior);
    if (clock.isSleepTime) goToSleep(r); // the run starts at 4:40 AM: everyone is in bed
  });

  const byId = (id: string) => residents.find((r) => r.cfg.id === id);

  function goToSleep(r: Resident): void {
    r.asleep = true;
    r.mode = "asleep";
    r.h.pose = "stand";
    r.h.teleport(doorStand(r.house).x, doorStand(r.house).z);
    r.h.setHidden(true);
    r.anchor = doorAnchor(r.house);
  }

  function wakeUp(r: Resident, byAlarm: boolean): void {
    const door = doorStand(r.house);
    r.asleep = false;
    r.h.teleport(door.x, door.z);
    r.h.root.rotation.y = r.house.dir > 0 ? 0 : Math.PI; // facing the street
    r.h.setHidden(false);
    r.h.pose = "stand";
    r.lastUpdate = performance.now();
    r.anchor = doorAnchor(r.house);
    r.mode = byAlarm ? "grumble" : "plan";
    r.modeT = 0;
    r.stage = 0;
  }

  const chairAway = (r: Resident): boolean => {
    const c = r.chair;
    if (!c) return false;
    if (c.held || c.attachedTo) return true;
    const s = c.startPosition;
    return Math.hypot(c.position.x - s.x, c.position.z - s.z) > CHAIR_MOVED;
  };

  // ---------- Picking what a resident does next ----------

  function startStep(r: Resident, name: StepName): void {
    const h = r.house;
    const doStep = (anchor: Anchor, face: Pt, seconds: number, lines: string[]) => {
      setRoute(r.nav, route(r.anchor, anchor), r.h);
      r.mode = "walk";
      r.modeT = 0;
      r.onArrive = () => {
        r.anchor = anchor;
        r.mode = "do";
        r.modeT = 0;
        r.doSeconds = seconds;
        r.face = face;
        r.lines = lines;
        r.nextLine = 1;
      };
    };

    switch (name) {
      case "chair":
        if (!r.chair) return startStep(r, "porch");
        return startChair(r);
      case "water":
        return doStep(waterAnchor(h), flowerBed(h), 8 + Math.random() * 4, WATER_LINES);
      case "mailbox":
        return doStep(mailboxAnchor(h), mailboxPost(h), 4 + Math.random() * 2, MAILBOX_LINES);
      case "stroll": {
        const x = clamp(h.x + (Math.random() - 0.5) * 44, SIDEWALK.minX + 3, SIDEWALK.maxX - 3);
        return doStep({ side: h.side, x, tail: [] }, { x: x + 10, z: sidewalkZ(h.side) }, 1.5, ["Nice day for a walk."]);
      }
      case "chat": {
        const chat = r.cfg.chat;
        const partner = chat ? byId(chat.partner) : undefined;
        if (!chat || !partner) return startStep(r, "porch");
        const at = { side: h.side, x: chat.x, tail: [] };
        return doStep(at, partner.h.position, 14, CHAT_LINES);
      }
      case "porch": {
        const door = doorStand(h);
        return doStep(doorAnchor(h), { x: door.x, z: door.z + h.dir * 10 }, 7, PORCH_LINES);
      }
    }
  }

  function startChair(r: Resident): void {
    if (chairAway(r)) {
      // The chair is gone before they even start walking: no fall, they just look around confused.
      r.h.say("Where is my chair?!", 3);
      r.mode = "confused";
      r.modeT = 0;
      return;
    }
    setRoute(r.nav, route(r.anchor, chairAnchor(r.house)), r.h);
    r.mode = "chairWalk";
    r.modeT = 0;
    r.finalChecked = false;
  }

  function startSteps(r: Resident): void {
    setRoute(r.nav, route(r.anchor, stepsAnchor(r.house)), r.h);
    r.mode = "stepsWalk";
    r.modeT = 0;
  }

  function plan(r: Resident): void {
    const name = r.forced ?? r.cfg.steps[r.stepIdx++ % r.cfg.steps.length];
    r.forced = null;
    startStep(r, name);
  }

  // ---------- The daily routine ----------

  // Bedtime is 10 PM (a little later for some), and lasts until 7 AM. People woken by the goose stay up until morning.
  const isBedtime = (r: Resident): boolean => clock.isSleepTime && !r.woken && (clock.hour < WAKE_HOUR || clock.hour >= SLEEP_HOUR + r.bedDelay);

  function updateResident(r: Resident, dt: number): void {
    const h = r.h;
    const hour = clock.hour;
    const night = clock.isSleepTime;

    // Sleeping: in bed from 10 PM to 7 AM, unless the goose woke them up.
    if (r.asleep) {
      if (!night && hour >= WAKE_HOUR + r.wakeDelay) wakeUp(r, false);
      return;
    }
    const sleepy = isBedtime(r);

    // Something interrupted this person (a chase, a scare): the old plan is gone.
    const now = performance.now();
    if (now - r.lastUpdate > 400) {
      h.pose = "stand";
      r.anchor = nearestAnchor(h.position);
      if (r.mode !== "fall") r.mode = "plan";
      r.onArrive = null;
    }
    r.lastUpdate = now;
    r.modeT += dt;

    // Someone about to sit down only has eyes for the chair (so the goose can sneak up on it).
    const focused = r.mode === "sitDown" || (r.mode === "chairWalk" && r.finalChecked);
    const behavior = behaviors.get(r);
    if (behavior) behavior.ignoresGoose = focused;

    if (sleepy && r.mode !== "toBed" && r.mode !== "fall") {
      h.pose = "stand";
      if (r.mode === "fetchBack") h.releaseItem("hand");
      const door = doorStand(r.house);
      if (Math.hypot(h.position.x - door.x, h.position.z - door.z) < 0.8) {
        goToSleep(r); // already at the door
        return;
      }
      setRoute(r.nav, route(r.anchor, doorAnchor(r.house)), h);
      r.mode = "toBed";
    }

    switch (r.mode) {
      case "toBed":
        if (walkRoute(h, r.nav, dt)) goToSleep(r);
        break;

      case "plan":
        h.stop();
        plan(r);
        break;

      case "walk":
        if (walkRoute(h, r.nav, dt)) r.onArrive?.();
        break;

      case "do": {
        h.stop();
        h.face(r.face.x, r.face.z, dt);
        if (r.modeT > r.nextLine && r.lines.length > 0) {
          h.say(r.lines[Math.floor(Math.random() * r.lines.length)], 2.5);
          r.nextLine += 4.5 + Math.random() * 2;
        }
        if (r.modeT > r.doSeconds) r.mode = "plan";
        break;
      }

      case "chairWalk": {
        const spot = chairSpot(r.house);
        // Final approach: from here on, a chair that is pulled away means a fall. A chair already missing was "earlier".
        if (!r.finalChecked && Math.hypot(h.position.x - spot.x, h.position.z - spot.z) < CHAIR_FINAL_APPROACH) {
          r.finalChecked = true;
          if (chairAway(r)) {
            h.say("Where is my chair?!", 3);
            r.mode = "confused";
            r.modeT = 0;
            break;
          }
        }
        if (walkRoute(h, r.nav, dt)) {
          r.anchor = chairAnchor(r.house);
          r.mode = "sitDown";
          r.modeT = 0;
        }
        break;
      }

      case "sitDown": {
        const spot = chairSpot(r.house);
        h.stop();
        h.face(spot.x, spot.z + r.house.dir * 10, dt);
        if (r.modeT > 0.5) h.pose = "sit"; // lowering themselves... the moment to pull the chair away
        if (r.modeT >= CHAIR_SIT_DOWN_TIME) {
          if (chairAway(r)) {
            h.pose = "lie";
            h.say("WHOA!!", 2.5);
            ctx.audio.playLand(1);
            ctx.chaos.add(20, "Timber!");
            tasks.complete("suburbs_chair", h);
            r.mode = "fall";
            r.modeT = 0;
          } else {
            r.seatSeconds = 10 + Math.random() * 8;
            r.mode = "seated";
            r.modeT = 0;
            h.say("Ahh, that's better.", 2.5);
          }
        }
        break;
      }

      case "seated":
        h.stop();
        if (r.modeT > r.seatSeconds) {
          h.pose = "stand";
          r.mode = "plan";
        }
        break;

      case "fall":
        h.stop();
        if (r.modeT > FALL_TIME) {
          h.pose = "stand";
          h.say("Who moved my chair?!", 3);
          r.mode = "fetch";
          r.modeT = 0;
          r.stage = 0;
        }
        break;

      case "confused": {
        h.stop();
        h.face(h.position.x + Math.sin(r.modeT * 3) * 4, h.position.z + 3 * r.house.dir, dt); // looking left and right
        if (r.modeT > 2.2) {
          r.mode = "fetch";
          r.modeT = 0;
          r.stage = 0;
        }
        break;
      }

      case "fetch": {
        // Walk to the chair, pick it up and carry it home. If the goose has it, they wait and then give up.
        const c = r.chair as Item;
        if (!chairAway(r)) {
          r.mode = "plan";
          break;
        }
        if (c.held || (c.attachedTo && c.attachedTo !== h)) {
          h.stop();
          h.face(goose.position.x, goose.position.z, dt);
          if (r.stage === 0) {
            h.say("Hey! Give that back!", 2.5);
            r.stage = 1;
          }
          if (r.modeT > 6) startSteps(r);
          break;
        }
        if (r.modeT > 30) {
          startSteps(r);
          break;
        }
        const left = h.moveTo(c.position.x, c.position.z, dt);
        if (left < 0.9) {
          h.holdItem(c, "hand");
          r.anchor = nearestAnchor(h.position);
          setRoute(r.nav, route(r.anchor, chairAnchor(r.house)), h);
          r.mode = "fetchBack";
          r.modeT = 0;
        }
        break;
      }

      case "fetchBack":
        if (h.heldItem("hand") !== r.chair) {
          r.mode = "fetch"; // the goose snatched it again
          r.modeT = 0;
          r.stage = 0;
        } else if (walkRoute(h, r.nav, dt)) {
          h.releaseItem("hand");
          r.anchor = chairAnchor(r.house);
          r.forced = "chair";
          r.mode = "plan";
        }
        break;

      case "stepsWalk":
        if (walkRoute(h, r.nav, dt)) {
          r.anchor = stepsAnchor(r.house);
          r.mode = "stepsSit";
          r.modeT = 0;
          h.pose = "sit";
          h.say("Fine, the steps then.", 3);
        }
        break;

      case "stepsSit":
        h.stop();
        h.face(frontPoint(r.house, -0.9, 1.9).x, frontPoint(r.house, 0, 12).z, dt);
        if (r.modeT > 6) {
          h.pose = "stand";
          r.mode = "plan";
        }
        break;

      case "grumble": {
        // Just woken up by a honk
        h.stop();
        h.face(goose.position.x, goose.position.z, dt);
        if (r.modeT > 4) r.mode = "plan";
        break;
      }
    }
  }

  // ---------- Prank 2: Morning Alarm ----------
  ctx.facts.sleepers = () => ({ total: residents.length, woken: residents.filter((r) => r.woken).length });
  let wasNight = clock.isSleepTime;
  goose.onHonk.add((position) => {
    if (!clock.isSleepTime) return;
    const range = ALARM_RANGE * Math.max(1, goose.honkLoudness);
    for (const r of residents) {
      if (!r.asleep) continue;
      const door = frontPoint(r.house, 0, 0);
      if (Math.hypot(position.x - door.x, position.z - door.z) > range) continue;

      r.woken = true;
      wakeUp(r, true);
      r.h.say(`It's ${clock.label.replace(/:\d\d/, "")}!!`, 3.5);
      ctx.chaos.add(15, "Rude awakening");
      ctx.audio.playCrash();
      tasks.progress("suburbs_alarm", 1, r.h);
      if (Math.random() < ALARM_CHASE_CHANCE) r.h.startChase();
    }
  });
  ctx.onUpdate.add(() => {
    // People far from the goose are not updated (see MainScene), so they are put to bed here, unseen.
    for (const r of residents) if (!r.asleep && r.h.culled && isBedtime(r)) goToSleep(r);

    // A new night (or a new morning) starts the count again: a missed alarm works again the next night.
    const night = clock.isSleepTime;
    if (!night) for (const r of residents) r.woken = false; // morning: nobody is "kept awake" any more
    if (night !== wasNight) {
      wasNight = night;
      tasks.setProgress("suburbs_alarm", 0);
    }
  });

  // ---------- Prank 1: Shoe Thief ----------
  const stolenShoes = new Set<Item>();
  goose.onGrab.add((item) => {
    if (!item.hasTag("shoe") || !item.name.startsWith("suburbs_")) return;
    stolenShoes.add(item);
    const owner = shoeOwner.get(item);
    if (owner && !owner.hidden) owner.say("Is that MY shoe?!", 2.5);
  });
  const hedgeZones: Rect[] = MAPLE_HOUSES.flatMap((h) =>
    hedgeRects(h).map((r) => ({ minX: r.minX - HEDGE_ZONE_SIDE, maxX: r.maxX + HEDGE_ZONE_SIDE, minZ: r.minZ - HEDGE_ZONE_FRONT, maxZ: r.maxZ + HEDGE_ZONE_FRONT })),
  );
  const inRect = (r: Rect, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
  ctx.onUpdate.add(() => {
    for (const shoe of stolenShoes) {
      if (shoe.held || shoe.attachedTo || shoe.speed > 1) continue;
      const { x, z } = shoe.position;
      if (Math.hypot(x - shoe.startPosition.x, z - shoe.startPosition.z) < SHOE_MIN_MOVE) continue;
      if (hedgeZones.some((r) => inRect(r, x, z)) || inRect(outhouseZone, x, z) || ctx.pond.contains(x, z)) {
        tasks.complete("suburbs_shoe", shoeOwner.get(shoe) ?? null);
        ctx.chaos.add(10, "Sneaky shoe");
        stolenShoes.delete(shoe);
      }
    }
  });

  // ---------- Prank 4: Toilet Paper Disaster ----------
  const dobbs = byId("dobbs")?.h ?? null;
  const roll = new Item(scene, { name: "suburbs_toiletPaper", shape: { kind: "cylinder", diameter: 0.18, height: 0.12 }, mass: 0.15, tags: ["toiletPaper"] }, TOILET_PAPER_SPOT.x, TOILET_PAPER_SPOT.z);
  const cylinder = (d: number, h: number) => MeshBuilder.CreateCylinder("paper", { diameter: d, height: h, tessellation: 14 }, scene);
  roll.addPart(cylinder(0.18, 0.12), mat("#f6f3ea"), 0, 0.06, 0);
  roll.addPart(cylinder(0.06, 0.125), mat("#b8a07a"), 0, 0.0625, 0);
  ctx.addItem(roll);

  const trail = createTrail(scene, mat("#f6f3ea"));
  let carried = false;
  let carriedLength = 0;
  let last = { x: 0, z: 0 };
  let lastPiece = { x: 0, z: 0 };
  ctx.onUpdate.add(() => {
    if (goose.carriedItem !== roll) {
      carried = false;
      return;
    }
    const g = goose.position;
    if (!carried) {
      carried = true; // just picked up: the paper starts unrolling
      last = { x: g.x, z: g.z };
      lastPiece = { x: g.x, z: g.z };
      ctx.audio.playPaperRip();
      return;
    }
    const step = Math.hypot(g.x - last.x, g.z - last.z);
    last = { x: g.x, z: g.z };
    if (step > MAX_STEP) {
      lastPiece = { x: g.x, z: g.z }; // teleported: do not draw a line across the map
      return;
    }
    carriedLength += step;

    const run = Math.hypot(g.x - lastPiece.x, g.z - lastPiece.z);
    if (run >= TRAIL_SPACING) {
      trail.add((g.x + lastPiece.x) / 2, (g.z + lastPiece.z) / 2, Math.atan2(g.x - lastPiece.x, g.z - lastPiece.z));
      lastPiece = { x: g.x, z: g.z };
      if (trail.count === 12 && dobbs && !dobbs.hidden) dobbs.say("My toilet paper!!", 3);
    }
    tasks.setProgress("suburbs_tp", Math.floor(carriedLength), dobbs);
  });

  // ---------- Prank 5, 6, 7: following, sneaking and blocking (works with anyone, anywhere) ----------
  const followed = new Map<Human, { time: number; gap: number; said10: boolean; said20: boolean }>();
  const silent = new Map<Human, number>();
  const guarded = new Map<Human, { total: number; last: number; stage: number }>();
  goose.onHonk.add(() => silent.clear()); // a honk breaks the silence for everyone

  ctx.onUpdate.add((dt) => {
    const g = goose.position;
    for (const h of ctx.humans) {
      const awake = !h.hidden && !h.culled;
      const dist = Math.hypot(h.position.x - g.x, h.position.z - g.z);
      const calm = h.state === "idle" || h.state === "wander";

      // Follow Me
      if (!tasks.isDone("suburbs_follow")) {
        let f = followed.get(h);
        if (!f) followed.set(h, (f = { time: 0, gap: 0, said10: false, said20: false }));
        if (awake && dist < FOLLOW_RANGE && (calm || h.state === "suspicious")) {
          f.time += dt;
          f.gap = 0;
          if (f.time >= 10 && !f.said10) {
            f.said10 = true;
            h.say("Um... are you following me?", 3);
          }
          if (f.time >= 20 && !f.said20) {
            f.said20 = true;
            h.say("STOP following me!!", 3);
          }
          if (f.time >= FOLLOW_TIME) tasks.complete("suburbs_follow", h);
        } else {
          f.gap += dt;
          if (f.gap > FOLLOW_GAP) {
            f.time = 0;
            f.said10 = f.said20 = false;
          }
        }
      }

      // The Silent Goose
      if (!tasks.isDone("suburbs_silent")) {
        if (goose.stealth && awake && calm && dist < SILENT_RANGE && h.suspicion < SILENT_SUSPICION) {
          const t = (silent.get(h) ?? 0) + dt;
          silent.set(h, t);
          if (t >= SILENT_TIME) tasks.complete("suburbs_silent", h);
        } else {
          silent.delete(h);
        }
      }

      // Personal Bodyguard
      if (!tasks.isDone("suburbs_bodyguard") && awake) {
        let s = guarded.get(h);
        if (!s) guarded.set(h, (s = { total: 0, last: 0, stage: 0 }));
        const blocked = h.blockedTime;
        if (blocked > s.last) s.total += blocked - s.last;
        s.last = blocked;
        if (blocked === 0) s.stage = 0;
        if (blocked >= 0.4 && s.stage < 1) {
          s.stage = 1;
          h.say("Excuse me?", 2);
        } else if (blocked >= 2.2 && s.stage < 2) {
          s.stage = 2;
          h.say("Could you MOVE, please?", 2.5);
        } else if (blocked >= 4 && s.stage < 3) {
          s.stage = 3;
          h.say("MOVE!!", 2.5);
        }
        if (s.total >= BODYGUARD_TIME) tasks.complete("suburbs_bodyguard", h);
      }
    }
  });

  // ---------- The courier and prank 8: the Delivery Thief ----------
  const parcels: Item[] = [];
  const parcelMat = mat("#c8a26a");
  const tapeMat = mat("#8a6a3c");
  for (let i = 0; i < PARCEL_STACK.count; i++) {
    const p = new Item(scene, { name: `suburbs_parcel_${i}`, shape: { kind: "box", width: 0.45, height: 0.3, depth: 0.36 }, mass: 1, friction: 0.6, tags: ["package"] }, PARCEL_STACK.x + i * PARCEL_STACK.spacing, PARCEL_STACK.z);
    p.addPart(box(0.45, 0.3, 0.36), parcelMat, 0, 0.15, 0);
    p.addPart(parcelBandMesh("tape", 0.45, 0.3, 0.36, 0.08, scene), tapeMat, 0, 0.15, 0); // tape around it, both ways
    ctx.addItem(p);
    parcels.push(p);
  }

  const courier = ctx.addHuman({
    name: "suburbs_courier", label: "Courier Carl", shirt: "#ee8c1f", pants: "#3a3a40", hair: "#2a1d12", x: COURIER_WAIT.x, z: COURIER_WAIT.z, wanderRadius: 2, ownedItem: null, walkSpeed: 2.2,
  });

  const occupied = MAPLE_HOUSES.filter((h) => h.occupied);
  const vanAnchor: Anchor = { side: "south", x: COURIER_WAIT.x, tail: [COURIER_WAIT] };
  const cs = { mode: "wait" as "wait" | "toStack" | "deliver" | "drop" | "back", t: 0, parcel: null as Item | null, target: occupied[0], next: 0, anchor: vanAnchor, nav: newNav(), lastUpdate: performance.now(), idleT: 0 };

  // A parcel counts as delivered while it lies free near a doorstep. Checked every frame, so the grab
  // (which happens earlier in the frame) sees the state from just before it.
  const onDoorstep = new Map<Item, boolean>();
  const nearDoorstep = (p: Item): boolean => !p.held && !p.attachedTo && occupied.some((h) => {
    const s = doorstepSpot(h);
    return Math.hypot(p.position.x - s.x, p.position.z - s.z) < DOORSTEP_RADIUS;
  });
  const atStack = (p: Item): boolean => !p.held && !p.attachedTo && Math.hypot(p.position.x - p.startPosition.x, p.position.z - p.startPosition.z) < 1.2;

  courier.behavior = {
    update: (h, dt) => {
      const now = performance.now();
      if (now - cs.lastUpdate > 400) {
        // Interrupted (chased the goose): whatever they carried is gone, go back to the van.
        cs.anchor = nearestAnchor(h.position);
        cs.mode = "back";
        cs.parcel = null;
        setRoute(cs.nav, route(cs.anchor, vanAnchor), h);
      }
      cs.lastUpdate = now;
      cs.t += dt;

      if (cs.parcel && h.heldItem("hand") !== cs.parcel && (cs.mode === "deliver" || cs.mode === "drop")) {
        cs.parcel = null; // snatched out of their hands
        h.say("Hey! My parcel!", 3);
        cs.anchor = nearestAnchor(h.position);
        cs.mode = "back";
        setRoute(cs.nav, route(cs.anchor, vanAnchor), h);
      }

      switch (cs.mode) {
        case "wait": {
          h.stop();
          const next = parcels.find((p) => atStack(p));
          if (next && cs.t > 2) {
            cs.parcel = next;
            const x = next.position.x;
            const pick: Anchor = { side: "south", x, tail: [{ x, z: COURIER_WAIT.z }] };
            setRoute(cs.nav, [{ x, z: COURIER_WAIT.z }], h); // the courier stands right behind the van: walk straight along the stack
            cs.anchor = pick;
            cs.mode = "toStack";
            cs.t = 0;
            cs.idleT = 0;
          } else if (!next) {
            cs.idleT += dt;
            if (cs.idleT > RESTOCK_AFTER) {
              // A new batch arrives: parcels that are lying around are put back in the van's stack.
              for (const p of parcels) if (!p.held && !p.attachedTo) p.resetToStart();
              cs.idleT = 0;
            }
          }
          break;
        }
        case "toStack":
          if (walkRoute(h, cs.nav, dt)) {
            const p = cs.parcel as Item;
            if (atStack(p)) {
              h.holdItem(p, "hand");
              cs.target = occupied[cs.next++ % occupied.length];
              setRoute(cs.nav, route(cs.anchor, deliveryAnchor(cs.target)), h);
              cs.mode = "deliver";
            } else {
              cs.parcel = null; // somebody took it first
              cs.mode = "wait";
              cs.t = 0;
            }
          }
          break;
        case "deliver":
          if (walkRoute(h, cs.nav, dt)) {
            cs.anchor = deliveryAnchor(cs.target);
            cs.mode = "drop";
            cs.t = 0;
          }
          break;
        case "drop": {
          h.stop();
          const door = doorStand(cs.target);
          h.face(door.x, door.z + cs.target.dir * 5, dt);
          if (cs.t > 0.8) {
            h.releaseItem("hand");
            h.say("Package for you!", 2.5);
            cs.parcel = null;
            cs.mode = "back";
            setRoute(cs.nav, route(cs.anchor, vanAnchor), h);
          }
          break;
        }
        case "back":
          if (walkRoute(h, cs.nav, dt)) {
            cs.anchor = vanAnchor;
            cs.mode = "wait";
            cs.t = 0;
          }
          break;
      }
    },
  };

  ctx.onUpdate.add(() => {
    for (const p of parcels) onDoorstep.set(p, nearDoorstep(p));
  });
  const counted = new Set<Item>();
  goose.onGrab.add((item) => {
    if (!item.hasTag("package") || !item.name.startsWith("suburbs_parcel") || counted.has(item)) return;
    if (onDoorstep.get(item)) return; // already delivered: not stolen from the courier
    counted.add(item);
    ctx.chaos.add(15, "Parcel snatched");
    courier.say("Not my parcels!", 2.5);
    tasks.progress("suburbs_delivery", 1, courier);
  });

  // ---------- The jogger: long loops along both sidewalks ----------
  const jogger = ctx.addHuman({
    name: "suburbs_jogger", label: "Jess the Jogger", shirt: "#e63946", pants: "#1d3557", hair: "#3a2a1a", x: 10, z: SIDEWALK.southZ, wanderRadius: 2, ownedItem: null, walkSpeed: JOG_SPEED,
  });
  const jog = { nav: newNav(), sayAt: 0 };
  setRoute(jog.nav, JOG_LOOP, jogger);
  jog.nav.i = 1;
  jogger.behavior = {
    ignoresGoose: true, // earphones in: she never notices the goose, so she keeps trying to run through it (Personal Bodyguard)
    update: (h, dt) => {
      if (walkRoute(h, jog.nav, dt, JOG_SPEED, true)) jog.nav.i = 0;
      jog.sayAt -= dt;
      if (jog.sayAt <= 0 && h.gooseDistance < 3) {
        h.say("On your left!", 2);
        jog.sayAt = 15;
      }
    },
  };

  // Test and debug hook: lets the end-to-end test steer the residents.
  (ctx as unknown as Record<string, unknown>).suburbs = {
    residents,
    courier,
    jogger,
    parcels,
    forceStep: (id: string, step: StepName) => {
      const r = byId(id);
      if (!r) return;
      r.forced = step;
      r.mode = "plan";
      r.h.pose = "stand";
      r.anchor = nearestAnchor(r.h.position);
      r.lastUpdate = performance.now();
    },
    mode: (id: string) => byId(id)?.mode,
    courierState: cs,
    jogNav: jog.nav,
    // Sends the courier back to the van to start a delivery to the n-th occupied house.
    resetCourier: (nextHouse: number) => {
      courier.releaseItem("hand");
      for (const p of parcels) if (!p.held && !p.attachedTo) p.resetToStart();
      courier.teleport(COURIER_WAIT.x, COURIER_WAIT.z);
      cs.parcel = null;
      cs.mode = "wait";
      cs.t = 0;
      cs.next = nextHouse;
      cs.anchor = vanAnchor;
      cs.lastUpdate = performance.now();
    },
    onDoorstep: (name: string) => onDoorstep.get(parcels.find((p) => p.name === name) as Item) === true,
  };
}

function defineTasks(ctx: GameContext): void {
  const { tasks } = ctx;
  tasks.define({ id: "suburbs_shoe", title: "Shoe Thief", district: "suburbs", points: 150, hint: "Steal a shoe from a doormat and hide it in a hedge, the outhouse or the pond." });
  tasks.define({ id: "suburbs_alarm", title: "Morning Alarm", district: "suburbs", points: 200, target: ALARM_TARGET, hint: "Honk near the front door of 3 sleeping houses before 7 AM." });
  tasks.define({ id: "suburbs_chair", title: "Chair Thief", district: "suburbs", points: 200, hint: "Pull a porch chair away just as its owner sits down." });
  tasks.define({ id: "suburbs_tp", title: "Toilet Paper Disaster", district: "suburbs", points: 150, target: PAPER_DISTANCE, hint: "Grab the roll from the outhouse and carry it 25 m." });
  tasks.define({ id: "suburbs_follow", title: "Follow Me", district: "suburbs", points: 150, hint: "Stay within 6 m of the same person for 25 s." });
  tasks.define({ id: "suburbs_silent", title: "The Silent Goose", district: "suburbs", points: 200, hint: "Sneak (C) near someone for 20 s. No honking, and keep their suspicion low." });
  tasks.define({ id: "suburbs_bodyguard", title: "Personal Bodyguard", district: "suburbs", points: 150, hint: "Stand in someone's path for 5 s in total." });
  tasks.define({ id: "suburbs_delivery", title: "The Delivery Thief", district: "suburbs", points: 250, target: DELIVERY_TARGET, hint: "Steal 3 parcels before the courier delivers them." });
}

// A pool of flat white paper pieces (instances of one box, so they cost one draw call). The oldest piece is reused when the pool is full.
function createTrail(scene: GameContext["scene"], material: Material): { add(x: number, z: number, yaw: number): void; count: number } {
  const pieces: (Mesh | InstancedMesh)[] = [];
  let source: Mesh | null = null;
  let next = 0;
  const trail = {
    count: 0,
    add(x: number, z: number, yaw: number): void {
      let piece: Mesh | InstancedMesh;
      if (pieces.length < TRAIL_MAX) {
        if (!source) {
          source = roundedBox("suburbs_paper", { width: 0.22, height: 0.01, depth: 0.9 }, scene);
          source.material = material;
          source.isPickable = false;
          piece = source;
        } else {
          piece = source.createInstance(`suburbs_paper${pieces.length}`);
          piece.isPickable = false;
        }
        pieces.push(piece);
      } else {
        piece = pieces[next];
        next = (next + 1) % TRAIL_MAX;
      }
      piece.position.set(x + (Math.random() - 0.5) * 0.25, 0.11, z + (Math.random() - 0.5) * 0.25); // just above the sidewalk, a little messy
      piece.rotation.y = yaw + (Math.random() - 0.5) * 0.5;
      trail.count++;
    },
  };
  return trail;
}
