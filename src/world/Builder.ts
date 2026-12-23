import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox, PhysicsShapeCylinder } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Colliders } from "./Colliders";
import { BIG, bevelBox, prismMesh, rockMesh, roundedBox, SCENERY_SEGMENTS } from "../utils/shapes";
import { sceneryMaterial } from "./SceneryMaterial";

// Painted scenery gets a little baked light (see paintVertices): darker where it meets the ground, a soft gradient from
// bottom to top, and a slight random tint per piece so a row of identical trees or fence posts isn't one flat color.
// Foliage also gets a sway weight and windows and lamps a night glow; both are read by SceneryMaterial's shader.
const CONTACT_SHADE = 0.3; // how much darker a wall or trunk is right at the ground
const CONTACT_HEIGHT = 0.5; // ...fading out over about this many meters
const EAVE_SHADE = 0.2; // how much darker a house wall is right under the roof (walls only, see isWall)
const EAVE_HEIGHT = 0.45; // ...fading out over about this many meters
const GRADIENT = 0.14; // bottom-to-top brightness change for ordinary pieces
const FOLIAGE_GRADIENT = 0.38; // and for tree crowns (dark underneath, sunlit on top)
const TINT = 0.06; // random brightness change per piece
const FOLIAGE = new Set(["leaf", "leafLight", "leafDark", "leafAutumn", "bush", "reed", "crop"]);
const FLOWERS = new Set(["flowerPink", "flowerYellow", "flowerWhite", "flowerPurple"]);
// How strongly each material lights up at night (warm light from windows, shop glass and lamp heads).
const GLOW: Record<string, number> = { window: 0.85, gold: 0.75, flame: 1.25, dtLampLight: 1.25, dtGlass: 0.6, dtTowerGlass: 0.35 };
const LAMP_HEADS = new Set(["gold", "flame", "dtLampLight"]);
// Flat paving that gets stone joints drawn on it (all flat ground pieces get a soft mottled texture).
const PAVING = new Set(["plaza", "dtSidewalk"]);

// Ground patches (see Builder.patch): how many points around the edge, and how wide the soft edge is.
const PATCH_POINTS_MIN = 12;
const PATCH_POINTS_MAX = 22;
const PATCH_FEATHER = 1.6; // meters of soft edge (at most 45% of the patch)
const PATCH_Y = 0.012; // every patch lies at this height (above the grass, below all paths and paving)

interface Patch {
  color: Color3;
  alpha: number;
  x: number;
  z: number;
  rx: number;
  rz: number;
  angle: number;
  seed: number;
}

// Where the lamp heads are (a lamp is a lamp-head material at least this high up), for the glow halos at night.
export const lampSpots: { x: number; y: number; z: number }[] = [];

// Small helpers for placing world objects. "Solid" objects stop the goose and the humans
// (through Colliders) and also stop items (through a static Havok body).
// For all helpers, x and z are the CENTER of the object and y is its BOTTOM.
export class Builder {
  // Decoration boxes waiting to be joined, grouped by district and then by material.
  private batches = new Map<string, Map<Material, Mesh[]>>();
  private district = "village";

  constructor(
    readonly scene: Scene,
    private shadows: ShadowGenerator,
    private colliders: Colliders,
  ) {}

  // A box that blocks the goose, humans and items. It stands on the ground. Its looks are joined into the district's
  // meshes like deco() (so walls get the baked contact shading too); the blocking is an invisible box of the same size.
  solidBox(_name: string, x: number, z: number, w: number, h: number, d: number, material: Material): void {
    this.deco(material, x, 0, z, w, h, d);
    this.blocker(x, z, w, d, h);
  }

