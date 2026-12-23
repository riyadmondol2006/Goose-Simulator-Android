import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Item } from "../../entities/Item";
import type { Human, HumanBehavior } from "../../entities/Human";
import { flatMaterial } from "../../utils/materials";
import { DT } from "../../world/districts/Downtown";
import type { GameContext } from "../GameContext";
import { roundedBox, wheelsMesh } from "../../utils/shapes";

// ---------------------------------------------------------------------------------------------
// Downtown: eight pranks, ten people and two cars. See docs/PLAN.md (pranks 26 to 33).
//   people:  a market vendor, four pedestrians who cross the road at the crosswalk (one is glued to a phone,
//            one wears a bowler hat), a police officer, a shopper with a cart, three office workers inside the tower
//   items:   vegetables on the stalls, shopping carts, trash bins, a phone, hats, the fire alarm handle
// ---------------------------------------------------------------------------------------------

// Honk Attack
const HONK_BEHIND_RANGE = 2.5; // the goose must be this close, and behind the person
const HONK_MAX_GAP = 2.2; // seconds between two honks of the same attack
const HONK_JUMP_TIME = 0.35;
const HONK_JUMP_HEIGHT = 0.45;

// Traffic Controller
const BLOCKED_TURN_BACK = 0.6; // seconds the goose has stood in a walker's way before they give up
const HONK_CROSSWALK_RANGE = 3; // a honk turns back walkers this close to the crosswalk
const TURN_BACK_COOLDOWN = 8; // seconds before the same walker can be turned back again
const ROAD_MIDDLE = DT.road.x; // sidewalk x below this is the west side

// Shopping carts, bins, phone
const CART_PUSH_DISTANCE = 30; // metres from the cart park centre
const BIN_HIT_SPEED = 5; // the goose must be this fast to tip a bin over
const BIN_TILTED = 0.5; // a bin whose up-vector points less up than this counts as knocked over
const PHONE_DISTANCE = 20;

// Fire alarm
const ALARM_SECONDS = 60; // then the workers go back in and the handle goes back on the wall
const ALARM_FLEE_RANGE = 30; // people this close to the box run away

// Fake Police Goose
const POLICE_HONK_RANGE = 6;
const HANDS_UP_SECONDS = 3;

// Cars
const CAR_SPEED = 7;
const CAR_LOOK_AHEAD = 6; // a car stops for anyone this far in front of it, in its lane (it brakes in about one metre)
const CAR_CROSSWALK_LOOK = 5; // and for anyone on the crosswalk when its front is this close to it
const CAR_LANE_WIDTH = 2.4;

interface Point {
  x: number;
  z: number;
  wait?: number; // seconds to stand there on arrival
}

// A person who walks a closed route on the sidewalks (and across the road at the crosswalk).
interface Walker {
  human: Human;
  route: Point[];
  prev: number; // the waypoint we came from
  target: number; // the waypoint we walk to
  dir: 1 | -1; // +1 walks the route forwards, -1 backwards (after turning back)
  wait: number;
  speed: number;
  lastTurnBack: number;
}

interface Person {
  vendor: Human;
  walkers: Walker[];
  phonePerson: Human;
  phone: Item;
  officer: Human;
  shopper: Human;
  workers: Human[];
}

export function install(ctx: GameContext): void {
  const time = { now: 0 }; // seconds of play, counted here so pranks can measure gaps
  ctx.onUpdate.add((dt) => {
    time.now += dt;
  });

  defineTasks(ctx);
  const people = createPeople(ctx);

  installHonkAttack(ctx, time);
  installMarketRobbery(ctx, people.vendor);
  const walkers = people.walkers;
  installTrafficController(ctx, time, walkers);
  installGarbageExplosion(ctx);
  installCartThief(ctx, people.shopper);
  installPhoneSnatcher(ctx, people.phonePerson, people.phone);
  installFireAlarm(ctx, people.workers);
  installFakePolice(ctx, time, people.officer);
  installCars(ctx);

  // A small hook for the automated test (it needs to put a walker at the start of a crossing).
  (ctx as unknown as Record<string, unknown>).downtown = {
    forceCrossing(name: string, eastbound: boolean): boolean {
      const w = walkers.find((x) => x.human.name === name);
      if (!w) return false;
      for (let i = 0; i < w.route.length; i++) {
        const a = w.route[i];
        const b = w.route[(i + 1) % w.route.length];
        if (a.x < ROAD_MIDDLE === eastbound && b.x < ROAD_MIDDLE !== eastbound) {
          w.prev = i;
          w.target = (i + 1) % w.route.length;
          w.dir = 1;
          w.wait = 0;
          w.lastTurnBack = -99;
          w.human.behavior = walkerBehavior(w); // the test may have replaced it
          w.human.calmDown();
          w.human.teleport(a.x, a.z);
          w.human.root.rotation.y = eastbound ? Math.PI / 2 : -Math.PI / 2;
          return true;
        }
      }
      return false;
    },
    isCrossing(name: string): boolean {
      const w = walkers.find((x) => x.human.name === name);
      return !!w && isCrossingLeg(w);
    },
  };
}

function defineTasks(ctx: GameContext): void {
  const { tasks } = ctx;
  tasks.define({ id: "downtown_honkAttack", title: "The Honk Attack", district: "downtown", points: 150, target: 5, hint: "Honk 5 times in a row, each from right behind the same person (within 2.5 m, not too slowly)." });
  tasks.define({ id: "downtown_marketRobbery", title: "Market Robbery", district: "downtown", points: 200, target: 5, hint: "Carry 5 vegetables out of the farmers' market. The vendor will not like it." });
  tasks.define({ id: "downtown_trafficController", title: "Traffic Controller", district: "downtown", points: 200, target: 4, hint: "Stand on the crosswalk and turn back 4 people who want to cross: block them or honk." });
  tasks.define({ id: "downtown_garbageExplosion", title: "Garbage Explosion", district: "downtown", points: 150, target: 4, hint: "Run (Shift) into trash bins at full speed to knock 4 of them over." });
  tasks.define({ id: "downtown_cartThief", title: "Shopping Cart Thief", district: "downtown", points: 150, hint: "Push a shopping cart 30 m away from the cart park." });
  tasks.define({ id: "downtown_phoneSnatcher", title: "Phone Snatcher", district: "downtown", points: 200, hint: "Grab the phone from the texting walker's hand and get 20 m away." });
  tasks.define({ id: "downtown_fireAlarm", title: "Fire Alarm Goose", district: "downtown", points: 200, hint: "Pull the red fire alarm handle on the office tower wall. Everyone inside runs out." });
  tasks.define({ id: "downtown_fakePolice", title: "The Fake Police Goose", district: "downtown", points: 250, target: 5, hint: "Take the police hat from the desk by the police station, then honk at 5 people nearby." });
}

