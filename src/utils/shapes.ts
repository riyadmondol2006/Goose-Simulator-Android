import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";

// Soft, rounded boxes instead of sharp ones: everything in the game was made of plain boxes, which looked
// harsh. A rounded box here is a low-poly sphere stretched out into a box shape, so its corners and edges
// are bevelled and catch the light. It costs about 45 vertices instead of 24.
//
// Shape profiles: big rigid things (walls, houses, a van: the smallest side at least BIG) get FLAT faces with a narrow
// rounded bevel instead (bevelBox). Stretched over a whole wall, the sphere rounding shaded like an inflated pillow.
// Rocks are seeded, distorted icospheres (rockMesh). All three keep exactly the outer size they are given, so the
// colliders built from the same numbers still match.

const SPHERE_SEGMENTS = 4; // more = rounder corners, more vertices (characters and items)
export const SCENERY_SEGMENTS = 2; // coarser rounding for the thousands of scenery pieces: a bevel is enough
const SMALL = 0.06; // boxes thinner than this stay plain (tiny details: nobody sees the rounding)
export const BIG = 0.8; // boxes at least this big on every side get flat faces with a narrow bevel (bevelBox)
const BEVEL = 0.05; // meters: the width of that bevel

export interface BoxOptions {
  width?: number;
  height?: number;
  depth?: number;
  size?: number;
}

// The unit sphere we stretch: positions (= normals) and triangles, made once.
interface Template {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}
const templates = new Map<number, Template>();

function getTemplate(scene: Scene, segments: number): Template {
  const cached = templates.get(segments);
  if (cached) return cached;
  const sphere = MeshBuilder.CreateSphere("roundedBoxTemplate", { diameter: 2, segments }, scene);
  const template = {
    positions: new Float32Array(sphere.getVerticesData("position") as Float32Array),
    uvs: new Float32Array(sphere.getVerticesData("uv") as Float32Array),
    indices: new Uint32Array(sphere.getIndices() as ArrayLike<number>),
  };
  sphere.dispose();
  templates.set(segments, template);
  return template;
}

// A box with rounded edges. `radius` is how round the edges are (meters); by default it scales with the box,
// so small boxes become pill-like and big ones (walls) only get a soft bevel.
export function roundedBox(name: string, options: BoxOptions, scene: Scene, radius?: number, segments = SPHERE_SEGMENTS): Mesh {
  const w = options.width ?? options.size ?? 1;
  const h = options.height ?? options.size ?? 1;
  const d = options.depth ?? options.size ?? 1;
  const smallest = Math.min(w, h, d);
  if (smallest < SMALL) return MeshBuilder.CreateBox(name, options, scene);
  if (radius === undefined && smallest >= BIG) return bevelBox(name, w, h, d, scene);

  const r = Math.min(radius ?? Math.min(0.1, smallest * 0.22), smallest / 2);
  // The inner box: the sphere's corner pieces sit on its corners, so the outside is exactly w x h x d.
  const ix = w / 2 - r;
  const iy = h / 2 - r;
  const iz = d / 2 - r;

  const { positions: unit, uvs, indices } = getTemplate(scene, segments);
  const positions = new Float32Array(unit.length);
  const normals = new Float32Array(unit.length);
  for (let i = 0; i < unit.length; i += 3) {
    const nx = unit[i];
    const ny = unit[i + 1];
    const nz = unit[i + 2];
    // Push each sphere point out to the inner box's matching corner/edge/face, then add the rounding.
    positions[i] = side(nx) * ix + nx * r;
    positions[i + 1] = side(ny) * iy + ny * r;
    positions[i + 2] = side(nz) * iz + nz * r;
    normals[i] = nx;
    normals[i + 1] = ny;
    normals[i + 2] = nz;
  }

  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.uvs = uvs; // so it merges cleanly with spheres and other built-in shapes
  data.applyToMesh(mesh);
  return mesh;
}