  // A rock (a seeded, distorted icosphere, see rockMesh) of exactly w x h x d, standing at y. Walk-through: add a
  // blocker() for a solid one, or use solidRock().
  rock(material: Material, x: number, y: number, z: number, w: number, h: number, d: number): void {
    const seed = Math.floor(hash(x * 3.7 + z * 1.3 + y * 7.1) * 1e6);
    const mesh = rockMesh("rock", w, h, d, seed, this.scene);
    mesh.position.set(x, y + h / 2, z);
    this.batch(material, mesh);
  }

  // A rock that blocks like a box of the same size.
  solidRock(x: number, z: number, w: number, h: number, d: number, material: Material): void {
    this.rock(material, x, 0, z, w, h, d);
    this.blocker(x, z, w, d, h);
  }

  // A wooden crate with slats: a dark inside (seen through the gaps), three slats on each side and four corner posts.
  // Exactly w x h x d, standing at y. Walk-through (add a blocker for a solid one).
  crate(wood: Material, inside: Material, x: number, y: number, z: number, w: number, h: number, d: number): void {
    const t = 0.035; // slat thickness
    this.deco(inside, x, y, z, w - 2 * t, h * 0.97, d - 2 * t);
    for (let k = 0; k < 3; k++) {
      const sy = y + h * (0.03 + k * 0.335);
      const sh = h * 0.27;
      this.deco(wood, x, sy, z - d / 2 + t / 2, w, sh, t);
      this.deco(wood, x, sy, z + d / 2 - t / 2, w, sh, t);
      this.deco(wood, x - w / 2 + t / 2, sy, z, t, sh, d - 2 * t);
      this.deco(wood, x + w / 2 - t / 2, sy, z, t, sh, d - 2 * t);
    }
    const post = 0.055;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.deco(wood, x + sx * (w / 2 - post / 2), y, z + sz * (d / 2 - post / 2), post, h, post);
  }