// ---------------------------------------------------------------------------------------------
// Small helpers for building items and meshes
// ---------------------------------------------------------------------------------------------

function material(scene: Scene, name: string, hex: string): StandardMaterial {
  return (scene.getMaterialByName(name) as StandardMaterial | null) ?? flatMaterial(scene, name, hex);
}

function box(scene: Scene, name: string, w: number, h: number, d: number): Mesh {
  return roundedBox(name, { width: w, height: h, depth: d }, scene);
}

function dist2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

// Puts a resting item on top of something (a counter, a desk): the item restarts there.
function placeOnTop(item: Item, x: number, y: number, z: number): void {
  item.startPosition.set(x, y + 0.02, z);
  item.resetToStart();
}

// ---------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------

// A route that goes out and comes back the same way: A B C D becomes A B C D C B (and then A again).
function pingPong(points: Point[]): Point[] {
  return [...points, ...points.slice(1, -1).reverse()];
}

function createPeople(ctx: GameContext): Person {
  const scene = ctx.scene;
  const add = (name: string, label: string, shirt: string, pants: string, hair: string, x: number, z: number, radius: number, extra: object = {}): Human =>
    ctx.addHuman({ name: `downtown_${name}`, label, shirt, pants, hair, x, z, wanderRadius: radius, ownedItem: null, ...extra });

  // The market vendor stands between two stalls and wanders a little
  const vendor = add("vendor", "Farmer Fern", "#4f9d4a", "#6b5a3a", "#8a5a2c", 91.25, -18, 2.5);

  // Pedestrians who cross the road at the crosswalk. Sidewalk x: west 60.4, east 71.6. The crosswalk is at z = 4.
  const W = DT.westWalkX;
  const E = DT.eastWalkX;
  const z = DT.crosswalk.z;
  const walkers: Walker[] = [];
  const addWalker = (human: Human, points: Point[], speed: number, start: number): Walker => {
    const route = pingPong(points);
    const w: Walker = { human, route, prev: start, target: (start + 1) % route.length, dir: 1, wait: Math.random() * 2, speed, lastTurnBack: -99 };
    human.teleport(route[start].x, route[start].z);
    human.behavior = walkerBehavior(w);
    walkers.push(w);
    return w;
  };

  const mia = add("ped1", "Mia", "#c4458a", "#3d4a6b", "#2a1a12", W, -6, 1);
  addWalker(mia, [{ x: W, z: -6, wait: 2 }, { x: W, z }, { x: E, z }, { x: E, z: 20, wait: 3 }], 1.5, 1);

  const omar = add("ped2", "Omar", "#e08a2a", "#2d3a4a", "#1a1a1a", E, -12, 1);
  addWalker(omar, [{ x: E, z: -12, wait: 2 }, { x: E, z }, { x: W, z }, { x: W, z: 22, wait: 3 }], 1.6, 0);

  const businessman = add("businessman", "Mr. Brisk", "#3d3f4a", "#25262e", "#5a5a5a", 52, 4, 1, { walkSpeed: 1.9 });
  addWalker(businessman, [{ x: 52, z, wait: 2 }, { x: W, z }, { x: E, z }, { x: E, z: 26 }, { x: 76, z: 34, wait: 3 }], 1.9, 0);
  const bowler = new Item(scene, { name: "downtown_bowler", shape: { kind: "cylinder", diameter: 0.4, height: 0.2 }, mass: 0.3, tags: ["hat"] }, 52, 4);
  const hatBlack = material(scene, "dtHatBlack", "#1c1c20");
  bowler.addPart(MeshBuilder.CreateCylinder("bowlerBrim", { diameter: 0.46, height: 0.025, tessellation: 14 }, scene), hatBlack, 0, 0.012, 0);
  bowler.addPart(MeshBuilder.CreateSphere("bowlerDome", { diameter: 0.3, segments: 8 }, scene), hatBlack, 0, 0.1, 0);
  ctx.addItem(bowler);
  businessman.holdItem(bowler, "head");

  // The phone addict: walks slowly with his head tilted down, ignores everything until the phone is taken
  const tom = add("phoneWalker", "Texting Tom", "#3f8fbf", "#4a4a52", "#6b4a2a", W, 14, 1);
  addWalker(tom, [{ x: W, z: 14, wait: 1 }, { x: W, z }, { x: E, z }, { x: E, z: -8, wait: 1 }], 1.1, 2);
  const phone = new Item(scene, { name: "downtown_phone", shape: { kind: "box", width: 0.08, height: 0.16, depth: 0.03 }, mass: 0.1, tags: ["phone"] }, W, 14);
  phone.addPart(box(scene, "phoneBody", 0.07, 0.15, 0.02), material(scene, "dtPhoneBody", "#25262b"), 0, 0.075, 0);
  phone.addPart(box(scene, "phoneScreen", 0.06, 0.13, 0.004), material(scene, "dtPhoneScreen", "#7fd0ff"), 0, 0.075, 0.011);
  ctx.addItem(phone);
  tom.holdItem(phone, "hand");
  const tomHead = tom.root.getChildTransformNodes(false, (n) => n.name === "head")[0];
  if (tomHead) tomHead.rotation.x = 0.6; // looking down at the screen
  tom.behavior = { ...(tom.behavior as HumanBehavior), ignoresGoose: true };

  // The police officer: a cap on his head (counts as a hat), walks up and down in front of the station
  const officer = add("officer", "Officer Doyle", "#2b4a8c", "#1f2a44", "#3a2a1a", 57.5, 24.5, 1.5, { walkSpeed: 1.2 });
  const cap = new Item(scene, { name: "downtown_policeCap", shape: { kind: "cylinder", diameter: 0.36, height: 0.16 }, mass: 0.3, tags: ["hat"] }, 57.5, 24.5);
  const capBlue = material(scene, "dtCapBlue", "#1b2c55");
  cap.addPart(MeshBuilder.CreateCylinder("capCrown", { diameter: 0.3, height: 0.13, tessellation: 12 }, scene), capBlue, 0, 0.07, 0);
  cap.addPart(box(scene, "capPeak", 0.26, 0.02, 0.14), hatBlack, 0, 0.02, 0.17);
  ctx.addItem(cap);
  officer.holdItem(cap, "head");
  const patrol: Point[] = [{ x: 57.5, z: 24.4, wait: 4 }, { x: 57.5, z: 26.8, wait: 4 }];
  officer.behavior = routeBehavior(patrol);

  // The shopper pushes a cart (a harmless decoration glued in front of her) between the cart park and the shop door
  const shopper = add("shopper", "Shopper Sam", "#7a4fb5", "#3a3a44", "#c98a3a", 82, 10, 1);
  const cartFrame = new TransformNode("downtown_shopperCart", scene);
  cartFrame.parent = shopper.root;
  cartFrame.position.set(0, 0, 0.95);
  const cartMat = material(scene, "dtCartMetal", "#a9b2bb");
  const parts: [string, number, number, number, number, number, number][] = [
    ["basket", 0.55, 0.35, 0.75, 0, 0.62, 0.05],
    ["base", 0.5, 0.06, 0.7, 0, 0.22, 0.05],
    ["handle", 0.55, 0.05, 0.05, 0, 1.0, -0.38],
  ];
  for (const [name, w, h, d, px, py, pz] of parts) {
    const mesh = box(scene, name, w, h, d);
    mesh.material = cartMat;
    mesh.parent = cartFrame;
    mesh.position.set(px, py, pz);
    ctx.shadows.addShadowCaster(mesh);
  }
  shopper.behavior = routeBehavior([{ x: 82.5, z: 10, wait: 4 }, { x: 79, z: 6.5, wait: 1 }, { x: 76, z: 10, wait: 3 }, { x: 79, z: 13.5, wait: 1 }]);

  // Three office workers, hidden inside the tower until the fire alarm
  const workers: Human[] = [
    add("worker1", "Priya", "#e8e8f0", "#2f3a52", "#1a1410", 92, 34, 0.5, { canChase: false }),
    add("worker2", "Greg", "#9fc4e8", "#3a3a3a", "#8a6a3a", 92, 36, 0.5, { canChase: false }),
    add("worker3", "Lin", "#f0d8d8", "#4a3a5a", "#101010", 92, 38, 0.5, { canChase: false }),
  ];
  for (const w of workers) w.setHidden(true);

  return { vendor, walkers, phonePerson: tom, phone, officer, shopper, workers };
}

