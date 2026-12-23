import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { seededRandom } from "./palette";

// The sky: a big dome around the camera with a color gradient (deep blue overhead, pale at the horizon),
// a soft glow where the sun is, stars at night, and a few low-poly clouds drifting by.
// It follows the camera (it is "infinitely far away") and is drawn without fog.
//
// The scenery's colors go through the scene's color grading (exposure, the neutral tone curve, contrast and the
// vignette, see MainScene); the fog color too, because fog is mixed in before the grading. A plain shader skips all
// that, so the sky used to be a different color from the fogged horizon in front of it. GRADE_GLSL is the same grading,
// done by hand, for the sky (and the water, see Atmosphere.ts): the horizon now melts into the fog.

// The scene's grading as a shader function: `vec3 grade(vec3 color)` (color in gamma space, like a material's).
// Needs the uniforms listed in GRADE_UNIFORMS, set by bindGrade() every frame.
export const GRADE_UNIFORMS = ["gradeExposure", "gradeContrast", "gradeScreen", "gradeVignette1", "gradeVignette2"];
export const GRADE_GLSL = `
uniform float gradeExposure;
uniform float gradeContrast;
uniform vec2 gradeScreen;     // 1 / render size
uniform vec4 gradeVignette1;  // scale x, scale y, center x, center y
uniform vec4 gradeVignette2;  // color, power
vec3 gradeNeutral(vec3 color) {
  const float start = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < start) return color;
  float d = 1.0 - start;
  float newPeak = 1.0 - d * d / (peak + d - start);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, newPeak * vec3(1.0), g);
}
vec3 grade(vec3 color) {
  color = pow(max(color, 0.0), vec3(2.2)) * gradeExposure;
  vec2 xy = gl_FragCoord.xy * gradeScreen * 2.0 - 1.0;
  vec3 v = vec3(xy * gradeVignette1.xy + gradeVignette1.zw, 1.0);
  color *= mix(gradeVignette2.rgb, vec3(1.0), pow(dot(v, v), gradeVignette2.w));
  color = clamp(pow(gradeNeutral(color), vec3(1.0 / 2.2)), 0.0, 1.0);
  vec3 high = color * color * (3.0 - 2.0 * color);
  color = gradeContrast < 1.0 ? mix(vec3(0.5), color, gradeContrast) : mix(color, high, gradeContrast - 1.0);
  return max(color, 0.0);
}`;

// Sets GRADE_UNIFORMS from the scene's image processing (the same numbers Babylon gives its own materials).
export function bindGrade(material: ShaderMaterial, scene: Scene): void {
  const ip: ImageProcessingConfiguration = scene.imageProcessingConfiguration;
  const engine = scene.getEngine();
  const w = engine.getRenderWidth();
  const h = engine.getRenderHeight();
  material.setFloat("gradeExposure", ip.isEnabled ? ip.exposure : 1);
  material.setFloat("gradeContrast", ip.isEnabled ? ip.contrast : 1);
  material.setVector2("gradeScreen", gradeScreen.set(1 / Math.max(1, w), 1 / Math.max(1, h)));
  const sy = Math.tan(ip.vignetteCameraFov * 0.5);
  const sx = sy * (w / Math.max(1, h));
  const mean = Math.sqrt(sx * sy);
  const vx = sx + (mean - sx) * ip.vignetteStretch;
  const vy = sy + (mean - sy) * ip.vignetteStretch;
  material.setVector4("gradeVignette1", gradeV1.set(vx, vy, -vx * ip.vignetteCenterX, -vy * ip.vignetteCenterY));
  const on = ip.isEnabled && ip.vignetteEnabled;
  const c = ip.vignetteColor;
  material.setVector4("gradeVignette2", gradeV2.set(on ? c.r : 1, on ? c.g : 1, on ? c.b : 1, -2 * ip.vignetteWeight));
}
const gradeScreen = new Vector2();
const gradeV1 = new Vector4();
const gradeV2 = new Vector4();

const DOME_RADIUS = 125; // inside the camera's far plane (135 m)
const CLOUD_COUNT = 14;
const CLOUD_HEIGHT = 48;
const CLOUD_SPREAD = 110; // clouds are scattered in a square this big around the camera
const CLOUD_TURN_SPEED = 0.006; // radians per second

Effect.ShadersStore["gooseSkyVertexShader"] = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore["gooseSkyFragmentShader"] = `
precision highp float;
varying vec3 vDir;
uniform vec3 zenithColor;
uniform vec3 horizonColor;
uniform vec3 sunColor;
uniform vec3 sunDir;   // points from the ground toward the sun (or the moon at night)
uniform float stars;   // 0 by day, 1 at night
${GRADE_GLSL}

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vDir);
  float up = clamp(dir.y, 0.0, 1.0);
  // Gradient: pale near the horizon, deeper overhead. Below the horizon stays horizon-colored (hidden by fog anyway).
  vec3 color = mix(horizonColor, zenithColor, pow(up, 0.55));

  // Sun (or moon): a small bright disc with a wide soft glow.
  float facing = max(dot(dir, normalize(sunDir)), 0.0);
  color += sunColor * (pow(facing, 900.0) * 1.6 + pow(facing, 12.0) * 0.35);

  // Stars: small soft points (round, fading at the edge, so they don't flicker as the camera turns), only high enough
  // above the horizon, a few brighter than the rest.
  if (stars > 0.01) {
    vec3 p = dir * 160.0;
    vec3 cell = floor(p);
    float h = hash(cell);
    if (h > 0.996) {
      float r = length(fract(p) - 0.5);
      float glow = smoothstep(0.42, 0.0, r);
      float bright = 0.35 + 0.65 * hash(cell + 3.0);
      color += vec3(0.85, 0.9, 1.0) * glow * glow * bright * stars * smoothstep(0.05, 0.3, up);
    }
  }
  gl_FragColor = vec4(grade(color), 1.0);
}`;

