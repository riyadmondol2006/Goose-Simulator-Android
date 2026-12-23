import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { WORLD_SIZE } from "./WorldConfig";
import type { Colliders } from "./Colliders";
import { lampSpots } from "./Builder";
import { sceneryState } from "./SceneryMaterial";
import { POND } from "./Village";
import { FOUNTAIN } from "./districts/Park";
import { quality, QualityTier } from "../core/Quality";
import { updateSigns } from "./Signs";
import { bindGrade, GRADE_GLSL, GRADE_UNIFORMS } from "./Sky";

// The look of the town between the big pieces: everything here is cheap (one-time work at load, a handful of extra
// draw calls) and needs nothing from the game logic except the time of day.
//   - the ground gets large soft color patches and darker grass around buildings and under trees (baked into its
//     vertices, so far-away trees and houses look grounded even where the real shadows end)
//   - the pond and the fountain get animated water: waves, sky reflection, a sun glint and a foam edge
//   - at night the lamps get a soft halo and a warm pool of light on the ground, and windows glow (SceneryMaterial);
//     the few lamps nearest the goose also really light things up (a small pool of point lights, by quality tier)
//   - foliage sways (SceneryMaterial), and the shadow map follows the graphics tier (core/Quality.ts)

const GROUND_CELLS = 160; // ground grid (1.5 m squares): enough for soft patches and contact darkening
const HALO_SIZE = 1.5; // meters across, the glow around a lamp head
const POOL_RADIUS = 3.6; // meters, the pool of lamp light on the ground
const LAMP_LIGHT_RANGE = 9; // meters a lamp's point light reaches
const LAMP_LIGHT_FADE = [12, 24]; // lights of lamps this far from the camera's target fade out (so swapping never pops)
const LAMP_REFRESH = 0.3; // seconds between choosing which lamps get the lights

export interface AtmosphereOptions {
  scene: Scene;
  shadows: ShadowGenerator;
  colliders: Colliders;
  daylight: () => number; // 0 at night, 1 by day (GameClock.daylight)
}

export class Atmosphere {
  private time = 0;
  private waterTime = 0;
  private water: ShaderMaterial | null = null;
  private lights: PointLight[] = [];
  private lightRefresh = 0;
  private lightSpots: ({ x: number; y: number; z: number } | null)[] = [];
  private lampMaterials: ShaderMaterial[] = [];
  private lampMeshes: Mesh[] = [];
  private sun: DirectionalLight | null;
  private ambient: HemisphericLight | null;
  private sunDir = new Vector3();
  private sunColor = new Color3();

  constructor(private options: AtmosphereOptions) {
    const { scene } = options;
    this.sun = scene.getLightByName("sun") as DirectionalLight | null;
    this.ambient = scene.getLightByName("ambient") as HemisphericLight | null;
    registerShaders();
    detailGround(scene, options.colliders);
    this.makeWater();
    this.makeLamps();
    this.applyTier(quality.tier);
    quality.onChange.add((tier) => this.applyTier(tier));
    scene.onNewMaterialAddedObservable.add((material) => this.makeRoomForLights(material)); // (people and props added later)
    // After the scene's own per-frame work (the daylight colors are set by then), right before drawing.
    scene.onBeforeCameraRenderObservable.add(() => this.update());
  }

  private applyTier(tier: QualityTier): void {
    const shadowMap = this.options.shadows.getShadowMap();
    const size = tier === "low" ? 512 : 1024; // (2048 measured 0.25 ms slower per frame for little gain)
    if (shadowMap && shadowMap.getSize().width !== size) shadowMap.resize(size);
    this.options.shadows.filteringQuality = tier === "low" ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
    sceneryState.wind = quality.animated ? 1 : 0;
    this.makeLampLights(quality.lampLights);
  }

  // The pool of point lights for the lamps nearest the goose. They only light the ground and the painted scenery
  // (a handful of big meshes), not every person and prop: binding a light costs CPU time for every mesh it touches.
  // Those materials get room for them (StandardMaterial handles 4 lights by default).
  private makeLampLights(count: number): void {
    if (count === this.lights.length) return;
    const scene = this.options.scene;
    for (const light of this.lights) light.dispose();
    this.lights = [];
    this.lightSpots = [];
    for (let i = 0; i < count; i++) {
      const light = new PointLight(`lampLight${i}`, new Vector3(0, -50, 0), scene);
      light.diffuse = new Color3(1, 0.74, 0.42);
      light.specular = Color3.Black();
      light.range = LAMP_LIGHT_RANGE;
      light.intensity = 0;
      light.includedOnlyMeshes = this.litMeshes();
      light.setEnabled(false);
      this.lights.push(light);
      this.lightSpots.push(null);
    }
    for (const material of scene.materials) this.makeRoomForLights(material);
    this.lightRefresh = 0;
  }

