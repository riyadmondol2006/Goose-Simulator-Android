import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Human, HumanBehavior, HumanPose } from "../../entities/Human";
import { Item } from "../../entities/Item";
import { flatMaterial } from "../../utils/materials";
import { roundedBox } from "../../utils/shapes";
import { NEST } from "../../world/Nest";
import type { GameContext } from "../GameContext";
import { wilds, type ZooGoose } from "../pranks/wilds";

// The people and things that only exist in the story: Mayor Plumley, the papers the goose brings home, the notice board, the
// pump, the feathers. Created when a chapter starts, so free roam never has them. What happens with them is in Chapters.ts.

export type PaperId = "notice" | "newspaper" | "petition" | "speech" | "plans" | "receipt";

const STARTLED_SECONDS = 1.2;
const MAYOR_HOME = { x: 24, z: -3 }; // where the mayor waits (hidden) until he is needed
export const PUMP = { x: -10.6, z: 6.8 }; // on the grass between the pond and the plaza
export const PUMP_STAND = { x: PUMP.x + 1.25, z: PUMP.z - 0.35 }; // where the mayor stands to crank it

// Where each paper lies in the nest once it was brought home: [x, z, turn].
const NEST_SPOTS: Record<PaperId, [number, number, number]> = {
  notice: [-0.45, 0.35, 0.4],
  newspaper: [0.45, 0.3, -0.5],
  petition: [0.1, -0.5, 1.2],
  speech: [-0.6, -0.35, 2.1],
  plans: [0.65, -0.3, 0.9],
  receipt: [0.05, 0.75, -0.9],
};

export class StoryWorld {
  readonly mayor: Human;
  readonly mayorHat: Item;
  readonly papers = new Map<PaperId, Item>();
  readonly flags = new Set<string>(); // small facts of the chapter ("speechTaken")
  // Feathers to follow: hidden once the goose picked them up.
  feathers: { x: number; z: number; node: TransformNode; found: boolean }[] = [];
  pump: { wheelNode: TransformNode; wheel: Item; spare: Mesh; level: number } | null = null;

  private readonly nest: TransformNode;
  private time = 0;
  private replaced = new Map<Human, HumanBehavior | null>(); // people whose daily life the story borrowed

  constructor(readonly ctx: GameContext) {
    this.nest = new TransformNode("story_nest", ctx.scene);
    this.nest.position.set(NEST.x, 0.13, NEST.z);

    this.mayor = ctx.addHuman({
      name: "story_mayor",
      label: "Mayor Plumley",
      shirt: "#5d2f6e",
      pants: "#2b2536",
      hair: "#b9b4ac",
      x: MAYOR_HOME.x,
      z: MAYOR_HOME.z,
      wanderRadius: 1,
      ownedItem: null,
      walkSpeed: 2.1,
      chaseSpeed: 5.8,
    });
    this.mayorHat = this.makeMayorHat();
    // (Not one of the game's items: a goose reaching for his speech or his wheel should not end up with his hat.)
    for (const mesh of this.mayorHat.meshes) ctx.shadows.addShadowCaster(mesh);
    this.mayor.holdItem(this.mayorHat, "head");
    // Something was snatched from right under his nose: he is lost for words before he runs (see startle()).
    ctx.goose.onGrab.add((item) => {
      if (this.mayor.state === "chase" && [...this.papers.values()].includes(item)) this.startle();
    });
    this.mayor.steadfast = true;
    this.mayor.setHidden(true);
    this.mayor.behavior = { ignoresGoose: true, update: (h) => h.stop() };
  }

  // Call every frame while the story runs.
  update(dt: number): void {
    this.time += dt;
    this.feathers.forEach((f, i) => {
      if (f.found) return;
      f.node.position.y = 0.55 + Math.sin(this.time * 2.2 + i) * 0.1;
      f.node.rotation.y += dt * 1.6;
    });
  }

  // ---------- The mayor ----------

