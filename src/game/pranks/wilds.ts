import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Scene } from "@babylonjs/core/scene";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { GameContext } from "../GameContext";
import type { Human, HumanBehavior } from "../../entities/Human";
import { Item } from "../../entities/Item";
import { flatMaterial } from "../../utils/materials";
import { lerpAngle } from "../../utils/math";
import { CLEARING } from "../../world/Forest";
import { districtAt } from "../../world/Layout";
import { PADDOCK, PEN, PEN_GATE, PEN_PLANK } from "../../world/districts/Zoo";
import { roundedBox } from "../../utils/shapes";

// The wild bunch: the zoo (zookeeper, goose pen, zoo geese), the woods (campers) and two village pranks that work with anyone.
//
//   village_staring       stand still and stare at someone for 6 s
//   village_hatCollector  steal 3 hats off people's heads
//   forest_invisible      honk 3 times near someone who can't see you
//   forest_fakeEscape     escape a chase, then sneak back to the chaser
//   zoo_escape            get locked in the goose pen, then break out
//   zoo_mafia             recruit zoo geese, then scare 3 people with the gang

// ---------- Numbers ----------

// Staring contest
const STARE_RANGE = 3;
const STARE_TIME = 6;
const STARE_FACING = 0.8; // dot product between the goose's facing and the direction to the person
const STARE_MAX_SPEED = 0.3;

// Hat collector / invisible threat / fake escape
const HATS_NEEDED = 3;
const HEAR_RANGE = 10;
const HONKS_NEEDED = 3;
const HONK_GAP = 1.5; // seconds between honks that count
const ESCAPE_RETURN_TIME = 15;
const ESCAPE_RETURN_RANGE = 3;
const ESCAPE_MIN_DISTANCE = 5; // the goose must have been this far away when the chase ended

// Zoo: feeding time and the pen
const FEED_FIRST = 25; // seconds of keeper time until the first feeding
const FEED_EVERY = 60;
const GATE_OPEN_TIME = 15;
const RELEASE_DELAY = 14; // the keeper opens the gate again this long after locking the goose in
const LOCK_FAILSAFE = 70; // if nobody lets the goose out, the gate opens by itself after this long
const PLANK_HITS = 3;
const PLANK_REACH = 2.4; // how close to the board the goose must be for a honk to count
const CATCH_LOCK_DELAY = 1.6; // after the keeper catches the goose: wait for the stun to end, then put it in the pen
const GATE_STAND = { x: PEN_GATE.hingeX + PEN_GATE.width + 1.8, z: PEN.maxZ + 1.5 }; // where the keeper stands while the gate is open
const PEN_DROP = { x: 58.5, z: -65.5 }; // where the goose lands when locked in (far from the gate and the board)

// Zoo geese
const GOOSE_COUNT = 5;
const RECRUIT_RANGE = 4;
const GANG_RANGE = 6; // 3+ recruits this close to the goose make the gang
const GANG_SIZE = 3;
const SCARE_RANGE = 6;
const FOLLOW_SLOTS: [number, number][] = [[-1.4, -2], [1.4, -2], [-2.8, -3.4], [2.8, -3.4], [0, -4.6]]; // (right, forward) behind the goose
const FOLLOW_MIN_DISTANCE = 1.3; // followers never crowd closer than this
const LOST_DISTANCE = 32; // a follower this far away gives up and goes home
const CATCH_UP_DISTANCE = 14; // a loyal follower that was lost appears this far behind the goose
const FOLLOWER_FEET = 1.0; // followers hop over things lower than this (the paddock fence, benches)
const GOOSE_RADIUS = 0.35;
const WILD_AWAKE_DISTANCE = 100; // zoo geese further than this from the player are switched off

// What the tests can look at (they import this module and read `wilds`).
export interface WildsDebug {
  keeper: Human;
  geese: ZooGoose[];
  gate: Gate;
  plank: Plank;
  isLocked(): boolean;
  lockUp(): void;
  startFeeding(): void;
  insidePen(): boolean;
}
export let wilds: WildsDebug | null = null;

// ---------- Barriers: things that block the goose and can be switched off ----------

// Colliders can't remove obstacles, so the pen gate and the loose board are checked by hand: a flat wall (a thin box)
// that pushes the goose back to the side it came from. It also catches a goose that moved through in one big step.
class Barrier {
  blocked = true;
  private previous = 99; // where the goose was across the wall last frame (99 = no idea yet)

  constructor(
    private cx: number,
    private cz: number,
    private halfLength: number,
    private acrossAxis: "x" | "z", // the direction you cross the wall in
    private thickness: number,
    private height: number,
  ) {}

  // Distance from the wall's middle, measured across the wall (negative = one side, positive = the other).
  across(pos: { x: number; z: number }): number {
    return this.acrossAxis === "z" ? pos.z - this.cz : pos.x - this.cx;
  }

  // Is this point right at the wall (within `margin`), inside its length?
  near(pos: { x: number; z: number }, margin: number): boolean {
    const along = this.acrossAxis === "z" ? pos.x - this.cx : pos.z - this.cz;
    return Math.abs(along) <= this.halfLength + margin && Math.abs(this.across(pos)) <= margin;
  }