  private litMeshes() {
    return this.options.scene.meshes.filter((m) => m.name === "ground" || m.name.endsWith("_painted") || m.name.endsWith("_patches"));
  }

  private makeRoomForLights(material: unknown): void {
    const needed = 2 + this.lights.length;
    if (material instanceof StandardMaterial && material.maxSimultaneousLights < needed) material.maxSimultaneousLights = needed;
  }

  // At night: the lights go to the lamps nearest the camera's target, brightest close by.
  private updateLampLights(night: number, dt: number): void {
    if (this.lights.length === 0) return;
    const on = night > 0.05;
    const camera = this.options.scene.activeCamera as (Camera & { target?: Vector3 }) | null;
    const center = camera?.target ?? camera?.globalPosition;
    // Lights are switched on for the whole night and off by day; in between an unused light just has no intensity
    // (switching lights on and off makes every material check its shader again).
    for (const light of this.lights) if (light.isEnabled() !== (on && !!center)) light.setEnabled(on && !!center);
    if (!on || !center) return;
    this.lightRefresh -= dt;
    if (this.lightRefresh <= 0) {
      this.lightRefresh = LAMP_REFRESH;
      const nearest = lampSpots
        .map((spot) => ({ spot, d: Math.hypot(spot.x - center.x, spot.z - center.z) }))
        .filter((e) => e.d < LAMP_LIGHT_FADE[1])
        .sort((a, b) => a.d - b.d)
        .slice(0, this.lights.length)
        .map((e) => e.spot);
      // Keep lights on lamps that are still chosen, give the free ones to the new lamps.
      const free: number[] = [];
      this.lightSpots.forEach((spot, i) => {
        if (!spot || !nearest.includes(spot)) {
          this.lightSpots[i] = null;
          free.push(i);
        }
      });
      for (const spot of nearest) {
        if (this.lightSpots.includes(spot)) continue;
        const i = free.shift();
        if (i === undefined) break;
        this.lightSpots[i] = spot;
        this.lights[i].position.set(spot.x, spot.y - 0.35, spot.z);
      }
    }
    this.lights.forEach((light, i) => {
      const spot = this.lightSpots[i];
      if (!spot) {
        light.intensity = 0;
        return;
      }
      const d = Math.hypot(spot.x - center.x, spot.z - center.z);
      light.intensity = 1.1 * night * smoothstep(LAMP_LIGHT_FADE[1], LAMP_LIGHT_FADE[0], d);
    });
  }

  private update(): void {
    const scene = this.options.scene;
    const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1);
    this.time += dt;
    const daylight = this.options.daylight();
    const night = smoothstep(0.55, 0.1, daylight);
    sceneryState.time = this.time;
    sceneryState.night = night;
    updateSigns(night);
    if (quality.animated) this.waterTime += dt; // still water on the low tier
    this.updateLampLights(night, dt);

    // Water: the same sky and sun as everything else.
    const camera = scene.activeCamera;
    if (this.sun) {
      this.sunDir.copyFrom(this.sun.direction).scaleInPlace(-1).normalize();
      this.sunColor.copyFrom(this.sun.diffuse).scaleInPlace(this.sun.intensity);
    }
    const light = (this.ambient?.intensity ?? 0.7) * 0.6 + (this.sun?.intensity ?? 0.8) * 0.55;
    const water = this.water;
    if (water) {
      water.setFloat("time", this.waterTime);
      water.setColor3("skyColor", scene.fogColor);
      water.setVector3("sunDir", this.sunDir);
      water.setColor3("sunColor", this.sunColor);
      water.setFloat("light", light);
      water.setFloat("night", night);
      if (camera) water.setVector3("cameraPos", camera.globalPosition);
      setFog(water, scene);
      bindGrade(water, scene);
    }

