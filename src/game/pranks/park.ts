import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Item, ItemShape } from "../../entities/Item";
import type { Human, HumanBehavior } from "../../entities/Human";
import { flatMaterial } from "../../utils/materials";
import type { GameContext } from "../GameContext";
import { BEDS, BENCHES, FOUNTAIN, PICNIC, PLINTH, Seat, parkFlowers } from "../../world/districts/Park";
import { roundedBox } from "../../utils/shapes";

// Fountain Park: lunch on the benches, a picnic, a statue, flower beds, a fountain and a wedding.
// People: 3 bench sitters, 2 picnickers, a stroller, the bride, the groom, the officiant and the gardener (10).

const BENCH_HONK_RANGE = 4; // a honk this close makes a sitter leave
const BENCH_HARASS_RANGE = 1.6; // standing this close for HARASS_TIME also makes them leave
const HARASS_TIME = 5;
const AWAY_TIME = 30; // seconds a scared sitter stays away from the bench

const SANDWICH_ESCAPE = 15; // meters between the thief and the victim

const FRIEND_RANGE = 2.5; // the goose must be this close to the food holder...
const FRIEND_TIME = 4; // ...for this many seconds
const FRIEND_WINDOW = 8; // then the food must be stolen within this time
const FRIEND_AURA = 7.5; // within this range a gentle goose does not worry people who hold food
const CALM_CAP = 0.2; // suspicion is kept below this while someone is being friendly (it starts to matter at 0.3)

const PICNIC_KICK_RANGE = 1.6; // a running goose this close to a picnic item knocks it
const PICNIC_RUN_SPEED = 5;
const PICNIC_MOVED = 1.5; // an item counts as scattered when it ends this far from its start
const PICNIC_RECENT_MS = 20000; // ...and the goose touched it this recently
const PICNIC_RESET_AFTER = 25; // seconds with the goose away before the picnic is laid out again

const STATUE_TIME = 10;
const STATUE_WATCH_RANGE = 8;
const STATUE_STILL_SPEED = 0.3;

const SPLASH_RANGE = 6;
const FLOWER_TRAMPLE_RADIUS = 0.6;

const CEREMONY_TIME = 50; // the wedding repeats: 50 s ceremony, then a 15 s break
const WEDDING_CYCLE = 65;
const ALTAR = { x: 0, z: -97.2 }; // where the couple stands
const ALTAR_HONK_RANGE = 3.5;

// ---------- Small helpers ----------

const materials = new Map<string, ReturnType<typeof flatMaterial>>();
function mat(scene: Scene, name: string, hex: string) {
  let m = materials.get(name);
  if (!m) {
    m = flatMaterial(scene, name, hex);
    materials.set(name, m);
  }
  return m;
}

// Builds an item from a few boxes/cylinders. `parts` are [mesh, material, x, y, z] relative to the item's bottom.
function makeItem(ctx: GameContext, name: string, shape: ItemShape, mass: number, tags: string[], x: number, z: number, build: (item: Item, scene: Scene) => void): Item {
  const item = new Item(ctx.scene, { name, shape, mass, tags, friction: 0.5 }, x, z);
  build(item, ctx.scene);
  return ctx.addItem(item);
}

const box = (scene: Scene, w: number, h: number, d: number) => roundedBox("part", { width: w, height: h, depth: d }, scene);
const ball = (scene: Scene, diameter: number) => MeshBuilder.CreateSphere("part", { diameter, segments: 8 }, scene);
const can = (scene: Scene, diameter: number, h: number, top = diameter) => MeshBuilder.CreateCylinder("part", { diameterTop: top, diameterBottom: diameter, height: h, tessellation: 14 }, scene);

function sandwich(ctx: GameContext, name: string, x: number, z: number): Item {
  return makeItem(ctx, name, { kind: "box", width: 0.3, height: 0.13, depth: 0.25 }, 0.3, ["food"], x, z, (item, s) => {
    const bread = mat(s, "parkBread", "#e3b878");
    item.addPart(box(s, 0.3, 0.04, 0.25), bread, 0, 0.02, 0);
    item.addPart(box(s, 0.28, 0.05, 0.23), mat(s, "parkLettuce", "#7ac15a"), 0, 0.065, 0);
    item.addPart(box(s, 0.3, 0.04, 0.25), bread, 0, 0.11, 0);
  });
}

function apple(ctx: GameContext, name: string, x: number, z: number): Item {
  return makeItem(ctx, name, { kind: "sphere", diameter: 0.28 }, 0.2, ["food"], x, z, (item, s) => {
    item.addPart(ball(s, 0.28), mat(s, "parkAppleRed", "#d63a3a"), 0, 0.14, 0);
    item.addPart(box(s, 0.03, 0.08, 0.03), mat(s, "parkStem", "#5a3a1e"), 0, 0.3, 0);
  });
}