// -1, 0 or +1. Values that are almost zero (rounding noise from sin/cos) count as zero.
function side(value: number): number {
  return Math.abs(value) < 1e-6 ? 0 : Math.sign(value);
}

// ---------- Flat faces with a narrow bevel ----------

// A box with flat faces and a narrow rounded bevel on every edge (the bevel's normals turn from one face to the next,
// so an edge catches a thin highlight instead of being a hard line). The side walls get extra rows of vertices near
// the bottom and the top, so the baked contact shading (Builder.paintVertices) can draw a band at the ground and
// under the eaves instead of one long gradient over the whole wall. About 140 vertices.
// `bottom` = false leaves out the underside (for boxes standing on the ground, where nobody sees it).
export function bevelBox(name: string, w: number, h: number, d: number, scene: Scene, bevel = BEVEL, bottom = true): Mesh {
  const r = Math.min(bevel, Math.min(w, h, d) * 0.1);
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const ix = hx - r, iy = hy - r, iz = hz - r;

  // Rows of the side walls (bottom to top): the contact band near the ground, the eave band near the top.
  const rows = [-iy];
  for (const y of [-hy + 0.3, -hy + 0.8, hy - 0.6]) if (y > rows[rows.length - 1] + 0.15 && y < iy - 0.15) rows.push(y);
  rows.push(iy);

  // The outline seen from above: 8 points, each with the normal of its side (a face side or a bevel corner).
  // Each panel goes from one outline point to the next; the bevel panels turn their normal from one face to the next.
  const outline: [number, number, number, number][] = [
    [hx, -iz, 1, 0], [hx, iz, 1, 0], [ix, hz, 0, 1], [-ix, hz, 0, 1],
    [-hx, iz, -1, 0], [-hx, -iz, -1, 0], [-ix, -hz, 0, -1], [ix, -hz, 0, -1],
  ];
  const perimeter = 2 * (w + d);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };
  // A triangle, wound so its front faces the way its normals point (Babylon's front side).
  const tri = (a: number, b: number, c: number): void => {
    const p = positions;
    const ax = p[b * 3] - p[a * 3], ay = p[b * 3 + 1] - p[a * 3 + 1], az = p[b * 3 + 2] - p[a * 3 + 2];
    const bx = p[c * 3] - p[a * 3], by = p[c * 3 + 1] - p[a * 3 + 1], bz = p[c * 3 + 2] - p[a * 3 + 2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const n = normals;
    const dot = cx * (n[a * 3] + n[b * 3] + n[c * 3]) + cy * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + cz * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (dot < 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  };
  const quad = (a: number, b: number, c: number, e: number): void => {
    tri(a, b, c);
    tri(a, c, e);
  };

  // Side walls and the bevels between them
  let along = 0;
  for (let i = 0; i < 8; i++) {
    const [x0, z0, nx0, nz0] = outline[i];
    const [x1, z1, nx1, nz1] = outline[(i + 1) % 8];
    const length = Math.hypot(x1 - x0, z1 - z0);
    let previous: [number, number] | null = null;
    for (const y of rows) {
      const v = (y + hy) / h;
      const a = vertex(x0, y, z0, nx0, 0, nz0, along / perimeter, v);
      const b = vertex(x1, y, z1, nx1, 0, nz1, (along + length) / perimeter, v);
      if (previous) quad(previous[0], previous[1], b, a);
      previous = [a, b];
    }
    along += length;
  }

  // Top and bottom: a flat face and the bevel from the side walls up (or down) to it.
  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  for (const sign of bottom ? [1, -1] : [1]) {
    const y = sign * hy;
    const sideY = sign * iy;
    const cap = [[ix, -iz], [ix, iz], [-ix, iz], [-ix, -iz]].map(([x, z]) => vertex(x, y, z, 0, sign, 0, (x + hx) / w, (z + hz) / d));
    quad(cap[0], cap[1], cap[2], cap[3]);
    for (let i = 0; i < 8; i++) {
      const [x0, z0, nx0, nz0] = outline[i];
      const [x1, z1, nx1, nz1] = outline[(i + 1) % 8];
      const a = vertex(x0, sideY, z0, nx0, 0, nz0, 0, 0);
      const b = vertex(x1, sideY, z1, nx1, 0, nz1, 1, 0);
      const ta = [clamp(x0, ix), clamp(z0, iz)];
      const tb = [clamp(x1, ix), clamp(z1, iz)];
      const c = vertex(ta[0], y, ta[1], 0, sign, 0, 0, 1);
      if (ta[0] === tb[0] && ta[1] === tb[1]) {
        tri(a, b, c); // a corner: the two bevels meet the cap in one point
      } else {
        quad(a, b, vertex(tb[0], y, tb[1], 0, sign, 0, 1, 1), c);
      }
    }
  }

  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.uvs = uvs;
  data.applyToMesh(mesh);
  return mesh;
}

// ---------- Wheels ----------

// Round wheels joined into one mesh (for a car that moves as one piece): one tyre per spot (x, z), centered at y = 0,
// with the axles along x. (Used by the moving cars in pranks/downtown.ts.)
export function wheelsMesh(name: string, scene: Scene, spots: [number, number][], diameter: number, width: number): Mesh {
  const parts = spots.map(([x, z]) => {
    const wheel = MeshBuilder.CreateCylinder(name, { diameter, height: width, tessellation: 12 }, scene);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0, z);
    return wheel;
  });
  const merged = Mesh.MergeMeshes(parts, true) as Mesh;
  merged.name = name;
  return merged;
}