    // Lamps: only drawn at night.
    const lampsOn = night > 0.02;
    for (const mesh of this.lampMeshes) mesh.isVisible = lampsOn;
    if (lampsOn) {
      for (const material of this.lampMaterials) {
        material.setFloat("strength", night);
        material.setFloat("time", this.time);
        setFog(material, scene);
        if (camera) material.setVector3("cameraPos", camera.globalPosition);
      }
    }
  }

  // ---------- Water ----------

  // One water material for the pond and the fountain. Each pixel finds out how close it is to the shore of whichever
  // of the two it belongs to (they are far apart), for the color depth and the foam.
  private makeWater(): void {
    const scene = this.options.scene;
    const material = new ShaderMaterial("gooseWaterMat", scene, "gooseWater", {
      attributes: ["position"],
      uniforms: ["world", "viewProjection", "time", "poolA", "poolB", "deepColor", "shallowColor", "skyColor", "sunDir", "sunColor", "cameraPos", "light", "night", "fogColor", "fogRange", ...GRADE_UNIFORMS],
      needAlphaBlending: true,
    });
    material.setVector3("poolA", new Vector3(POND.x, POND.z, POND.radius));
    material.setVector3("poolB", new Vector3(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.wallRadius - 0.3));
    material.setColor3("deepColor", new Color3(0.12, 0.4, 0.56));
    material.setColor3("shallowColor", new Color3(0.38, 0.75, 0.84));
    material.backFaceCulling = false;
    material.alphaMode = Constants.ALPHA_COMBINE;
    this.water = material;
    for (const name of ["pondWater", "merged_park_parkWater"]) {
      const mesh = scene.getMeshByName(name);
      if (mesh) mesh.material = material;
    }
  }

  // ---------- Lamps at night ----------

  private makeLamps(): void {
    if (lampSpots.length === 0) return;
    const scene = this.options.scene;

    // Halos: one camera-facing square per lamp, all in one mesh (the vertex shader turns them to the camera).
    const halo = new Mesh("lampHalos", scene);
    const positions: number[] = [];
    const corners: number[] = [];
    const indices: number[] = [];
    // Pools of light: one flat square per lamp on the ground.
    const pool = new Mesh("lampPools", scene);
    const poolPositions: number[] = [];
    const poolCorners: number[] = [];
    const poolIndices: number[] = [];
    lampSpots.forEach((spot, i) => {
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        positions.push(spot.x, spot.y, spot.z);
        corners.push(u, v);
        poolPositions.push(spot.x + u * POOL_RADIUS, 0.09, spot.z + v * POOL_RADIUS);
        poolCorners.push(u, v);
      }
      const k = i * 4;
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
      poolIndices.push(k, k + 2, k + 1, k, k + 3, k + 2);
    });
    const apply = (mesh: Mesh, p: number[], c: number[], idx: number[]) => {
      const data = new VertexData();
      data.positions = p;
      data.indices = idx;
      data.uvs = c;
      data.applyToMesh(mesh);
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = false;
    };
    apply(halo, positions, corners, indices);
    apply(pool, poolPositions, poolCorners, poolIndices);
    // The halos move in the shader, so the bounding box must allow for their size.
    halo.getBoundingInfo().reConstruct(halo.getBoundingInfo().minimum.subtractFromFloats(1, 1, 1), halo.getBoundingInfo().maximum.addInPlaceFromFloats(1, 1, 1));
    halo.doNotSyncBoundingInfo = true;

    const additive = (shader: string, mesh: Mesh) => {
      const material = new ShaderMaterial(`${shader}Mat`, scene, shader, {
        attributes: ["position", "uv"],
        uniforms: ["world", "view", "viewProjection", "strength", "time", "size", "fogColor", "fogRange", "cameraPos"],
        needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_ADD;
      material.disableDepthWrite = true;
      material.backFaceCulling = false;
      material.setFloat("size", HALO_SIZE);
      mesh.material = material;
      mesh.renderingGroupId = 0;
      this.lampMaterials.push(material);
      this.lampMeshes.push(mesh);
    };
    additive("gooseLampHalo", halo);
    additive("gooseLampPool", pool);
    pool.alphaIndex = 1;
    halo.alphaIndex = 2;
  }
}