export interface SkyColors {
  zenith: Color3;
  horizon: Color3;
  sun: Color3;
  sunDir: Vector3; // toward the sun or moon
  stars: number;
  daylight?: number; // 0 at night, 1 by day (for the clouds); without it, worked out from `stars`
}

export class Sky {
  private dome: Mesh;
  private material: ShaderMaterial;
  private clouds: TransformNode;
  private cloudMaterial: StandardMaterial;

  constructor(private scene: Scene) {
    this.dome = MeshBuilder.CreateSphere("skyDome", { diameter: DOME_RADIUS * 2, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
    this.dome.infiniteDistance = true; // moves with the camera
    this.dome.isPickable = false;
    this.dome.applyFog = false;

    this.material = new ShaderMaterial("skyMat", scene, "gooseSky", {
      attributes: ["position"],
      uniforms: ["worldViewProjection", "zenithColor", "horizonColor", "sunColor", "sunDir", "stars", ...GRADE_UNIFORMS],
    });
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.dome.material = this.material;
    this.dome.renderingGroupId = 0;

    // Clouds: puffy clusters of squashed low-poly spheres, joined into one mesh.
    this.cloudMaterial = new StandardMaterial("cloudMat", scene);
    this.cloudMaterial.diffuseColor = Color3.White();
    this.cloudMaterial.specularColor = Color3.Black();
    this.cloudMaterial.emissiveColor = new Color3(0.55, 0.55, 0.6);
    this.cloudMaterial.fogEnabled = false; // (opaque: drawn with the scenery, no sorting, no see-through overlaps)

    this.clouds = new TransformNode("clouds", scene);
    const random = seededRandom(31);
    const puffs: Mesh[] = [];
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const cx = (random() - 0.5) * CLOUD_SPREAD * 2;
      const cz = (random() - 0.5) * CLOUD_SPREAD * 2;
      const cy = CLOUD_HEIGHT + random() * 14;
      const size = 6 + random() * 7;
      const count = 3 + Math.floor(random() * 3);
      for (let j = 0; j < count; j++) {
        const puff = MeshBuilder.CreateSphere("puff", { diameter: size * (0.7 + random() * 0.5), segments: 4 }, scene);
        puff.position.set(cx + (j - count / 2) * size * 0.55, cy + random() * size * 0.2, cz + (random() - 0.5) * size * 0.6);
        puff.scaling.y = 0.45;
        puffs.push(puff);
      }
    }
    const cloudMesh = Mesh.MergeMeshes(puffs, true, true) as Mesh;
    cloudMesh.name = "skyClouds";
    cloudMesh.material = this.cloudMaterial;
    cloudMesh.parent = this.clouds;
    cloudMesh.isPickable = false;
    cloudMesh.alwaysSelectAsActiveMesh = true; // it follows the camera, so it is always around you
  }

  // Call every frame with the colors of the moment and how many seconds passed.
  update(colors: SkyColors, dt: number): void {
    this.material.setColor3("zenithColor", colors.zenith);
    this.material.setColor3("horizonColor", colors.horizon);
    this.material.setColor3("sunColor", colors.sun);
    this.material.setVector3("sunDir", colors.sunDir);
    this.material.setFloat("stars", colors.stars);
    bindGrade(this.material, this.scene);

    // Clouds stay centered on the camera and turn slowly around it, so they drift without ever running out.
    const camera = this.scene.activeCamera;
    if (!camera) return;
    this.clouds.position.set(camera.globalPosition.x, 0, camera.globalPosition.z);
    this.clouds.rotation.y += CLOUD_TURN_SPEED * dt;

    // Clouds are white by day, peach at dawn and dusk, and dim grey-blue at night (just a little lighter than the
    // night sky, so they show as shapes without glowing). Their lit side comes from the sun and sky lights.
    const day = colors.daylight ?? Math.max(0, 1 - colors.stars);
    Color3.LerpToRef(colors.horizon, Color3.White(), 0.15 + 0.4 * day, this.cloudMaterial.emissiveColor);
    this.cloudMaterial.emissiveColor.scaleToRef(0.25 + 0.5 * day, this.cloudMaterial.emissiveColor);
    this.cloudMaterial.diffuseColor.set(0.35 + 0.65 * day, 0.37 + 0.63 * day, 0.45 + 0.55 * day);
  }
}