  // He stands somewhere, looking at a point. (He never notices the goose by himself; the story decides when he does.)
  mayorStands(x: number, z: number, lookX: number, lookZ: number, pose: HumanPose = "stand"): void {
    const m = this.mayor;
    m.setHidden(false);
    m.calmDown();
    m.pose = pose;
    m.teleport(x, z);
    m.root.rotation.y = Math.atan2(lookX - x, lookZ - z);
    this.mayorDoes((h, dt) => {
      h.stop();
      h.pose = pose;
      h.face(lookX, lookZ, dt);
    });
  }

  mayorDoes(update: (h: Human, dt: number) => void): void {
    this.mayor.behavior = { ignoresGoose: true, update };
  }

  // The goose took something from him: he throws his hands up, and only then gives chase. (Without the pause he would catch
  // the goose at once, because it has to stand next to him to take it.)
  startle(): void {
    const m = this.mayor;
    let left = STARTLED_SECONDS;
    m.calmDown();
    this.mayorDoes((h, dt) => {
      h.stop();
      if (left <= 0) {
        h.pose = "stand"; // (the chase is over)
        return;
      }
      left -= dt;
      h.pose = "handsUp";
      if (left <= 0) h.startChase();
    });
  }

  mayorLeaves(): void {
    this.mayor.setHidden(true);
    this.mayorDoes((h) => h.stop());
  }

  // ---------- Borrowing people ----------

  // Two people stand and talk (and only have eyes for each other) until giveBack().
  chatting(a: { name: string; x: number; z: number }, b: { name: string; x: number; z: number }): void {
    this.standing(a.name, a.x, a.z, b.x, b.z);
    this.standing(b.name, b.x, b.z, a.x, a.z);
  }

  standing(name: string, x: number, z: number, lookX: number, lookZ: number, pose: HumanPose = "stand"): Human | null {
    const h = this.ctx.humans.find((p) => p.name === name);
    if (!h) return null;
    if (!this.replaced.has(h)) this.replaced.set(h, h.behavior);
    h.setHidden(false);
    h.calmDown();
    h.pose = pose;
    h.teleport(x, z);
    h.root.rotation.y = Math.atan2(lookX - x, lookZ - z);
    h.behavior = {
      ignoresGoose: true,
      update: (p, dt) => {
        p.stop();
        p.pose = pose;
        // Something pushed them away (a chase, a scare): walk back first.
        if (Math.hypot(p.position.x - x, p.position.z - z) > 0.8) p.moveTo(x, z, dt);
        else p.face(lookX, lookZ, dt);
      },
    };
    return h;
  }

  // Everybody goes back to their own day.
  giveBack(): void {
    for (const [h, behavior] of this.replaced) {
      h.behavior = behavior;
      h.pose = "stand";
    }
    this.replaced.clear();
  }

  // ---------- The other geese ----------

  get geese(): ZooGoose[] {
    return wilds?.geese ?? [];
  }

  get flock(): ZooGoose[] {
    return this.geese.filter((g) => g.recruited);
  }

  flockNear(x: number, z: number, range: number): number {
    return this.flock.filter((g) => Math.hypot(g.position.x - x, g.position.z - z) < range).length;
  }

  // The geese already live at the pond (the last chapter).
  bringFlockHome(): void {
    this.geese.forEach((g, i) => {
      const a = 0.6 + i * 1.1;
      g.root.setEnabled(true);
      g.root.position.set(NEST.x + Math.cos(a) * 2.6, 0, NEST.z + Math.sin(a) * 2.6);
      g.recruit();
      g.loyal = true;
    });
  }

  // ---------- Papers ----------

  // Creates a paper lying at (x, z), ready to be grabbed. With `loose` false nobody can take it until setLoose().
  paper(id: PaperId, x: number, z: number, loose = true): Item {
    const item = this.makePaper(id, x, z);
    this.papers.set(id, item);
    if (loose) this.ctx.addItem(item);
    return item;
  }

  // From now on the goose can grab it.
  setLoose(item: Item): void {
    if (!this.ctx.items.includes(item)) this.ctx.addItem(item);
  }