function setFog(material: ShaderMaterial, scene: Scene): void {
  material.setColor3("fogColor", scene.fogColor);
  material.setVector2("fogRange", new Vector2(scene.fogStart, scene.fogEnd));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------- The ground ----------

// Rebuilds the flat ground as a grid and colors its vertices: big soft patches (lusher and drier grass) and darker
// grass next to walls and under trees. The grass texture is multiplied by these colors.
function detailGround(scene: Scene, colliders: Colliders): void {
  const ground = scene.getMeshByName("ground") as Mesh | null;
  if (!ground) return;
  const n = GROUND_CELLS;
  const size = WORLD_SIZE;
  const step = size / n;
  const data = VertexData.CreateGround({ width: size, height: size, subdivisions: n });
  const count = (n + 1) * (n + 1);
  const occlusion = new Float32Array(count);

  // Darkening around obstacles: each one only touches the grid points near it.
  const half = size / 2;
  const index = (ix: number, iz: number) => iz * (n + 1) + ix;
  const stamp = (minX: number, maxX: number, minZ: number, maxZ: number, amount: (x: number, z: number) => number) => {
    const x0 = Math.max(0, Math.floor((minX + half) / step));
    const x1 = Math.min(n, Math.ceil((maxX + half) / step));
    const z0 = Math.max(0, Math.floor((minZ + half) / step));
    const z1 = Math.min(n, Math.ceil((maxZ + half) / step));
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const a = amount(ix * step - half, iz * step - half);
        if (a > 0) {
          // CreateGround's rows run from -z to +z, the same as iz here
          const k = index(ix, iz);
          occlusion[k] = 1 - (1 - occlusion[k]) * (1 - a);
        }
      }
    }
  };
  for (const c of colliders.all) {
    if (c.kind === "circle") {
      if (c.height < 1.2) continue;
      // A tall thin pole with a wide top is a tree: its crown shades a wide circle. Lamp posts barely shade.
      const reach = c.radius >= 0.18 ? Math.min(3.4, 1.2 + c.radius * 7) : 0.9;
      const strength = c.radius >= 0.18 ? 0.42 : 0.15;
      stamp(c.x - reach, c.x + reach, c.z - reach, c.z + reach, (x, z) => {
        const d = Math.hypot(x - c.x, z - c.z) / reach;
        return d < 1 ? strength * (1 - d) * (1 - d) : 0;
      });
    } else {
      if (c.height < 0.6) continue;
      const reach = Math.min(2.4, 0.9 + c.height * 0.35);
      const strength = Math.min(0.42, 0.18 + c.height * 0.06);
      stamp(c.x - c.halfW - reach, c.x + c.halfW + reach, c.z - c.halfD - reach, c.z + c.halfD + reach, (x, z) => {
        const dx = Math.max(0, Math.abs(x - c.x) - c.halfW);
        const dz = Math.max(0, Math.abs(z - c.z) - c.halfD);
        const d = Math.hypot(dx, dz) / reach;
        return d < 1 ? strength * (1 - d) * (1 - d) : 0;
      });
    }
  }

  const positions = data.positions as number[];
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    // Two octaves of smooth noise: large lush and dry patches.
    const patch = noise(x * 0.035, z * 0.035) * 0.65 + noise(x * 0.11 + 17, z * 0.11 - 9) * 0.35;
    const dry = Math.max(0, patch - 0.55) * 1.6; // 0..~0.7
    const lush = Math.max(0, 0.45 - patch) * 1.4;
    const ao = 1 - occlusion[i];
    const shade = (0.97 + (patch - 0.5) * 0.16) * ao;
    colors[i * 4] = (1 + dry * 0.22 - lush * 0.08) * shade;
    colors[i * 4 + 1] = (1 + dry * 0.04 + lush * 0.02) * shade;
    colors[i * 4 + 2] = (1 - dry * 0.18 + lush * 0.04) * shade;
    colors[i * 4 + 3] = 1;
  }
  data.colors = colors;
  data.applyToMesh(ground, false);
  ground.refreshBoundingInfo();
}