  // A round wheel standing on the ground: a tyre and a lighter hub cap. The axle runs along x or along z.
  wheel(tyre: Material, hub: Material, x: number, z: number, diameter: number, width: number, axleAlongX: boolean): void {
    for (const [material, size, thick, sides] of [[tyre, diameter, width, 12], [hub, diameter * 0.46, width + 0.02, 8]] as const) {
      const mesh = MeshBuilder.CreateCylinder("wheel", { diameter: size, height: thick, tessellation: sides }, this.scene);
      if (axleAlongX) mesh.rotation.z = Math.PI / 2;
      else mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, diameter / 2, z);
      this.batch(material, mesh);
    }
  }

  // A window on a wall: a frame plate, the dark opening, the glass (smaller, so a dark rim shows around it like a deep
  // reveal), a cross bar and a sill. (x, z) is a point on the wall face, (nx, nz) points out of the wall (one of the
  // axes), y is the bottom of the opening and w x h its size.
  window(m: { frame: Material; dark: Material; glass: Material }, x: number, y: number, z: number, w: number, h: number, nx: number, nz: number, cross = true): void {
    const alongX = Math.abs(nz) > 0.5; // the wall runs along x
    const piece = (mat: Material, along: number, py: number, sw: number, sh: number, depth: number) => {
      const px = alongX ? x + along : x + nx * depth / 2;
      const pz = alongX ? z + nz * depth / 2 : z + along;
      this.deco(mat, px, py, pz, alongX ? sw : depth, sh, alongX ? depth : sw);
    };
    piece(m.frame, 0, y - 0.09, w + 0.18, h + 0.18, 0.05);
    piece(m.dark, 0, y, w, h, 0.07);
    piece(m.glass, 0, y + 0.06, w - 0.12, h - 0.12, 0.075);
    if (cross) {
      piece(m.frame, 0, y + 0.03, 0.05, h - 0.06, 0.1);
      piece(m.frame, 0, y + h * 0.55 - 0.025, w - 0.06, 0.05, 0.1);
    }
    piece(m.frame, 0, y - 0.1, w + 0.3, 0.08, 0.16); // the sill
  }

  // A two-sided roof: two sloping slabs, a ridge cap, and the wall-colored triangles that close the ends (gables).
  // (x, baseY, z) is the middle of the wall tops, w x d the walls, h the roof height. `ridgeAlongX` says which way the
  // ridge runs; the gables are on the other two sides.
  gableRoof(roof: Material, gable: Material, x: number, baseY: number, z: number, w: number, d: number, h: number, ridgeAlongX: boolean, overhang = 0.45): void {
    const length = ridgeAlongX ? w : d; // along the ridge
    const span = (ridgeAlongX ? d : w) / 2; // from the ridge to an eave
    const slope = Math.atan2(h, span);
    const run = Math.hypot(span, h) + overhang;
    const thick = 0.16;
    const yaw = ridgeAlongX ? 0 : Math.PI / 2;
    const place = (mesh: Mesh, across: number, y: number) => {
      mesh.position.set(ridgeAlongX ? x : x + across, y, ridgeAlongX ? z + across : z);
      this.batch(roof, mesh);
    };
    for (const side of [1, -1]) {
      const slab = roundedBox("roofSlab", { width: length + 2 * overhang * 0.6, height: thick, depth: run }, this.scene, undefined, SCENERY_SEGMENTS);
      slab.rotation.set(side * slope, yaw, 0);
      // The slab's top surface runs from the ridge down past the eave: its middle is half a run down the slope,
      // and half its thickness below that line.
      const down = run / 2;
      const across = side * (Math.cos(slope) * down - Math.sin(slope) * thick / 2);
      const y = baseY + h - Math.sin(slope) * down - Math.cos(slope) * thick / 2;
      place(slab, across, y);
    }
    const ridge = roundedBox("roofRidge", { width: length + 2 * overhang * 0.6 + 0.04, height: 0.14, depth: 0.24 }, this.scene, undefined, SCENERY_SEGMENTS);
    ridge.rotation.y = yaw;
    place(ridge, 0, baseY + h - 0.06);
    // The gables: one prism under the roof (only its two triangle ends show). It starts a little down inside the walls
    // and stays a little under the roof line, so its slopes never touch the roof's top (no flicker), and its ends sit
    // 1 cm inside the wall faces.
    const prism = prismMesh("gable", length - 0.02, span * 2, h + 0.05, this.scene);
    prism.rotation.y = yaw;
    prism.position.set(x, baseY - 0.15, z);
    this.batch(gable, prism);
  }

  // An invisible round blocker (for tree trunks, lamp posts, stall posts).
  solidPole(x: number, z: number, radius: number, height: number): void {
    const node = new TransformNode("pole", this.scene);
    node.position.set(x, 0, z);
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = new PhysicsShapeCylinder(Vector3.Zero(), new Vector3(0, height, 0), radius, this.scene);
    this.colliders.addCircle(x, z, radius, height);
  }

  // A four-sided roof (or a tent). The width and depth are the size of its base. Joined into the district's meshes,
  // with flat faces (a 4-sided cylinder has smooth normals, which shaded the roof like a soft cushion).
  pyramid(name: string, x: number, y: number, z: number, w: number, d: number, h: number, material: Material): void {
    const roof = MeshBuilder.CreateCylinder(name, { diameterTop: 0, diameterBottom: Math.SQRT2, height: h, tessellation: 4 }, this.scene);
    roof.rotation.y = Math.PI / 4; // corners line up with the walls
    roof.bakeCurrentTransformIntoVertices();
    roof.scaling.set(w, 1, d);
    roof.bakeCurrentTransformIntoVertices();
    roof.convertToFlatShadedMesh();
    roof.position.set(x, y + h / 2, z);
    this.batch(material, roof);
  }

  // An invisible solid box (for fences: the looks are drawn with deco(), the blocking is done here).
  blocker(x: number, z: number, w: number, d: number, h: number): void {
    const node = new TransformNode("blocker", this.scene);
    node.position.set(x, 0, z);
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = new PhysicsShapeBox(new Vector3(0, h / 2, 0), Quaternion.Identity(), new Vector3(w, h, d), this.scene);
    this.colliders.addBox(x, z, w, d, h);
  }

  // Everything batched after this call belongs to the named district (the village, the forest, ...).
  // Each district becomes its own set of joined meshes, so the engine can skip a whole district
  // when it is behind you. One joined mesh for the whole map could never be skipped.
  beginDistrict(name: string): void {
    this.district = name;
  }

  // A walk-through decoration box. Boxes with the same material are collected and joined
  // into ONE mesh by finish(), which is much faster to draw than hundreds of small meshes.
  deco(material: Material, x: number, y: number, z: number, w: number, h: number, d: number): void {
    // (Big boxes standing on the ground get no underside: it is never seen.)
    const mesh = Math.min(w, h, d) >= BIG && y < 0.01 ? bevelBox("deco", w, h, d, this.scene, undefined, false) : roundedBox("deco", { width: w, height: h, depth: d }, this.scene, undefined, SCENERY_SEGMENTS);
    mesh.position.set(x, y + h / 2, z);
    this.batch(material, mesh);
    if (LAMP_HEADS.has(material.name) && y >= 2.5 && Math.max(w, d) < 0.8) lampSpots.push({ x, y: y + h / 2, z });
  }

  // A soft-edged, irregular patch of ground color (lawn, forest floor, bare earth, worn grass). (x, z) is its middle,
  // rx and rz its radii (to the outside of the soft edge), `angle` turns it. All patches lie at the same height and are
  // drawn see-through without writing depth, so overlapping patches blend instead of flickering.
  patch(material: Material, x: number, z: number, rx: number, rz: number, angle = 0, alpha = 1): void {
    const color = (material as StandardMaterial).diffuseColor ?? Color3.White();
    const list = this.patches.get(this.district) ?? [];
    list.push({ color, alpha, x, z, rx, rz, angle, seed: Math.floor(hash(x * 1.9 + z * 4.3) * 1e6) });
    this.patches.set(this.district, list);
  }
  private patches = new Map<string, Patch[]>();

  // Adds any mesh (already positioned) to the batch for its material.
  batch(material: Material, mesh: Mesh): void {
    let byMaterial = this.batches.get(this.district);
    if (!byMaterial) {
      byMaterial = new Map();
      this.batches.set(this.district, byMaterial);
    }
    const group = byMaterial.get(material) ?? [];
    group.push(mesh);
    byMaterial.set(material, group);
  }

  // Call once, after everything is placed.
  // Plain one-color materials (most of the scenery) are painted onto the vertices, so a whole district
  // joins into ONE mesh drawn with one shared material. Materials with textures, transparency or glow
  // keep their own joined mesh per district.
  finish(): void {
    for (const [district, byMaterial] of this.batches) {
      const painted: Mesh[] = [];
      const extras: Float32Array[] = []; // per vertex: sway weight, night glow and paving, in the same order as `painted`
      for (const [material, meshes] of byMaterial) {
        if (isPlainColor(material)) {
          const color = (material as StandardMaterial).diffuseColor;
          for (const mesh of meshes) extras.push(paintVertices(mesh, color, material.name));
          painted.push(...meshes);
          continue;
        }
        this.addMerged(meshes, `merged_${district}_${material.name}`, material);
      }
      if (painted.length > 0) {
        const merged = this.addMerged(painted, `merged_${district}_painted`, this.paintedMaterial());
        if (merged) setSceneryExtras(merged, extras);
      }
    }
    this.batches.clear();
    for (const [district, list] of this.patches) this.addPatches(district, list);
    this.patches.clear();
  }

  // All the ground patches of one district as one see-through mesh: a fan of triangles per patch, solid in the middle
  // and fading out over the soft edge (vertex alpha).
  private addPatches(district: string, list: Patch[]): void {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (const p of list) {
      const random = seeded(p.seed);
      const radius = Math.max(p.rx, p.rz);
      const n = Math.round(Math.min(PATCH_POINTS_MAX, Math.max(PATCH_POINTS_MIN, radius * 2)));
      const waves = [1, 2, 3, 5].map((k) => ({ k, amp: (0.2 / k) * (0.5 + random()), phase: random() * Math.PI * 2 }));
      const inner = 1 - Math.min(0.45, PATCH_FEATHER / radius);
      const tint = 1 + (random() - 0.5) * 0.08;
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const base = positions.length / 3;
      const vertex = (lx: number, lz: number, alpha: number) => {
        positions.push(p.x + lx * cos - lz * sin, PATCH_Y, p.z + lx * sin + lz * cos);
        colors.push(p.color.r * tint, p.color.g * tint, p.color.b * tint, alpha * p.alpha);
      };
      vertex(0, 0, 1);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        let r = 1;
        for (const w of waves) r += w.amp * Math.sin(w.k * t + w.phase);
        r = Math.max(0.55, Math.min(1, r / 1.25));
        const ex = Math.cos(t) * p.rx * r;
        const ez = Math.sin(t) * p.rz * r;
        vertex(ex * inner, ez * inner, 1);
        vertex(ex, ez, 0);
      }
      for (let i = 0; i < n; i++) {
        const a = base + 1 + i * 2; // inner point i (its outer point is a + 1)
        const b = base + 1 + ((i + 1) % n) * 2;
        indices.push(base, a, b); // the solid middle (wound so the front faces up)
        indices.push(a, a + 1, b + 1, a, b + 1, b); // the soft edge
      }
    }
    const mesh = new Mesh(`merged_${district}_patches`, this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.colors = colors;
    data.normals = [];
    VertexData.ComputeNormals(positions, indices, data.normals);
    data.applyToMesh(mesh);
    mesh.setVerticesData("gsData", new Float32Array((positions.length / 3) * EXTRAS), false, EXTRAS);
    mesh.hasVertexAlpha = true;
    mesh.material = this.patchMaterial();
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.alphaIndex = 0; // before the lamp pools of light (see Atmosphere)
    mesh.freezeWorldMatrix();
  }

  private patchMat: StandardMaterial | null = null;
  private patchMaterial(): StandardMaterial {
    if (!this.patchMat) {
      this.patchMat = sceneryMaterial(this.scene, "groundPatches");
      this.patchMat.disableDepthWrite = true;
    }
    return this.patchMat;
  }

  private addMerged(meshes: Mesh[], name: string, material: Material): Mesh | null {
    const merged = Mesh.MergeMeshes(meshes, true, true);
    if (!merged) return null;
    merged.name = name;
    merged.material = material;
    merged.receiveShadows = true;
    merged.freezeWorldMatrix(); // it never moves, so the engine can skip updating it
    this.shadows.addShadowCaster(merged);
    return merged;
  }

  // White and matte: the color comes from the vertices (see paintVertices). Sways and glows (see SceneryMaterial).
  private painted: StandardMaterial | null = null;
  private paintedMaterial(): StandardMaterial {
    if (!this.painted) this.painted = sceneryMaterial(this.scene);
    return this.painted;
  }
}