  apply(pos: Vector3, radius: number): void {
    const along = this.acrossAxis === "z" ? pos.x - this.cx : pos.z - this.cz;
    let across = this.across(pos);
    if (!this.blocked || pos.y >= this.height || Math.abs(along) > this.halfLength + radius) {
      this.previous = across;
      return;
    }
    const minAcross = this.thickness / 2 + radius;
    // Crossed the wall since the last frame by walking (not by a teleport): put the goose back.
    const crossed = Math.sign(across) !== Math.sign(this.previous) && Math.abs(across - this.previous) < 1.5;
    const side = crossed ? Math.sign(this.previous) : Math.sign(across) || Math.sign(this.previous) || 1;
    if (crossed || Math.abs(across) < minAcross) {
      across = side * minAcross;
      if (this.acrossAxis === "z") pos.z = this.cz + across;
      else pos.x = this.cx + across;
    }
    this.previous = across;
  }
}

// ---------- The pen gate and the loose board (the parts that move) ----------

// Joins boxes (given as [cx, cy, cz, w, h, d] in the part's own space) into one mesh.
function joinedBoxes(scene: Scene, name: string, material: Material, boxes: number[][], parent: TransformNode): Mesh {
  const parts = boxes.map(([x, y, z, w, h, d]) => {
    const box = roundedBox(name, { width: w, height: h, depth: d }, scene);
    box.position.set(x, y, z);
    return box;
  });
  const mesh = Mesh.MergeMeshes(parts, true, true) as Mesh;
  mesh.name = name;
  mesh.material = material;
  mesh.parent = parent;
  return mesh;
}

class Gate {
  readonly node: TransformNode;
  readonly barrier: Barrier;
  readonly mesh: Mesh;
  isOpen = false;
  onClosed: (gooseInside: boolean) => void = () => {};
  private angle = 0; // 0 = closed (along +x), -PI/2 = swung open toward the north
  private openTimer = 0;

  constructor(scene: Scene, private goose: GameContext["goose"], private inside: (x: number, z: number) => boolean) {
    const wood = flatMaterial(scene, "zoo_gateWood", "#8f6b43");
    this.node = new TransformNode("zoo_gate", scene);
    this.node.position.set(PEN_GATE.hingeX, 0, PEN_GATE.z);
    const w = PEN_GATE.width;
    const h = PEN_GATE.height;
    const boxes: number[][] = [
      [0.06, h / 2, 0, 0.12, h, 0.1],
      [w - 0.06, h / 2, 0, 0.12, h, 0.1],
      [w / 2, 0.25, 0, w, 0.12, 0.1],
      [w / 2, h - 0.15, 0, w, 0.12, 0.1],
      [w / 2, h / 2, 0, w, 0.1, 0.1],
    ];
    for (let x = 0.3; x < w - 0.2; x += 0.3) boxes.push([x, h / 2, 0, 0.1, h - 0.3, 0.05]);
    this.mesh = joinedBoxes(scene, "zoo_gateLeaf", wood, boxes, this.node);
    this.barrier = new Barrier(PEN_GATE.hingeX + w / 2, PEN_GATE.z, w / 2, "z", 0.3, h + 0.2);
  }

  // Swings open. It closes by itself after `seconds` (the goose in the doorway is never shut in the door).
  open(seconds = GATE_OPEN_TIME): void {
    this.isOpen = true;
    this.openTimer = seconds;
    this.barrier.blocked = false;
  }

  // Closes now (or as soon as the doorway is free). Calls onClosed(gooseInside) when it shuts.
  close(force = false): void {
    if (!this.isOpen) return;
    const p = this.goose.position;
    if (!force && this.barrier.near(p, 1.2)) {
      this.openTimer = 0.3; // somebody is standing in the doorway: try again in a moment
      return;
    }
    this.isOpen = false;
    this.barrier.blocked = true;
    this.onClosed(this.inside(p.x, p.z));
  }

  update(dt: number): void {
    if (this.isOpen && this.openTimer > 0) {
      this.openTimer -= dt;
      if (this.openTimer <= 0) this.close();
    }
    const target = this.isOpen ? -Math.PI / 2 : 0;
    this.angle += Math.max(-3 * dt, Math.min(3 * dt, target - this.angle));
    this.node.rotation.y = this.angle;
  }
}

class Plank {
  readonly node: TransformNode;
  readonly barrier: Barrier;
  hits = 0;
  broken = false;
  private wobble = 0; // seconds of shaking left
  private fall = 0; // 0 = standing, 1 = lying outside the fence
  private repairPending = false;

  constructor(scene: Scene, private goose: GameContext["goose"]) {
    const wood = flatMaterial(scene, "zoo_loosePlank", "#c99d62");
    this.node = new TransformNode("zoo_plank", scene);
    this.node.position.set(PEN_PLANK.x, 0, PEN_PLANK.z);
    const w = PEN_PLANK.width;
    const h = PEN_PLANK.height;
    const boxes: number[][] = [];
    for (let i = 0; i < 4; i++) boxes.push([0, h / 2, -w / 2 + (i + 0.5) * (w / 4), 0.12, h - 0.1, w / 4 - 0.03]);
    boxes.push([0.08, 0.5, 0, 0.06, 0.12, w], [0.08, h - 0.4, 0, 0.06, 0.12, w]); // two rails nailed on the inside
    boxes.push([0.12, 0.5, -w / 2 + 0.1, 0.05, 0.1, 0.1], [0.12, h - 0.4, w / 2 - 0.1, 0.05, 0.1, 0.1]); // the loose nails
    joinedBoxes(scene, "zoo_plankMesh", wood, boxes, this.node);
    this.barrier = new Barrier(PEN_PLANK.x, PEN_PLANK.z, w / 2, "x", 0.3, h + 0.2);
  }