function wrap(ctx: GameContext, name: string, x: number, z: number): Item {
  return makeItem(ctx, name, { kind: "box", width: 0.34, height: 0.12, depth: 0.14 }, 0.3, ["food"], x, z, (item, s) => {
    item.addPart(box(s, 0.34, 0.1, 0.12), mat(s, "parkWrap", "#e9d9a8"), 0, 0.06, 0);
    item.addPart(box(s, 0.12, 0.11, 0.13), mat(s, "parkWrapGreen", "#5fa84a"), 0.15, 0.06, 0);
  });
}

function hat(ctx: GameContext, name: string, x: number, z: number, crownHex: string, tall: boolean): Item {
  return makeItem(ctx, name, { kind: "cylinder", diameter: 0.45, height: 0.22 }, 0.3, ["hat"], x, z, (item, s) => {
    const color = mat(s, `park${name}`, crownHex);
    item.addPart(can(s, 0.5, 0.03), color, 0, 0.015, 0);
    item.addPart(can(s, 0.3, tall ? 0.34 : 0.17), color, 0, tall ? 0.2 : 0.115, 0);
  });
}

// ---------- Sitting people ----------

// Sits on a seat when calm, walks back to it after being scared or chasing. The seat itself is solid, so the person
// walks to a spot in front of it first (`seat.frontX/frontZ`) and then "sits" by being placed on it.
class SeatBehavior implements HumanBehavior {
  seated = false;
  awayUntil = 0; // game time until which this person stays away (0 = come back right away)
  private stuckTime = 0;
  private lastDistance = Infinity;

  constructor(
    private seat: Seat,
    private clock: { time: number },
  ) {}

  update(h: Human, dt: number): void {
    if (this.seated && h.pose !== "sit") this.seated = false; // something else made them stand (a chase)
    if (this.seated) {
      h.stop();
      return;
    }
    if (this.clock.time < this.awayUntil) {
      h.stop();
      this.stuckTime = 0;
      return;
    }

    const distance = h.moveTo(this.seat.frontX, this.seat.frontZ, dt);
    if (distance < 0.3) {
      this.sit(h);
      return;
    }
    // People have no path finding. If a tree gets in the way for a while, they pop back to the seat once nobody is watching.
    this.stuckTime = distance > this.lastDistance - 0.02 * dt * 60 ? this.stuckTime + dt : 0;
    this.lastDistance = distance;
    if (this.stuckTime > 4 && h.gooseDistance > 12) {
      h.teleport(this.seat.frontX, this.seat.frontZ);
      this.stuckTime = 0;
    }
  }

  sit(h: Human): void {
    h.teleport(this.seat.x, this.seat.z);
    h.root.rotation.y = this.seat.yaw;
    h.pose = "sit";
    h.stop();
    this.seated = true;
    this.lastDistance = Infinity;
  }

  standUp(h: Human): void {
    if (!this.seated) return;
    this.seated = false;
    h.pose = "stand";
    h.teleport(this.seat.frontX, this.seat.frontZ);
  }
}

// Walks around the fountain in a big circle.
class StrollBehavior implements HumanBehavior {
  private next = 0;
  private points: { x: number; z: number }[] = [];

  constructor(radius: number, count: number) {
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * 0.5 + (i / count) * Math.PI * 2;
      this.points.push({ x: FOUNTAIN.x + Math.cos(angle) * radius, z: FOUNTAIN.z + Math.sin(angle) * radius });
    }
  }

  update(h: Human, dt: number): void {
    const target = this.points[this.next];
    if (h.moveTo(target.x, target.z, dt) < 0.8) this.next = (this.next + 1) % this.points.length;
  }
}

interface WeddingSpot {
  x: number;
  z: number;
  lookX: number;
  lookZ: number;
}

// The couple and the officiant stand at the arch during the ceremony and mingle during the break.
class WeddingBehavior implements HumanBehavior {
  constructor(
    private ceremony: WeddingSpot,
    private mingle: WeddingSpot,
    private isCeremony: () => boolean,
  ) {}

  update(h: Human, dt: number): void {
    const spot = this.isCeremony() ? this.ceremony : this.mingle;
    const dx = spot.x - h.position.x;
    const dz = spot.z - h.position.z;
    if (Math.hypot(dx, dz) < 0.2) {
      h.stop();
      h.face(spot.lookX, spot.lookZ, dt);
    } else {
      h.moveTo(spot.x, spot.z, dt);
    }
  }
}

// ---------- The splash (pooled: nothing is created while playing) ----------

const SPLASH_DROPS = 14;
const SPLASH_TIME = 0.9;