// Walks a closed route of waypoints (not across the road: used for people who stay on one side).
function routeBehavior(points: Point[]): HumanBehavior {
  let index = 0;
  let wait = 0;
  return {
    update(h, dt) {
      if (wait > 0) {
        wait -= dt;
        h.stop();
        return;
      }
      const target = points[index];
      if (h.moveTo(target.x, target.z, dt) < 0.5) {
        wait = target.wait ?? 1;
        index = (index + 1) % points.length;
      }
    },
  };
}

function walkerBehavior(w: Walker): HumanBehavior {
  return {
    // Someone in the middle of crossing only has eyes for the other side. (Otherwise a goose standing in the way
    // makes them suspicious and they stop, instead of being "blocked" and turning back.)
    get ignoresGoose(): boolean {
      return isCrossingLeg(w);
    },
    update(h, dt) {
      if (w.wait > 0) {
        w.wait -= dt;
        h.stop();
        return;
      }
      const target = w.route[w.target];
      if (h.moveTo(target.x, target.z, dt, w.speed) < 0.5) {
        w.prev = w.target;
        w.target = (w.target + w.dir + w.route.length) % w.route.length;
        w.wait = target.wait ?? 0.2;
      }
    },
  };
}

// True while the walker is on the leg of the route that goes across the road.
function isCrossingLeg(w: Walker): boolean {
  return w.route[w.prev].x < ROAD_MIDDLE !== w.route[w.target].x < ROAD_MIDDLE;
}

// ---------------------------------------------------------------------------------------------
// 1. The Honk Attack
// ---------------------------------------------------------------------------------------------

