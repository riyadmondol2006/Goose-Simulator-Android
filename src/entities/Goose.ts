import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Material } from "@babylonjs/core/Materials/material";
import type { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Observable } from "@babylonjs/core/Misc/observable";
import { Input } from "../core/Input";
import { Item } from "./Item";
import type { Colliders } from "../world/Colliders";
import { flatMaterial } from "../utils/materials";
import { WORLD_LIMIT } from "../world/WorldConfig";
import { roundedBox } from "../utils/shapes";
import { legPose } from "./Gait";

const WALK_SPEED = 4; // meters per second
const RUN_SPEED = 8;
const JUMP_SPEED = 8;
const GRAVITY = 22;
const ACCELERATION = 9; // how quickly the goose gets up to speed (higher = snappier)
const BRAKING = 16; // how quickly it stops when you let go, or slows to turn around
const AIR_CONTROL = 0.4; // steering in the air is weaker, so jumps have weight
const TURN_SMOOTHING = 20; // how quickly the goose turns to face its direction (within the turn limit below)
const JUMP_BUFFER = 0.15; // a jump pressed this long before landing still happens on landing
const JUMP_CUT = 0.5; // letting go of Space early cuts the jump short (small hops)
const FALL_GRAVITY = 1.4; // falling is faster than rising, for snappier arcs
const STICK_DEAD_ZONE = 0.18; // the analog stick ignores tiny pushes
const STICK_RUN_AT = 0.85; // pushing the stick past this runs

// Turning has a soft limit, so a running goose curves instead of snapping round on the spot:
// at most min(MAX_TURN_RATE, TURN_RATE_SPEED / speed) radians per second. The velocity turns with the body.
// A sharp turn slows the goose down first (which lets it turn faster), so turning around stays quick.
const MAX_TURN_RATE = 12;
const TURN_RATE_SPEED = 30;
const TURN_SLOW_START = 0.6; // radians of turn still to go before the goose starts slowing down for it...
const TURN_SLOW_RANGE = 1.4; // ...and stops pushing forward entirely 1.4 radians later (about 115 degrees)

// Animation feel
const RUN_LEAN = 0.16; // radians the body tips forward at full running speed
const BANK = 0.035; // how much the body leans into turns (per radian per second of turning)
const MAX_BANK = 0.28;
const SQUASH_RECOVERY = 9; // how quickly squash and stretch spring back

// Feet. The walk cycle is driven by the distance actually travelled (after collisions), and one stride (two steps)
// is as long as the legs can reach, so the planted foot stays put on the ground instead of sliding.
const HIP_HEIGHT = 0.35; // the leg pivots
const LEG_LENGTH = 0.335; // hip to sole
const STRIDE_WALK = 0.72; // meters per full cycle (left + right step) when walking...
const STRIDE_RUN = 0.9; // ...and when running
const STEP_LIFT = 0.07; // how high a foot lifts while it swings forward
const GAIT_MIN_SPEED = 0.25; // slower than this (m/s, measured) the legs stop

// Springs (stiffness, damping) for the parts that swing after the body: wings and tail.
const WING_SPRING = 260;
const WING_DAMPING = 16;
const TAIL_SPRING = 150;
const TAIL_DAMPING = 7;

// The neck pivots at its base, so it can bend: low and forward for a honk, round to the back for preening.
const NECK_BASE = new Vector3(0, 0.7, 0.3);
const HONK_NECK_PITCH = 0.3; // radians the neck dips forward for a short honk (more for a long one)
const HONK_WINGS = 0.55; // how far the wings lift for a short honk (more for a long one)

const REAL_VELOCITY_SMOOTHING = 25; // smooths the measured velocity a little (per second)
const IDLE_AFTER = 2; // seconds standing still before the goose preens, looks around and ruffles

const HONK_COOLDOWN = 0.5; // seconds between honks
const HONK_ANIM_TIME = 0.3; // how long the head lunge lasts
const LONG_HONK_HOLD = 0.45; // seconds the honk button must be held to make a long honk
const LONG_HONK_COOLDOWN = 1.5; // seconds before the next long honk
const LONG_HONK_ANIM_TIME = 0.7; // the long honk lunges for longer...
const LONG_HONK_LUNGE = 1.9; // ...and further
const LONG_HONK_LOUDNESS = 2; // heard twice as far (see Human.hearHonk)

// Stealth (sneaking)
const STEALTH_DETECTION = 0.5; // humans notice the goose from half the distance
const STEALTH_SPEED = 0.55; // walking speed factor; running is not possible
const CROUCH_SMOOTHING = 9; // how quickly the goose ducks down or stands up
const CROUCH_BODY_DROP = 0.12; // meters the body sinks when crouching
const CROUCH_NECK_FORWARD = 0.2; // meters the head reaches forward when crouching
const CROUCH_NECK_DROP = 0.2; // meters the head sinks when crouching

const SLEEP_HEAD_DROP = 0.2; // meters the head sinks when the goose sleeps
const SLEEP_HEAD_FORWARD = 0.04;
const SLEEP_SMOOTHING = 6.3; // how quickly the head sinks (per second)

const FLAP_DURATION = 0.9; // seconds of speed boost
const FLAP_COOLDOWN = 2; // seconds before you can flap again
const FLAP_SPEED_BONUS = 1.6; // multiplies movement speed while flapping
const FLAP_FALL_GRAVITY = 0.35; // gravity multiplier when falling while flapping (glide)

const GRAB_RANGE = 1.8; // how close an item must be to grab it
const DROP_PUSH = 2.5; // how hard a dropped item is tossed forward
const HOLD_POINT = new Vector3(0, 1.15, 0.8); // where the beak holds items (on the body)...
const HOLD_IN_NECK = HOLD_POINT.subtract(NECK_BASE); // ...which is here on the neck pivot (so items follow the head)

const GOOSE_RADIUS = 0.4; // how wide the goose is, for pushing items
const GOOSE_HEIGHT = 1.2;
const PUSH_STRENGTH = 1.2; // items are shoved a bit faster than the goose walks

// Getting caught by a human
const STUN_TIME = 1.3; // seconds the goose flies, spins and cannot be controlled
const GRACE_TIME = 2; // seconds after the stun when the goose cannot be caught again (it blinks)
const KNOCKBACK_SPEED = 11; // how hard the human shoves the goose away
const KNOCKBACK_HOP = 7; // upward speed of the shove, so the goose flies in an arc
const STUN_FRICTION = 2.5; // how quickly the goose slows down while stunned (lower = slides further)
const CAUGHT_ITEM_TOSS = 5; // the item flies out of the beak this fast