function createSplash(ctx: GameContext) {
  const scene = ctx.scene;
  const drops = MeshBuilder.CreateSphere("park_splashDrops", { diameter: 0.14, segments: 4 }, scene);
  drops.material = mat(scene, "parkDrop", "#bfe6ff");
  drops.isPickable = false;
  drops.alwaysSelectAsActiveMesh = true; // the bounds are not kept up to date for moving droplets
  const matrices = new Float32Array(16 * SPLASH_DROPS);
  for (let i = 0; i < SPLASH_DROPS; i++) matrices[i * 16] = matrices[i * 16 + 5] = matrices[i * 16 + 10] = matrices[i * 16 + 15] = 1;
  drops.thinInstanceSetBuffer("matrix", matrices, 16, false);

  const ring = MeshBuilder.CreateTorus("park_splashRing", { diameter: 1, thickness: 0.07, tessellation: 24 }, scene);
  ring.material = mat(scene, "parkDrop", "#bfe6ff");
  ring.isPickable = false;

  const vx = new Float32Array(SPLASH_DROPS);
  const vy = new Float32Array(SPLASH_DROPS);
  const vz = new Float32Array(SPLASH_DROPS);
  let time = SPLASH_TIME;
  drops.setEnabled(false);
  ring.setEnabled(false);

  ctx.onUpdate.add((dt) => {
    if (time >= SPLASH_TIME) return;
    time += dt;
    if (time >= SPLASH_TIME) {
      drops.setEnabled(false);
      ring.setEnabled(false);
      return;
    }
    for (let i = 0; i < SPLASH_DROPS; i++) {
      vy[i] -= 14 * dt;
      matrices[i * 16 + 12] += vx[i] * dt;
      matrices[i * 16 + 13] = Math.max(0.28, matrices[i * 16 + 13] + vy[i] * dt);
      matrices[i * 16 + 14] += vz[i] * dt;
    }
    drops.thinInstanceBufferUpdated("matrix");
    const t = time / SPLASH_TIME;
    ring.scaling.set(0.5 + t * 6, 1, 0.5 + t * 6);
    ring.visibility = 1 - t;
  });

  return {
    play(x: number, z: number): void {
      time = 0;
      for (let i = 0; i < SPLASH_DROPS; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.2 + Math.random() * 2;
        vx[i] = Math.cos(angle) * speed;
        vz[i] = Math.sin(angle) * speed;
        vy[i] = 3 + Math.random() * 3;
        matrices[i * 16 + 12] = x;
        matrices[i * 16 + 13] = 0.4;
        matrices[i * 16 + 14] = z;
      }
      drops.thinInstanceBufferUpdated("matrix");
      ring.position.set(x, FOUNTAIN.waterHeight + 0.03, z);
      ring.scaling.set(0.5, 1, 0.5);
      ring.visibility = 1;
      drops.setEnabled(true);
      ring.setEnabled(true);
    },
  };
}

// ---------- The module ----------