  // The goose pecked at the board. Returns true if this hit broke it.
  hit(counts: boolean): boolean {
    this.wobble = 0.7;
    if (!counts || this.broken) return false;
    this.hits++;
    if (this.hits >= PLANK_HITS) {
      this.broken = true;
      this.barrier.blocked = false;
      return true;
    }
    return false;
  }

  // The keeper nails the board back (waits while somebody stands in the gap).
  repair(): void {
    this.hits = 0;
    if (!this.broken) return;
    this.repairPending = true;
  }

  update(dt: number): void {
    if (this.repairPending && !this.barrier.near(this.goose.position, 1.3)) {
      this.repairPending = false;
      this.broken = false;
      this.barrier.blocked = true;
    }
    this.wobble = Math.max(0, this.wobble - dt);
    const target = this.broken ? 1 : 0;
    this.fall += Math.max(-3 * dt, Math.min(3 * dt, target - this.fall));
    // Positive rotation about z tips the top toward -x: out of the pen.
    const shake = this.wobble > 0 ? Math.sin(this.wobble * 40) * 0.05 * (0.4 + this.hits * 0.3) : 0;
    this.node.rotation.z = this.fall * (Math.PI / 2 - 0.05) + (this.fall < 0.01 ? shake : 0);
  }
}

// ---------- Zoo geese (tiny Goose lookalikes, not Humans) ----------

type GooseMode = "wild" | "follow" | "home";

export class ZooGoose {
  readonly root: TransformNode;
  mode: GooseMode = "wild";
  readonly home: { x: number; z: number };
  private target = { x: 0, z: 0 };
  private pause = Math.random() * 2;
  private walking = false;
  private walkClock = Math.random() * 6;
  private honkTimer = 4 + Math.random() * 6;
  private homeTimer = 0;
  slot = 0;
  loyal = false; // never gives up following: one that falls far behind catches up out of sight (the story, see game/story/)

  constructor(
    scene: Scene,
    shadowCast: (mesh: Mesh) => void,
    readonly name: string,
    x: number,
    z: number,
    bodyMaterial: Material,
    orange: Material,
    black: Material,
  ) {
    this.home = { x, z };
    this.root = new TransformNode(name, scene);
    this.root.position.set(x, 0, z);
    this.root.rotation.y = Math.random() * Math.PI * 2;

    // Three joined meshes: the grey or brown body (with neck, head and tail), the orange beak and legs, and the eyes.
    const part = (mesh: Mesh, px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1, rx = 0): Mesh => {
      mesh.position.set(px, py, pz);
      mesh.scaling.set(sx, sy, sz);
      mesh.rotation.x = rx;
      return mesh;
    };
    const sphere = (d: number) => MeshBuilder.CreateSphere("p", { diameter: d, segments: 6 }, scene);
    const cylinder = (d: number, h: number) => MeshBuilder.CreateCylinder("p", { diameter: d, height: h, tessellation: 6 }, scene);
    const box = (w: number, h: number, d: number) => roundedBox("p", { width: w, height: h, depth: d }, scene);

    const body = [
      part(sphere(1), 0, 0.55, 0, 0.5, 0.45, 0.8),
      part(cylinder(0.12, 0.45), 0, 0.88, 0.3, 1, 1, 1, 0.25),
      part(sphere(0.22), 0, 1.1, 0.38),
      part(MeshBuilder.CreateCylinder("p", { diameterTop: 0, diameterBottom: 0.22, height: 0.28, tessellation: 6 }, scene), 0, 0.62, -0.46, 1, 1, 1, -Math.PI / 2 + 0.3),
    ];
    const orangeParts = [
      part(box(0.09, 0.05, 0.14), 0, 1.08, 0.52),
      part(cylinder(0.06, 0.34), -0.1, 0.17, 0),
      part(cylinder(0.06, 0.34), 0.1, 0.17, 0),
      part(box(0.12, 0.03, 0.18), -0.1, 0.02, 0.05),
      part(box(0.12, 0.03, 0.18), 0.1, 0.02, 0.05),
    ];
    const eyes = [part(sphere(0.05), -0.08, 1.14, 0.46), part(sphere(0.05), 0.08, 1.14, 0.46)];

    for (const [parts, material] of [[body, bodyMaterial], [orangeParts, orange], [eyes, black]] as [Mesh[], Material][]) {
      const merged = Mesh.MergeMeshes(parts, true, true) as Mesh;
      merged.name = `${name}_mesh`;
      merged.material = material;
      merged.parent = this.root;
      merged.isPickable = false;
      shadowCast(merged);
    }
  }

  get position() {
    return this.root.position;
  }

  get recruited(): boolean {
    return this.mode === "follow";
  }

  // Joins the gang.
  recruit(): void {
    this.mode = "follow";
    this.walking = false;
    this.honkTimer = 3 + Math.random() * 4;
  }

  // The gang is too far away: walk home.
  goHome(): void {
    this.mode = "home";
    this.homeTimer = 0;
    this.target.x = this.home.x;
    this.target.z = this.home.z;
  }