// The colors of a goose skin. Each part has its own material so skins like "rainbow" can use several colors.
export interface GooseSkin {
  body: string;
  wings: string;
  head: string; // head and neck
  tail: string;
}

// One simple shape of a cosmetic hat. Positions are relative to the top of the head (goose.hatAnchor).
//   box: size = width, height, depth
//   cylinder: size = bottom diameter, height, top diameter (0 makes a cone)
//   sphere: size = diameters along x, y, z
export interface HatPart {
  shape: "box" | "cylinder" | "sphere";
  color: string;
  size: [number, number, number];
  pos: [number, number, number];
  rotX?: number;
}

// The player's goose: a placeholder model built from simple shapes, plus movement and actions.
// The origin of `root` is at the goose's feet, and the goose faces +Z.
export class Goose {
  readonly root: TransformNode;
  // Every visible mesh, so the scene can make them cast shadows.
  readonly meshes: Mesh[] = [];

  // Events. Other systems (sound now, humans and pranks later) subscribe to these.
  readonly onHonk = new Observable<Vector3>(); // sends the position of the honk
  readonly onFlap = new Observable<void>();
  readonly onGrab = new Observable<Item>();
  readonly onDrop = new Observable<Item>();
  readonly onStep = new Observable<boolean>(); // a foot touched the ground; true when running
  readonly onLand = new Observable<number>(); // landed after a jump or fall; sends the impact from 0 to 1
  readonly onCaught = new Observable<Item | null>(); // a human caught the goose; sends the item it dropped (if any)
  readonly onWear = new Observable<Item>(); // an item was put on the head (see wear())
  readonly onTakeOff = new Observable<Item>();
  readonly onStealthChange = new Observable<boolean>(); // sneaking started or stopped

  // Solid obstacles (set by the scene). The goose is pushed out of them.
  colliders: Colliders | null = null;

  // ---- Read by the humans (see Human.ts). The mechanics code changes these. ----
  // Multiplies how far away humans notice the goose. 1 = normal, lower = sneakier (stealth mode).
  detectionScale = 1;
  // Multiplies how far a honk is heard. Set just before onHonk fires (a long honk is louder).
  honkLoudness = 1;
  // Which kind of honk was last made ("short", "long"...). Set just before onHonk fires.
  honkKind = "short";
  // True while sneaking (stealth mode). Humans and pranks may read it.
  stealth = false;
  // True while the goose is asleep (the ending scenes): it crouches low and drops its head.
  sleeping = false;

  // A point on top of the head. Cosmetic hats and worn items (the police hat) are parented here.
  readonly hatAnchor: TransformNode;

  // The materials of the body parts (changed by setSkin). bodyMaterial is the main body color.
  readonly bodyMaterial: StandardMaterial;
  private headMaterial: StandardMaterial;
  private wingMaterial: StandardMaterial;
  private tailMaterial: StandardMaterial;

  private scene: Scene;
  private stanceGroup: TransformNode; // between the root and the body: sinks when crouching
  private bodyGroup: TransformNode;
  private headGroup: TransformNode; // neck, head, beak, eyes (lunges forward when honking)
  private neckPivot: TransformNode; // inside headGroup at the base of the neck: bends the neck
  private tailPivot: TransformNode;
  private leftLeg: TransformNode;
  private rightLeg: TransformNode;
  private wings: { pivot: TransformNode; side: number; angle: number; spin: number }[] = [];

  private velocity = new Vector3(); // horizontal velocity (y is unused)
  private velocityY = 0;
  private grounded = true;

  // Where the goose really went (after walls, people and anything else that moved it), for the feet and the camera.
  private lastX = 0;
  private lastZ = 0;
  private realVX = 0; // smoothed, meters per second
  private realVZ = 0;
  private gaitPhase = 0; // walk cycles travelled; a foot touches down at every whole and half cycle
  private gaitWeight = 0; // 0 standing ... 1 walking (blends the legs in and out)
  private tailYaw = 0;
  private tailSpin = 0;
  private idleTime = 0; // seconds standing still with no input
  private idleYaw = 0; // the idle neck bend, eased (0 when not idling)
  private idlePitch = 0;
  private idleRuffle = 0;
  private honkEnv = 0; // 0..1 how far into the honk posture the goose is right now
  private time = 0;
  private moveDir = new Vector3(); // scratch, so moving allocates nothing

  private honkCooldown = 0;
  private honkTimer = 0;
  private honkAnimTime = HONK_ANIM_TIME;
  private honkLunge = 1;
  private longHonkCooldown = 0;
  private honkHeldTime = 0; // how long the honk button has been held since it was pressed
  private honkHolding = false;
  private crouch = 0; // 0 standing ... 1 fully crouched (smoothed)
  private sleepDroop = 0; // 0 ... 1: the head of a sleeping goose is down (smoothed)
  private hatMeshes: Mesh[] = [];
  private hatHidden = false; // true while an item is worn (the cosmetic hat would clip through it)
  private hatMaterials = new Map<string, StandardMaterial>();
  private flapCooldown = 0;
  private flapTimer = 0;
  private flapClock = 0;
  private carried: Item | null = null;
  private worn: Item | null = null;

  private jumpBuffer = 0;
  private jumpHeld = false; // the jump key was held down when the jump started (so letting go can cut it)
  private jumpCut = false;
  private yawRate = 0; // smoothed turning speed, for banking
  private stretch = 0; // 0..1, tall and thin right after jumping
  private squash = 0; // 0..1, short and wide right after landing
  private neckPump = 0; // forward/back head motion while walking

  private stunTimer = 0;
  private graceTimer = 0;
  private visibilityNow = 1;