  // The notice (and the receipt) hang on a small board on a post.
  postPaper(id: PaperId, x: number, z: number, yaw: number): Item {
    const { scene, shadows, colliders } = this.ctx;
    const wood = flatMaterial(scene, "story_postWood", "#8a5f3a");
    const post = new TransformNode(`story_post_${id}`, scene);
    post.position.set(x, 0, z);
    post.rotation.y = yaw;
    const pole = roundedBox("story_pole", { width: 0.12, height: 1.15, depth: 0.12 }, scene);
    pole.position.set(0, 0.57, -0.08);
    const board = roundedBox("story_board", { width: 0.72, height: 0.6, depth: 0.05 }, scene);
    board.position.set(0, 0.85, 0);
    for (const mesh of [pole, board]) {
      mesh.material = wood;
      mesh.parent = post;
      shadows.addShadowCaster(mesh);
    }
    colliders.addCircle(x, z, 0.12, 1.2);
    const pin = new TransformNode(`story_pin_${id}`, scene); // the paper lies flat by itself: tilt it up against the board
    pin.parent = post;
    pin.position.set(0, 0.85, 0.045);
    pin.rotation.x = Math.PI / 2;
    const item = this.paper(id, x, z);
    item.attach({ name: "story_post" }, pin, 0, 0, 0);
    return item;
  }

  // The paper is home: it becomes part of the nest (and can no longer be picked up).
  tuckIntoNest(id: PaperId, item: Item): void {
    const [x, z, turn] = NEST_SPOTS[id];
    const spot = new TransformNode(`story_nest_${id}`, this.ctx.scene);
    spot.parent = this.nest;
    spot.position.set(x, 0.01 * this.nest.getChildren().length, z);
    spot.rotation.y = turn;
    item.attach({ name: "story_nest" }, spot, 0, 0, 0);
    const index = this.ctx.items.indexOf(item);
    if (index >= 0) this.ctx.items.splice(index, 1);
  }

  // The papers of the chapters before this one.
  fillNest(ids: PaperId[]): void {
    for (const id of ids) this.tuckIntoNest(id, this.makePaper(id, NEST.x, NEST.z));
  }

  private makePaper(id: PaperId, x: number, z: number): Item {
    const { scene } = this.ctx;
    const mat = (name: string, hex: string) => flatMaterial(scene, `story_${name}`, hex);
    const box = (w: number, h: number, d: number) => roundedBox("story_part", { width: w, height: h, depth: d }, scene, Math.min(h, 0.02) / 2);
    if (id === "plans") {
      const roll = new Item(scene, { name: "story_plans", shape: { kind: "box", width: 0.62, height: 0.14, depth: 0.14 }, mass: 0.2, tags: ["paper"] }, x, z);
      const tube = MeshBuilder.CreateCylinder("story_roll", { diameter: 0.14, height: 0.62, tessellation: 14 }, scene);
      tube.rotation.z = Math.PI / 2;
      roll.addPart(tube, mat("blueprint", "#2f62b5"), 0, 0.07, 0);
      const band = MeshBuilder.CreateCylinder("story_band", { diameter: 0.155, height: 0.06, tessellation: 14 }, scene);
      band.rotation.z = Math.PI / 2;
      roll.addPart(band, mat("band", "#e8e4d6"), 0, 0.07, 0);
      return roll;
    }
    const [w, d] = id === "receipt" ? [0.26, 0.4] : id === "newspaper" ? [0.58, 0.42] : [0.44, 0.56];
    const color = id === "receipt" ? "#f7e58a" : id === "petition" ? "#f3f7ee" : "#fbf8ee";
    const item = new Item(scene, { name: `story_${id}`, shape: { kind: "box", width: w, height: 0.05, depth: d }, mass: 0.1, tags: ["paper"] }, x, z);
    item.addPart(box(w, 0.03, d), mat(`sheet_${id}`, color), 0, 0.02, 0);
    const line = (width: number, lz: number, hex: string, lx = 0) => item.addPart(box(width, 0.01, 0.028), mat(`ink_${hex}`, hex), lx, 0.038, lz);
    if (id === "notice") {
      // A pond with a big red cross through it.
      const pond = MeshBuilder.CreateCylinder("story_pondPicture", { diameter: 0.27, height: 0.01, tessellation: 20 }, scene);
      item.addPart(pond, mat("pondPicture", "#3a8fd6"), 0, 0.038, 0.06);
      for (const turn of [Math.PI / 4, -Math.PI / 4]) {
        const bar = box(0.4, 0.012, 0.045);
        bar.rotation.y = turn;
        item.addPart(bar, mat("cross", "#d62f2f"), 0, 0.045, 0.06);
      }
      line(0.32, -0.16, "#2a2a2a");
      line(0.24, -0.21, "#2a2a2a");
    } else if (id === "newspaper") {
      line(0.5, 0.15, "#d62f2f");
      for (let i = 0; i < 4; i++) line(0.46, 0.06 - i * 0.055, "#2a2a2a");
    } else {
      const ink = id === "petition" ? "#1f8a4c" : "#2a2a2a"; // every signature in the same green ink
      const rows = id === "receipt" ? 5 : 7;
      for (let i = 0; i < rows; i++) line(w * (0.55 + ((i * 7) % 4) * 0.09), d * 0.36 - (i * d * 0.72) / (rows - 1), ink, ((i % 3) - 1) * 0.015);
    }
    return item;
  }