// Smooth value noise (0..1) on a grid of whole numbers.
function noise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = rand(xi, zi);
  const b = rand(xi + 1, zi);
  const c = rand(xi, zi + 1);
  const d = rand(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function rand(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}


// ---------- Shaders ----------

let registered = false;
function registerShaders(): void {
  if (registered) return;
  registered = true;

  // Water: positions in the world, a few moving waves for the normal, the sky reflected at grazing angles (fresnel),
  // a sun glint, darker in the middle, and a foamy line at the shore. Fog by hand (linear, like the scene).
  Effect.ShadersStore["gooseWaterVertexShader"] = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vWorld = p.xyz;
  gl_Position = viewProjection * p;
}`;
  Effect.ShadersStore["gooseWaterFragmentShader"] = `
precision highp float;
varying vec3 vWorld;
uniform float time;
uniform vec3 poolA; // x, z, radius
uniform vec3 poolB;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 skyColor;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 cameraPos;
uniform float light;
uniform float night;
uniform vec3 fogColor;
uniform vec2 fogRange;
${GRADE_GLSL}

vec2 wave(vec2 p, vec2 dir, float freq, float speed, float amp) {
  float k = dot(p, dir) * freq + time * speed;
  return dir * cos(k) * amp * freq;
}

void main() {
  vec2 p = vWorld.xz;
  vec3 pool = length(p - poolA.xy) / poolA.z < length(p - poolB.xy) / poolB.z ? poolA : poolB;
  vec2 rel = p - pool.xy;
  float edge = clamp(length(rel) / pool.z, 0.0, 1.0);
  // Small waves from three directions, plus rings spreading from the middle.
  vec2 slope = wave(p, normalize(vec2(1.0, 0.35)), 2.3, 1.6, 0.045)
             + wave(p, normalize(vec2(-0.45, 1.0)), 3.1, 2.1, 0.03)
             + wave(p, normalize(vec2(0.8, -0.9)), 5.3, 2.9, 0.016);
  float ring = length(rel) * 5.0 - time * 2.2;
  slope += normalize(rel + 0.0001) * cos(ring) * 0.04 * (1.0 - edge);
  vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

  vec3 toEye = normalize(cameraPos - vWorld);
  float fresnel = 0.08 + 0.92 * pow(1.0 - max(dot(toEye, normal), 0.0), 4.0);
  vec3 body = mix(deepColor, shallowColor, smoothstep(0.35, 1.0, edge)) * light;
  vec3 sky = skyColor * (0.85 + 0.25 * light);
  vec3 color = mix(body, sky, fresnel * 0.75);

  // The sun (or the moon) glinting on the waves.
  vec3 halfway = normalize(sunDir + toEye);
  float glint = pow(max(dot(normal, halfway), 0.0), 180.0);
  color += sunColor * glint * 2.2;

  // Foam at the shore, broken up by the waves.
  float foam = smoothstep(0.86, 0.98, edge + slope.x * 0.6 + sin(atan(rel.y, rel.x) * 9.0 + time * 0.8) * 0.02);
  color = mix(color, vec3(0.92, 0.96, 1.0) * (0.55 + 0.45 * light), foam * 0.55);

  // A warm shimmer from the lamps at night.
  color += vec3(1.0, 0.7, 0.35) * night * 0.05 * (0.5 + 0.5 * sin(p.x * 3.0 + time));

  float alpha = mix(0.88, 0.62, smoothstep(0.6, 1.0, edge)) + fresnel * 0.1;
  float dist = length(cameraPos - vWorld);
  float fog = clamp((fogRange.y - dist) / (fogRange.y - fogRange.x), 0.0, 1.0);
  color = mix(fogColor, color, fog);
  gl_FragColor = vec4(grade(color), clamp(alpha, 0.0, 1.0)); // the scene's color grading (see Sky.ts), like the shore around it
}`;

  // Lamp halos: squares that face the camera, with a soft round glow.
  Effect.ShadersStore["gooseLampHaloVertexShader"] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 view;
uniform mat4 viewProjection;
uniform float size;
uniform vec3 cameraPos;
varying vec2 vCorner;
varying float vDist;
void main() {
  vec3 right = vec3(view[0][0], view[1][0], view[2][0]);
  vec3 up = vec3(view[0][1], view[1][1], view[2][1]);
  vec3 p = position + (right * uv.x + up * uv.y) * size;
  vCorner = uv;
  vDist = length(cameraPos - position);
  gl_Position = viewProjection * vec4(p, 1.0);
}`;
  Effect.ShadersStore["gooseLampHaloFragmentShader"] = `
precision highp float;
varying vec2 vCorner;
varying float vDist;
uniform float strength;
uniform float time;
uniform vec2 fogRange;
void main() {
  float d = length(vCorner);
  float glow = pow(max(0.0, 1.0 - d), 2.2) * 0.85 + pow(max(0.0, 1.0 - d * 2.6), 2.0) * 0.9;
  float fog = clamp((fogRange.y - vDist) / (fogRange.y - fogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.45) * glow * strength * fog, 1.0);
}`;

  // Pools of light under the lamps (flat on the ground).
  Effect.ShadersStore["gooseLampPoolVertexShader"] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 viewProjection;
uniform vec3 cameraPos;
varying vec2 vCorner;
varying float vDist;
void main() {
  vCorner = uv;
  vDist = length(cameraPos - position);
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
  Effect.ShadersStore["gooseLampPoolFragmentShader"] = `
precision highp float;
varying vec2 vCorner;
varying float vDist;
uniform float strength;
uniform vec2 fogRange;
void main() {
  float d = length(vCorner);
  float glow = pow(max(0.0, 1.0 - d), 1.8) * 0.32;
  float fog = clamp((fogRange.y - vDist) / (fogRange.y - fogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.38) * glow * strength * fog, 1.0);
}`;
}