  constructor(scene: Scene) {
    this.scene = scene;
    this.root = new TransformNode("goose", scene);
    this.stanceGroup = new TransformNode("gooseStance", scene);
    this.stanceGroup.parent = this.root;
    this.bodyGroup = new TransformNode("gooseBody", scene);
    this.bodyGroup.parent = this.stanceGroup;
    this.headGroup = new TransformNode("gooseHead", scene);
    this.headGroup.parent = this.bodyGroup;
    this.neckPivot = new TransformNode("gooseNeck", scene);
    this.neckPivot.parent = this.headGroup;
    this.neckPivot.position.copyFrom(NECK_BASE);
    this.hatAnchor = new TransformNode("gooseHatAnchor", scene);
    this.hatAnchor.parent = this.neckPivot;
    this.hatAnchor.position.set(0, 1.31 - NECK_BASE.y, 0.44 - NECK_BASE.z);

    const white = flatMaterial(scene, "gooseWhite", "#f5f5f0");
    const headWhite = flatMaterial(scene, "gooseHead", "#f5f5f0");
    const tailWhite = flatMaterial(scene, "gooseTail", "#f5f5f0");
    const grey = flatMaterial(scene, "gooseGrey", "#d6d6cf");
    this.bodyMaterial = white;
    this.headMaterial = headWhite;
    this.tailMaterial = tailWhite;
    this.wingMaterial = grey;
    const orange = flatMaterial(scene, "gooseOrange", "#ff9a1f");
    const black = flatMaterial(scene, "gooseBlack", "#1a1a1a");

    // Body
    const body = this.addPart(MeshBuilder.CreateSphere("body", { diameter: 1, segments: 12 }, scene), white, this.bodyGroup);
    body.position.set(0, 0.6, 0);
    body.scaling.set(0.55, 0.5, 0.85);

    // Tail (a cone pointing backwards and slightly up), on a pivot at its root so it can wag.
    this.tailPivot = new TransformNode("gooseTailPivot", scene);
    this.tailPivot.parent = this.bodyGroup;
    this.tailPivot.position.set(0, 0.66, -0.38);
    const tail = this.addPart(
      MeshBuilder.CreateCylinder("tail", { diameterTop: 0, diameterBottom: 0.25, height: 0.3, tessellation: 8 }, scene),
      tailWhite,
      this.tailPivot,
    );
    tail.position.set(0, 0.02, -0.12);
    tail.rotation.x = -Math.PI / 2 + 0.3;

    // Wings: each hangs from a pivot at the shoulder so it can swing outward when flapping.
    for (const side of [-1, 1]) {
      const pivot = new TransformNode("wingPivot", scene);
      pivot.parent = this.bodyGroup;
      pivot.position.set(side * 0.29, 0.76, -0.02);

      // A flattened egg shape, slightly tipped so the wing tip points back and up like a folded wing.
      const wing = this.addPart(MeshBuilder.CreateSphere("wing", { diameter: 1, segments: 8 }, scene), grey, pivot);
      wing.scaling.set(0.09, 0.3, 0.6);
      wing.position.set(0, -0.12, -0.04);
      wing.rotation.x = -0.18;

      this.wings.push({ pivot, side, angle: 0, spin: 0 });
    }

    // Neck, head, beak and eyes hang on the neck pivot (positions below are relative to the body, minus NECK_BASE).
    const ny = NECK_BASE.y;
    const nz = NECK_BASE.z;
    // Neck, tilted slightly forward
    const neck = this.addPart(MeshBuilder.CreateCylinder("neck", { diameter: 0.13, height: 0.5, tessellation: 8 }, scene), headWhite, this.neckPivot);
    neck.position.set(0, 0.942 - ny, 0.362 - nz);
    neck.rotation.x = 0.25;

    // Head
    const head = this.addPart(MeshBuilder.CreateSphere("head", { diameter: 0.25, segments: 8 }, scene), headWhite, this.neckPivot);
    head.position.set(0, 1.2 - ny, 0.44 - nz);

    // Beak
    const beak = this.addPart(roundedBox("beak", { width: 0.1, height: 0.05, depth: 0.14 }, scene, 0.025), orange, this.neckPivot);
    beak.position.set(0, 1.17 - ny, 0.62 - nz);

    // Eyes
    for (const side of [-1, 1]) {
      const eye = this.addPart(MeshBuilder.CreateSphere("eye", { diameter: 0.05, segments: 6 }, scene), black, this.neckPivot);
      eye.position.set(side * 0.09, 1.25 - ny, 0.53 - nz);
    }

    // Legs: each leg hangs from a pivot node at hip height so it can swing.
    this.leftLeg = this.createLeg(scene, orange, -0.12);
    this.rightLeg = this.createLeg(scene, orange, 0.12);
  }

  get position(): Vector3 {
    return this.root.position;
  }

  // The item currently held in the beak, or null.
  get carriedItem(): Item | null {
    return this.carried;
  }

  // An item the goose wears on its head (for example the police hat), or null.
  get wornItem(): Item | null {
    return this.worn;
  }

  // Horizontal speed in meters per second.
  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  // Horizontal velocity (meters per second). Read-only: used by the camera to look ahead.
  get velocityX(): number {
    return this.velocity.x;
  }

  get velocityZ(): number {
    return this.velocity.z;
  }

  // How fast the goose really moves (m/s, smoothed): the distance it travelled after walls and people stopped it.
  // Pushing against a wall: speed is the push, realSpeed is about 0. The feet and the camera use this one.
  get realSpeed(): number {
    return Math.hypot(this.realVX, this.realVZ);
  }

  get realVelocityX(): number {
    return this.realVX;
  }

  get realVelocityZ(): number {
    return this.realVZ;
  }