// ---------- Item details (one mesh each, so an item keeps the same number of parts) ----------

// Packing tape around a parcel of w x h x d: one band over the top and down the front and back (along z), and one
// across (along x). Centered on the parcel's middle.
export function parcelBandMesh(name: string, w: number, h: number, d: number, band: number, scene: Scene): Mesh {
  const t = 0.012;
  const piece = (pw: number, ph: number, pd: number, x: number, y: number, z: number) => {
    const mesh = MeshBuilder.CreateBox(name, { width: pw, height: ph, depth: pd }, scene);
    mesh.position.set(x, y, z);
    return mesh;
  };
  const parts = [
    piece(band, t, d + 2 * t, 0, h / 2 + t / 2, 0),
    piece(band, h, t, 0, 0, d / 2 + t / 2),
    piece(band, h, t, 0, 0, -d / 2 - t / 2),
    piece(w + 2 * t, t * 0.9, band, 0, h / 2 + t * 0.55, 0),
    piece(t, h, band, w / 2 + t / 2, 0, 0),
    piece(t, h, band, -w / 2 - t / 2, 0, 0),
  ];
  const merged = Mesh.MergeMeshes(parts, true) as Mesh;
  merged.name = name;
  return merged;
}

// A folded newspaper, w x h x d: two sheets with a rounded fold along the -x edge (the top sheet a little shorter, so
// the layers show at the open edge). Centered on its middle.
export function foldedPaperMesh(name: string, w: number, h: number, d: number, scene: Scene): Mesh {
  const sheet = h / 2;
  const bottom = MeshBuilder.CreateBox(name, { width: w - h / 2, height: sheet, depth: d }, scene);
  bottom.position.set(h / 4, -sheet / 2, 0);
  const top = MeshBuilder.CreateBox(name, { width: w - h / 2 - 0.02, height: sheet, depth: d - 0.01 }, scene);
  top.position.set(h / 4 - 0.01, sheet / 2, 0);
  const fold = MeshBuilder.CreateCylinder(name, { diameter: h, height: d, tessellation: 10 }, scene);
  fold.rotation.x = Math.PI / 2;
  fold.position.set(-w / 2 + h / 2, 0, 0);
  const merged = Mesh.MergeMeshes([bottom, top, fold], true) as Mesh;
  merged.name = name;
  return merged;
}