export function install(ctx: GameContext): void {
  const { goose, tasks, scene } = ctx;

  // Game time in seconds (only counts while playing). Added first, so every other update sees the new time.
  const clock = { time: 0 };
  ctx.onUpdate.add((dt) => {
    clock.time += dt;
  });

  const dist = (h: Human): number => h.gooseDistance;
  const person = (name: string, label: string, shirt: string, pants: string, hair: string, x: number, z: number, extra: { wander?: number; walkSpeed?: number; owned?: Item | null } = {}): Human =>
    ctx.addHuman({ name, label, shirt, pants, hair, x, z, wanderRadius: extra.wander ?? 3, ownedItem: extra.owned ?? null, walkSpeed: extra.walkSpeed });

  // ===== Bench sitters (each eats lunch) =====
  const lunches = [
    { name: "park_lunchLou", label: "Lou", shirt: "#4a7fb5", pants: "#3a3a4a", hair: "#2b1d12", food: (x: number, z: number) => sandwich(ctx, "park_lunchSandwich", x, z) },
    { name: "park_lunchMia", label: "Mia", shirt: "#c45a8a", pants: "#2f3f5f", hair: "#8a4a1f", food: (x: number, z: number) => apple(ctx, "park_lunchApple", x, z) },
    { name: "park_lunchRay", label: "Ray", shirt: "#d9a03a", pants: "#4a4a52", hair: "#9a9a9a", food: (x: number, z: number) => wrap(ctx, "park_lunchWrap", x, z) },
  ];
  interface Sitter {
    human: Human;
    behavior: SeatBehavior;
    food: Item;
    harass: number;
    benchId: string;
  }
  const sitters: Sitter[] = [];
  BENCHES.filter((bench) => bench.sitter).forEach((bench, i) => {
    const spec = lunches[i];
    const human = person(spec.name, spec.label, spec.shirt, spec.pants, spec.hair, bench.seat.frontX, bench.seat.frontZ);
    const food = spec.food(bench.x, bench.z);
    human.holdItem(food, "hand");
    const behavior = new SeatBehavior(bench.seat, clock);
    human.behavior = behavior;
    behavior.sit(human);
    sitters.push({ human, behavior, food, harass: 0, benchId: bench.id });
  });
  const seated = (s: Sitter) => s.behavior.seated && s.human.pose === "sit";

  // ===== The picnic couple =====
  const picnicker1 = person("park_picnicPam", "Pam", "#e0734a", "#3d4a6b", "#5a3a1f", PICNIC.seats[0].frontX, PICNIC.seats[0].frontZ);
  const picnicker2 = person("park_picnicPete", "Pete", "#3f8f6b", "#5a5a3a", "#2a2a2a", PICNIC.seats[1].frontX, PICNIC.seats[1].frontZ);
  const picnickers = [picnicker1, picnicker2];
  PICNIC.seats.forEach((seat, i) => {
    const behavior = new SeatBehavior(seat, clock);
    picnickers[i].behavior = behavior;
    behavior.sit(picnickers[i]);
  });

  // ===== The stroller =====
  const stroller = person("park_stroller", "Mr. Walker", "#7a6bb5", "#4a4a4a", "#c8c8c8", FOUNTAIN.x, FOUNTAIN.z + 10.5, { walkSpeed: 1.3 });
  stroller.behavior = new StrollBehavior(10.5, 10);

  // ===== The wedding party =====
  let weddingTime = 0;
  const isCeremony = () => weddingTime % WEDDING_CYCLE < CEREMONY_TIME;
  const bride = person("park_bride", "Bella the Bride", "#fbf8f0", "#f4f1e8", "#6b3b1c", 0.65, -95.6);
  const groom = person("park_groom", "Greg the Groom", "#25252d", "#1c1c24", "#2a1a10", -0.65, -95.6);
  const officiant = person("park_officiant", "Reverend Rowan", "#6a4a8c", "#4a3466", "#d8d8d8", 0, -97.4);
  groom.holdItem(hat(ctx, "park_topHat", -0.65, -95.6, "#1c1c24", true), "head");
  bride.behavior = new WeddingBehavior({ x: 0.65, z: -95.6, lookX: 0, lookZ: -98 }, { x: 6.8, z: -93, lookX: -6.8, lookZ: -93 }, isCeremony);
  groom.behavior = new WeddingBehavior({ x: -0.65, z: -95.6, lookX: 0, lookZ: -98 }, { x: -6.8, z: -93, lookX: 6.8, lookZ: -93 }, isCeremony);
  officiant.behavior = new WeddingBehavior({ x: 0, z: -97.4, lookX: 0, lookZ: -80 }, { x: 6, z: -99, lookX: 6, lookZ: -90 }, isCeremony);
  bride.root.rotation.y = Math.PI;
  groom.root.rotation.y = Math.PI;
  officiant.root.rotation.y = 0;

  // Where the seated guests' voices come from (the guests are decoration, so they cannot be Humans)
  const guestVoices = [[-3.6, -87.5], [3.6, -85], [-2.7, -90], [2.7, -82.5]].map(([x, z], i) => {
    const node = new TransformNode(`park_guestVoice${i}`, scene);
    node.position.set(x, 0, z);
    return node;
  });

  // ===== The gardener =====
  const wateringCan = makeItem(ctx, "park_wateringCan", { kind: "box", width: 0.26, height: 0.24, depth: 0.4 }, 0.6, ["tool"], 8, -29, (item, s) => {
    const green = mat(s, "parkCanGreen", "#3fae6a");
    item.addPart(can(s, 0.24, 0.22), green, 0, 0.11, 0);
    const spout = can(s, 0.04, 0.25);
    spout.rotation.x = 1.0;
    item.addPart(spout, green, 0, 0.19, 0.2);
  });
  const gardener = person("park_gardener", "Gus the Gardener", "#3f8a5a", "#6b5a3a", "#8a8a8a", 8, -29, { wander: 5, owned: wateringCan });
  gardener.holdItem(wateringCan, "hand");
  gardener.holdItem(hat(ctx, "park_strawHat", 8, -29, "#e6c65a", false), "head");

  // ===== The picnic items on the blanket =====
  const picnicItems: Item[] = [];
  {
    const px = PICNIC.x;
    const pz = PICNIC.z;
    const add = (item: Item) => {
      picnicItems.push(item);
      return item;
    };
    add(makeItem(ctx, "park_basket", { kind: "box", width: 0.5, height: 0.32, depth: 0.34 }, 0.8, ["picnic"], px - 0.8, pz - 0.6, (item, s) => {
      item.addPart(box(s, 0.5, 0.26, 0.34), mat(s, "parkBasket", "#b8864a"), 0, 0.13, 0);
      item.addPart(box(s, 0.52, 0.06, 0.36), mat(s, "parkBasketLid", "#9a6b3c"), 0, 0.29, 0);
    }));
    add(makeItem(ctx, "park_cake", { kind: "cylinder", diameter: 0.34, height: 0.2 }, 0.4, ["picnic"], px + 0.3, pz + 0.5, (item, s) => {
      item.addPart(can(s, 0.34, 0.14), mat(s, "parkCake", "#f3d9e2"), 0, 0.07, 0);
      item.addPart(ball(s, 0.1), mat(s, "parkCherry", "#d6283a"), 0, 0.19, 0);
    }));
    for (const [i, dx, dz] of [[1, 0.9, -0.3], [2, 1.1, 0.1]] as const) {
      add(makeItem(ctx, `park_cup${i}`, { kind: "cylinder", diameter: 0.1, height: 0.12 }, 0.1, ["picnic"], px + dx, pz + dz, (item, s) => {
        item.addPart(can(s, 0.08, 0.12, 0.1), mat(s, "parkCup", "#e8454a"), 0, 0.06, 0);
      }));
    }
    add(makeItem(ctx, "park_orange", { kind: "sphere", diameter: 0.2 }, 0.15, ["picnic"], px - 0.4, pz + 0.8, (item, s) => {
      item.addPart(ball(s, 0.2), mat(s, "parkOrange", "#f08a1c"), 0, 0.1, 0);
    }));
    add(makeItem(ctx, "park_melon", { kind: "sphere", diameter: 0.36 }, 0.6, ["picnic"], px + 1.0, pz + 1.0, (item, s) => {
      item.addPart(ball(s, 0.36), mat(s, "parkMelon", "#3f8f4a"), 0, 0.18, 0);
    }));
    add(makeItem(ctx, "park_bottle", { kind: "cylinder", diameter: 0.09, height: 0.3 }, 0.2, ["picnic"], px - 1.2, pz + 0.3, (item, s) => {
      item.addPart(can(s, 0.09, 0.24), mat(s, "parkBottle", "#6bb7d9"), 0, 0.12, 0);
      item.addPart(can(s, 0.04, 0.08), mat(s, "parkBottleCap", "#dddddd"), 0, 0.28, 0);
    }));
    add(makeItem(ctx, "park_plate", { kind: "box", width: 0.3, height: 0.08, depth: 0.3 }, 0.2, ["picnic"], px + 0.1, pz - 0.9, (item, s) => {
      item.addPart(box(s, 0.3, 0.03, 0.3), mat(s, "parkPlate", "#ffffff"), 0, 0.015, 0);
      item.addPart(box(s, 0.22, 0.05, 0.18), mat(s, "parkPlateFood", "#e3b878"), 0, 0.055, 0);
    }));
    add(makeItem(ctx, "park_pie", { kind: "cylinder", diameter: 0.28, height: 0.1 }, 0.3, ["picnic"], px - 0.1, pz + 1.3, (item, s) => {
      item.addPart(can(s, 0.28, 0.1), mat(s, "parkPie", "#c9893f"), 0, 0.05, 0);
    }));
  }

  // ===== Pranks =====
  tasks.define({ id: "park_sandwich", title: "Steal a park lunch", district: "park", points: 100, hint: "Snatch a lunch out of a bench sitter's hand and get 15 m away with it." });
  tasks.define({ id: "park_fakeFriend", title: "Fake Friend", district: "park", points: 200, hint: "Stay calm near someone eating (no honking, 4 s), wait for 'Aww', then steal their food." });
  tasks.define({ id: "park_picnic", title: "Picnic Destroyer", district: "park", points: 150, target: 4, hint: "Run through the picnic blanket and scatter 4 things." });
  tasks.define({ id: "park_imposter", title: "Imposter Goose", district: "park", points: 200, hint: "Stand perfectly still on the statue plinth for 10 s while someone looks." });
  tasks.define({ id: "park_garden", title: "Garden Terrorist", district: "park", points: 150, target: 12, hint: "Trample 12 flowers in the park flower beds." });
  tasks.define({ id: "park_swimmer", title: "Fountain Swimmer", district: "park", points: 200, target: 3, hint: "Hop into the fountain and flap (F) to splash 3 people." });
  tasks.define({ id: "park_takeover", title: "Park Takeover", district: "park", points: 250, hint: "Honk the three bench sitters off their benches, all at the same time." });
  tasks.define({ id: "park_wedding", title: "The Wedding Crasher", district: "park", points: 250, hint: "Honk at the altar during the ceremony." });

  const humanByName = (name: string): Human | null => ctx.humans.find((h) => h.name === name) ?? null;
  let lastHonkTime = -999;

  // ---- 1. Steal the Sandwich ----
  // The lunch counts when it is taken from a sitter's hand and then carried 15 m away from them.
  let stolen: { item: Item; victim: Human } | null = null;

  // ---- 2. Fake Friend ----
  interface Friendship {
    calm: number; // seconds spent being calm close by
    friendlyUntil: number; // game time until which they are friendly (0 = not)
  }
  const friendships = new Map<Human, Friendship>();
  for (const s of sitters) {
    const friendship: Friendship = { calm: 0, friendlyUntil: 0 };
    friendships.set(s.human, friendship);
    s.food.onSnatched.add((who) => {
      const victim = humanByName(who.name) ?? s.human;
      stolen = { item: s.food, victim };
      if (friendship.friendlyUntil > clock.time) {
        victim.say("Hey! My lunch!");
        tasks.complete("park_fakeFriend", victim);
      }
      friendship.friendlyUntil = 0;
      friendship.calm = 0;
    });
  }

  goose.onHonk.add((position) => {
    lastHonkTime = clock.time;
    for (const f of friendships.values()) {
      f.calm = 0;
      f.friendlyUntil = 0;
    }
    statueTime = 0; // a statue does not honk
    // ---- 7. Park Takeover: a honk close to a sitter makes them leave ----
    for (const s of sitters) {
      if (!seated(s)) continue;
      const range = BENCH_HONK_RANGE * goose.honkLoudness;
      if (Math.hypot(s.human.position.x - position.x, s.human.position.z - position.z) < range) leaveBench(s, position.x, position.z);
    }
    // ---- 8. The Wedding Crasher ----
    if (isCeremony() && clock.time >= crashCooldownUntil && Math.hypot(position.x - ALTAR.x, position.z - ALTAR.z) < ALTAR_HONK_RANGE) crashWedding();
  });

  function leaveBench(s: Sitter, fromX: number, fromZ: number): void {
    s.behavior.standUp(s.human);
    s.behavior.awayUntil = clock.time + AWAY_TIME;
    s.harass = 0;
    s.human.say(s === sitters[0] ? "Rude goose!" : "Oh, honestly!");
    s.human.scare(fromX, fromZ, 4);
    ctx.chaos.add(8, "Bench cleared");
    ctx.audio.playGasp();
  }

  // ---- 3. Picnic Destroyer ----
  const scattered = new Set<Item>();
  const lastKick = new Map<Item, number>();
  let picnicReacted = false;
  let picnicQuietTime = 0;

  // ---- 4. Imposter Goose ----
  let statueTime = 0;
  let statueCheered = false;

  // ---- 5. Garden Terrorist ----
  let trampledTotal = 0;
  let gardenReacted = false;

  // ---- 6. Fountain Swimmer ----
  const splash = createSplash(ctx);
  const splashed = new Set<Human>();

  goose.onFlap.add(() => {
    if (!inFountain()) return;
    ctx.audio.playSplash();
    splash.play(goose.position.x, goose.position.z);
    for (const h of ctx.humans) {
      if (h.hidden || h.culled) continue;
      if (Math.hypot(h.position.x - goose.position.x, h.position.z - goose.position.z) > SPLASH_RANGE) continue;
      h.say(h === gardener ? "MY HAT!" : "MY CLOTHES!");
      h.scare(goose.position.x, goose.position.z, 4);
      if (!splashed.has(h)) {
        splashed.add(h);
        ctx.chaos.add(10, "Splash!");
        tasks.progress("park_swimmer", 1, h);
      }
    }
  });

  function inFountain(): boolean {
    const g = goose.position;
    // The goose cannot get onto the wall for long, so "on the ground inside the wall" means it is in the water.
    return goose.isGrounded && g.y < 0.2 && Math.hypot(g.x - FOUNTAIN.x, g.z - FOUNTAIN.z) < FOUNTAIN.waterRadius;
  }

  // ---- 8. The Wedding Crasher ----
  let crashCooldownUntil = 0;
  const speeches: { at: number; text: string }[] = [
    { at: 4, text: "Dearly beloved, we are gathered here today..." },
    { at: 17, text: "Do you, Greg, take Bella to be your wife?" },
    { at: 31, text: "Do you, Bella, take Greg to be your husband?" },
    { at: 45, text: "I now pronounce you married!" },
  ];

  ctx.facts.wedding = () => ({ running: isCeremony(), elapsed: weddingTime % WEDDING_CYCLE, altar: ALTAR });

  function crashWedding(): void {
    crashCooldownUntil = clock.time + 20;
    ctx.facts.onWeddingCrash.notifyObservers();
    ctx.audio.playGasp();
    for (const voice of guestVoices) ctx.labels.say(voice, "*GASP*", 2.5, 1.9);
    officiant.say("Oh my goodness!");
    bride.say("NOT TODAY!", 3);
    groom.say("GET THAT GOOSE!", 3);
    groom.startChase();
    ctx.chaos.add(15, "Ceremony ruined");
    tasks.complete("park_wedding", bride);
  }

  // ---------- Every frame ----------
  let previousWeddingPhase = 0;
  ctx.onUpdate.add((dt) => {
    const g = goose.position;
    const now = clock.time;

    // --- Wedding timeline: speeches and the break ---
    weddingTime += dt;
    const phase = weddingTime % WEDDING_CYCLE;
    if (phase < previousWeddingPhase) previousWeddingPhase = -1; // a new ceremony starts
    for (const speech of speeches) {
      if (previousWeddingPhase < speech.at && phase >= speech.at && officiant.isCalm && !officiant.hidden) officiant.say(speech.text, 4);
    }
    previousWeddingPhase = phase;

    // --- 7. Park Takeover: harassment, and the check ---
    for (const s of sitters) {
      if (seated(s) && s.human.gooseDistance < BENCH_HARASS_RANGE) {
        s.harass += dt;
        if (s.harass > HARASS_TIME) leaveBench(s, g.x, g.z);
      } else {
        s.harass = Math.max(0, s.harass - dt);
      }
    }
    if (!tasks.isDone("park_takeover") && sitters.every((s) => !seated(s))) {
      const last = sitters.reduce((best, s) => (dist(s.human) < dist(best.human) ? s : best), sitters[0]);
      tasks.complete("park_takeover", last.human);
    }

    // --- 1. Steal the Sandwich ---
    if (stolen) {
      if (goose.carriedItem !== stolen.item) {
        stolen = null; // dropped, or the goose was caught
      } else if (Math.hypot(g.x - stolen.victim.position.x, g.z - stolen.victim.position.z) >= SANDWICH_ESCAPE) {
        stolen.victim.say("My lunch!!");
        tasks.complete("park_sandwich", stolen.victim);
        stolen = null;
      }
    }

    // --- 2. Fake Friend ---
    const gentle = !goose.carriedItem && goose.speed < PICNIC_RUN_SPEED && now - lastHonkTime > 0.5;
    for (const s of sitters) {
      const h = s.human;
      const friendship = friendships.get(h) as Friendship;
      if (!h.heldItem("hand")?.hasTag("food")) {
        friendship.calm = 0;
        friendship.friendlyUntil = 0;
        continue;
      }
      const d = dist(h);
      if (gentle && d < FRIEND_AURA && h.isCalm && !h.hidden) h.suspicion = Math.min(h.suspicion, CALM_CAP); // a calm little goose is not a worry
      if (friendship.friendlyUntil > now) {
        if (h.isCalm) h.suspicion = Math.min(h.suspicion, CALM_CAP);
        continue;
      }
      if (gentle && d < FRIEND_RANGE && h.isCalm && h.suspicion < 0.3) {
        friendship.calm += dt;
        if (friendship.calm >= FRIEND_TIME) {
          friendship.calm = 0;
          friendship.friendlyUntil = now + FRIEND_WINDOW;
          h.say("Aww, hello little goose!", 3);
          ctx.chaos.add(10, "New friend");
        }
      } else {
        friendship.calm = 0;
      }
    }

    // --- 3. Picnic Destroyer ---
    updatePicnic(dt);

    // --- 4. Imposter Goose ---
    updateStatue(dt);

    // --- 5. Garden Terrorist ---
    if (parkFlowers && g.y < 0.5 && nearBeds(g.x, g.z)) {
      const flat = parkFlowers.trample(g.x, g.z, FLOWER_TRAMPLE_RADIUS);
      if (flat > 0) {
        const before = Math.floor(trampledTotal / 4);
        trampledTotal += flat;
        if (Math.floor(trampledTotal / 4) > before) ctx.chaos.add(5, "Flower fiend");
        if (!gardenReacted && trampledTotal >= 4 && !gardener.hidden) gardener.say("Hey! My flowers!");
        tasks.progress("park_garden", flat, gardener);
        if (tasks.isDone("park_garden") && !gardenReacted) {
          gardenReacted = true;
          gardener.say("MY BEAUTIFUL FLOWERS!!", 3);
          gardener.startChase();
        }
      }
    }
  });

  function nearBeds(x: number, z: number): boolean {
    for (const bed of BEDS) {
      if (Math.abs(x - bed.x) < bed.w / 2 + 1 && Math.abs(z - bed.z) < bed.d / 2 + 1) return true;
    }
    return false;
  }

  function updatePicnic(dt: number): void {
    const g = goose.position;
    const running = goose.speed > PICNIC_RUN_SPEED && g.y < 1;
    const nowMs = performance.now();

    for (const item of picnicItems) {
      if (item.held || item.attachedTo) continue;
      const p = item.position;
      const dx = p.x - g.x;
      const dz = p.z - g.z;
      const d = Math.hypot(dx, dz);

      // A running goose sends nearby items flying (a little extra pop on top of the normal push)
      if (running && d < PICNIC_KICK_RANGE && (lastKick.get(item) ?? 0) < clock.time - 0.7) {
        lastKick.set(item, clock.time);
        const nx = d > 0.01 ? dx / d : Math.sin(g.y);
        const nz = d > 0.01 ? dz / d : 1;
        item.kick(nx * 3.5, 2.5 + Math.random(), nz * 3.5);
        item.lastPushedAt = nowMs;
        if (!picnicReacted) {
          picnicReacted = true;
          for (const h of picnickers) {
            h.say(h === picnicker1 ? "OUR PICNIC!" : "HEY! GET BACK HERE!", 3);
            h.startChase();
          }
          ctx.audio.playCrash();
        }
      }

      // Scattered: far from its start and recently touched by the goose. Once counted it stays counted.
      if (!scattered.has(item) && item.lastPushedAt > 0 && nowMs - item.lastPushedAt < PICNIC_RECENT_MS) {
        const sp = item.startPosition;
        if (Math.hypot(p.x - sp.x, p.z - sp.z) > PICNIC_MOVED) {
          scattered.add(item);
          ctx.chaos.add(5, "Picnic mess");
          const victim = dist(picnicker1) < dist(picnicker2) ? picnicker1 : picnicker2;
          tasks.setProgress("park_picnic", scattered.size, victim);
        }
      }
    }

    // The picnic is laid out again once the goose has been away for a while (so a second run is possible).
    if (scattered.size > 0 || picnicReacted) {
      const near = Math.hypot(g.x - PICNIC.x, g.z - PICNIC.z) < 14;
      picnicQuietTime = near ? 0 : picnicQuietTime + dt;
      if (picnicQuietTime > PICNIC_RESET_AFTER && !picnickers.some((h) => h.state === "chase")) {
        for (const item of picnicItems) item.resetToStart();
        scattered.clear();
        picnicReacted = false;
        picnicQuietTime = 0;
      }
    }
  }

  function updateStatue(dt: number): void {
    const g = goose.position;
    const onPlinth = g.y < 0.3 && Math.abs(g.x - PLINTH.x) < PLINTH.half && Math.abs(g.z - PLINTH.z) < PLINTH.half;
    if (!onPlinth || goose.speed > 1) {
      statueTime = 0;
      statueCheered = false;
      return;
    }

    // Everyone close who looks at the goose is fooled: they stay calm while it stands there like a statue.
    let watcher: Human | null = null;
    for (const h of ctx.humans) {
      if (h.hidden || h.culled || !h.seesGoose) continue;
      if (h.state === "chase" || h.state === "flee" || h.state === "giveup") continue;
      if (h.gooseDistance > STATUE_WATCH_RANGE) continue;
      h.suspicion = Math.min(h.suspicion, CALM_CAP);
      if (!watcher || h.gooseDistance < watcher.gooseDistance) watcher = h;
    }

    if (goose.speed > STATUE_STILL_SPEED || !watcher) {
      statueTime = 0;
      return;
    }
    statueTime += dt;
    if (statueTime > STATUE_TIME / 2 && !statueCheered) {
      statueCheered = true;
      ctx.chaos.add(10, "Statue goose");
    }
    if (statueTime >= STATUE_TIME) {
      watcher.say("Did that statue just blink?!", 3.5);
      tasks.complete("park_imposter", watcher);
      statueTime = 0;
    }
  }

  // ---------- A way for tests to look inside (development builds only) ----------
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__park = {
      clock,
      sitters: () => sitters.map((s) => ({ name: s.human.name, seated: seated(s), awayFor: Math.max(0, s.behavior.awayUntil - clock.time), food: s.food.name })),
      sitterHuman: (i: number) => sitters[i].human,
      lunch: (i: number) => sitters[i].food,
      setWeddingTime: (t: number) => {
        weddingTime = t;
        previousWeddingPhase = t % WEDDING_CYCLE;
        crashCooldownUntil = 0;
      },
      isCeremony,
      get weddingTime() {
        return weddingTime;
      },
      statueTime: () => statueTime,
      scattered: () => scattered.size,
      picnicItems,
      flowers: () => parkFlowers,
      splashed: () => splashed.size,
      friendly: () => sitters.map((s) => (friendships.get(s.human)?.friendlyUntil ?? 0) > clock.time),
      people: { picnicker1, picnicker2, stroller, bride, groom, officiant, gardener },
    };
  }
}
