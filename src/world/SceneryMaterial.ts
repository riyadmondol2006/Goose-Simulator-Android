import { Scene } from "@babylonjs/core/scene";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import type { Material } from "@babylonjs/core/Materials/material";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Color3 } from "@babylonjs/core/Maths/math.color";

// The one material all painted scenery shares (see Builder.ts): matte, colored by its vertices, plus two small extras
// done in its shader, so they cost no extra meshes or draw calls:
//   - foliage sways gently in the wind (tree crowns, bushes, reeds, crops, flowers), and
//   - windows, shop glass and lamp heads glow warm at night,
//   - flat ground pieces (lawns, paths, roads, the plaza) get a soft mottled texture instead of one flat color, and
//     paving gets stone joints (faded out in the distance, so they never shimmer).
// They read a per-vertex attribute "gsData" (x = sway weight, y = glow strength, z = paving) that Builder fills in.
// The numbers that change over time live in `sceneryState` (updated by Atmosphere.ts every frame).
export const sceneryState = {
  time: 0, // seconds
  wind: 1, // sway strength (0 switches it off)
  night: 0, // 0 by day, 1 at night: how much the windows and lamps glow
};

const GLOW_COLOR = "vec3(1.0, 0.74, 0.38)"; // warm lamp light

class SceneryPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "GooseScenery", 200, { GOOSE_SCENERY: false });
    this._enable(true);
  }

  override getClassName(): string {
    return "GooseSceneryPlugin";
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines["GOOSE_SCENERY"] = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push("gsData");
  }

  override getUniforms() {
    return {
      ubo: [
        { name: "gsTime", size: 1, type: "float" },
        { name: "gsWind", size: 1, type: "float" },
        { name: "gsNight", size: 1, type: "float" },
      ],
      vertex: "uniform float gsTime; uniform float gsWind; uniform float gsNight;",
      fragment: "uniform float gsTime; uniform float gsWind; uniform float gsNight;",
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat("gsTime", sceneryState.time);
    uniformBuffer.updateFloat("gsWind", sceneryState.wind);
    uniformBuffer.updateFloat("gsNight", sceneryState.night);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: "attribute vec3 gsData; varying float vGsGlow; varying float vGsPaving;",
        // Two slow waves with a phase that changes across the town, so neighbouring trees don't move in step.
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          float gsSway = gsData.x * gsWind;
          if (gsSway > 0.0) {
            float gsPhase = worldPos.x * 0.23 + worldPos.z * 0.19;
            float gsGust = 0.75 + 0.25 * sin(gsTime * 0.35 + gsPhase * 0.2);
            worldPos.x += gsSway * gsGust * (sin(gsTime * 1.4 + gsPhase) * 0.11 + sin(gsTime * 3.1 + gsPhase * 1.7) * 0.03);
            worldPos.z += gsSway * gsGust * sin(gsTime * 1.15 + gsPhase * 1.3) * 0.07;
          }
          vGsGlow = gsData.y;
          vGsPaving = gsData.z;`,
      };
    }
    if (shaderType === "fragment") {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `
          varying float vGsGlow;
          varying float vGsPaving;
          float gsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float gsNoise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(gsHash(i), gsHash(i + vec2(1.0, 0.0)), u.x), mix(gsHash(i + vec2(0.0, 1.0)), gsHash(i + vec2(1.0, 1.0)), u.x), u.y);
          }`,
        CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
          if (normalW.y > 0.9 && vPositionW.y < 0.3) {
            vec2 gsQ = vPositionW.xz;
            float gsFar = smoothstep(20.0, 55.0, length(vEyePosition.xyz - vPositionW));
            float gsN = gsNoise(gsQ * 0.3) * 0.55 + gsNoise(gsQ * 1.6) * 0.3 + gsNoise(gsQ * 6.5) * 0.15 * (1.0 - gsFar);
            float gsSpeck = (gsNoise(gsQ * 13.0) - 0.5) * 0.12 * (1.0 - smoothstep(5.0, 22.0, length(vEyePosition.xyz - vPositionW)));
            baseColor.rgb *= 0.87 + 0.26 * gsN + gsSpeck;
            // big drier (yellower) patches
            baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(1.08, 1.03, 0.82), smoothstep(0.55, 0.85, gsNoise(gsQ * 0.09 + 31.0)));
            if (vGsPaving > 0.5) {
              vec2 gsT = gsQ / vec2(1.2, 0.8);
              gsT.x += 0.5 * mod(floor(gsT.y), 2.0);
              vec2 gsCell = floor(gsT);
              vec2 gsF = abs(fract(gsT) - 0.5);
              vec2 gsW = fwidth(gsT) * 1.5 + 0.015;
              float gsJoint = max(smoothstep(0.5 - gsW.x, 0.5, gsF.x), smoothstep(0.5 - gsW.y, 0.5, gsF.y));
              float gsFade = clamp(1.0 - max(gsW.x, gsW.y) * 5.0, 0.0, 1.0);
              baseColor.rgb *= (0.94 + 0.1 * gsHash(gsCell)) * (1.0 - 0.2 * gsJoint * gsFade);
            }
          }`,
        CUSTOM_FRAGMENT_BEFORE_FOG: `color.rgb += ${GLOW_COLOR} * vGsGlow * gsNight;`,
      };
    }
    return null;
  }
}

export function sceneryMaterial(scene: Scene, name = "paintedScenery"): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.specularColor = Color3.Black();
  new SceneryPlugin(material);
  return material;
}
