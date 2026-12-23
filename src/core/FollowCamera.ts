import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Input } from "./Input";
import { settings } from "./Settings";
import type { Goose } from "../entities/Goose";

const MOUSE_SENSITIVITY = 0.0025;
const FOLLOW_SMOOTHING = 12; // higher = camera sticks tighter to the goose
const MIN_BETA = 0.35; // highest the camera can go (looking down)
const MAX_BETA = 1.5; // lowest the camera can go (just above the ground)
const FOLLOW_RADIUS = 7; // distance behind the goose while playing
const SHOWCASE_RADIUS = 12; // distance while the main menu is open
const SHOWCASE_BETA = 1.2;
const SHOWCASE_SPEED = 0.12; // radians per second

// Feel
const HEIGHT_SMOOTHING = 5; // the camera follows jumps more lazily than walking, so it doesn't bounce
const LOOK_AHEAD = 0.28; // seconds: the camera aims a little ahead of where the goose is going...
const MAX_LOOK_AHEAD = 2.2; // ...but never more than this many meters
const AUTO_FOLLOW_DELAY = 1.2; // seconds without looking around before the camera swings behind the goose
const AUTO_FOLLOW_RATE = 1.1; // how quickly it swings (per second, at walking speed)
const AUTO_FOLLOW_MAX_ANGLE = 1.2; // only when the goose walks roughly away from the camera (radians)
const BASE_FOV = 0.8;
const RUN_FOV = 0.05; // extra field of view at full running speed: a sense of speed (small, so it doesn't swim)
const FLAP_FOV = 0.03;
const SHAKE_DECAY = 7; // how quickly a camera shake fades
const SHAKE_FREQUENCY = 31; // radians per second of the shake's wobble (a fixed pattern, not random jitter)

// Screen shapes. The field of view above is vertical, so a phone held upright (narrow) would only see a thin slice
// left and right of the goose, and a 32:9 monitor would get a fish-eye. The camera widens its vertical view (up to a
// limit, more looks distorted) and then moves back a little, so about the same width of town stays in view.
const MIN_HFOV = 1.05; // radians: at least this much left to right (a 4:3 tablet with the base view is about 1.03)
const MAX_HFOV = 1.75; // radians: at most this much on ultra-wide screens (a 21:9 screen with the base view is 1.6)
const MAX_VFOV = 1.2; // the vertical view never gets wider than this
const MIN_VFOV = 0.6;
const MAX_PULL_BACK = 1.45; // the camera is at most this many times further away than usual

// Third-person camera that orbits around a target. The mouse rotates it.
// It is an ArcRotateCamera whose inputs we drive ourselves.
export class FollowCamera {
  readonly camera: ArcRotateCamera;

  private target: TransformNode;
  // An invisible point the camera looks at. It glides after the goose for smoothness.
  private anchor: TransformNode;
  private lead = new Vector3(); // look-ahead offset
  private lookIdle = 0; // seconds since the player last looked around
  private shakeAmount = 0;
  private shakeTime = 0;
  private shaking = false;
  private fitFov = BASE_FOV; // the base view and distance for this screen's shape (see fitToScreen)
  private fitRadius = 1;
  private fitAspect = 0;

  constructor(scene: Scene, target: TransformNode) {
    this.target = target;

    this.anchor = new TransformNode("cameraAnchor", scene);
    this.anchor.position.copyFrom(target.position);
    this.anchor.position.y += 1;

    // alpha = -PI/2 puts the camera behind a goose that faces +Z.
    this.camera = new ArcRotateCamera("followCamera", -Math.PI / 2, 1.15, 7, Vector3.Zero(), scene);
    this.camera.lockedTarget = this.anchor;
    this.camera.minZ = 0.1;
    // Nothing past the fog (it ends at 130 m in MainScene) can be seen, so do not draw it.
    this.camera.maxZ = 135;
  }

  // The point the camera looks at while following (the ending scenes borrow the camera and give it back).
  get anchorNode(): TransformNode {
    return this.anchor;
  }

  // Puts the look-at point right back on the target (after the target was moved somewhere else).
  snap(): void {
    this.lead.setAll(0);
    this.anchor.position.set(this.target.position.x, this.target.position.y + 1, this.target.position.z);
    this.fitToScreen();
    this.camera.fov = this.fitFov;
    this.camera.targetScreenOffset.set(0, 0);
    this.shakeAmount = 0;
    this.shaking = false;
  }

  // Direction the camera looks, flattened onto the ground. Used for "W = forward".
  getForwardFlat(): Vector3 {
    return new Vector3(-Math.cos(this.camera.alpha), 0, -Math.sin(this.camera.alpha));
  }

  // Direction to the camera's right, flattened onto the ground. Used for "D = right".
  getRightFlat(): Vector3 {
    const f = this.getForwardFlat();
    return new Vector3(f.z, 0, -f.x);
  }