// True for the simple matte colors made by flatMaterial (no textures, see-through parts or glow).
function isPlainColor(material: Material): boolean {
  if (!(material instanceof StandardMaterial)) return false;
  const m = material;
  const black = (c: Color3) => c.r === 0 && c.g === 0 && c.b === 0;
  return (
    !m.diffuseTexture && !m.emissiveTexture && !m.opacityTexture && !m.ambientTexture && !m.bumpTexture &&
    m.alpha >= 1 && m.backFaceCulling && !m.disableLighting && black(m.emissiveColor) && black(m.specularColor)
  );
}

// Colors every vertex of one scenery piece, with the baked light described at the top of this file, and returns
// its sway weight, glow and paving flag per vertex (EXTRAS numbers each).
function paintVertices(mesh: Mesh, color: Color3, materialName: string): Float32Array {
  const count = mesh.getTotalVertices();
  const colors = new Float32Array(count * 4);
  const extras = new Float32Array(count * EXTRAS);
  const local = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!local) {
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    return extras;
  }
  const world = mesh.computeWorldMatrix(true);
  const heights = new Float32Array(count);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    Vector3.TransformCoordinatesFromFloatsToRef(local[i * 3], local[i * 3 + 1], local[i * 3 + 2], world, point);
    heights[i] = point.y;
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const height = maxY - minY;
  // Walls get a darker band under the roof (the eaves), on their sides only (not on a flat top).
  const normals = isWall(materialName) && height > 1.8 ? mesh.getVerticesData(VertexBuffer.NormalKind) : null;
  const foliage = FOLIAGE.has(materialName);
  const flower = FLOWERS.has(materialName);
  const glow = GLOW[materialName] ?? 0;
  const paving = PAVING.has(materialName) ? 1 : 0;
  const p = mesh.position;
  const tint = 1 + (hash(p.x * 1.7 + p.z * 3.1 + p.y * 5.3) - 0.5) * 2 * TINT * (foliage ? 1.6 : 1);
  const onGround = minY < 0.12 && height > 0.15; // flat paving and paths are not shaded
  const gradient = height > 0.25 ? (foliage ? FOLIAGE_GRADIENT : GRADIENT) : 0;
  for (let i = 0; i < count; i++) {
    const y = heights[i];
    const t = height > 0 ? (y - minY) / height : 1;
    let shade = tint * (1 - gradient * (1 - t) + gradient * 0.25);
    if (onGround) shade *= 1 - CONTACT_SHADE * Math.exp(-Math.max(0, y) / CONTACT_HEIGHT);
    if (normals && Math.abs(normals[i * 3 + 1]) < 0.5) shade *= 1 - EAVE_SHADE * Math.exp(-(maxY - y) / EAVE_HEIGHT);
    colors[i * 4] = Math.min(1, color.r * shade);
    colors[i * 4 + 1] = Math.min(1, color.g * shade);
    colors[i * 4 + 2] = Math.min(1, color.b * shade);
    colors[i * 4 + 3] = 1;
    // Foliage sways more the higher it is (so stacked pieces of one tree move together); flowers a little.
    extras[i * EXTRAS] = foliage ? Math.min(1, Math.max(0, (y - 0.6) / 6)) : flower ? Math.min(0.25, y * 0.5) : 0;
    extras[i * EXTRAS + 1] = glow;
    extras[i * EXTRAS + 2] = paving;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  return extras;
}

const point = new Vector3();
const EXTRAS = 3;

// House walls (village, Maple Street, downtown, the border wall): the pieces that get the eave band.
function isWall(materialName: string): boolean {
  return /wall/i.test(materialName) && !/outhouse/i.test(materialName);
}

// A small seeded random generator (for the shapes of the ground patches).
function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A repeatable "random" number from 0 to 1 for a position.
function hash(value: number): number {
  const x = Math.sin(value * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// Joins the per-piece sway, glow and paving numbers into one vertex attribute of the merged mesh. MergeMeshes keeps the pieces'
// vertices in order, so the lists line up (checked, just in case).
function setSceneryExtras(merged: Mesh, extras: Float32Array[]): void {
  const total = extras.reduce((sum, e) => sum + e.length / EXTRAS, 0);
  if (total !== merged.getTotalVertices()) return;
  const data = new Float32Array(total * EXTRAS);
  let offset = 0;
  for (const e of extras) {
    data.set(e, offset);
    offset += e.length;
  }
  merged.setVerticesData("gsData", data, false, EXTRAS);
}