  get isFlapping(): boolean {
    return this.flapTimer > 0;
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get isStunned(): boolean {
    return this.stunTimer > 0;
  }

  // The direction the goose faces, flat on the ground.
  get forward(): Vector3 {
    const yaw = this.root.rotation.y;
    return new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  }

  // Changes the colors of the goose (see Cosmetics.ts for the list of skins).
  setSkin(skin: GooseSkin): void {
    this.bodyMaterial.diffuseColor = Color3.FromHexString(skin.body);
    this.wingMaterial.diffuseColor = Color3.FromHexString(skin.wings);
    this.headMaterial.diffuseColor = Color3.FromHexString(skin.head);
    this.tailMaterial.diffuseColor = Color3.FromHexString(skin.tail);
  }

  // Puts a cosmetic hat on the goose, built from a few simple shapes. null = no hat.
  setHat(parts: HatPart[] | null): void {
    for (const mesh of this.hatMeshes) mesh.dispose();
    this.hatMeshes = [];
    if (!parts) return;

    for (const part of parts) {
      const [a, b, c] = part.size;
      let mesh: Mesh;
      if (part.shape === "box") mesh = roundedBox("hatPart", { width: a, height: b, depth: c }, this.scene);
      else if (part.shape === "cylinder") mesh = MeshBuilder.CreateCylinder("hatPart", { diameterBottom: a, height: b, diameterTop: c, tessellation: 12 }, this.scene);
      else {
        mesh = MeshBuilder.CreateSphere("hatPart", { diameter: 1, segments: 8 }, this.scene);
        mesh.scaling.set(a, b, c);
      }
      mesh.material = this.hatMaterial(part.color);
      mesh.parent = this.hatAnchor;
      mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
      mesh.rotation.x = part.rotX ?? 0;
      mesh.isPickable = false;
      mesh.setEnabled(!this.hatHidden);
      this.hatMeshes.push(mesh);
    }
  }

  // Hides the cosmetic hat while an item (the police hat) is worn on the same spot.
  setHatHidden(hidden: boolean): void {
    this.hatHidden = hidden;
    for (const mesh of this.hatMeshes) mesh.setEnabled(!hidden);
  }

  private hatMaterial(color: string): StandardMaterial {
    let material = this.hatMaterials.get(color);
    if (!material) {
      material = flatMaterial(this.scene, `gooseHat${color}`, color);
      this.hatMaterials.set(color, material);
    }
    return material;
  }

  // 0 = standing, 1 = fully crouched. Smoothed, so it can be read by tests and effects.
  get crouchAmount(): number {
    return this.crouch;
  }

  // Starts or stops sneaking. Sneaking halves how far humans notice the goose.
  setStealth(on: boolean): void {
    if (on === this.stealth) return;
    this.stealth = on;
    this.detectionScale = on ? STEALTH_DETECTION : 1;
    this.onStealthChange.notifyObservers(on);
  }

  // Moves the carried item from the beak onto the head. Returns false if nothing is carried.
  wear(): boolean {
    const item = this.carried;
    if (!item) return false;
    this.takeOff();
    this.carried = null;
    item.pickUp(this.hatAnchor, new Vector3(0, item.height * 0.6, 0));
    this.worn = item;
    this.onWear.notifyObservers(item);
    return true;
  }

  // Drops the worn item to the ground beside the goose.
  takeOff(): void {
    const item = this.worn;
    if (!item) return;
    this.worn = null;
    item.release(new Vector3(0, 0, 0), this.root.rotation.y);
    this.onTakeOff.notifyObservers(item);
  }

  // False while the goose is flying through the air or blinking after a catch.
  get canBeCaught(): boolean {
    return this.stunTimer <= 0 && this.graceTimer <= 0;
  }

  // A human at (fromX, fromZ) caught the goose: drop the item, then fly away from the human.
  getCaught(fromX: number, fromZ: number): void {
    if (!this.canBeCaught) return;

    // Direction away from the human (if we are exactly on top of it, use "behind the goose").
    let dx = this.root.position.x - fromX;
    let dz = this.root.position.z - fromZ;
    const length = Math.hypot(dx, dz);
    if (length > 0.001) {
      dx /= length;
      dz /= length;
    } else {
      dx = -Math.sin(this.root.rotation.y);
      dz = -Math.cos(this.root.rotation.y);
    }

    // The item is flung out of the beak in the same direction.
    const droppedItem = this.carried;
    this.drop(new Vector3(dx * CAUGHT_ITEM_TOSS, 0, dz * CAUGHT_ITEM_TOSS));

    this.velocity.x = dx * KNOCKBACK_SPEED;
    this.velocity.z = dz * KNOCKBACK_SPEED;
    this.velocityY = KNOCKBACK_HOP;
    this.grounded = false;
    this.flapTimer = 0;
    this.stunTimer = STUN_TIME;
    this.setStealth(false); // sneaking is over once you are caught

    // Face the human while flying backwards, which looks funnier.
    this.root.rotation.y = Math.atan2(-dx, -dz);

    this.onCaught.notifyObservers(droppedItem);
  }

  update(dt: number, input: Input, cameraForward: Vector3, cameraRight: Vector3, items: Item[]): void {
    this.honkCooldown = Math.max(0, this.honkCooldown - dt);
    this.flapCooldown = Math.max(0, this.flapCooldown - dt);
    this.flapTimer = Math.max(0, this.flapTimer - dt);
    this.honkTimer = Math.max(0, this.honkTimer - dt);
    this.longHonkCooldown = Math.max(0, this.longHonkCooldown - dt);

    // When the stun ends, a short grace period starts so the goose can run away.
    const wasStunned = this.stunTimer > 0;
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (wasStunned && this.stunTimer === 0) this.graceTimer = GRACE_TIME;
    else this.graceTimer = Math.max(0, this.graceTimer - dt);
    const stunned = this.stunTimer > 0;

    // While stunned the player has no control: no keys, no honking, no grabbing.
    if (!stunned) this.handleActions(input, items, dt);

    // 1. Read the stick or the keys: x = right/left, z = forward/back, and how hard (0..1).
    let x = 0;
    let z = 0;
    let push = 1; // the analog stick can ask for less than full speed
    let stickRun = false;
    if (!stunned) {
      const stickLength = Math.hypot(input.stickX, input.stickY);
      if (input.stickActive && stickLength > STICK_DEAD_ZONE) {
        x = input.stickX / stickLength;
        z = -input.stickY / stickLength;
        const amount = Math.min(1, (stickLength - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
        stickRun = amount > STICK_RUN_AT;
        push = stickRun ? 1 : 0.35 + 0.65 * (amount / STICK_RUN_AT);
      } else if (!input.stickActive) {
        if (input.isDown("KeyW") || input.isDown("ArrowUp")) z += 1;
        if (input.isDown("KeyS") || input.isDown("ArrowDown")) z -= 1;
        if (input.isDown("KeyD") || input.isDown("ArrowRight")) x += 1;
        if (input.isDown("KeyA") || input.isDown("ArrowLeft")) x -= 1;
      }
    }

    // 2. Turn that into a world direction relative to where the camera looks
    const dir = this.moveDir.set(cameraForward.x * z + cameraRight.x * x, 0, cameraForward.z * z + cameraRight.z * x);
    const hasInput = dir.lengthSquared() > 0.0001;
    if (hasInput) dir.normalize();
    if (hasInput) this.idleTime = 0;

    const running = !this.stealth && (stickRun || input.isDown("ShiftLeft") || input.isDown("ShiftRight"));
    let speed = (running ? RUN_SPEED : WALK_SPEED) * push;
    if (this.stealth) speed *= STEALTH_SPEED;
    const flapping = this.flapTimer > 0;
    if (flapping) speed *= FLAP_SPEED_BONUS;

    // 3. Turn the goose toward where the player steers (and remember how fast it turned, for banking).
    //    The turn is smooth, with a soft speed limit that is lower the faster the goose goes. A sharp turn makes
    //    the goose slow down first (turnPush < 1), and slower means it may turn faster: a quick curve, not a skid.
    const yawBefore = this.root.rotation.y;
    let turnPush = 1;
    if (hasInput) {
      let diff = Math.atan2(dir.x, dir.z) - yawBefore;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const limit = Math.min(MAX_TURN_RATE, TURN_RATE_SPEED / Math.max(0.01, this.speed)) * dt;
      let step = diff * (1 - Math.exp(-TURN_SMOOTHING * dt));
      if (step > limit) step = limit;
      else if (step < -limit) step = -limit;
      this.root.rotation.y = yawBefore + step;
      const left = Math.abs(diff - step);
      if (left > TURN_SLOW_START) turnPush = Math.max(0, 1 - (left - TURN_SLOW_START) / TURN_SLOW_RANGE);
    }
    let turned = this.root.rotation.y - yawBefore;
    turned = Math.atan2(Math.sin(turned), Math.cos(turned));
    const rawRate = dt > 0 ? turned / dt : 0;
    this.yawRate += (rawRate - this.yawRate) * (1 - Math.exp(-10 * dt));

    // 4. Ease the current velocity toward the wanted velocity, which at speed points where the goose faces (so it
    //    does not skid sideways through turns). Speeding up takes a moment; stopping and turning around brake harder, so the goose
    //    feels light but not floaty. Steering in the air is weak.
    //    (While stunned there is no input, so this just slows the goose down. It slides further than normal.)
    //    From a standstill there is no momentum to steer, so the goose sets off straight where the player points
    //    (and finishes turning on the way); the faster it goes, the more its velocity follows its body instead.
    //    Turning right around, it brakes while it is fast and sets off the other way once it has slowed down.
    const yaw = this.root.rotation.y;
    const momentum = Math.min(1, this.speed / WALK_SPEED);
    let wantX = 0;
    let wantZ = 0;
    if (hasInput) {
      const ahead = Math.sin(yaw);
      const aheadZ = Math.cos(yaw);
      if (dir.x * ahead + dir.z * aheadZ > 0) {
        let fx = dir.x + (ahead - dir.x) * momentum;
        let fz = dir.z + (aheadZ - dir.z) * momentum;
        const length = Math.hypot(fx, fz) || 1;
        fx /= length;
        fz /= length;
        const wantSpeed = speed * (1 - momentum * (1 - turnPush));
        wantX = fx * wantSpeed;
        wantZ = fz * wantSpeed;
      } else {
        const wantSpeed = speed * (1 - momentum);
        wantX = dir.x * wantSpeed;
        wantZ = dir.z * wantSpeed;
      }
    }
    const wantSpeedSq = wantX * wantX + wantZ * wantZ;
    let rate: number;
    if (stunned) {
      rate = STUN_FRICTION;
    } else {
      const slowingDown = wantX * this.velocity.x + wantZ * this.velocity.z < this.velocity.lengthSquared() * 0.5 || wantSpeedSq < this.velocity.lengthSquared();
      rate = slowingDown ? BRAKING : ACCELERATION;
      if (!this.grounded) rate *= AIR_CONTROL;
    }
    const moveT = 1 - Math.exp(-rate * dt);
    this.velocity.x += (wantX - this.velocity.x) * moveT;
    this.velocity.z += (wantZ - this.velocity.z) * moveT;

    // 5. Jump and gravity (the ground is flat at y = 0 for now).
    //    A jump pressed just before landing still counts. Letting go of Space early makes a small hop.
    //    Falling is a little faster than rising; flapping while falling makes the goose glide down slowly.
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (input.wasPressed("Space")) this.jumpBuffer = JUMP_BUFFER;
    if (!stunned && this.grounded && this.jumpBuffer > 0) {
      this.velocityY = JUMP_SPEED;
      this.grounded = false;
      this.jumpBuffer = 0;
      this.jumpHeld = input.isDown("Space");
      this.jumpCut = false;
      this.stretch = 1;
    }
    if (this.jumpHeld && !this.jumpCut && this.velocityY > 0 && !input.isDown("Space")) {
      this.velocityY *= JUMP_CUT;
      this.jumpCut = true;
    }
    let gravity = GRAVITY;
    if (this.velocityY < 0) gravity *= flapping ? FLAP_FALL_GRAVITY : FALL_GRAVITY;
    this.velocityY -= gravity * dt;

    // 6. Apply movement
    const pos = this.root.position;
    pos.x += this.velocity.x * dt;
    pos.z += this.velocity.z * dt;
    pos.y += this.velocityY * dt;

    if (pos.y <= 0) {
      const impact = -this.velocityY;
      pos.y = 0;
      this.velocityY = 0;
      if (!this.grounded && impact > 3) {
        this.onLand.notifyObservers(Math.min(1, impact / 12));
        this.squash = Math.min(1, impact / 11);
      }
      this.grounded = true;
    }

    // Walls: pushed back out, and the part of the velocity that went into the wall is gone (so the goose slides
    // along it, and does not keep "running" into it).
    const freeX = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.x));
    const freeZ = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.z));
    const beforeX = pos.x;
    const beforeZ = pos.z;
    pos.x = freeX;
    pos.z = freeZ;
    this.colliders?.resolve(pos, GOOSE_RADIUS, pos.y);
    const pushX = pos.x - beforeX;
    const pushZ = pos.z - beforeZ;
    const pushLength = Math.hypot(pushX, pushZ);
    if (pushLength > 1e-6) {
      const nx = pushX / pushLength;
      const nz = pushZ / pushLength;
      const into = this.velocity.x * nx + this.velocity.z * nz;
      if (into < 0) {
        this.velocity.x -= into * nx;
        this.velocity.z -= into * nz;
      }
    }