  // A short shake (hard landings, getting caught). `amount` is in meters.
  shake(amount: number): void {
    if (!settings.data.shake) return;
    if (this.shakeAmount <= 0.002) this.shakeTime = 0; // a new shake starts its pattern from the beginning
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  // Works out the base field of view and distance for the shape of the screen (see MIN_HFOV). Cheap; it only does
  // the math again when the shape changed (a resize or the phone turning).
  private fitToScreen(): void {
    const engine = this.camera.getScene().getEngine();
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    if (Math.abs(aspect - this.fitAspect) < 0.001) return;
    this.fitAspect = aspect;
    const verticalFor = (horizontal: number) => 2 * Math.atan(Math.tan(horizontal / 2) / aspect);
    let fov = Math.min(MAX_VFOV, Math.max(BASE_FOV, verticalFor(MIN_HFOV)));
    fov = Math.min(fov, Math.max(MIN_VFOV, verticalFor(MAX_HFOV)));
    const horizontal = 2 * Math.atan(Math.tan(fov / 2) * aspect);
    this.fitFov = fov;
    this.fitRadius = Math.min(MAX_PULL_BACK, Math.max(1, Math.tan(MIN_HFOV / 2) / Math.tan(horizontal / 2)));
  }

  // The base vertical field of view for this screen (other cameras, like the ending shots, can use it too).
  get baseFov(): number {
    this.fitToScreen();
    return this.fitFov;
  }

  update(dt: number, input: Input, goose?: Goose): void {
    this.fitToScreen();
    // Mouse look: moving right turns right, moving up looks up.
    const look = MOUSE_SENSITIVITY * settings.data.look;
    this.camera.alpha -= input.mouseDX * look;
    this.camera.beta -= input.mouseDY * look * (settings.data.invertY ? -1 : 1);
    this.camera.beta = Math.min(MAX_BETA, Math.max(MIN_BETA, this.camera.beta));

    if (input.mouseDX !== 0 || input.mouseDY !== 0) this.lookIdle = 0;
    else this.lookIdle += dt;

    if (goose) {
      // Where the goose really goes (pushing into a wall goes nowhere), for the swing, the look-ahead and the view.
      const speed = goose.realSpeed;

      // After a moment without looking around, swing gently behind the goose while it walks away from
      // the camera. (Not while it walks toward or sideways to the camera: that would make it circle.)
      if (this.lookIdle > AUTO_FOLLOW_DELAY && speed > 1 && !goose.isStunned) {
        const yaw = goose.root.rotation.y; // (the goose faces sin/cos of its yaw)
        const behind = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
        let diff = behind - this.camera.alpha;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (Math.abs(diff) < AUTO_FOLLOW_MAX_ANGLE) {
          this.camera.alpha += diff * (1 - Math.exp(-AUTO_FOLLOW_RATE * Math.min(1.5, speed / 4) * dt));
        }
      }

      // Aim a little ahead of the goose, in the direction it is moving.
      this.lead.set(goose.realVelocityX * LOOK_AHEAD, 0, goose.realVelocityZ * LOOK_AHEAD);
      const leadLength = this.lead.length();
      if (leadLength > MAX_LOOK_AHEAD) this.lead.scaleInPlace(MAX_LOOK_AHEAD / leadLength);

      // Widen the view a little when running or flapping.
      const run = Math.max(0, Math.min(1, (speed - 4) / 4));
      const fov = this.fitFov + RUN_FOV * run + (goose.isFlapping ? FLAP_FOV : 0);
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-4 * dt));
    } else {
      this.lead.setAll(0);
    }

    this.follow(dt, FOLLOW_RADIUS * this.fitRadius);
  }

  // Used behind the main menu: the camera pulls back and slowly circles the goose.
  showcase(dt: number): void {
    this.fitToScreen();
    this.camera.fov += (this.fitFov - this.camera.fov) * (1 - Math.exp(-4 * dt));
    this.camera.alpha += SHOWCASE_SPEED * dt;
    this.camera.beta += (SHOWCASE_BETA - this.camera.beta) * (1 - Math.exp(-2 * dt));
    this.follow(dt, SHOWCASE_RADIUS * this.fitRadius);
  }

  // Glides the anchor toward a point just above (and a little ahead of) the goose, and eases the camera
  // distance. Up and down follows more slowly than sideways, so jumps don't jolt the view.
  private follow(dt: number, radius: number): void {
    const p = this.target.position;
    const anchor = this.anchor.position;
    const t = 1 - Math.exp(-FOLLOW_SMOOTHING * dt);
    const ty = 1 - Math.exp(-HEIGHT_SMOOTHING * dt);
    anchor.x += (p.x + this.lead.x - anchor.x) * t;
    anchor.z += (p.z + this.lead.z - anchor.z) * t;
    anchor.y += (p.y + 1 - anchor.y) * ty;
    this.camera.radius += (radius - this.camera.radius) * (1 - Math.exp(-3 * dt));

    // Camera shake: the view wobbles a little and settles quickly, a damped wave that is the same every time
    // (two frequencies, so it does not just slide back and forth). (Only touches the screen offset while shaking,
    // because the wardrobe uses it to frame the goose in the menu.)
    if (this.shakeAmount > 0.002) {
      this.shakeAmount *= Math.exp(-SHAKE_DECAY * dt);
      this.shakeTime += dt;
      const a = this.shakeTime * SHAKE_FREQUENCY;
      this.camera.targetScreenOffset.set(
        this.shakeAmount * (Math.sin(a) * 0.8 + Math.sin(a * 2.3 + 1.1) * 0.2),
        this.shakeAmount * (Math.cos(a * 1.3 + 0.4) * 0.8 + Math.sin(a * 2.9) * 0.2),
      );
      this.shaking = true;
    } else if (this.shaking) {
      this.shakeAmount = 0;
      this.shaking = false;
      this.camera.targetScreenOffset.set(0, 0);
    }
  }
}
