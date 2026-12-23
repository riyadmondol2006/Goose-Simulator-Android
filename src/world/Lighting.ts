import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";

// How bright the sun, the sky light and the picture are over the day (MainScene.updateDaylight calls applyLightLevels
// every frame; the sky and sun colors stay there).
//
// By day the sun does most of the work and the sky light is a softer fill, so sunlit and shaded sides of things differ
// clearly (the old even fill made everything look flat). At night the sky light is a cool, not too saturated blue and
// the exposure goes up a little, so the town stays readable, and the lamps and windows (Atmosphere) do the rest.
export const LIGHTING = {
  sunDay: 1.16,
  sunNight: 0.24,
  skyDay: 0.54,
  skyNight: 0.6,
  skyColorDay: new Color3(0.84, 0.9, 1),
  skyColorNight: new Color3(0.5, 0.56, 0.8),
  bounceDay: new Color3(0.4, 0.44, 0.32), // light bouncing up from the grass (lights the undersides)
  bounceNight: new Color3(0.14, 0.16, 0.22),
  exposureDay: 1.06,
  exposureNight: 1.2,
  contrast: 1.12,
  vignette: 0.75, // (was 1.3: the corners went muddy)
};

// daylight: 0 at night, 1 by day (GameClock.daylight).
export function applyLightLevels(daylight: number, sun: DirectionalLight, ambient: HemisphericLight, grading: ImageProcessingConfiguration): void {
  const L = LIGHTING;
  sun.intensity = L.sunNight + (L.sunDay - L.sunNight) * daylight;
  Color3.LerpToRef(L.skyColorNight, L.skyColorDay, daylight, ambient.diffuse);
  ambient.intensity = L.skyNight + (L.skyDay - L.skyNight) * daylight;
  Color3.LerpToRef(L.bounceNight, L.bounceDay, daylight, ambient.groundColor);
  // Changing the grading marks every material dirty (a costly re-check of hundreds of meshes), so only write values
  // that really changed, and round the exposure so the slow day/night drift updates it a few dozen times a day.
  const exposure = Math.round((L.exposureNight + (L.exposureDay - L.exposureNight) * daylight) * 200) / 200;
  if (grading.exposure !== exposure) grading.exposure = exposure;
  if (grading.contrast !== L.contrast) grading.contrast = L.contrast;
  if (grading.vignetteWeight !== L.vignette) grading.vignetteWeight = L.vignette;
}

// Moves the shadow camera (the sun's position) to `center`, `distance` meters toward the sun, but only in whole texels
// of the shadow map across the light's view. Moving it by fractions of a texel made every shadow edge shimmer and
// crawl while the goose walked. (The light's view axes are the ones Babylon's shadow generator builds: LookAtLH with
// "up" = +y.)
export function placeShadowCamera(sun: DirectionalLight, center: Vector3, towardSun: Vector3, distance: number, shadows: ShadowGenerator): void {
  const size = shadows.getShadowMap()?.getSize().width ?? 1024;
  const texel = (sun.orthoRight - sun.orthoLeft) / size;
  forward.copyFrom(sun.direction).normalize();
  Vector3.CrossToRef(Vector3.UpReadOnly, forward, right);
  right.normalize();
  Vector3.CrossToRef(forward, right, up);
  const r = Vector3.Dot(center, right);
  const u = Vector3.Dot(center, up);
  const dr = Math.round(r / texel) * texel - r;
  const du = Math.round(u / texel) * texel - u;
  sun.position.set(
    center.x + towardSun.x * distance + right.x * dr + up.x * du,
    center.y + towardSun.y * distance + right.y * dr + up.y * du,
    center.z + towardSun.z * distance + right.z * dr + up.z * du,
  );
}
const forward = new Vector3();
const right = new Vector3();
const up = new Vector3();

// Dev only: tune the numbers live from the browser console (window.__lighting).
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__lighting = LIGHTING;