  // Walks toward (x, z) at `speed`. Returns the distance that was left before the step.
  stepToward(x: number, z: number, speed: number, dt: number): number {
    const p = this.root.position;
    const dx = x - p.x;
    const dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      const step = Math.min(dist, speed * dt);
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
      this.root.rotation.y = lerpAngle(this.root.rotation.y, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));
    }
    return dist;
  }

  // A little waddle while moving.
  animate(dt: number, moving: boolean): void {
    if (moving) {
      this.walkClock += dt * 9;
      this.root.position.y = Math.abs(Math.sin(this.walkClock)) * 0.04;
      this.root.rotation.z = Math.sin(this.walkClock) * 0.08;
    } else {
      this.root.position.y *= 0.8;
      this.root.rotation.z *= 0.8;
    }
  }

  // Wandering inside the paddock, with pauses.
  updateWild(dt: number, ctx: GameContext): void {
    const p = this.root.position;
    let moving = false;
    if (this.walking) {
      const left = this.stepToward(this.target.x, this.target.z, 1.1, dt);
      moving = true;
      if (left < 0.25) {
        this.walking = false;
        this.pause = 1.5 + Math.random() * 3.5;
      }
    } else {
      this.pause -= dt;
      if (this.pause <= 0) {
        this.target.x = PADDOCK.minX + 1.4 + Math.random() * (PADDOCK.maxX - PADDOCK.minX - 2.8);
        this.target.z = PADDOCK.minZ + 1.4 + Math.random() * (PADDOCK.maxZ - PADDOCK.minZ - 2.8);
        this.walking = true;
      }
    }
    ctx.colliders.resolve(p, GOOSE_RADIUS, 0);
    // Wild geese stay in the paddock.
    p.x = Math.min(PADDOCK.maxX - 0.6, Math.max(PADDOCK.minX + 0.6, p.x));
    p.z = Math.min(PADDOCK.maxZ - 0.6, Math.max(PADDOCK.minZ + 0.6, p.z));
    this.animate(dt, moving);
  }

  // Walking back to the paddock after losing the gang.
  updateHome(dt: number, ctx: GameContext): void {
    this.homeTimer += dt;
    const left = this.stepToward(this.target.x, this.target.z, 3.2, dt);
    ctx.colliders.resolve(this.root.position, GOOSE_RADIUS, FOLLOWER_FEET);
    this.animate(dt, true);
    // Arrived, or stuck behind a wall for too long: appear at home.
    if (left < 0.5 || this.homeTimer > 20) {
      if (left >= 0.5) this.root.position.set(this.home.x, 0, this.home.z);
      this.mode = "wild";
      this.walking = false;
      this.pause = 1;
    }
  }

  // Following the player in a loose formation behind it. Never closer than FOLLOW_MIN_DISTANCE.
  updateFollow(dt: number, ctx: GameContext): void {
    const g = ctx.goose.position;
    const f = ctx.goose.forward;
    const [right, back] = FOLLOW_SLOTS[this.slot % FOLLOW_SLOTS.length];
    // `back` is negative: behind the goose. The right-hand side of (fx, fz) is (fz, -fx).
    const tx = g.x + f.z * right + f.x * back;
    const tz = g.z - f.x * right + f.z * back;
    const p = this.root.position;
    const gap = Math.hypot(g.x - p.x, g.z - p.z);
    if (gap > LOST_DISTANCE) {
      if (!this.loyal) {
        this.goHome();
        return;
      }
      p.set(g.x - f.x * CATCH_UP_DISTANCE, 0, g.z - f.z * CATCH_UP_DISTANCE);
    }
    const left = Math.hypot(tx - p.x, tz - p.z);
    const speed = gap > 12 ? 9 : Math.min(6, 1 + left * 3);
    const moving = left > 0.3;
    if (moving) this.stepToward(tx, tz, speed, dt);
    ctx.colliders.resolve(p, GOOSE_RADIUS, FOLLOWER_FEET);

    // Never crowd the player: if too close, step out radially.
    const dx = p.x - g.x;
    const dz = p.z - g.z;
    const d = Math.hypot(dx, dz);
    if (d < FOLLOW_MIN_DISTANCE) {
      const nx = d > 0.01 ? dx / d : -f.x;
      const nz = d > 0.01 ? dz / d : -f.z;
      p.x = g.x + nx * FOLLOW_MIN_DISTANCE;
      p.z = g.z + nz * FOLLOW_MIN_DISTANCE;
    }
    // Look where the gang leader looks when standing around.
    if (!moving) this.root.rotation.y = lerpAngle(this.root.rotation.y, ctx.goose.root.rotation.y, 1 - Math.exp(-4 * dt));
    this.animate(dt, moving);

    // An occasional honk of its own.
    this.honkTimer -= dt;
    if (this.honkTimer <= 0) {
      this.honkTimer = 6 + Math.random() * 8;
      ctx.labels.say(this.root, "HONK!", 1.1, 1.6); // a speech bubble only: a real honk sound would be mistaken for the player's
    }
  }
}

// ---------- Hats ----------