  // ---------- The pump ----------

  buildPump(): void {
    const { scene, shadows, colliders, pond } = this.ctx;
    const mat = (name: string, hex: string) => flatMaterial(scene, `story_${name}`, hex);
    const root = new TransformNode("story_pump", scene);
    root.position.set(PUMP.x, 0, PUMP.z);
    const add = (mesh: Mesh, hex: string, x: number, y: number, z: number) => {
      mesh.material = mat(`pump_${hex}`, hex);
      mesh.parent = root;
      mesh.position.set(x, y, z);
      shadows.addShadowCaster(mesh);
      return mesh;
    };
    add(roundedBox("story_pumpBase", { width: 1.3, height: 0.2, depth: 1 }, scene, 0.05), "#4a4d55", 0, 0.1, 0);
    add(roundedBox("story_pumpBody", { width: 0.9, height: 0.7, depth: 0.7 }, scene, 0.12), "#d8572a", 0, 0.55, 0);
    add(MeshBuilder.CreateCylinder("story_pumpDome", { diameter: 0.5, height: 0.35, tessellation: 16 }, scene), "#b8431d", 0, 1.02, 0);
    add(MeshBuilder.CreateCylinder("story_pumpChimney", { diameter: 0.12, height: 0.5, tessellation: 10 }, scene), "#33353b", -0.3, 1.1, 0.15);
    // The hose: from the pump into the pond.
    const dx = pond.x - PUMP.x;
    const dz = pond.z - PUMP.z;
    const length = Math.hypot(dx, dz) - pond.radius * 0.7;
    const hose = add(MeshBuilder.CreateCylinder("story_hose", { diameter: 0.2, height: length, tessellation: 10 }, scene), "#2c2e33", 0, 0, 0);
    hose.rotation.x = Math.PI / 2;
    const hoseTurn = new TransformNode("story_hoseTurn", scene);
    hoseTurn.parent = root;
    hoseTurn.rotation.y = Math.atan2(dx, dz);
    hose.parent = hoseTurn;
    hose.position.set(0, 0.14, length / 2 + 0.3);
    colliders.addCircle(PUMP.x, PUMP.z, 0.75, 1.3);

    // For the ceremony nobody was invited to: a red ribbon between two poles, and a very large pair of scissors.
    const poles: [number, number][] = [[-0.9, -1.5], [1.5, -1.5]];
    for (const [x, z] of poles) add(MeshBuilder.CreateCylinder("story_pole", { diameter: 0.07, height: 1.05, tessellation: 8 }, scene), "#e8e4d6", x, 0.52, z);
    add(roundedBox("story_ribbon", { width: 2.4, height: 0.12, depth: 0.02 }, scene, 0.005), "#d62f2f", 0.3, 0.9, -1.5);
    for (const side of [-1, 1]) {
      const loop = add(MeshBuilder.CreateSphere("story_bow", { diameter: 1, segments: 8 }, scene), "#d62f2f", 0.3 + side * 0.14, 0.92, -1.53);
      loop.scaling.set(0.26, 0.18, 0.08);
      // One half of the scissors: a blade and a handle ring, leaning against the pump.
      const blade = add(roundedBox("story_blade", { width: 0.1, height: 0.75, depth: 0.03 }, scene, 0.01), "#c9ced6", -0.72, 0.95, -0.35);
      blade.rotation.z = side * 0.22;
      const ring = add(MeshBuilder.CreateTorus("story_handle", { diameter: 0.2, thickness: 0.045, tessellation: 14 }, scene), "#2f62b5", -0.72 + side * 0.13, 0.47, -0.35);
      ring.rotation.x = Math.PI / 2;
    }

    // The wheel sits on the side where the mayor stands. A spare one appears when the first is stolen.
    const wheelNode = new TransformNode("story_wheelNode", scene);
    wheelNode.parent = root;
    wheelNode.position.set(0.52, 0.62, -0.1);
    wheelNode.rotation.z = -Math.PI / 2;
    const ring = () => MeshBuilder.CreateTorus("story_wheel", { diameter: 0.42, thickness: 0.07, tessellation: 18 }, scene);
    const wheel = new Item(scene, { name: "story_wheel", shape: { kind: "cylinder", diameter: 0.46, height: 0.08 }, mass: 0.5, tags: ["wheel"] }, PUMP.x + 1, PUMP.z);
    wheel.addPart(ring(), mat("wheelRed", "#d62f2f"), 0, 0.04, 0);
    wheel.addPart(roundedBox("story_spoke", { width: 0.4, height: 0.05, depth: 0.05 }, scene, 0.02), mat("wheelRed", "#d62f2f"), 0, 0.04, 0);
    wheel.addPart(roundedBox("story_spoke", { width: 0.05, height: 0.05, depth: 0.4 }, scene, 0.02), mat("wheelRed", "#d62f2f"), 0, 0.04, 0);
    this.ctx.addItem(wheel);
    wheel.attach({ name: "story_pump" }, wheelNode, 0, 0, 0);
    const spare = ring();
    spare.material = mat("wheelYellow", "#ffcf2e");
    spare.parent = wheelNode;
    spare.setEnabled(false);
    shadows.addShadowCaster(spare);
    this.pump = { wheelNode, wheel, spare, level: 0 };
  }