// ---------- Gables ----------

// A solid triangular prism: the ridge runs along x (length), the base is `width` across (z) and `height` high, from y = 0.
// Flat faces. Used under gable roofs, where only its two triangle ends show.
export function prismMesh(name: string, length: number, width: number, height: number, scene: Scene): Mesh {
  const hx = length / 2;
  const hz = width / 2;
  const slope = Math.hypot(hz, height);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const face = (points: number[][], n: number[]) => {
    const base = positions.length / 3;
    for (const p of points) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
    }
    // Fan, wound so the front faces along n (Babylon: cross(b - a, c - a) . n < 0).
    for (let i = 1; i < points.length - 1; i++) {
      const [a, b, c] = [points[0], points[i], points[i + 1]];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const dot = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
      if (dot < 0) indices.push(base, base + i, base + i + 1);
      else indices.push(base, base + i + 1, base + i);
    }
  };
  for (const sx of [-1, 1]) face([[sx * hx, 0, -hz], [sx * hx, 0, hz], [sx * hx, height, 0]], [sx, 0, 0]);
  for (const sz of [-1, 1]) face([[-hx, 0, sz * hz], [hx, 0, sz * hz], [hx, height, 0], [-hx, height, 0]], [0, hz / slope, (sz * height) / slope]);
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.uvs = new Array((positions.length / 3) * 2).fill(0);
  data.applyToMesh(mesh);
  return mesh;
}

// ---------- Rocks ----------

// A rock: an icosphere pushed in and out by a few smooth waves (picked by `seed`), with a flat base, then stretched to
// exactly w x h x d (centered, like the boxes). Flat shaded, so every facet catches the light differently.
// Big rocks get 80 facets (240 vertices), pebbles and small stones 20 (60 vertices).
export function rockMesh(name: string, w: number, h: number, d: number, seed: number, scene: Scene): Mesh {
  const big = Math.max(w, h, d) >= 0.8;
  const mesh = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: big ? 2 : 1, flat: true }, scene);
  const positions = mesh.getVerticesData("position") as Float32Array | number[];
  const indices = mesh.getIndices() as ArrayLike<number>;
  const random = seeded(seed);
  const waves = Array.from({ length: 4 }, (_, i) => {
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(random() * 2 - 1);
    return {
      x: Math.sin(phi) * Math.cos(theta),
      y: Math.cos(phi),
      z: Math.sin(phi) * Math.sin(theta),
      freq: 1.6 + i * 1.1 + random(),
      phase: random() * Math.PI * 2,
      amp: 0.16 / (1 + i * 0.6),
    };
  });
  const base = -0.45 - random() * 0.15; // where the flat bottom is cut
  const out = new Float32Array(positions.length);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    let s = 1;
    for (const wv of waves) s += wv.amp * Math.sin((x * wv.x + y * wv.y + z * wv.z) * wv.freq + wv.phase);
    const px = x * s, pz = z * s;
    const py = Math.max(base, y * s * (y > 0 ? 0.85 : 1)); // a slightly flatter top and a flat base
    out[i] = px; out[i + 1] = py; out[i + 2] = pz;
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz);
  }
  // Stretch to the exact size, centered on the origin.
  const sx = w / (maxX - minX), sy = h / (maxY - minY), sz = d / (maxZ - minZ);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  for (let i = 0; i < out.length; i += 3) {
    out[i] = (out[i] - cx) * sx;
    out[i + 1] = (out[i + 1] - cy) * sy;
    out[i + 2] = (out[i + 2] - cz) * sz;
  }
  const normals = new Float32Array(out.length);
  VertexData.ComputeNormals(out, indices, normals);
  mesh.setVerticesData("position", out);
  mesh.setVerticesData("normal", normals);
  mesh.refreshBoundingInfo();
  return mesh;
}

// A small seeded random generator (the same as palette.seededRandom, kept here so utils doesn't depend on world).
function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