// Makes a hat, tagged "hat", and puts it on a person's head.
function giveHat(ctx: GameContext, who: Human, kind: "cap" | "beanie" | "sun", color: string): Item {
  const name = `${who.name}_${kind}`;
  const scene = ctx.scene;
  const mat = flatMaterial(scene, `${name}Mat`, color);
  const item = new Item(scene, { name, shape: { kind: "cylinder", diameter: kind === "sun" ? 0.6 : 0.38, height: 0.16 }, mass: 0.3, tags: ["hat"] }, who.position.x, who.position.z);
  if (kind === "cap") {
    item.addPart(roundedBox(`${name}Crown`, { width: 0.36, height: 0.13, depth: 0.36 }, scene), mat, 0, 0.065, 0);
    item.addPart(roundedBox(`${name}Brim`, { width: 0.3, height: 0.03, depth: 0.18 }, scene), mat, 0, 0.015, 0.24);
  } else if (kind === "beanie") {
    const dome = MeshBuilder.CreateSphere(`${name}Dome`, { diameter: 1, segments: 8 }, scene);
    dome.scaling.set(0.4, 0.3, 0.4);
    item.addPart(dome, mat, 0, 0.1, 0);
    item.addPart(MeshBuilder.CreateSphere(`${name}Pom`, { diameter: 0.11, segments: 6 }, scene), flatMaterial(scene, `${name}Pom`, "#f4f1e8"), 0, 0.26, 0);
    item.addPart(roundedBox(`${name}Band`, { width: 0.41, height: 0.05, depth: 0.41 }, scene), flatMaterial(scene, `${name}Band`, "#f4f1e8"), 0, 0.03, 0);
  } else {
    item.addPart(MeshBuilder.CreateCylinder(`${name}Brim`, { diameter: 0.7, height: 0.025, tessellation: 14 }, scene), mat, 0, 0.0125, 0);
    item.addPart(MeshBuilder.CreateCylinder(`${name}Crown`, { diameter: 0.34, height: 0.14, tessellation: 12 }, scene), mat, 0, 0.09, 0);
    item.addPart(MeshBuilder.CreateCylinder(`${name}Ribbon`, { diameter: 0.355, height: 0.04, tessellation: 12 }, scene), flatMaterial(scene, `${name}Ribbon`, "#d63a3a"), 0, 0.05, 0);
  }
  ctx.addItem(item);
  who.holdItem(item, "head");
  return item;
}

// A person who walks to a seat (a log, a bench), sits and looks at a point. If scared off, they come back.
function sitting(seatX: number, seatZ: number, lookX: number, lookZ: number): HumanBehavior {
  return {
    update(h, dt) {
      const left = Math.hypot(seatX - h.position.x, seatZ - h.position.z);
      if (left > 1.1) {
        h.pose = "stand";
        h.moveTo(seatX, seatZ, dt);
        return;
      }
      h.teleport(seatX, seatZ); // the seat itself is solid, so the last step is a hop onto it
      h.pose = "sit";
      h.stop();
      h.face(lookX, lookZ, dt);
    },
  };
}

// Walks away from the goose for a few seconds, then goes back to the normal life.
function walkAway(h: Human, fromX: number, fromZ: number, seconds: number): void {
  const previous = h.behavior;
  let dx = h.position.x - fromX;
  let dz = h.position.z - fromZ;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  let time = seconds;
  const mine: HumanBehavior = {
    update(self, dt) {
      time -= dt;
      self.pose = "stand";
      self.moveTo(self.position.x + dx * 4, self.position.z + dz * 4, dt, 2.4);
      if (time <= 0 && self.behavior === mine) self.behavior = previous;
    },
  };
  h.behavior = mine;
}

// ---------- The module ----------