    // How far the goose really went since the last frame: this frame's move after the walls, plus anything that
    // moved it in between (people push it out of themselves after this update). A jump of more than a meter is a
    // teleport, not a step.
    let movedX = pos.x - this.lastX;
    let movedZ = pos.z - this.lastZ;
    this.lastX = pos.x;
    this.lastZ = pos.z;
    if (movedX * movedX + movedZ * movedZ > 1) movedX = movedZ = 0;
    if (dt > 0) {
      const t = 1 - Math.exp(-REAL_VELOCITY_SMOOTHING * dt);
      this.realVX += (movedX / dt - this.realVX) * t;
      this.realVZ += (movedZ / dt - this.realVZ) * t;
    }

    this.pushNearbyItems(items);
    this.animate(dt, Math.hypot(movedX, movedZ));
  }

  // The goose is not a physics body, so we shove items ourselves:
  // if we are moving toward an item that we touch, give it a push.
  private pushNearbyItems(items: Item[]): void {
    for (const item of items) {
      if (item.held || item.attachedTo) continue;

      // Is the item at the goose's height (not far above or below)?
      const feet = this.root.position.y;
      const itemBottom = item.position.y;
      if (itemBottom > feet + GOOSE_HEIGHT || itemBottom + item.height < feet) continue;

      const dx = item.position.x - this.root.position.x;
      const dz = item.position.z - this.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GOOSE_RADIUS + item.radius || dist < 0.001) continue;

      // How fast are we moving toward the item?
      const dirX = dx / dist;
      const dirZ = dz / dist;
      const approachSpeed = this.velocity.x * dirX + this.velocity.z * dirZ;
      if (approachSpeed > 0.3) item.push(dirX, dirZ, approachSpeed * PUSH_STRENGTH);
    }
  }

  // Honk (H or left click), flap (F), and grab/drop (E).
  private handleActions(input: Input, items: Item[], dt: number): void {
    // Tap = short honk right away. Keep holding the button and a long, loud honk follows.
    const honkDown = input.isDown("KeyH") || input.isMouseDown(0);
    if (input.wasPressed("KeyH") || input.wasMousePressed(0)) {
      this.honkHolding = true;
      this.honkHeldTime = 0;
      if (this.honkCooldown <= 0) {
        this.honkCooldown = HONK_COOLDOWN;
        this.startHonk("short", 1, HONK_ANIM_TIME, 1);
      }
    } else if (this.honkHolding && honkDown) {
      this.honkHeldTime += dt;
      if (this.honkHeldTime >= LONG_HONK_HOLD) {
        this.honkHolding = false; // one long honk per press
        if (this.longHonkCooldown <= 0) {
          this.longHonkCooldown = LONG_HONK_COOLDOWN;
          this.honkCooldown = HONK_COOLDOWN;
          this.startHonk("long", LONG_HONK_LOUDNESS, LONG_HONK_ANIM_TIME, LONG_HONK_LUNGE);
        }
      }
    } else if (!honkDown) {
      this.honkHolding = false;
    }

    if (input.wasPressed("KeyC")) this.setStealth(!this.stealth);

    if (input.wasPressed("KeyF") && this.flapCooldown <= 0) {
      this.setStealth(false); // flapping is loud
      this.flapCooldown = FLAP_COOLDOWN;
      this.flapTimer = FLAP_DURATION;
      this.onFlap.notifyObservers();
    }

    if (input.wasPressed("KeyE")) {
      this.idleTime = 0;
      if (this.carried) this.drop();
      else this.tryGrab(items);
    }
  }

  // Only the beak and neck movement of a honk, without the sound or anybody hearing it (for the ending scenes).
  beakGesture(long = false): void {
    this.honkTimer = long ? LONG_HONK_ANIM_TIME : HONK_ANIM_TIME;
    this.honkAnimTime = this.honkTimer;
    this.honkLunge = long ? LONG_HONK_LUNGE : 1;
    this.tailSpin += 4; // a happy little wag
  }

  // Sets the honk details first, so everyone who listens to onHonk sees the right kind and loudness.
  private startHonk(kind: string, loudness: number, animTime: number, lunge: number): void {
    this.honkKind = kind;
    this.honkLoudness = loudness;
    this.honkTimer = animTime;
    this.honkAnimTime = animTime;
    this.honkLunge = lunge;
    this.tailSpin += 4;
    this.onHonk.notifyObservers(this.root.position.clone());
  }

  // Picks up the nearest item within range.
  private tryGrab(items: Item[]): void {
    let nearest: Item | null = null;
    let nearestDist = GRAB_RANGE;

    for (const item of items) {
      if (item.held || !item.canGrab) continue;
      // Items held by a person (a phone, a hat on a head) can be snatched; the long neck reaches up.
      const attached = item.attachedTo !== null;
      const p = item.worldPosition;
      const dx = p.x - this.root.position.x;
      const dz = p.z - this.root.position.z;
      const dist = Math.hypot(dx, dz) - (attached ? 0.3 : 0);
      const heightDiff = attached ? 0 : Math.abs(p.y - this.root.position.y);
      if (dist < nearestDist && heightDiff < 1.5) {
        nearest = item;
        nearestDist = dist;
      }
    }

    if (!nearest) return;
    nearest.pickUp(this.neckPivot, HOLD_IN_NECK);
    this.carried = nearest;
    this.onGrab.notifyObservers(nearest);
  }

  // Lets go of the carried item. Without `push` it is tossed gently forward.
  private drop(push?: Vector3): void {
    const item = this.carried;
    if (!item) return;

    const yaw = this.root.rotation.y;
    const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    item.release(push ?? forward.scale(DROP_PUSH), yaw);

    this.carried = null;
    this.onDrop.notifyObservers(item);
  }

  // Adds a mesh to the goose with a material and a parent.
  private addPart(mesh: Mesh, material: Material, parent: TransformNode): Mesh {
    mesh.material = material;
    mesh.parent = parent;
    this.meshes.push(mesh);
    return mesh;
  }

  private createLeg(scene: Scene, material: Material, x: number): TransformNode {
    const pivot = new TransformNode("legPivot", scene);
    pivot.parent = this.root;
    pivot.position.set(x, 0.35, 0);

    const leg = this.addPart(MeshBuilder.CreateCylinder("leg", { diameter: 0.07, height: 0.35, tessellation: 6 }, scene), material, pivot);
    leg.position.y = -0.175;

    const foot = this.addPart(roundedBox("foot", { width: 0.14, height: 0.03, depth: 0.2 }, scene), material, pivot);
    foot.position.set(0, -0.335, 0.06);

    return pivot;
  }

  private animate(dt: number, moved: number): void {
    this.time += dt;
    this.updateGait(dt, moved);
    if (this.stunTimer > 0) this.animateStunned();
    else this.animateWalk(dt);
    this.updateIdle(dt);
    this.updateHonkEnvelope();
    this.animateWings(dt);
    this.animateTail(dt);
    this.animateCrouch(dt);
    this.animateHonk(dt);
    this.animateSpin();
    this.animateBlink();
  }

  // The walk cycle moves on by the distance really travelled on the ground, one stride per cycle. A foot touches
  // down at every half cycle: that is a step (onStep). No distance, no steps: pushing against a wall is silent.
  private updateGait(dt: number, moved: number): void {
    const onGround = this.grounded && this.stunTimer <= 0;
    const walking = onGround && dt > 0 && moved / dt > GAIT_MIN_SPEED;
    this.gaitWeight += ((walking ? 1 : 0) - this.gaitWeight) * (1 - Math.exp(-(walking ? 14 : 9) * dt));
    if (!walking) return;
    const before = this.gaitPhase;
    this.gaitPhase += moved / this.strideLength();
    if (Math.floor(before * 2) !== Math.floor(this.gaitPhase * 2)) this.onStep.notifyObservers(this.realSpeed > WALK_SPEED * 1.5);
    if (this.gaitPhase > 1000) this.gaitPhase -= 1000; // (a whole number of cycles, so nothing jumps)
  }

  // 0 walking ... 1 running, from the real speed.
  private get runAmount(): number {
    return Math.max(0, Math.min(1, (this.realSpeed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
  }

  private strideLength(): number {
    return STRIDE_WALK + (STRIDE_RUN - STRIDE_WALK) * this.runAmount;
  }

  // Legs flail and the body wobbles while the goose flies through the air.
  private animateStunned(): void {
    const t = STUN_TIME - this.stunTimer;
    this.leftLeg.rotation.x = Math.sin(t * 25) * 0.9;
    this.rightLeg.rotation.x = -Math.sin(t * 25) * 0.9;
    this.leftLeg.position.y = HIP_HEIGHT;
    this.rightLeg.position.y = HIP_HEIGHT;
    this.bodyGroup.position.y = 0;
    this.bodyGroup.rotation.z = Math.sin(t * 14) * 0.25;
    this.neckPump = 0;
  }

  // Two full turns while stunned. It starts fast and slows down. Two turns end exactly where they began.
  private animateSpin(): void {
    if (this.stunTimer <= 0) {
      this.bodyGroup.rotation.y = 0;
      return;
    }
    const progress = 1 - this.stunTimer / STUN_TIME;
    const eased = 1 - (1 - progress) * (1 - progress);
    this.bodyGroup.rotation.y = eased * Math.PI * 4;
  }

  // The goose flickers while it cannot be caught, so the player knows it is safe to run.
  private animateBlink(): void {
    const faded = this.graceTimer > 0 && Math.floor(this.graceTimer * 10) % 2 === 0;
    const visibility = faded ? 0.35 : 1;
    if (visibility === this.visibilityNow) return;

    this.visibilityNow = visibility;
    for (const mesh of this.meshes) mesh.visibility = visibility;
    for (const mesh of this.hatMeshes) mesh.visibility = visibility;
  }

  // Waddle: the legs step (planted feet stay put), the body dips onto each landing foot and rocks side to side.
  private animateWalk(dt: number): void {
    const w = this.gaitWeight;
    const run = this.runAmount;
    const stride = this.strideLength();

    let leg = legPose(this.gaitPhase, stride, LEG_LENGTH, STEP_LIFT);
    const left = leg.angle;
    const leftLift = leg.lift;
    let drop = leg.drop;
    leg = legPose(this.gaitPhase + 0.5, stride, LEG_LENGTH, STEP_LIFT);
    const right = leg.angle;
    const rightLift = leg.lift;
    // The hip drops as the planted leg tilts, so that foot stays exactly on the ground (and the body bobs with it).
    drop = (drop + leg.drop) * w;
    // In the air the legs tuck back a little.
    const tuck = this.grounded ? 0 : 0.35 * (1 - w);
    this.leftLeg.rotation.x = left * w + tuck;
    this.rightLeg.rotation.x = right * w + tuck;
    this.leftLeg.position.y = HIP_HEIGHT - drop + leftLift * w;
    this.rightLeg.position.y = HIP_HEIGHT - drop + rightLift * w;
    this.bodyGroup.position.y = -drop;

    // A proper waddle: rock side to side over the planted foot, more when walking slowly than when running.
    const sway = Math.sin(this.gaitPhase * Math.PI * 2) * (0.11 - 0.05 * run) * w;
    const t = 1 - Math.exp(-10 * dt);
    this.bodyGroup.rotation.z += (sway + this.bankAngle() - this.bodyGroup.rotation.z) * Math.max(t, w);

    // Lean forward when running; in the air the body tips with the jump (nose up going up, down coming down);
    // honking leans into it.
    const airTilt = this.grounded ? 0 : Math.max(-0.25, Math.min(0.2, -this.velocityY * 0.025));
    const lean = this.grounded ? RUN_LEAN * run * w : airTilt;
    this.bodyGroup.rotation.x += (lean + this.honkEnv * 0.05 - this.bodyGroup.rotation.x) * (1 - Math.exp(-8 * dt));

    // The head "thrusts and holds" like a real bird: it hangs back while the body walks under it, then darts
    // forward with each step.
    if (w > 0.01) {
      const u = this.gaitPhase * 2 - Math.floor(this.gaitPhase * 2);
      const amount = (0.035 + 0.02 * run) * w;
      const hold = 0.65;
      const s = (u - hold) / (1 - hold);
      this.neckPump = u < hold ? amount * (1 - (2 * u) / hold) : -amount + 2 * amount * s * s * (3 - 2 * s);
    } else {
      this.neckPump = 0;
    }

    // Squash and stretch: tall and thin when jumping, short and wide when landing, then spring back.
    const recover = Math.exp(-SQUASH_RECOVERY * dt);
    this.stretch *= recover;
    this.squash *= recover;
    const grow = 0.16 * this.stretch - 0.22 * this.squash;
    this.bodyGroup.scaling.set(1 - grow * 0.5, 1 + grow, 1 - grow * 0.5);
  }

  // Leaning into turns, like a running bird.
  private bankAngle(): number {
    return Math.max(-MAX_BANK, Math.min(MAX_BANK, -this.yawRate * BANK * Math.min(1, this.speed / WALK_SPEED)));
  }

  // 0..1: rises quickly when a honk starts, holds, and lets go at the end.
  private updateHonkEnvelope(): void {
    if (this.honkTimer <= 0) {
      this.honkEnv = 0;
      return;
    }
    const p = 1 - this.honkTimer / this.honkAnimTime;
    const e = p < 0.22 ? p / 0.22 : p > 0.62 ? (1 - p) / 0.38 : 1;
    this.honkEnv = e * e * (3 - 2 * e);
  }

  // 0 short honk ... 1 long honk.
  private get honkLongness(): number {
    return Math.max(0, Math.min(1, (this.honkLunge - 1) / (LONG_HONK_LUNGE - 1)));
  }

  // Standing still for a while, the goose looks around, preens under a wing and ruffles its feathers.
  // Anything the player does stops it at once.
  private updateIdle(dt: number): void {
    const still = this.grounded && this.stunTimer <= 0 && !this.stealth && !this.sleeping && this.honkTimer <= 0 && this.flapTimer <= 0 &&
      !this.honkHolding && this.realSpeed < 0.2 && this.gaitWeight < 0.1;
    if (!still) this.idleTime = 0;
    else this.idleTime += dt;

    let yaw = 0;
    let pitch = 0;
    let ruffle = 0;
    if (this.idleTime > IDLE_AFTER) {
      // One 10 s round: look around, preen (one side, then the other next time), ruffle, and rest in between.
      const t = this.idleTime - IDLE_AFTER;
      const round = Math.floor(t / 10);
      const r = t - round * 10;
      const look = bump(r, 0, 3.2, 0.5);
      yaw += look * 0.55 * Math.sin(r * 1.7);
      pitch += look * 0.12 * Math.sin(r * 2.3 + 1);
      if (!this.carried) {
        const preen = bump(r, 4, 6.4, 0.45);
        yaw += preen * 2.25 * (round % 2 === 0 ? 1 : -1);
        pitch += preen * (0.85 + 0.08 * Math.sin(r * 24)); // little nibbles
      }
      ruffle = bump(r, 7.2, 8.1, 0.15);
    }
    // In gently, out at once.
    const t = 1 - Math.exp(-(this.idleTime > 0 ? 5 : 30) * dt);
    this.idleYaw += (yaw - this.idleYaw) * t;
    this.idlePitch += (pitch - this.idlePitch) * t;
    this.idleRuffle += (ruffle - this.idleRuffle) * (this.idleTime > 0 ? 1 : t);
  }

  // Wings beat up and down while flapping. Otherwise they spring toward their pose: folded, a little open when
  // running (for balance), raised in a honk, shaking in a ruffle. The spring makes them overshoot and settle.
  private animateWings(dt: number): void {
    const beating = this.flapTimer > 0 || this.stunTimer > 0;
    let target = 0;
    if (beating) {
      this.flapClock += dt;
    } else {
      this.flapClock = 0;
      const open = this.grounded ? Math.max(0, (this.realSpeed - WALK_SPEED * 1.2) / (RUN_SPEED - WALK_SPEED * 1.2)) : 0.4;
      target = Math.min(1, open) * (0.24 + Math.sin(this.gaitPhase * Math.PI * 4) * 0.05);
      target += this.honkEnv * (HONK_WINGS + 0.4 * this.honkLongness);
      target += this.idleRuffle * (0.18 + Math.sin(this.time * 42) * 0.14);
    }
    for (const wing of this.wings) {
      if (beating) {
        const angle = 0.9 + Math.sin(this.flapClock * 35) * 0.5;
        wing.spin = (angle - wing.angle) / Math.max(dt, 0.001);
        wing.angle = angle;
      } else {
        wing.spin += (WING_SPRING * (target - wing.angle) - WING_DAMPING * wing.spin) * dt;
        wing.angle += wing.spin * dt;
      }
      wing.pivot.rotation.z = wing.side * wing.angle;
    }
  }

  // The tail swings with each step, lags behind in turns and wags after a honk or a ruffle (a damped spring).
  private animateTail(dt: number): void {
    const step = Math.sin(this.gaitPhase * Math.PI * 2) * 0.14 * this.gaitWeight;
    const turn = Math.max(-0.45, Math.min(0.45, this.yawRate * 0.07));
    const wag = this.idleRuffle * Math.sin(this.time * 30) * 0.35;
    this.tailSpin += (TAIL_SPRING * (step + turn + wag - this.tailYaw) - TAIL_DAMPING * this.tailSpin) * dt;
    this.tailYaw += this.tailSpin * dt;
    this.tailPivot.rotation.y = this.tailYaw;
    // The tail lifts when running and honking.
    this.tailPivot.rotation.x = -0.12 * this.runAmount * this.gaitWeight - 0.22 * this.honkEnv;
  }

  // While sneaking the body sinks and the neck stretches forward, like a goose creeping up on someone.
  private animateCrouch(dt: number): void {
    const target = (this.stealth || this.sleeping) && this.stunTimer <= 0 ? 1 : 0;
    this.crouch += (target - this.crouch) * (1 - Math.exp(-CROUCH_SMOOTHING * dt));
    if (Math.abs(this.crouch - target) < 0.002) this.crouch = target;
    this.stanceGroup.position.y = -this.crouch * CROUCH_BODY_DROP;
  }

  // The honk posture: the neck dips low and thrusts forward, the wings lift (further and longer for a long honk).
  // Also places the head for crouching, walking, idling and sleeping.
  private animateHonk(dt: number): void {
    const env = this.honkEnv;
    const longness = this.honkLongness;
    const quiver = env > 0 ? Math.sin(this.time * 70) * 0.012 * env : 0; // the throat shakes with the sound
    this.headGroup.position.z = env * 0.1 * this.honkLunge + this.crouch * CROUCH_NECK_FORWARD + this.neckPump;
    this.headGroup.position.y = -env * (0.04 + 0.03 * longness) - this.crouch * CROUCH_NECK_DROP + quiver;
    this.neckPivot.rotation.x = env * (HONK_NECK_PITCH + 0.2 * longness) + this.idlePitch;
    this.neckPivot.rotation.y = this.idleYaw;
    // Asleep: the head sinks down onto the chest.
    this.sleepDroop += ((this.sleeping ? 1 : 0) - this.sleepDroop) * (1 - Math.exp(-SLEEP_SMOOTHING * dt));
    this.headGroup.position.y -= this.sleepDroop * SLEEP_HEAD_DROP;
    this.headGroup.position.z += this.sleepDroop * SLEEP_HEAD_FORWARD;
  }
}

// 0 outside [start, end], 1 inside, with smooth ramps of `ramp` seconds at both ends.
function bump(t: number, start: number, end: number, ramp: number): number {
  if (t <= start || t >= end) return 0;
  const e = Math.min(1, (t - start) / ramp, (end - t) / ramp);
  return e * e * (3 - 2 * e);
}