function installHonkAttack(ctx: GameContext, time: { now: number }): void {
  const id = "downtown_honkAttack";
  const { goose, tasks } = ctx;
  let victim: Human | null = null;
  let count = 0;
  let lastHonk = -99;
  const jumps: { human: Human; t: number }[] = [];
  const calmNextFrame: Human[] = [];

  const reset = (): void => {
    victim = null;
    count = 0;
    if (tasks.get(id)!.progress > 0) tasks.setProgress(id, 0);
  };

  goose.onHonk.add(() => {
    if (tasks.isDone(id)) return;

    // The nearest person who is calm and has the goose right behind them
    let target: Human | null = null;
    let best = Infinity;
    for (const h of ctx.humans) {
      if (h.hidden || h.culled || h.state === "chase" || h.state === "flee" || !h.gooseBehind(HONK_BEHIND_RANGE)) continue;
      if (h.gooseDistance < best) {
        best = h.gooseDistance;
        target = h;
      }
    }
    if (!target) {
      reset();
      return;
    }

    count = target === victim && time.now - lastHonk <= HONK_MAX_GAP ? count + 1 : 1;
    victim = target;
    lastHonk = time.now;

    // They jump, and (so the next honk can still sneak up on them) they do not get suspicious.
    target.calmDown();
    calmNextFrame.push(target);
    jumps.push({ human: target, t: 0 });
    target.say(count >= 4 ? "Stop that!" : ["Eek!", "Hey!", "Who's there?!", "Ahh!"][count % 4], 1.5);
    ctx.audio.playGasp();

    if (count >= 5) {
      tasks.complete(id, target);
      target.say("THAT'S IT! COME HERE!", 3);
      target.startChase();
      return;
    }
    tasks.setProgress(id, count);
  });

  ctx.onUpdate.add((dt) => {
    // Other people's "hear the honk" code may run after ours, so we calm the victim once more
    while (calmNextFrame.length) {
      const h = calmNextFrame.pop()!;
      if (h.state === "suspicious") h.calmDown();
    }
    if (count > 0 && time.now - lastHonk > HONK_MAX_GAP) reset();

    for (let i = jumps.length - 1; i >= 0; i--) {
      const jump = jumps[i];
      jump.t += dt;
      if (jump.t >= HONK_JUMP_TIME) {
        jumps.splice(i, 1);
        continue;
      }
      // The person's own animation sets root.position.y every frame; we run after it and add the jump.
      jump.human.root.position.y = Math.sin((jump.t / HONK_JUMP_TIME) * Math.PI) * HONK_JUMP_HEIGHT;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 2. Market Robbery
// ---------------------------------------------------------------------------------------------

function installMarketRobbery(ctx: GameContext, vendor: Human): void {
  const id = "downtown_marketRobbery";
  const { scene, goose, tasks } = ctx;
  const kinds = ["carrot", "tomato", "cabbage", "eggplant", "carrot", "tomato", "cabbage", "eggplant"] as const;
  const vegetables: Item[] = [];

  kinds.forEach((kind, i) => {
    const stall = Math.floor(i / 2);
    const x = DT.stallXs[stall] + (i % 2 === 0 ? -0.7 : 0.7);
    const z = DT.stallZ + 0.4;
    const item = makeVegetable(scene, kind, `downtown_${kind}${i}`, x, z);
    ctx.addItem(item);
    placeOnTop(item, x, DT.counterTop + 0.05, z);
    vegetables.push(item);
  });

  const grabbed = new Set<Item>(); // only vegetables the goose really took count
  const counted = new Set<Item>();
  goose.onGrab.add((item) => {
    if (item.hasTag("vegetable")) grabbed.add(item);
  });

  const m = DT.market;
  const outside = (p: Vector3): boolean => p.x < m.minX || p.x > m.maxX || p.z < m.minZ || p.z > m.maxZ;
  let lastYell = -99;
  let clock = 0;

  ctx.onUpdate.add((dt) => {
    clock += dt;
    if (!tasks.isDone(id)) {
      for (const item of vegetables) {
        if (counted.has(item) || !grabbed.has(item)) continue;
        if (!outside(item.worldPosition)) continue;
        counted.add(item);
        tasks.progress(id, 1, vendor);
        ctx.chaos.add(10, "Veggie thief");
      }
    }

    // The vendor chases a goose that runs around with one of his vegetables
    const carried = goose.carriedItem;
    if (carried?.hasTag("vegetable") && vendor.isCalm && vendor.seesGoose && clock - lastYell > 6) {
      lastYell = clock;
      vendor.say("Hey! Put my " + carried.name.replace("downtown_", "").replace(/\d+$/, "") + " down!", 3);
      vendor.startChase();
    }
  });
}

function makeVegetable(scene: Scene, kind: "carrot" | "tomato" | "cabbage" | "eggplant", name: string, x: number, z: number): Item {
  const tags = ["vegetable"];
  const green = material(scene, "dtVegGreen", "#3f9e3f");
  if (kind === "carrot") {
    const item = new Item(scene, { name, shape: { kind: "box", width: 0.1, height: 0.1, depth: 0.3 }, mass: 0.2, tags }, x, z);
    const root = MeshBuilder.CreateCylinder("carrotRoot", { diameterTop: 0.1, diameterBottom: 0.02, height: 0.3, tessellation: 8 }, scene);
    root.rotation.x = Math.PI / 2;
    item.addPart(root, material(scene, "dtVegCarrot", "#f08a1c"), 0, 0.05, 0);
    item.addPart(box(scene, "carrotLeaves", 0.06, 0.05, 0.1), green, 0, 0.05, 0.2);
    return item;
  }
  if (kind === "tomato") {
    const item = new Item(scene, { name, shape: { kind: "sphere", diameter: 0.2 }, mass: 0.2, tags }, x, z);
    item.addPart(MeshBuilder.CreateSphere("tomatoBody", { diameter: 0.2, segments: 8 }, scene), material(scene, "dtVegTomato", "#d83a2e"), 0, 0.1, 0);
    item.addPart(box(scene, "tomatoStem", 0.05, 0.03, 0.05), green, 0, 0.2, 0);
    return item;
  }
  if (kind === "cabbage") {
    const item = new Item(scene, { name, shape: { kind: "sphere", diameter: 0.3 }, mass: 0.3, tags }, x, z);
    item.addPart(MeshBuilder.CreateSphere("cabbageBody", { diameter: 0.3, segments: 8 }, scene), material(scene, "dtVegCabbage", "#86d36a"), 0, 0.15, 0);
    return item;
  }
  const item = new Item(scene, { name, shape: { kind: "box", width: 0.14, height: 0.14, depth: 0.32 }, mass: 0.25, tags }, x, z);
  const body = MeshBuilder.CreateSphere("eggplantBody", { diameter: 1, segments: 8 }, scene);
  body.scaling.set(0.14, 0.14, 0.32);
  item.addPart(body, material(scene, "dtVegEggplant", "#5b2a7a"), 0, 0.07, 0);
  item.addPart(box(scene, "eggplantCap", 0.08, 0.06, 0.05), green, 0, 0.07, 0.17);
  return item;
}

// ---------------------------------------------------------------------------------------------
// 3. Traffic Controller
// ---------------------------------------------------------------------------------------------

function installTrafficController(ctx: GameContext, time: { now: number }, walkers: Walker[]): void {
  const id = "downtown_trafficController";
  const { goose, tasks } = ctx;
  const c = DT.crosswalk;

  const onCrosswalk = (x: number, z: number): boolean => x > c.minX - 2.5 && x < c.maxX + 2.5 && Math.abs(z - c.z) < c.maxZ - c.minZ + 0.5;

  const turnBack = (w: Walker): void => {
    const target = w.target;
    w.target = w.prev; // go back where we came from, then walk the route the other way round
    w.prev = target;
    w.dir = w.dir === 1 ? -1 : 1;
    w.wait = 1.5;
    w.lastTurnBack = time.now;
    w.human.blockedTime = 0;
    w.human.say("Hmph. I'll... take the long way.", 3);
    tasks.progress(id, 1, w.human);
    ctx.chaos.add(10, "Crosswalk boss");
  };

  // A walker who is in the middle of crossing and whose way is blocked by the goose gives up
  ctx.onUpdate.add(() => {
    if (tasks.isDone(id)) return;
    const gp = goose.position;
    if (!onCrosswalk(gp.x, gp.z)) return;
    for (const w of walkers) {
      if (w.wait > 0 || time.now - w.lastTurnBack < TURN_BACK_COOLDOWN || !w.human.isCalm || !isCrossingLeg(w)) continue;
      if (w.human.blockedTime > BLOCKED_TURN_BACK) turnBack(w);
    }
  });

  // Or you honk at someone who is about to cross
  goose.onHonk.add((position) => {
    if (tasks.isDone(id) || !onCrosswalk(position.x, position.z)) return;
    for (const w of walkers) {
      const h = w.human;
      if (time.now - w.lastTurnBack < TURN_BACK_COOLDOWN || !isCrossingLeg(w) || h.hidden || h.culled) continue;
      const dx = Math.max(c.minX - h.position.x, 0, h.position.x - c.maxX);
      const dz = Math.max(c.minZ - h.position.z, 0, h.position.z - c.maxZ);
      if (Math.hypot(dx, dz) > HONK_CROSSWALK_RANGE || dist2d(h.position.x, h.position.z, position.x, position.z) > 10) continue;
      turnBack(w);
      h.calmDown();
      return; // one person per honk is enough
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 4. Garbage Explosion
// ---------------------------------------------------------------------------------------------

function installGarbageExplosion(ctx: GameContext): void {
  const id = "downtown_garbageExplosion";
  const { scene, goose, tasks } = ctx;
  const spots: [number, number][] = [[59.3, 9], [59.3, -5], [59.3, -20], [72.8, 9], [72.8, -8], [72.8, -20]];
  const bins: Item[] = [];
  const dark = material(scene, "dtBin", "#3a5a48");
  const lid = material(scene, "dtBinLid", "#26382d");

  spots.forEach(([x, z], i) => {
    const bin = new Item(scene, { name: `downtown_bin${i}`, shape: { kind: "cylinder", diameter: 0.6, height: 0.9 }, mass: 3, friction: 0.5, tags: ["bin"] }, x, z);
    bin.addPart(MeshBuilder.CreateCylinder("binBody", { diameterTop: 0.62, diameterBottom: 0.5, height: 0.85, tessellation: 12 }, scene), dark, 0, 0.425, 0);
    bin.addPart(MeshBuilder.CreateCylinder("binLid", { diameter: 0.68, height: 0.08, tessellation: 12 }, scene), lid, 0, 0.88, 0);
    ctx.addItem(bin);
    bins.push(bin);
  });

  const hitAt = new Map<Item, number>(); // performance.now() of our last kick
  const spilled = new Set<Item>();
  const litterColors = ["#f4f1e6", "#c9d3d8", "#e8c53a", "#7aa86a", "#d65a4a"];
  let clock = 0;

  // Litter is made only when a bin tips over, so a quiet street costs nothing.
  const spill = (bin: Item): void => {
    spilled.add(bin);
    const p = bin.position;
    for (let i = 0; i < 6; i++) {
      const piece = box(scene, "litter", 0.12 + Math.random() * 0.12, 0.04, 0.1 + Math.random() * 0.12);
      piece.material = material(scene, `dtLitter${i % litterColors.length}`, litterColors[i % litterColors.length]);
      const angle = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 1.2;
      piece.position.set(p.x + Math.cos(angle) * r, 0.03, p.z + Math.sin(angle) * r);
      piece.rotation.y = Math.random() * Math.PI;
      piece.isPickable = false;
    }
    ctx.chaos.add(10, "Trash everywhere!");
    ctx.audio.playCrash();
  };

  ctx.onUpdate.add((dt) => {
    clock += dt;
    const gp = goose.position;
    const yaw = goose.root.rotation.y;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const fast = goose.speed > BIN_HIT_SPEED && gp.y < 0.8;
    let tipped = 0;

    for (const bin of bins) {
      // Running into it at speed: knock it over (the goose's normal push only slides it)
      if (fast && !bin.held && clock - (hitAt.get(bin) ?? -99) > 1) {
        const dx = bin.position.x - gp.x;
        const dz = bin.position.z - gp.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.01 && d < 0.4 + bin.radius + 0.35 && (dx * fx + dz * fz) / d > 0.5) {
          hitAt.set(bin, clock);
          bin.kick(fx * 3.5, 2.8, fz * 3.5);
          // Spin it about the axis that tips it away from the goose
          bin.root.physicsBody?.setAngularVelocity(new Vector3(fz * 6, 0, -fx * 6));
        }
      }

      // Tipped over = its up-vector tilts a lot (y part of the rotated up-vector is 1 - 2(x^2 + z^2))
      const q = bin.root.rotationQuaternion;
      if (!q) continue;
      const up = 1 - 2 * (q.x * q.x + q.z * q.z);
      if (up < BIN_TILTED) {
        tipped++;
        if (!spilled.has(bin) && (hitAt.has(bin) || bin.lastPushedAt > 0)) spill(bin);
      }
    }
    if (!tasks.isDone(id)) {
      const count = bins.filter((bin) => spilled.has(bin)).length;
      if (count > 0 || tipped > 0) tasks.setProgress(id, count);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 5. Shopping Cart Thief
// ---------------------------------------------------------------------------------------------

function installCartThief(ctx: GameContext, shopper: Human): void {
  const id = "downtown_cartThief";
  const { scene, tasks } = ctx;
  const metal = material(scene, "dtCartMetal", "#a9b2bb");
  const handle = material(scene, "dtCartHandle", "#d8452f");
  const carts: Item[] = [];
  const park = DT.cartPark;

  for (let i = 0; i < 5; i++) {
    const x = park.x + 1.6;
    const z = park.z - 4 + i * 2;
    const cart = new Item(scene, { name: `downtown_cart${i}`, shape: { kind: "box", width: 0.6, height: 0.9, depth: 1.0 }, mass: 2, friction: 0.25, tags: ["cart"] }, x, z);
    cart.addPart(box(scene, "cartBasket", 0.55, 0.35, 0.8), metal, 0, 0.62, 0.08);
    cart.addPart(box(scene, "cartBase", 0.5, 0.08, 0.9), metal, 0, 0.15, 0);
    cart.addPart(box(scene, "cartHandle", 0.58, 0.05, 0.05), handle, 0, 0.98, -0.45);
    ctx.addItem(cart);
    carts.push(cart);
  }

  let lastYell = -99;
  let clock = 0;
  ctx.onUpdate.add((dt) => {
    clock += dt;
    const now = performance.now();
    for (const cart of carts) {
      if (cart.held) continue;
      const away = dist2d(cart.position.x, cart.position.z, park.x, park.z);
      // The goose has to have pushed it (a cart that only rolled by itself, or a teleported one, does not count)
      if (!tasks.isDone(id) && cart.lastPushedAt > 0 && away >= CART_PUSH_DISTANCE) {
        tasks.complete(id, shopper);
        shopper.say("My cart! Come back!", 3);
      }
      // The shopper notices a cart being driven off
      if (away > 10 && now - cart.lastPushedAt < 800 && shopper.isCalm && shopper.seesGoose && clock - lastYell > 12) {
        lastYell = clock;
        shopper.say("Hey! That's the store's cart!", 3);
        shopper.startChase();
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 6. Phone Snatcher
// ---------------------------------------------------------------------------------------------

function installPhoneSnatcher(ctx: GameContext, person: Human, phone: Item): void {
  const id = "downtown_phoneSnatcher";
  const { goose, tasks } = ctx;
  const head = person.root.getChildTransformNodes(false, (n) => n.name === "head")[0];

  // Human.holdItem already makes the person chase when the phone is taken
  phone.onSnatched.add(() => {
    person.say("MY PHONE!!", 3);
    if (person.behavior) person.behavior = { update: person.behavior.update, ignoresGoose: false };
    if (head) head.rotation.x = 0;
    ctx.chaos.add(10, "Phone snatched");
  });

  ctx.onUpdate.add(() => {
    if (tasks.isDone(id) || goose.carriedItem !== phone) return;
    if (person.gooseDistance >= PHONE_DISTANCE) tasks.complete(id, person);
  });
}

// ---------------------------------------------------------------------------------------------
// 7. Fire Alarm Goose
// ---------------------------------------------------------------------------------------------

type WorkerMode = "inside" | "evacuate" | "wait" | "return";

function installFireAlarm(ctx: GameContext, workers: Human[]): void {
  const id = "downtown_fireAlarm";
  const { scene, tasks } = ctx;
  const a = DT.alarmBox;
  const door = DT.towerDoor;

  // The handle: a small item attached to the wall at the alarm box
  const anchor = new TransformNode("downtown_alarmAnchor", scene);
  anchor.position.set(a.x - 0.06, a.y, a.z);
  const handle = new Item(scene, { name: "downtown_alarmHandle", shape: { kind: "box", width: 0.04, height: 0.1, depth: 0.16 }, mass: 0.2, tags: ["alarm"] }, a.x, a.z);
  handle.addPart(box(scene, "alarmLever", 0.03, 0.08, 0.15), material(scene, "dtAlarmLever", "#f0d02a"), 0, 0.04, 0);
  handle.addPart(box(scene, "alarmKnob", 0.05, 0.05, 0.05), material(scene, "dtAlarmKnob", "#222222"), -0.02, 0.04, 0);
  ctx.addItem(handle);
  const attachHandle = (): void => handle.attach({ name: "downtown_fireAlarm" }, anchor, 0, 0, 0);
  attachHandle();

  // The flashing red light on the box (and one on the tower roof)
  const lightMat = new StandardMaterial("dtAlarmLight", scene);
  lightMat.diffuseColor = Color3.Black();
  lightMat.specularColor = Color3.Black();
  lightMat.emissiveColor = new Color3(0.25, 0.02, 0.02);
  const lights: Mesh[] = [];
  for (const [x, y, z, size] of [[a.x - 0.1, a.y + 0.55, a.z, 0.22], [DT.tower.x, DT.tower.h + 1.2, DT.tower.z - 3, 0.8]]) {
    const light = MeshBuilder.CreateSphere("downtown_alarmLight", { diameter: size, segments: 6 }, scene);
    light.material = lightMat;
    light.position.set(x, y, z);
    light.isPickable = false;
    lights.push(light);
  }

  const modes: WorkerMode[] = workers.map(() => "inside");
  const released: boolean[] = workers.map(() => false);
  const assembly = (i: number) => ({ x: DT.assembly.x + (i - 1) * 1.6, z: DT.assembly.z + (i % 2 === 0 ? -1.2 : 1.4) });
  const insideSpot = (i: number) => ({ x: 92, z: 34 + i * 2 });
  let active = false;
  let alarmTime = 0;
  let calmed = false; // the 60 seconds are over: workers go back and the handle goes back

  workers.forEach((w, i) => {
    w.behavior = {
      update(h, dt) {
        const mode = modes[i];
        if (mode === "inside") {
          h.stop();
        } else if (mode === "evacuate") {
          const spot = assembly(i);
          if (h.moveTo(spot.x, spot.z, dt, 3.8) < 0.7) modes[i] = "wait";
        } else if (mode === "wait") {
          h.stop();
          h.face(door.x, door.z, dt);
        } else {
          // Back to the door, then inside
          if (h.moveTo(door.x - 1.0, door.z, dt, 2.2) < 0.8) {
            h.teleport(insideSpot(i).x, insideSpot(i).z);
            h.setHidden(true);
            modes[i] = "inside";
            released[i] = false;
          }
        }
      },
    };
  });

  const trigger = (): void => {
    if (active) return;
    active = true;
    calmed = false;
    alarmTime = 0;
    released.fill(false);
    ctx.chaos.add(25, "Fire alarm!");
    ctx.audio.playAlarmBell(6);
    ctx.popup("RING RING RING! The fire alarm!");
    // Everyone nearby (not the workers, not the officer) runs away from the box
    for (const h of ctx.humans) {
      if (h.hidden || workers.includes(h) || h.name === "downtown_officer") continue;
      if (dist2d(h.position.x, h.position.z, a.x, a.z) < ALARM_FLEE_RANGE) {
        h.say("FIRE?!", 2.5);
        h.scare(a.x, a.z, 4);
      }
    }
  };
  handle.onSnatched.add(trigger);
  ctx.facts.fireAlarmActive = () => active && !calmed;

  let flash = 0;
  ctx.onUpdate.add((dt) => {
    // The light blinks while the alarm rings
    if (active && !calmed) {
      flash += dt;
      lightMat.emissiveColor.set(Math.floor(flash * 4) % 2 === 0 ? 1 : 0.15, 0.02, 0.02);
    } else if (lightMat.emissiveColor.r !== 0.25) {
      lightMat.emissiveColor.set(0.25, 0.02, 0.02);
    }
    if (!active) return;
    alarmTime += dt;

    // The workers come out one after the other
    workers.forEach((w, i) => {
      if (released[i] || calmed || alarmTime < 0.3 + i * 0.8) return;
      released[i] = true;
      const spot = assembly(i);
      w.teleport(door.x - 1.6, door.z + (i - 1) * 0.9);
      w.setHidden(false);
      modes[i] = "evacuate";
      w.say(["FIRE?!", "Everybody out!", "Is it a drill?!"][i % 3], 3);
      // Wave arms and run for a moment, towards the assembly point
      const dx = spot.x - w.position.x;
      const dz = spot.z - w.position.z;
      const len = Math.hypot(dx, dz) || 1;
      w.scare(w.position.x - (dx / len) * 4, w.position.z - (dz / len) * 4, 1.2);
    });

    if (!tasks.isDone(id)) {
      const out = workers.filter((w) => !w.hidden && dist2d(w.position.x, w.position.z, door.x, door.z) > 5).length;
      if (out >= 2) tasks.complete(id, null);
    }

    // After a minute things calm down
    if (!calmed && alarmTime >= ALARM_SECONDS) {
      calmed = true;
      workers.forEach((w, i) => {
        if (!w.hidden) modes[i] = "return";
      });
    }
    if (calmed) {
      // The handle goes back on the wall once the goose is not carrying it
      if (!handle.held && !handle.attachedTo) attachHandle();
      if (handle.attachedTo && modes.every((mode) => mode === "inside")) active = false;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// 8. The Fake Police Goose
// ---------------------------------------------------------------------------------------------

function installFakePolice(ctx: GameContext, time: { now: number }, officer: Human): void {
  const id = "downtown_fakePolice";
  const { scene, goose, tasks } = ctx;
  const d = DT.policeDesk;

  // The spare police hat on the desk. Tagged "policeHat", not "hat", so it is not a normal hat.
  const hat = new Item(scene, { name: "downtown_policeHat", shape: { kind: "cylinder", diameter: 0.4, height: 0.18 }, mass: 0.3, tags: ["policeHat"] }, d.x, d.z);
  const blue = material(scene, "dtCapBlue", "#1b2c55");
  hat.addPart(MeshBuilder.CreateCylinder("policeHatCrown", { diameter: 0.34, height: 0.15, tessellation: 12 }, scene), blue, 0, 0.09, 0);
  hat.addPart(box(scene, "policeHatPeak", 0.3, 0.02, 0.16), material(scene, "dtHatBlack", "#1c1c20"), 0, 0.02, 0.19);
  hat.addPart(box(scene, "policeHatBadge", 0.07, 0.07, 0.02), material(scene, "dtBadgeGold", "#e8b923"), 0, 0.1, 0.17);
  ctx.addItem(hat);
  placeOnTop(hat, d.x, d.top, d.z);

  const isWearingPoliceHat = (): boolean => !!goose.wornItem?.hasTag("policeHat");

  // Picking it up puts it on
  goose.onGrab.add((item) => {
    if (item.hasTag("policeHat")) goose.wear();
  });
  // Getting caught knocks it off
  goose.onCaught.add(() => {
    if (isWearingPoliceHat()) goose.takeOff();
  });

  // People put their hands up for a few seconds. They stand still: we swap their behavior for a frozen one.
  // (The frozen behavior ends itself: somebody else, like the story, may have borrowed the person meanwhile and given it back.)
  const freeze = (entry: { until: number; saved: HumanBehavior | null }): HumanBehavior => ({
    ignoresGoose: true,
    update(h) {
      h.stop();
      h.pose = "handsUp";
      if (time.now < entry.until) return;
      h.behavior = entry.saved;
      h.pose = "stand";
    },
  });
  const handsUp = new Map<Human, { until: number; saved: HumanBehavior | null; frozen: HumanBehavior | null }>();
  const seen = new Set<Human>();

  goose.onHonk.add((position) => {
    if (!isWearingPoliceHat()) return;
    for (const h of ctx.humans) {
      if (h === officer || h.hidden || h.culled) continue;
      if (h.state === "chase" || h.state === "flee" || h.state === "giveup") continue;
      if (dist2d(h.position.x, h.position.z, position.x, position.z) > POLICE_HONK_RANGE) continue;

      const entry = handsUp.get(h);
      if (entry) {
        entry.until = time.now + HANDS_UP_SECONDS;
      } else {
        h.calmDown();
        const mine = { until: time.now + HANDS_UP_SECONDS, saved: h.behavior, frozen: null as HumanBehavior | null };
        mine.frozen = freeze(mine);
        handsUp.set(h, mine);
        h.behavior = mine.frozen;
        h.pose = "handsUp";
        h.say("Yes, officer!", 3);
        ctx.chaos.add(10, "Yes, officer!");
      }
      seen.add(h);
    }
    if (seen.size > 0 && !tasks.isDone(id)) tasks.setProgress(id, seen.size, officer);
  });

  let lastShout = -99;
  ctx.onUpdate.add(() => {
    for (const [h, entry] of handsUp) {
      if (time.now < entry.until) continue;
      handsUp.delete(h);
      if (h.behavior !== entry.frozen) continue; // somebody else decides what this person does now
      h.behavior = entry.saved;
      h.pose = "stand";
    }

    // The real officer is not amused (until the prank is done: then the goose has earned the uniform, and standing still
    // next to him in it can get it promoted, see the "Promoted" ending)
    if (!tasks.isDone(id) && isWearingPoliceHat() && officer.isCalm && officer.seesGoose && officer.gooseDistance < 16 && time.now - lastShout > 8) {
      lastShout = time.now;
      officer.say("Hey! That's MY hat! Stop impersonating an officer!", 3.5);
      officer.startChase();
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Cars: two simple boxes on the road, one in each lane. They stop for people on the crosswalk and in front
// of them (the goose too) and honk. They never touch anyone: they brake long before.
// ---------------------------------------------------------------------------------------------

// The car's solid box (it faces along z): half its width and length, and its height.
const CAR_HALF_WIDTH = 1.0;
const CAR_HALF_LENGTH = 2.1;
const CAR_HEIGHT = 1.5;

interface Car {
  root: TransformNode;
  dir: 1 | -1; // +1 drives north (+z), -1 drives south
  laneX: number;
  speed: number;
  blockedFor: number; // seconds standing still because of someone
  honkCooldown: number;
  respawnIn: number; // > 0 while the car is waiting out of sight at the end of the road
}

function installCars(ctx: GameContext): void {
  const { scene, goose } = ctx;
  const road = DT.road;
  const c = DT.crosswalk;
  const carMats = ["dtCarRed", "dtCarBlue"].map((name, i) => material(scene, name, i === 0 ? "#b3392f" : "#3a5f9c"));
  const glass = material(scene, "dtCarGlass", "#bfe6f5");
  const tyre = material(scene, "dtTyre", "#1c1c1f");

  const makeCar = (colorIndex: number, laneX: number, dir: 1 | -1, startZ: number): Car => {
    const root = new TransformNode(`downtown_car${colorIndex}`, scene);
    root.position.set(laneX, 0, startZ);
    root.rotation.y = dir === 1 ? 0 : Math.PI;
    const parts: [Mesh, StandardMaterial, number, number, number][] = [
      [box(scene, "carBody", 1.9, 0.7, 4.2), carMats[colorIndex], 0, 0.6, 0],
      [box(scene, "carCabin", 1.6, 0.55, 2.1), glass, 0, 1.2, -0.2],
      [wheelsMesh("carWheels", scene, [[-0.88, 1.3], [0.88, 1.3], [-0.88, -1.3], [0.88, -1.3]], 0.56, 0.24), tyre, 0, 0.28, 0],
    ];
    for (const [mesh, mat, x, y, z] of parts) {
      mesh.material = mat;
      mesh.parent = root;
      mesh.position.set(x, y, z);
      mesh.isPickable = false;
      ctx.shadows.addShadowCaster(mesh);
    }
    return { root, dir, laneX, speed: CAR_SPEED, blockedFor: 0, honkCooldown: 0, respawnIn: 0 };
  };

  const cars = [makeCar(0, 64, -1, 30), makeCar(1, 68, 1, -20)];

  // Is anyone standing on the zebra crossing?
  const crosswalkBusy = (): boolean => {
    const busy = (x: number, z: number): boolean => x > road.minX - 1.5 && x < road.maxX + 1.5 && Math.abs(z - c.z) < 2.8;
    if (busy(goose.position.x, goose.position.z)) return true;
    for (const h of ctx.humans) if (!h.hidden && !h.culled && busy(h.position.x, h.position.z)) return true;
    return false;
  };

  ctx.onUpdate.add((dt) => {
    const busy = crosswalkBusy();
    for (const car of cars) {
      const root = car.root;

      // Waiting out of sight at the end of the road (the goose must not see it pop up)
      if (car.respawnIn > 0) {
        car.respawnIn -= dt;
        if (car.respawnIn > 0) continue;
        const startZ = car.dir === 1 ? road.minZ + 1.5 : road.maxZ - 1.5;
        if (dist2d(goose.position.x, goose.position.z, car.laneX, startZ) < 14) {
          car.respawnIn = 0.5;
          continue;
        }
        root.position.z = startZ;
        root.setEnabled(true);
        car.speed = CAR_SPEED;
      }

      const z = root.position.z;
      // Distance from the front bumper to the crosswalk
      const frontZ = z + car.dir * 2.1;
      const toCrosswalk = car.dir === 1 ? c.minZ - 0.5 - frontZ : frontZ - (c.maxZ + 0.5);
      let blockedByGoose = false;
      let blocked = busy && toCrosswalk > -0.3 && toCrosswalk < CAR_CROSSWALK_LOOK;

      // Anyone in the lane in front of the car
      const ahead = (px: number, pz: number): boolean => {
        if (Math.abs(px - car.laneX) > CAR_LANE_WIDTH) return false;
        const gap = (pz - z) * car.dir;
        return gap > -2.2 && gap < CAR_LOOK_AHEAD;
      };
      if (ahead(goose.position.x, goose.position.z)) {
        blocked = true;
        blockedByGoose = true;
      }
      if (!blocked) {
        for (const h of ctx.humans) {
          if (!h.hidden && !h.culled && ahead(h.position.x, h.position.z)) {
            blocked = true;
            break;
          }
        }
      }

      const target = blocked ? 0 : CAR_SPEED;
      car.speed += (target - car.speed) * Math.min(1, dt * 8);
      root.position.z += car.dir * car.speed * dt;

      // Cars are solid: the goose (and anyone else) can't walk through them. They're axis-aligned boxes.
      if (root.isEnabled()) {
        const keepOut = (p: { x: number; y: number; z: number }, radius: number): void => {
          if (p.y > CAR_HEIGHT) return;
          const dx = p.x - root.position.x;
          const dz = p.z - root.position.z;
          const overlapX = CAR_HALF_WIDTH + radius - Math.abs(dx);
          const overlapZ = CAR_HALF_LENGTH + radius - Math.abs(dz);
          if (overlapX <= 0 || overlapZ <= 0) return;
          // Push out along the side that needs the smallest move.
          if (overlapX < overlapZ) p.x += Math.sign(dx || 1) * overlapX;
          else p.z += Math.sign(dz || 1) * overlapZ;
        };
        keepOut(goose.position, 0.4);
        for (const h of ctx.humans) if (!h.hidden && !h.culled) keepOut(h.position, 0.35);
      }

      car.honkCooldown = Math.max(0, car.honkCooldown - dt);
      car.blockedFor = blocked && car.speed < 0.5 ? car.blockedFor + dt : 0;
      if (blockedByGoose && car.blockedFor > 0.6 && car.honkCooldown <= 0) {
        car.honkCooldown = 6;
        ctx.labels.say(root, "BEEEP BEEP!", 1.8, 2.4);
        ctx.chaos.add(10, "Traffic jam");
        ctx.audio.playCarHorn();
      } else if (blocked && car.blockedFor > 2 && car.honkCooldown <= 0) {
        car.honkCooldown = 8;
        ctx.labels.say(root, "Beep!", 1.2, 2.4);
        ctx.audio.playCarHorn();
      }

      // At the end of the road the car vanishes and comes back at the other end after a moment
      if (root.position.z < road.minZ - 2 || root.position.z > road.maxZ + 2) {
        root.setEnabled(false);
        car.respawnIn = 2 + Math.random() * 3;
      }
    }
  });
}