export function install(ctx: GameContext): void {
  const { goose, tasks, scene } = ctx;
  let now = 0; // game time in seconds (only counts while playing)
  ctx.onUpdate.add((dt) => (now += dt));

  // ---------- People ----------

  const bucket = new Item(scene, { name: "zoo_feedBucket", shape: { kind: "cylinder", diameter: 0.36, height: 0.3 }, mass: 0.8, friction: 0.4 }, 48.5, -92);
  bucket.addPart(MeshBuilder.CreateCylinder("zoo_bucketBody", { diameterTop: 0.4, diameterBottom: 0.3, height: 0.3, tessellation: 12 }, scene), flatMaterial(scene, "zoo_bucketGreen", "#3a9a5a"), 0, 0.15, 0);
  ctx.addItem(bucket);

  const keeper = ctx.addHuman({
    name: "zoo_keeper",
    label: "Zookeeper Gus",
    shirt: "#3f7f4f",
    pants: "#6b5a3a",
    hair: "#4a2c17",
    x: 62,
    z: -50,
    wanderRadius: 6,
    ownedItem: bucket,
  });
  giveHat(ctx, keeper, "cap", "#2f6a40");

  const visitorMia = ctx.addHuman({ name: "zoo_visitorMia", label: "Mia", shirt: "#e0567a", pants: "#3d4a6b", hair: "#2a1a10", x: 82, z: -52, wanderRadius: 9, ownedItem: null });
  const visitorSam = ctx.addHuman({ name: "zoo_visitorSam", label: "Sam", shirt: "#4a7fd0", pants: "#4a4a52", hair: "#c9a14a", x: 89, z: -75, wanderRadius: 1, ownedItem: null });
  visitorSam.behavior = sitting(89, -75.05, 89, -90);
  void visitorMia;

  const camperBo = ctx.addHuman({ name: "forest_camperBo", label: "Bo", shirt: "#c4562f", pants: "#5a4a3a", hair: "#3a2a1a", x: CLEARING.x - 2.6, z: CLEARING.z, wanderRadius: 1, ownedItem: null });
  camperBo.behavior = sitting(CLEARING.x - 2.6, CLEARING.z, CLEARING.x, CLEARING.z);
  giveHat(ctx, camperBo, "beanie", "#e0802a");
  ctx.addHuman({ name: "forest_camperLou", label: "Lou", shirt: "#3b6aa8", pants: "#3a3a42", hair: "#7a5a2a", x: CLEARING.x + 2, z: CLEARING.z + 6, wanderRadius: 3.5, ownedItem: null });

  const tourist = ctx.addHuman({ name: "village_tourist", label: "Tess the tourist", shirt: "#ff8a3d", pants: "#e8dcc0", hair: "#6a3a1a", x: 1, z: 7, wanderRadius: 7, ownedItem: null });
  giveHat(ctx, tourist, "sun", "#f0d27a");

  // ---------- Zoo geese ----------

  const bodyColors = ["#9a9a94", "#8b6a47", "#b3ab98", "#7d7d7a", "#a07a52"];
  const orange = flatMaterial(scene, "zoo_gooseOrange", "#f08a1c");
  const black = flatMaterial(scene, "zoo_gooseEye", "#151515");
  const geese: ZooGoose[] = [];
  const startSpots: [number, number][] = [[86, -66], [90, -62], [94, -68], [92, -64.5], [88.5, -69]];
  for (let i = 0; i < GOOSE_COUNT; i++) {
    const material = flatMaterial(scene, `zoo_gooseBody${i}`, bodyColors[i % bodyColors.length]);
    geese.push(new ZooGoose(scene, (mesh) => ctx.shadows.addShadowCaster(mesh), `zoo_goose${i}`, startSpots[i][0], startSpots[i][1], material, orange, black));
  }

  // ---------- The pen: gate, loose board, locking ----------

  const insidePen = (x: number, z: number): boolean => x > PEN.minX && x < PEN.maxX && z > PEN.minZ && z < PEN.maxZ;
  const gate = new Gate(scene, goose, insidePen);
  const plank = new Plank(scene, goose);
  for (const mesh of gate.node.getChildMeshes()) ctx.shadows.addShadowCaster(mesh);
  for (const mesh of plank.node.getChildMeshes()) ctx.shadows.addShadowCaster(mesh);

  const bread = new Item(scene, { name: "zoo_bread", shape: { kind: "box", width: 0.3, height: 0.14, depth: 0.18 }, mass: 0.2, tags: ["food"] }, PEN_DROP.x + 1.2, PEN.maxZ - 3);
  bread.addPart(roundedBox("zoo_breadLoaf", { width: 0.3, height: 0.14, depth: 0.18 }, scene), flatMaterial(scene, "zoo_breadTan", "#d9a45c"), 0, 0.07, 0);
  ctx.addItem(bread);

  let locked = false;
  let lockedAt = 0;
  let wantRelease = false; // the keeper should come and open the gate
  let catchTimer = -1; // counts down after the keeper caught the goose in the zoo

  // Puts the goose in the pen, shuts the gate and nails the board back on.
  function lockUp(): void {
    goose.root.position.set(PEN_DROP.x, 0, PEN_DROP.z);
    locked = true;
    lockedAt = now;
    wantRelease = false;
    gate.isOpen = true; // (so close() does its work even if the gate was already shut)
    gate.close(true);
    plank.repair();
    ctx.popup("Locked in the goose pen!");
    keeper.say("In you go! Think about what you've done.", 3);
  }

  gate.onClosed = (gooseInside) => {
    if (!gooseInside) return;
    lockedAt = now; // (a goose that didn't leave in time is locked in again, and the release timer starts over)
    plank.repair();
    if (locked) return;
    locked = true;
    ctx.popup("Locked in the goose pen!");
    keeper.say("Gotcha! Stay in there, you menace.", 3);
  };

  // The keeper caught the goose somewhere in the zoo: into the pen it goes.
  keeper.onCatch.add(() => {
    if (!locked && districtAt(goose.position.x, goose.position.z).id === "zoo") catchTimer = CATCH_LOCK_DELAY;
  });

  // Honking at the loose board: 3 pecks and it falls off.
  goose.onHonk.add((p) => {
    if (Math.hypot(p.x - PEN_PLANK.x, p.z - PEN_PLANK.z) > PLANK_REACH) return;
    const inside = insidePen(p.x, p.z);
    const broke = plank.hit(locked && inside);
    if (!locked || !inside) return;
    if (broke) {
      ctx.popup("CRACK! The board falls out!");
      ctx.chaos.add(10, "Breakout");
    } else if (!plank.broken) {
      ctx.popup(`The board creaks... (${plank.hits}/${PLANK_HITS})`);
    }
  });

  tasks.define({
    id: "zoo_escape",
    title: "The Great Escape",
    district: "zoo",
    points: 250,
    hint: "Get locked in the goose pen (the keeper catches you, or you wander in at feeding time), then honk at the loose board 3 times or slip out when the gate opens.",
  });

  // ---------- The keeper's day ----------

  const patrol: [number, number][] = [[50, -50], [62, -50], [72, -50], [84, -50], [95, -50], [76, -62], [76, -75], [76, -90], [52, -91.5], [70, -47]];
  type KeeperState = "walk" | "wait" | "toGate" | "atGate";
  let keeperState: KeeperState = "wait";
  let keeperTimer = 2;
  let stop = 0;
  let feedClock = FEED_FIRST;
  let atGateTime = 0;

  function startFeeding(): void {
    feedClock = 0;
    keeperState = "toGate";
  }

  keeper.behavior = {
    update(h, dt) {
      feedClock -= dt;
      if (wantRelease && keeperState !== "toGate" && keeperState !== "atGate" && now - lockedAt > RELEASE_DELAY) {
        wantRelease = false;
        startFeeding();
      }
      if (feedClock <= 0 && keeperState !== "toGate" && keeperState !== "atGate") startFeeding();

      if (keeperState === "wait") {
        h.stop();
        keeperTimer -= dt;
        if (keeperTimer <= 0) {
          stop = (stop + 1 + Math.floor(Math.random() * (patrol.length - 1))) % patrol.length;
          keeperState = "walk";
        }
      } else if (keeperState === "walk") {
        const [x, z] = patrol[stop];
        if (h.moveTo(x, z, dt) < 0.7) {
          keeperState = "wait";
          keeperTimer = 2 + Math.random() * 3;
        }
      } else if (keeperState === "toGate") {
        if (h.moveTo(GATE_STAND.x, GATE_STAND.z, dt) < 0.7) {
          h.stop();
          gate.open();
          bread.resetToStart();
          h.say(locked ? "Alright, alright. Out you go!" : "Feeding time, geese! Shoo, goose!", 3);
          keeperState = "atGate";
          atGateTime = 0;
        }
      } else {
        h.stop();
        h.face(PEN_GATE.hingeX + PEN_GATE.width / 2, PEN.maxZ, dt);
        atGateTime += dt;
        if (!gate.isOpen || atGateTime > GATE_OPEN_TIME + 8) {
          keeperState = "wait";
          keeperTimer = 3;
          feedClock = FEED_EVERY;
        }
      }
    },
  };

  // ---------- Pranks that work anywhere ----------

  tasks.define({ id: "village_staring", title: "The Staring Contest", district: "village", points: 150, hint: "Stand still within 3 m of someone, facing them, while they can see you. Hold it for 6 seconds." });
  tasks.define({ id: "village_hatCollector", title: "Hat Collector", district: "village", points: 200, target: HATS_NEEDED, hint: "Snatch 3 hats off people's heads (E). Look for caps, beanies and sun hats." });
  tasks.define({ id: "forest_invisible", title: "The Invisible Threat", district: "forest", points: 150, target: HONKS_NEEDED, hint: "Honk 3 times within 10 m of someone who can't see you: stand behind them, hide behind a tent, or sneak (C)." });
  tasks.define({ id: "forest_fakeEscape", title: "Fake Escape", district: "forest", points: 200, hint: "Get away from a chase, then sneak back within 3 m of that person in 15 seconds." });
  tasks.define({
    id: "zoo_mafia",
    title: "Goose Mafia",
    district: "zoo",
    points: 250,
    target: 3,
    hint: "Honk next to the zoo geese to recruit them. With 3 recruits around you, honk near 3 different people.",
  });

  // Hat Collector: every hat taken off a head counts.
  for (const h of ctx.humans) {
    h.onRobbed.add((item) => {
      if (!item.hasTag("hat")) return;
      tasks.progress("village_hatCollector", 1, h);
      ctx.chaos.add(10, "Hat trick");
      h.say("My hat!", 2);
    });
  }

  // Fake Escape: remember who just lost the goose.
  const escapes = new Map<Human, number>(); // person -> time when the 15 s run out
  for (const h of ctx.humans) {
    h.onStateChange.add((change) => {
      if (change.from === "chase" && change.to === "giveup" && !change.caught && change.human.gooseDistance >= ESCAPE_MIN_DISTANCE) {
        escapes.set(change.human, now + ESCAPE_RETURN_TIME);
      }
    });
  }

  // Invisible Threat
  let lastInvisibleHonk = -99;
  goose.onHonk.add((p) => {
    if (now - lastInvisibleHonk < HONK_GAP) return;
    let victim: Human | null = null;
    let best = HEAR_RANGE;
    for (const h of ctx.humans) {
      if (h.hidden || h.culled || h.behavior?.ignoresGoose) continue;
      if (h.state === "chase" || h.state === "giveup" || h.state === "flee") continue;
      const d = Math.hypot(h.position.x - p.x, h.position.z - p.z);
      if (d > best || h.seesGoose) continue;
      best = d;
      victim = h;
    }
    if (!victim) return;
    lastInvisibleHonk = now;
    victim.say(["Who's there?!", "Hello...? Who's there?!", "Did something just honk?!"][Math.floor(Math.random() * 3)], 2.5);
    ctx.chaos.add(5, "Spooked");
    tasks.progress("forest_invisible", 1, victim);
  });

  // Goose Mafia
  const victims = new Set<Human>();
  goose.onHonk.add((p) => {
    // 1. Recruit every zoo goose that is close enough.
    let recruitedNow = 0;
    for (const g of geese) {
      if (g.recruited || !g.root.isEnabled()) continue;
      if (Math.hypot(g.position.x - p.x, g.position.z - p.z) > RECRUIT_RANGE) continue;
      g.recruit();
      recruitedNow++;
      ctx.labels.say(g.root, "HONK!", 1.4, 1.6);
    }
    const gang = geese.filter((g) => g.recruited);
    if (recruitedNow > 0) {
      ctx.chaos.add(5 * recruitedNow, "Recruited a goose");
      ctx.popup(gang.length >= GANG_SIZE ? `Your gang has ${gang.length} geese! Honk near people!` : `${gang.length} goose${gang.length === 1 ? "" : "s"} joined your gang`);
      return; // the recruiting honk does not scare anybody
    }

    // 2. A real gang (3 recruits close by) scares everybody close to the honk.
    const near = gang.filter((g) => Math.hypot(g.position.x - p.x, g.position.z - p.z) <= GANG_RANGE);
    if (near.length < GANG_SIZE) return;
    for (const g of near) ctx.labels.say(g.root, "HONK!", 1.1, 1.6);
    for (const h of ctx.humans) {
      if (h.hidden || h.culled || h.steadfast || h.state === "flee") continue;
      if (Math.hypot(h.position.x - p.x, h.position.z - p.z) > SCARE_RANGE) continue;
      h.say("A GANG OF GEESE!", 2.5);
      h.scare(p.x, p.z, 4);
      if (!victims.has(h)) {
        victims.add(h);
        ctx.chaos.add(15, "Gang scare");
        tasks.progress("zoo_mafia", 1, h);
      }
    }
  });

  // ---------- Every frame ----------

  const staring = new Map<Human, number>();
  const gooseFacing = { x: 0, z: 0 };

  ctx.onUpdate.add((dt) => {
    // The gate and the board; they also keep the goose in (and out).
    gate.update(dt);
    plank.update(dt);
    gate.barrier.apply(goose.position, 0.4);
    plank.barrier.apply(goose.position, 0.4);

    // The keeper caught the goose in the zoo.
    if (catchTimer >= 0) {
      catchTimer -= dt;
      if (catchTimer < 0 && !goose.isStunned) lockUp();
      else if (catchTimer < 0) catchTimer = 0.2;
    }

    if (locked) {
      if (!insidePen(goose.position.x, goose.position.z)) {
        // Out! (through the gate or the board)
        locked = false;
        tasks.complete("zoo_escape", keeper);
        keeper.say("HEY! How did you get out?!", 3);
      } else {
        if (!wantRelease && !gate.isOpen) wantRelease = true;
        if (now - lockedAt > LOCK_FAILSAFE && !gate.isOpen) {
          gate.open();
          ctx.popup("The gate creaks open by itself...");
        }
      }
    }

    updateGeese(dt);
    updateStaring(dt);
    updateEscapes();
  });

  function updateGeese(dt: number): void {
    let slot = 0;
    for (const g of geese) if (g.mode === "follow") g.slot = slot++;
    for (const g of geese) {
      const far = Math.hypot(g.position.x - goose.position.x, g.position.z - goose.position.z) > WILD_AWAKE_DISTANCE;
      if (g.mode === "wild" && far) {
        if (g.root.isEnabled()) g.root.setEnabled(false);
        continue;
      }
      if (!g.root.isEnabled()) g.root.setEnabled(true);
      if (g.mode === "follow") g.updateFollow(dt, ctx);
      else if (g.mode === "home") g.updateHome(dt, ctx);
      else g.updateWild(dt, ctx);
    }
  }

  // The Staring Contest
  function updateStaring(dt: number): void {
    const g = goose.position;
    gooseFacing.x = Math.sin(goose.root.rotation.y);
    gooseFacing.z = Math.cos(goose.root.rotation.y);
    const still = goose.speed < STARE_MAX_SPEED && g.y < 0.3 && !goose.isStunned;
    for (const h of ctx.humans) {
      let ok = false;
      if (still && !h.hidden && !h.culled && h.state !== "chase" && h.state !== "giveup" && h.state !== "flee") {
        const dx = h.position.x - g.x;
        const dz = h.position.z - g.z;
        const dist = Math.hypot(dx, dz);
        ok = dist <= STARE_RANGE && dist > 0.05 && (dx * gooseFacing.x + dz * gooseFacing.z) / dist > STARE_FACING && h.seesGoose;
      }
      if (!ok) {
        if (staring.has(h)) staring.delete(h);
        continue;
      }
      const t = (staring.get(h) ?? 0) + dt;
      staring.set(h, t);
      if (t >= STARE_TIME && !tasks.isDone("village_staring")) {
        staring.delete(h);
        h.say("W-what are you looking at?!", 3);
        tasks.complete("village_staring", h);
        h.calmDown();
        walkAway(h, g.x, g.z, 4);
      } else if (t >= 3 && t - dt < 3) {
        h.say("Um... can I help you?", 2); // the awkward middle of the contest
      }
    }
  }

  // Fake Escape: the goose is back within 3 m of the person it just escaped from.
  function updateEscapes(): void {
    for (const [h, until] of escapes) {
      if (now > until) {
        escapes.delete(h);
        continue;
      }
      if (h.hidden || h.culled) continue;
      if (h.gooseDistance < ESCAPE_RETURN_RANGE) {
        escapes.delete(h);
        h.say("WHAT?! How?!", 3);
        tasks.complete("forest_fakeEscape", h);
      }
    }
  }

  wilds = {
    keeper,
    geese,
    gate,
    plank,
    isLocked: () => locked,
    lockUp,
    startFeeding,
    insidePen: () => insidePen(goose.position.x, goose.position.z),
  };
  // Dev-only hook so automated tests can look at the zoo (like window.__game).
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__wilds = wilds;
}