  // ---------- Feathers ----------

  dropFeathers(points: [number, number][]): void {
    const { scene } = this.ctx;
    const grey = flatMaterial(scene, "story_feather", "#c9c9c2");
    const dark = flatMaterial(scene, "story_featherQuill", "#85857f");
    this.feathers = points.map(([x, z], i) => {
      const node = new TransformNode(`story_feather${i}`, scene);
      node.position.set(x, 0.55, z);
      node.rotation.z = 0.5;
      const vane = MeshBuilder.CreateSphere("story_vane", { diameter: 1, segments: 8 }, scene);
      vane.scaling.set(0.15, 0.6, 0.05);
      vane.material = grey;
      const quill = roundedBox("story_quill", { width: 0.03, height: 0.75, depth: 0.03 }, scene, 0.01);
      quill.position.y = -0.08;
      quill.material = dark;
      vane.parent = node;
      quill.parent = node;
      return { x, z, node, found: false };
    });
  }

  private makeMayorHat(): Item {
    const { scene } = this.ctx;
    const hat = new Item(scene, { name: "story_mayorHat", shape: { kind: "cylinder", diameter: 0.5, height: 0.34 }, mass: 0.3, tags: ["hat"] }, MAYOR_HOME.x, MAYOR_HOME.z);
    const felt = flatMaterial(scene, "story_mayorFelt", "#2a1f38");
    const cylinder = (d: number, h: number) => MeshBuilder.CreateCylinder("story_hatPart", { diameter: d, height: h, tessellation: 16 }, scene);
    hat.addPart(cylinder(0.56, 0.03), felt, 0, 0.015, 0);
    hat.addPart(cylinder(0.34, 0.32), felt, 0, 0.17, 0);
    hat.addPart(cylinder(0.355, 0.06), flatMaterial(scene, "story_mayorBand", "#ffcf2e"), 0, 0.07, 0);
    return hat;
  }
}
