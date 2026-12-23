import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Observable, Observer } from "@babylonjs/core/Misc/observable";
import { Goose } from "./Goose";
import { Item } from "./Item";
import type { Colliders } from "../world/Colliders";
import { flatMaterial } from "../utils/materials";
import { lerpAngle } from "../utils/math";
import { WORLD_LIMIT } from "../world/WorldConfig";
import { roundedBox } from "../utils/shapes";
import { legPose, smooth01 } from "./Gait";

export type HumanState = "idle" | "wander" | "suspicious" | "chase" | "giveup" | "flee";

// How the body is posed. Behaviors set this (sitting on a bench, lying after a fall, hands up for the police goose).
export type HumanPose = "stand" | "sit" | "lie" | "handsUp" | "cower" | "salute";

// Where a person can hold or wear an item.
export type HoldSlot = "hand" | "head" | "foot";

// A custom daily life for a human (sitting on a bench, sleeping at home, walking a delivery route...).
// While the human is calm (idle or wander) and has a behavior, behavior.update() runs instead of the
// normal wandering. Suspicion, chases and fleeing still work as usual and interrupt the behavior;
// when the human calms down again the behavior continues.
export interface HumanBehavior {
  update(human: Human, dt: number): void;
  // If true the human does not notice the goose at all (asleep indoors, deep in a phone call...).
  ignoresGoose?: boolean;
}

// Sent every time a human changes state. `caught` is true when a chase ended because the human caught the goose.
export interface HumanStateChange {
  human: Human;
  from: HumanState;
  to: HumanState;
  caught: boolean;
}

export interface HumanSettings {
  name: string;
  shirt: string; // colors are hex strings like "#3f8f4f"
  pants: string;
  hair: string;
  x: number; // home position: where the human spawns and wanders around
  z: number;
  wanderRadius: number;
  ownedItem: Item | null; // taking this item makes the human chase right away
  label?: string; // a friendly name for speech and the HUD, e.g. "Mrs. Potts" (defaults to name)
  walkSpeed?: number; // meters per second (default 1.6)
  chaseSpeed?: number; // meters per second (default 6.2; the running goose does 8)
  // false = this person never chases; when they would, they flee instead (kids, very scared people).
  canChase?: boolean;
  // Pranks this person suffered in earlier runs (from NpcMemory). Makes them warier.
  grudge?: number;
}

// Speeds, in meters per second. The goose walks at 4 and runs at 8,
// so a human catches a walking goose but cannot catch a running one.
const WALK_SPEED = 1.6;
const CHASE_SPEED = 6.2;
const HUMAN_RADIUS = 0.4;

// Senses
const VIEW_RANGE = 14; // how far a human can see a goose carrying something
const CURIOUS_RANGE = 8; // a goose with nothing in its beak is only noticed this close
const CLOSE_RANGE = 4; // closer than this, suspicion rises twice as fast
const ALWAYS_NOTICE_RANGE = 2.5; // the goose is noticed even when behind the human
const FOV_COS = Math.cos((70 * Math.PI) / 180); // the human sees 70 degrees to each side
const HEAR_RANGE = 22; // how far a honk is heard
const HEAR_CLOSE = 8; // closer honks are more alarming
const CHASE_SIGHT = 20; // while chasing, the goose is "seen" within this range (any direction)

// Suspicion goes from 0 (calm) to 1 (chase!). Honks and stolen items push it up.
const SUSPICIOUS_AT = 0.3;
const SUSPICION_MAX = 1.2;
const SUSPICION_DECAY = 0.2; // per second

// Chase
const CATCH_RANGE = 0.9;
const LOSE_SIGHT_TIME = 3; // gives up after this many seconds without seeing the goose
const MAX_CHASE_TIME = 20;
const GIVEUP_TIME = 2.5; // how long the human stands there panting
const CALM_TIME = 6; // after giving up, the human ignores the sight of the goose for a while

// Fleeing (scared by a splash, a fire alarm, a gang of geese...)
const FLEE_SPEED_FACTOR = 0.8; // of the chase speed

// Anger: goes up every time this person is pranked, and slowly cools down.
// An angry person notices the goose sooner and runs a little faster.
const ANGER_PER_PRANK = 0.34;
const ANGER_DECAY = 0.015; // per second
const ANGER_SPEED_BONUS = 0.9; // extra chase speed at full anger (m/s)

// Grudges (pranks remembered from earlier runs) make people warier, up to this many.
const MAX_GRUDGE_EFFECT = 5;

// Blocking: a goose standing right in front of a walking person stops them.
const BLOCK_RANGE = 1.15;

// Moving like a body with weight: people keep a heading and walk along it, so a turn is a curve, not a sidestep.
const MAX_TURN_RATE = 4.5; // radians per second: at most min(MAX_TURN_RATE, TURN_RATE_SPEED / speed)...
const TURN_RATE_SPEED = 8; // ...so a runner turns in wider curves than a walker
const TURN_SMOOTHING = 8; // how quickly the heading settles on the target (like face())
const TURN_SLOW_START = 0.6; // radians off the heading before a person slows down for the turn...
const TURN_SLOW_RANGE = 1.15; // ...and stops completely (to turn on the spot) at about 100 degrees
const RUN_PACE = 3; // faster than this (m/s) counts as running
const WALK_ACCEL = 3.5; // m/s per second
const RUN_ACCEL = 7;
const WALK_BRAKE = 5;
const RUN_BRAKE = 9;
const ARRIVE_MIN_SPEED = 0.25; // the very last bit of a walk is done at least this fast
const TURNING_STEP_SPEED = 1; // m/s: setting off backward from a standstill, people step that way while turning round

// Legs (see Gait.ts): one stride (two steps) per this many meters, so the feet stay planted.
const LEG_LENGTH = 0.85; // hip to sole
const STRIDE_WALK = 1.2;
const STRIDE_RUN = 2.2;
const STEP_LIFT = 0.07;
const GAIT_MIN_SPEED = 0.25; // slower than this (m/s, measured) the legs stop
const TELEPORT_DISTANCE = 0.6; // moving further than this in one frame is a teleport, not walking

const SUSPICIOUS_TURN_DELAY = 0.15; // a suspicious person's head turns first, the body follows a moment later
const REACH_RANGE = 1.5; // a chaser reaches for the goose only this close; further away they pump their arms
const DETAIL_RANGE = 40; // fine animation (head, breathing, idle) only this close to the camera

// Crowds: people standing or walking closer than this nudge each other apart (an acceleration, not a teleport).
const SEPARATION_RANGE = 1.1;
const SEPARATION_ACCEL = 8; // m/s per second when standing on the same spot
const SEPARATION_MAX_SPEED = 1.2;
const SEPARATION_DAMPING = 6;
const SCRIPTED_WALKER_SHARE = 0.35; // someone walking a prank route is nudged less, so they stay on it

// A human with a simple state machine:
//   idle -> wander -> idle ...                      (normal life)
//   idle/wander -> suspicious -> idle               (heard or saw something odd, then lost interest)
//   suspicious -> chase -> giveup -> idle           (the goose pushed too far)
// The origin of `root` is at the feet, and the human faces +Z.
export class Human {
  readonly name: string;
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];

  // Fired when the human reaches the goose. Step 6 (caught system) listens to this.
  readonly onCatch = new Observable<Human>();
  readonly onStateChange = new Observable<HumanStateChange>();

  state: HumanState = "idle";
  suspicion = 0;
  anger = 0; // 0..1, see ANGER_PER_PRANK
  readonly label: string;
  grudge: number; // pranks remembered from earlier runs (plus this run, see wronged())
  pose: HumanPose = "stand";
  // The custom daily life (see HumanBehavior), or null for the default wandering.
  behavior: HumanBehavior | null = null;
  // The gang of geese does not make this person run (the mayor: the story decides what scares him).
  steadfast = false;
  // True while this person is hidden away (inside a house, asleep). Hidden people do not see, hear or move.
  hidden = false;
  // True while far from the goose: the scene stops drawing and updating this person to save time.
  culled = false;
  // Seconds the goose has been standing in this person's way (see moveTo). Resets when they walk freely.
  blockedTime = 0;
  // Total seconds this person has had the goose in plain view this run.
  seenTime = 0;

  readonly onRobbed = new Observable<Item>(); // the goose snatched something this person held or wore
  readonly onSay = new Observable<{ human: Human; text: string; seconds: number }>();
  readonly onBlocked = new Observable<Human>(); // the goose just stepped into this person's path
  readonly onWronged = new Observable<Human>(); // a prank was done to this person (see wronged())

  // Solid obstacles (set by the scene). The human walks around them.
  colliders: Colliders | null = null;

  private upper: TransformNode; // everything above the hips (leans forward)
  private headNode: TransformNode;
  private leftArm: TransformNode;
  private rightArm: TransformNode;
  private leftLeg: TransformNode;
  private rightLeg: TransformNode;
  private symbol: Mesh;
  private symbolMaterials: Record<string, StandardMaterial>;

  private stateTime = 0;
  private idleDuration = 3;
  private wanderTarget = new Vector3();
  private lookTarget = new Vector3(); // where the human is looking while suspicious
  private home: Vector3;
  private speed = 0;
  private targetSpeed = 0;
  private lostTime = 0;
  private calmTimer = 0;
  // True when the "give up" state started because the human caught the goose (a victory pose).
  private triumphant = false;
  private fleeFrom = new Vector3();
  private fleeTime = 0;
  private held = new Map<HoldSlot, Item>();
  private snatchObservers = new Map<Item, Observer<{ name: string }>>();
  private greeted = false; // said "You again!" this run
  private walkSpeed: number;
  private chaseSpeed: number;

  // Movement and animation state (see walkToward, animate and separateCrowd).
  private steered = false; // walkToward ran this frame
  private turningStep = false; // setting off toward a point behind them (see walkToward)
  private moveDirX = 0; // the direction of the last step (a person who stops coasts on this way)
  private moveDirZ = 1;
  private behaviorRan = false; // the behavior ran this frame (its routes rely on people stopping dead)
  private sepVX = 0; // the crowd nudge, m/s
  private sepVZ = 0;
  private lastX: number; // where the feet were at the end of the last frame
  private lastZ: number;
  private realSpeed = 0; // measured, smoothed (m/s)
  private gaitPhase = 0;
  private gaitWeight = 0;
  private headYaw = 0; // relative to the body
  private reach = 0; // 0 pumping arms ... 1 reaching for the goose
  private sitAmount = 0; // 0 standing ... 1 seated, moves at a steady pace (the sit-down and stand-up take 0.5 s)
  private readonly seed: number; // 0..1 from the name: each person idles a little differently
  // Footfalls so far (a foot touched the ground). Tests read it.
  steps = 0;
  private clock = 0;
  private leftArmBase = 0; // the arm angles without the walk swing (eased)
  private rightArmBase = 0;

  constructor(
    scene: Scene,
    private goose: Goose,
    private settings: HumanSettings,
  ) {
    this.name = settings.name;
    this.label = settings.label ?? settings.name;
    this.grudge = settings.grudge ?? 0;
    this.walkSpeed = settings.walkSpeed ?? WALK_SPEED;
    this.chaseSpeed = settings.chaseSpeed ?? CHASE_SPEED;
    this.home = new Vector3(settings.x, 0, settings.z);

    this.root = new TransformNode(settings.name, scene);
    this.root.position.copyFrom(this.home);
    this.root.rotation.y = Math.random() * Math.PI * 2;
    this.lastX = this.home.x;
    this.lastZ = this.home.z;
    let hash = 2166136261;
    for (let i = 0; i < settings.name.length; i++) hash = Math.imul(hash ^ settings.name.charCodeAt(i), 16777619);
    this.seed = (hash >>> 0) / 4294967296;

    // Colors are painted onto the vertices, so every person shares one material and each body part
    // (made of a few boxes) is drawn as a single mesh. With ~40 people this halves the draw calls.
    const shirt = settings.shirt;
    const pants = settings.pants;
    const hair = settings.hair;
    const skin = "#f0c39a";
    const shoes = "#2b2b2b";

    // Upper body: a pivot at hip height, so leaning rotates the whole torso.
    this.upper = new TransformNode("upper", scene);
    this.upper.parent = this.root;
    this.upper.position.y = 0.85;

    this.addParts(scene, "torso", this.upper, [[roundedBox("torso", { width: 0.5, height: 0.65, depth: 0.28 }, scene, 0.13), shirt, 0, 0.325, 0]]);

    // Head on its own pivot at the neck, so it can shake.
    this.headNode = new TransformNode("head", scene);
    this.headNode.parent = this.upper;
    this.headNode.position.y = 0.65;
    // Simple eyes and brows are part of the same head mesh (no extra meshes or materials).
    const eyes = "#1d1d22";
    this.addParts(scene, "head", this.headNode, [
      [MeshBuilder.CreateSphere("headBall", { diameter: 0.32, segments: 8 }, scene), skin, 0, 0.2, 0],
      [roundedBox("nose", { width: 0.05, height: 0.05, depth: 0.06 }, scene, 0.025), skin, 0, 0.18, 0.17],
      [roundedBox("hairTop", { width: 0.34, height: 0.1, depth: 0.34 }, scene, 0.05), hair, 0, 0.35, 0],
      [roundedBox("hairBack", { width: 0.34, height: 0.2, depth: 0.1 }, scene, 0.05), hair, 0, 0.26, -0.12],
      [facePatch(scene, 0.045, 0.055), eyes, -0.065, 0.222, 0.149],
      [facePatch(scene, 0.045, 0.055), eyes, 0.065, 0.222, 0.149],
      [facePatch(scene, 0.08, 0.022), hair, -0.068, 0.27, 0.131],
      [facePatch(scene, 0.08, 0.022), hair, 0.068, 0.27, 0.131],
    ]);

    // Arms hang from the shoulders.
    this.leftArm = this.createArm(scene, shirt, skin, -0.33);
    this.rightArm = this.createArm(scene, shirt, skin, 0.33);

    // Legs hang from the hips (on the root, so leaning does not move them).
    this.leftLeg = this.createLeg(scene, pants, shoes, -0.12);
    this.rightLeg = this.createLeg(scene, pants, shoes, 0.12);

    // The "?" / "!" / "..." floating above the head.
    const symbols = this.createSymbols(scene);
    this.symbolMaterials = symbols;
    this.symbol = MeshBuilder.CreatePlane("symbol", { size: 0.7 }, scene);
    this.symbol.parent = this.root;
    this.symbol.position.y = 2.35;
    this.symbol.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.symbol.isPickable = false;
    this.symbol.setEnabled(false);

    this.setState("idle");
    goose.onHonk.add((pos) => this.hearHonk(pos));
  }

  get position(): Vector3 {
    return this.root.position;
  }

  get homePosition(): Vector3 {
    return this.home;
  }

  setHome(x: number, z: number): void {
    this.home.set(x, 0, z);
  }

  // Idle or wandering: not worried about the goose right now.
  get isCalm(): boolean {
    return this.state === "idle" || this.state === "wander";
  }

  // Seconds spent in the current state.
  get timeInState(): number {
    return this.stateTime;
  }

  // The direction this person faces, flat on the ground.
  get forward(): Vector3 {
    const yaw = this.root.rotation.y;
    return new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  }

  get ownedItem(): Item | null {
    return this.settings.ownedItem;
  }

  // Can this person see the goose right now? (Distance, view cone, stealth and hiding all count.)
  get seesGoose(): boolean {
    if (this.hidden || this.culled || this.behavior?.ignoresGoose) return false;
    const g = this.goose.position;
    const dx = g.x - this.root.position.x;
    const dz = g.z - this.root.position.z;
    return this.canSee(Math.hypot(dx, dz), dx, dz);
  }

  // Distance to the goose on the ground.
  get gooseDistance(): number {
    const g = this.goose.position;
    return Math.hypot(g.x - this.root.position.x, g.z - this.root.position.z);
  }

  // Is the goose behind this person (outside the view cone) and within `range`?
  gooseBehind(range: number): boolean {
    const g = this.goose.position;
    const dx = g.x - this.root.position.x;
    const dz = g.z - this.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range || dist < 0.01) return false;
    const yaw = this.root.rotation.y;
    return (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist < -0.3;
  }

  // ---------- Things pranks and behaviors can do to a human ----------

  // Shows a speech bubble above the head.
  say(text: string, seconds = 2.5): void {
    this.onSay.notifyObservers({ human: this, text, seconds });
  }

  // A prank was done to this person: they get angrier and remember it (see NpcMemory).
  wronged(): void {
    this.anger = Math.min(1, this.anger + ANGER_PER_PRANK);
    this.grudge++;
    this.onWronged.notifyObservers(this);
  }

  addAnger(amount: number): void {
    this.anger = Math.min(1, Math.max(0, this.anger + amount));
  }

  // Raises suspicion (like hearing something odd). `at` is where they should look.
  alarm(amount: number, at?: Vector3): void {
    if (this.state === "chase" || this.state === "giveup" || this.state === "flee") return;
    this.suspicion = Math.min(SUSPICION_MAX, this.suspicion + amount);
    if (at) this.lookTarget.copyFrom(at);
  }

  // Starts a chase right away (no build-up), if this person can chase.
  startChase(): void {
    if (this.hidden) return;
    if (this.settings.canChase === false) {
      this.scare(this.goose.position.x, this.goose.position.z);
      return;
    }
    this.suspicion = SUSPICION_MAX;
    if (this.state !== "chase") this.setState("chase");
  }

  // Runs away from a point for a few seconds, arms in the air.
  scare(fromX: number, fromZ: number, seconds = 4): void {
    if (this.hidden) return;
    this.fleeFrom.set(fromX, 0, fromZ);
    this.fleeTime = seconds;
    this.pose = "stand";
    if (this.state !== "flee") this.setState("flee");
  }

  // Back to normal life right away (used by behaviors and pranks that reset people).
  calmDown(): void {
    this.suspicion = 0;
    this.calmTimer = CALM_TIME;
    if (this.state !== "idle") this.setState("idle");
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.root.setEnabled(!hidden && !this.culled);
    if (hidden) {
      this.suspicion = 0;
      if (this.state !== "idle") this.setState("idle");
    }
  }

  setCulled(culled: boolean): void {
    if (culled === this.culled) return;
    this.culled = culled;
    this.root.setEnabled(!culled && !this.hidden);
  }

  // Holds an item in the right hand, wears it on the head, or has it on a foot (a shoe).
  // If the goose snatches it, this person notices: onRobbed fires and they chase (or flee).
  holdItem(item: Item, slot: HoldSlot): void {
    this.releaseItem(slot);
    const parent = slot === "hand" ? this.rightArm : slot === "head" ? this.headNode : this.rightLeg;
    const [x, y, z] = slot === "hand" ? [0, -0.62, 0.14] : slot === "head" ? [0, 0.34, 0] : [0, -0.86, 0.06];
    item.attach(this, parent, x, y, z);
    this.held.set(slot, item);
    const observer = item.onSnatched.addOnce(() => {
      this.snatchObservers.delete(item);
      if (this.held.get(slot) === item) this.held.delete(slot);
      this.onRobbed.notifyObservers(item);
      this.lookTarget.copyFrom(this.goose.position);
      if (!this.hidden) this.startChase();
    });
    if (observer) this.snatchObservers.set(item, observer);
  }

  // Puts down whatever is held in `slot` (it drops to the ground). Returns the item.
  releaseItem(slot: HoldSlot): Item | null {
    const item = this.held.get(slot) ?? null;
    if (!item) return null;
    this.held.delete(slot);
    const observer = this.snatchObservers.get(item);
    if (observer) item.onSnatched.remove(observer);
    this.snatchObservers.delete(item);
    item.detach();
    return item;
  }

  heldItem(slot: HoldSlot): Item | null {
    return this.held.get(slot) ?? null;
  }

  // Walks toward a point at `speed` (default: this person's walking pace). For behaviors.
  // The goose standing right in front blocks the way (see blockedTime / onBlocked). Returns the distance left.
  moveTo(x: number, z: number, dt: number, speed = this.walkSpeed): number {
    this.targetSpeed = speed;
    return this.walkToward(x, z, dt);
  }

  // Stands still (the speed eases down).
  stop(): void {
    this.targetSpeed = 0;
  }

  // Turns toward a point. For behaviors.
  face(x: number, z: number, dt: number): void {
    this.faceToward(x, z, dt);
  }

  // Puts this person somewhere instantly (for behaviors, like stepping out of a house).
  teleport(x: number, z: number): void {
    this.root.position.set(x, 0, z);
    this.lastX = x; // (a hop, not steps)
    this.lastZ = z;
    this.sepVX = this.sepVZ = 0;
  }

  update(dt: number): void {
    if (this.hidden) {
      // Hidden people still run their behavior (so a sleeper can wake up and come out), nothing else.
      this.behavior?.update(this, dt);
      return;
    }

    this.stateTime += dt;
    this.calmTimer = Math.max(0, this.calmTimer - dt);
    this.anger = Math.max(0, this.anger - ANGER_DECAY * dt);
    this.steered = false;
    this.behaviorRan = false;

    this.updateSuspicion(dt);

    switch (this.state) {
      case "idle":
      case "wander":
        if (this.behavior) {
          if (!this.checkAlert()) {
            this.behaviorRan = true;
            this.behavior.update(this, dt);
          }
        } else if (this.state === "idle") {
          this.updateIdle();
        } else {
          this.updateWander(dt);
        }
        break;
      case "flee":
        this.updateFlee(dt);
        break;
      case "suspicious":
        this.updateSuspicious(dt);
        break;
      case "chase":
        this.updateChase(dt);
        break;
      case "giveup":
        this.updateGiveUp();
        break;
    }

    // Nobody steered this frame. People in their own states (a chase that ended, a wander) run out their speed and
    // brake to a stop; people in a behavior stop where they are, because pranks rely on where they stand.
    if (!this.steered) this.turningStep = false;
    if (!this.steered && this.speed > 0) {
      if (this.behaviorRan || this.pose !== "stand") {
        this.speed = 0;
      } else {
        const slower = Math.max(0, this.speed - (this.speed > RUN_PACE ? RUN_BRAKE : WALK_BRAKE) * dt);
        this.step(this.moveDirX, this.moveDirZ, (this.speed + slower) * 0.5 * dt);
        this.speed = slower;
      }
    }

    this.animate(dt);
  }

  // ---------- Senses ----------

  // A honk makes the human suspicious and turns it toward the sound.
  private hearHonk(honkPos: Vector3): void {
    if (this.state === "chase" || this.state === "giveup" || this.state === "flee") return;
    if (this.hidden || this.culled || this.behavior?.ignoresGoose) return;

    const loud = this.goose.honkLoudness;
    const dist = Vector3.Distance(honkPos, this.root.position);
    if (dist > HEAR_RANGE * loud) return;

    let amount = dist < HEAR_CLOSE * loud ? 0.7 : 0.4;
    amount *= this.wariness;
    this.suspicion = Math.min(SUSPICION_MAX, this.suspicion + amount);
    this.lookTarget.copyFrom(honkPos);
  }

  // Can the human currently see the goose? Uses distance and a 140 degree view cone.
  private canSee(dist: number, dx: number, dz: number): boolean {
    const scale = this.goose.detectionScale * this.rangeBonus;
    if (dist > VIEW_RANGE * scale) return false;
    if (dist < ALWAYS_NOTICE_RANGE * scale) return true;
    const yaw = this.root.rotation.y;
    const dot = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist;
    return dot > FOV_COS;
  }

  // Grudges and anger make people notice the goose from further away...
  private get rangeBonus(): number {
    return 1 + 0.08 * Math.min(this.grudge, MAX_GRUDGE_EFFECT) + 0.2 * this.anger;
  }

  // ...and get suspicious faster.
  private get wariness(): number {
    return 1 + 0.15 * Math.min(this.grudge, MAX_GRUDGE_EFFECT) + this.anger;
  }

  // Raises suspicion while the goose is seen doing something odd, and lowers it otherwise.
  private updateSuspicion(dt: number): void {
    if (this.state === "chase" || this.state === "giveup" || this.state === "flee") return;
    if (this.behavior?.ignoresGoose) {
      this.suspicion = Math.max(0, this.suspicion - SUSPICION_DECAY * dt);
      return;
    }

    const g = this.goose.position;
    const dx = g.x - this.root.position.x;
    const dz = g.z - this.root.position.z;
    const dist = Math.hypot(dx, dz);

    let rate = 0; // how fast suspicion rises per second
    let cap = 0; // how high this thing alone can push it

    const sees = this.canSee(dist, dx, dz);
    if (sees) {
      this.seenTime += dt;
      // People who were pranked before recognise the goose.
      if (!this.greeted && this.grudge > 0 && dist < 10) {
        this.greeted = true;
        this.say(this.grudge >= 3 ? "YOU! Not again!" : "Hey... I remember you!");
      }
    }

    if (this.calmTimer <= 0 && sees) {
      const carried = this.goose.carriedItem;
      if (carried && carried === this.settings.ownedItem) {
        rate = 1.5; // that's MY item! Chase in under a second.
        cap = SUSPICION_MAX;
      } else if (carried) {
        rate = 0.3; // a goose with something in its beak is a bit suspicious
        cap = 0.6;
      } else if (dist < CURIOUS_RANGE) {
        rate = 0.15; // a goose nearby is just interesting
        cap = 0.6;
      }

      if (rate > 0) {
        if (dist < CLOSE_RANGE * this.goose.detectionScale) rate *= 2;
        rate *= this.wariness;
        this.lookTarget.copyFrom(g);
      }
    }

    if (rate > 0 && this.suspicion < cap) {
      this.suspicion = Math.min(cap, this.suspicion + rate * dt);
    } else if (rate === 0 || this.suspicion > cap) {
      this.suspicion = Math.max(0, this.suspicion - SUSPICION_DECAY * dt);
    }
  }

  // ---------- States ----------

  private setState(next: HumanState): void {
    if (import.meta.env.DEV && next !== this.state) {
      console.log(`[${this.name}] ${this.state} -> ${next} (suspicion ${this.suspicion.toFixed(2)})`);
    }
    const previous = this.state;
    this.state = next;
    this.stateTime = 0;

    if (next === "idle") this.idleDuration = 2 + Math.random() * 3;
    if (next === "chase") this.lostTime = 0;
    if (next === "giveup") this.suspicion = 0;
    if (next === "chase" || next === "flee") this.pose = "stand";
    if (next !== "giveup") this.triumphant = false;

    this.updateSymbol();

    if (next !== previous) {
      this.onStateChange.notifyObservers({ human: this, from: previous, to: next, caught: next === "giveup" && this.triumphant });
    }
  }

  // Moves to a more alert state if suspicion is high enough. Used by idle and wander.
  private checkAlert(): boolean {
    if (this.suspicion >= 1) {
      if (this.settings.canChase === false) this.scare(this.goose.position.x, this.goose.position.z);
      else this.setState("chase");
      return true;
    }
    if (this.suspicion >= SUSPICIOUS_AT) {
      this.setState("suspicious");
      return true;
    }
    return false;
  }

  private updateIdle(): void {
    this.targetSpeed = 0;
    if (this.checkAlert()) return;

    if (this.stateTime > this.idleDuration) {
      // Pick a random spot near home to walk to.
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * this.settings.wanderRadius;
      this.wanderTarget.set(this.home.x + Math.cos(angle) * radius, 0, this.home.z + Math.sin(angle) * radius);
      this.setState("wander");
    }
  }

  private updateWander(dt: number): void {
    if (this.checkAlert()) return;

    this.targetSpeed = this.walkSpeed;
    const remaining = this.walkToward(this.wanderTarget.x, this.wanderTarget.z, dt);
    if (remaining < 0.4 || this.stateTime > 12) this.setState("idle");
  }

  private updateSuspicious(dt: number): void {
    this.targetSpeed = 0;
    if (this.stateTime > SUSPICIOUS_TURN_DELAY) this.faceToward(this.lookTarget.x, this.lookTarget.z, dt);

    if (this.suspicion >= 1) this.checkAlert();
    else if (this.suspicion < 0.1) this.setState("idle");
  }

  private updateChase(dt: number): void {
    this.targetSpeed = this.chaseSpeed + ANGER_SPEED_BONUS * this.anger;

    const g = this.goose.position;
    const dist = Math.hypot(g.x - this.root.position.x, g.z - this.root.position.z);

    this.walkToward(g.x, g.z, dt);

    // Reached the goose (a goose high in the air on a jump is out of reach,
    // and a goose that was just caught is safe for a moment).
    if (dist < CATCH_RANGE && g.y < 1.5 && this.goose.canBeCaught) {
      this.triumphant = true;
      this.onCatch.notifyObservers(this);
      this.setState("giveup");
      return;
    }

    // Track whether the goose is still in sight, and give up if it escaped.
    this.lostTime = dist < CHASE_SIGHT ? 0 : this.lostTime + dt;
    if (this.lostTime > LOSE_SIGHT_TIME || this.stateTime > MAX_CHASE_TIME) {
      this.setState("giveup");
    }
  }

  private updateFlee(dt: number): void {
    this.fleeTime -= dt;
    this.targetSpeed = this.chaseSpeed * FLEE_SPEED_FACTOR;
    const pos = this.root.position;
    let dx = pos.x - this.fleeFrom.x;
    let dz = pos.z - this.fleeFrom.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    this.walkToward(pos.x + dx * 4, pos.z + dz * 4, dt);
    if (this.fleeTime <= 0) {
      this.suspicion = 0;
      this.calmTimer = CALM_TIME;
      this.setState("idle");
    }
  }

  private updateGiveUp(): void {
    this.targetSpeed = 0;
    if (this.stateTime > GIVEUP_TIME) {
      this.calmTimer = CALM_TIME;
      this.setState("idle");
    }
  }

  // ---------- Movement ----------

  // Walks toward a point on the ground. Returns the distance left.
  // The person walks along their heading, which turns toward the point at a limited rate: a turn becomes a curve,
  // and a point behind them makes them brake and turn on the spot first. They speed up and brake at a limited rate,
  // and slow down to arrive (except in a chase or while fleeing, where they run on through).
  private walkToward(x: number, z: number, dt: number): number {
    const pos = this.root.position;
    const dx = x - pos.x;
    const dz = z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.01) return dist;
    this.steered = true;

    // A goose standing right in front of a calm walker blocks the way.
    const rushing = this.state === "chase" || this.state === "flee";
    if (!rushing && this.isGooseInTheWay(dx / dist, dz / dist)) {
      this.faceToward(x, z, dt);
      if (this.blockedTime === 0) this.onBlocked.notifyObservers(this);
      this.blockedTime += dt;
      this.speed = 0;
      return dist;
    }
    this.blockedTime = 0;

    const running = this.targetSpeed > RUN_PACE;
    const yaw = this.root.rotation.y;
    let off = Math.atan2(dx, dz) - yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));

    // Setting off from a standstill toward a point behind them, people step that way while they turn round (a
    // "turning step"), instead of first pivoting on the spot. It blends into normal walking as the body comes round.
    const absOff = Math.abs(off);
    if (absOff > Math.PI / 2 && this.speed < 0.05) this.turningStep = true;
    else if (absOff <= TURN_SLOW_START) this.turningStep = false;
    const stepping = this.turningStep ? Math.min(1, (absOff - TURN_SLOW_START) / (Math.PI / 2 - TURN_SLOW_START)) : 0;

    // How fast to go: slower for a sharp turn, and braking to arrive.
    let want = this.targetSpeed;
    const sharp = absOff - TURN_SLOW_START;
    if (sharp > 0) {
      const turnSpeed = want * Math.max(0, 1 - sharp / TURN_SLOW_RANGE);
      want = turnSpeed + (Math.min(want, TURNING_STEP_SPEED) - turnSpeed) * stepping;
    }
    if (!rushing) want = Math.min(want, Math.max(ARRIVE_MIN_SPEED, Math.sqrt(2 * (running ? RUN_BRAKE : WALK_BRAKE) * dist)));
    if (this.speed < want) this.speed = Math.min(want, this.speed + (running ? RUN_ACCEL : WALK_ACCEL) * dt);
    else this.speed = Math.max(want, this.speed - (running ? RUN_BRAKE : WALK_BRAKE) * dt);

    // Turn, at most min(4.5, 8 / speed) radians per second.
    const limit = Math.min(MAX_TURN_RATE, TURN_RATE_SPEED / Math.max(0.1, this.speed)) * dt;
    let turn = off * (1 - Math.exp(-TURN_SMOOTHING * dt));
    if (turn > limit) turn = limit;
    else if (turn < -limit) turn = -limit;
    this.root.rotation.y = yaw + turn;

    // The last bit goes straight onto the point, so people arrive exactly where they were sent.
    const step = this.speed * dt;
    if (step >= dist && Math.abs(off - turn) < 0.6) {
      this.moveDirX = dx / dist;
      this.moveDirZ = dz / dist;
      pos.x = x;
      pos.z = z;
      this.colliders?.resolve(pos, HUMAN_RADIUS);
    } else if (stepping > 0) {
      // A turning step: partly toward the point, partly along the heading.
      const heading = this.root.rotation.y;
      const mx = Math.sin(heading) + (dx / dist - Math.sin(heading)) * stepping;
      const mz = Math.cos(heading) + (dz / dist - Math.cos(heading)) * stepping;
      const length = Math.hypot(mx, mz) || 1;
      this.step(mx / length, mz / length, step);
    } else {
      this.step(Math.sin(this.root.rotation.y), Math.cos(this.root.rotation.y), step);
    }
    return dist;
  }

  // Moves `distance` meters in the direction (dirX, dirZ), a unit vector (and out of walls).
  private step(dirX: number, dirZ: number, distance: number): void {
    if (distance <= 0) return;
    this.moveDirX = dirX;
    this.moveDirZ = dirZ;
    const pos = this.root.position;
    pos.x = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.x + dirX * distance));
    pos.z = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.z + dirZ * distance));
    this.colliders?.resolve(pos, HUMAN_RADIUS);
  }

  // ---------- Crowds ----------

  // How much a crowd nudge moves this person: 0 = not at all (but others still keep clear), -1 = not part of the
  // crowd (seated, lying, hidden, far away, in a scripted pose).
  private get crowdShare(): number {
    if (this.hidden || this.culled || this.pose !== "stand" || this.sitAmount > 0.01) return -1;
    if (this.blockedTime > 0) return 0; // waiting for the goose to move: stays in its way
    return this.behaviorRan && this.steered ? SCRIPTED_WALKER_SHARE : 1;
  }

  // Soft separation: people closer than SEPARATION_RANGE push each other apart a little every frame. Call once per
  // frame after every person was updated (so the goose-blocking rules have already run).
  static separateCrowd(people: readonly Human[], dt: number): void {
    const n = people.length;
    for (let i = 0; i < n; i++) {
      const a = people[i];
      const shareA = a.crowdShare;
      if (shareA < 0) continue;
      const pa = a.root.position;
      for (let j = i + 1; j < n; j++) {
        const b = people[j];
        const pb = b.root.position;
        let dx = pb.x - pa.x;
        let dz = pb.z - pa.z;
        if (dx > SEPARATION_RANGE || dx < -SEPARATION_RANGE || dz > SEPARATION_RANGE || dz < -SEPARATION_RANGE) continue;
        const distSq = dx * dx + dz * dz;
        if (distSq >= SEPARATION_RANGE * SEPARATION_RANGE) continue;
        const shareB = b.crowdShare;
        if (shareB < 0 || shareA + shareB === 0) continue;
        const dist = Math.sqrt(distSq);
        if (dist < 1e-4) {
          // Exactly on the same spot: pick a direction that is different for every pair.
          const angle = (i * 7 + j * 13) * 2.39996;
          dx = Math.cos(angle);
          dz = Math.sin(angle);
        } else {
          dx /= dist;
          dz /= dist;
        }
        // The closer, the harder; split by share (someone who may not move leaves it all to the other).
        const push = (SEPARATION_ACCEL * (1 - dist / SEPARATION_RANGE) * dt * 2) / (shareA + shareB);
        a.sepVX -= dx * push * shareA;
        a.sepVZ -= dz * push * shareA;
        b.sepVX += dx * push * shareB;
        b.sepVZ += dz * push * shareB;
      }
    }
    const damping = Math.exp(-SEPARATION_DAMPING * dt);
    for (let i = 0; i < n; i++) {
      const h = people[i];
      if (h.sepVX === 0 && h.sepVZ === 0) continue;
      if (h.crowdShare <= 0) {
        h.sepVX = h.sepVZ = 0;
        continue;
      }
      const speed = Math.hypot(h.sepVX, h.sepVZ);
      if (speed > SEPARATION_MAX_SPEED) {
        h.sepVX *= SEPARATION_MAX_SPEED / speed;
        h.sepVZ *= SEPARATION_MAX_SPEED / speed;
      }
      const pos = h.root.position;
      pos.x = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.x + h.sepVX * dt));
      pos.z = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, pos.z + h.sepVZ * dt));
      h.colliders?.resolve(pos, HUMAN_RADIUS);
      h.sepVX *= damping;
      h.sepVZ *= damping;
      if (Math.abs(h.sepVX) + Math.abs(h.sepVZ) < 0.005) h.sepVX = h.sepVZ = 0;
    }
  }

  private isGooseInTheWay(dirX: number, dirZ: number): boolean {
    const g = this.goose.position;
    if (g.y > 0.6) return false;
    const gx = g.x - this.root.position.x;
    const gz = g.z - this.root.position.z;
    const d = Math.hypot(gx, gz);
    if (d > BLOCK_RANGE || d < 0.01) return false;
    return (gx * dirX + gz * dirZ) / d > 0.55;
  }

  private faceToward(x: number, z: number, dt: number): void {
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    if (Math.hypot(dx, dz) < 0.01) return;

    const targetYaw = Math.atan2(dx, dz);
    const turnT = 1 - Math.exp(-8 * dt);
    this.root.rotation.y = lerpAngle(this.root.rotation.y, targetYaw, turnT);
  }

  // ---------- Looks ----------

  // Paints each piece in its color, joins the pieces into one mesh and hangs it on `parent`.
  // Positions are relative to `parent`.
  private addParts(scene: Scene, name: string, parent: TransformNode, parts: [Mesh, string, number, number, number][]): Mesh {
    for (const [mesh, hex, x, y, z] of parts) {
      mesh.position.set(x, y, z);
      const c = Color3.FromHexString(hex); // same color space as flatMaterial, so people look unchanged
      const count = mesh.getTotalVertices();
      const colors = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b, 1], i * 4);
      mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    }
    const merged = parts.length === 1 ? parts[0][0] : (Mesh.MergeMeshes(parts.map((p) => p[0]), true, true) as Mesh);
    merged.name = `${this.name}_${name}`;
    merged.material = sharedBodyMaterial(scene);
    merged.parent = parent;
    if (parts.length === 1) merged.position.set(parts[0][2], parts[0][3], parts[0][4]);
    else merged.position.set(0, 0, 0);
    this.meshes.push(merged);
    return merged;
  }

  private createArm(scene: Scene, sleeve: string, skin: string, x: number): TransformNode {
    const pivot = new TransformNode("armPivot", scene);
    pivot.parent = this.upper;
    pivot.position.set(x, 0.6, 0);
    this.addParts(scene, "arm", pivot, [
      [roundedBox("arm", { width: 0.12, height: 0.55, depth: 0.12 }, scene, 0.06), sleeve, 0, -0.275, 0],
      [roundedBox("hand", { width: 0.1, height: 0.1, depth: 0.1 }, scene, 0.05), skin, 0, -0.6, 0],
    ]);
    return pivot;
  }

  private createLeg(scene: Scene, pants: string, shoes: string, x: number): TransformNode {
    const pivot = new TransformNode("legPivot", scene);
    pivot.parent = this.root;
    pivot.position.set(x, 0.85, 0);
    this.addParts(scene, "leg", pivot, [
      [roundedBox("leg", { width: 0.17, height: 0.85, depth: 0.2 }, scene, 0.085), pants, 0, -0.425, 0],
      [roundedBox("shoe", { width: 0.19, height: 0.08, depth: 0.3 }, scene, 0.04), shoes, 0, -0.81, 0.05],
    ]);
    return pivot;
  }

  // Draws "?", "!" and "..." onto small textures. They are shown above the head.
  private createSymbols(scene: Scene): Record<string, StandardMaterial> {
    const make = (text: string, color: string): StandardMaterial => {
      const texture = new DynamicTexture(`symbol${text}`, { width: 128, height: 128 }, scene, false);
      texture.hasAlpha = true;

      const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
      ctx.font = "bold 110px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 12;
      ctx.strokeStyle = "#000000";
      ctx.strokeText(text, 64, 68);
      ctx.fillStyle = color;
      ctx.fillText(text, 64, 68);
      texture.update();

      const mat = new StandardMaterial(`symbolMat${text}`, scene);
      mat.emissiveTexture = texture;
      mat.opacityTexture = texture;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      return mat;
    };

    return {
      suspicious: make("?", "#ffd93b"),
      chase: make("!", "#ff3b3b"),
      giveup: make("...", "#dddddd"),
      flee: make("!!", "#7fd3ff"),
      triumph: make("HA!", "#5be37d"),
    };
  }

  private updateSymbol(): void {
    const key = this.state === "giveup" && this.triumphant ? "triumph" : this.state;
    const mat = this.symbolMaterials[key];
    if (mat) this.symbol.material = mat;
    this.symbol.setEnabled(mat !== undefined);
  }

  private animate(dt: number): void {
    const pos = this.root.position;
    this.clock += dt;

    // Feet: the walk cycle moves on by the distance really walked since the last frame (walking, coasting, crowd
    // nudges), one stride per cycle, so the feet stay planted and the legs stop the moment the body stops.
    let moved = Math.hypot(pos.x - this.lastX, pos.z - this.lastZ);
    this.lastX = pos.x;
    this.lastZ = pos.z;
    if (moved > TELEPORT_DISTANCE) moved = 0;
    const measured = dt > 0 ? moved / dt : 0;
    this.realSpeed += (measured - this.realSpeed) * (1 - Math.exp(-12 * dt));
    const walking = measured > GAIT_MIN_SPEED && this.pose !== "lie" && this.sitAmount < 0.5;
    const run = Math.max(0, Math.min(1, (this.realSpeed - 1.8) / 3.7));
    const stride = STRIDE_WALK + (STRIDE_RUN - STRIDE_WALK) * run;
    if (walking) {
      const before = this.gaitPhase;
      this.gaitPhase += moved / stride;
      if (Math.floor(before * 2) !== Math.floor(this.gaitPhase * 2)) this.steps++;
      if (this.gaitPhase > 1000) this.gaitPhase -= 1000;
    }
    this.gaitWeight += ((walking ? 1 : 0) - this.gaitWeight) * (1 - Math.exp(-(walking ? 14 : 9) * dt));
    const w = this.gaitWeight;
    let leg = legPose(this.gaitPhase, stride, LEG_LENGTH, STEP_LIFT);
    const legL = leg.angle;
    const liftL = leg.lift;
    let drop = leg.drop;
    leg = legPose(this.gaitPhase + 0.5, stride, LEG_LENGTH, STEP_LIFT);
    const legR = leg.angle;
    const liftR = leg.lift;
    drop = (drop + leg.drop) * w; // the hips sink as the planted leg tilts, so its foot stays on the ground

    // Fine detail (where the head looks, breathing, idling) only near the camera.
    const camera = this.root.getScene().activeCamera;
    let detail = true;
    if (camera) {
      const c = camera.globalPosition;
      detail = (c.x - pos.x) * (c.x - pos.x) + (c.z - pos.z) * (c.z - pos.z) < DETAIL_RANGE * DETAIL_RANGE;
    }

    const chasing = this.state === "chase";
    const fleeing = this.state === "flee";
    const standing = this.pose === "stand";

    // Arms: swing against the legs while walking. A chaser pumps their arms and only reaches out when close.
    this.reach += ((chasing && this.gooseDistance < REACH_RANGE ? 1 : 0) - this.reach) * (1 - Math.exp(-10 * dt));
    let armBase = 0;
    let armSwing = 0; // extra swing, + for the right arm and - for the left
    let armGait = 1.2 + 0.4 * run; // how much the arms follow the legs
    let lean = 0.1 * run * w;
    let headShake = 0;
    let hop = 0;
    if (this.state === "suspicious") lean = 0.12;
    if (chasing) {
      lean = 0.2;
      armBase = -0.35 * (1 - this.reach) - 1.4 * this.reach;
      armGait = 1.7 * (1 - this.reach) + 0.35 * this.reach;
    }
    if (this.state === "giveup") {
      if (this.triumphant) {
        // Caught the goose: both arms in the air, bouncing with joy, leaning back.
        armBase = -2.9;
        armSwing = Math.sin(this.stateTime * 14) * 0.35;
        lean = -0.12;
        hop = Math.abs(Math.sin(this.stateTime * 9)) * 0.18;
      } else {
        // Out of breath: bent over, hands toward the knees, panting.
        lean = 0.5 + (detail ? Math.sin(this.stateTime * 11) * 0.05 : 0);
        armBase = -0.55;
        armGait = 0;
        headShake = Math.sin(this.stateTime * 8) * 0.3;
      }
    }
    if (fleeing) {
      armBase = -2.8; // arms waving in the air
      armSwing = Math.sin(this.stateTime * 16) * 0.5;
      armGait = 0.2;
      lean = 0.15;
    }

    // Poses set by behaviors and pranks. Sitting down and standing up take half a second, leaning forward on the way.
    const sitTarget = this.pose === "sit" ? 1 : 0;
    this.sitAmount = sitTarget > this.sitAmount ? Math.min(1, this.sitAmount + 2 * dt) : Math.max(0, this.sitAmount - 2 * dt);
    const sit = smooth01(this.sitAmount);
    let legBase = -1.45 * sit;
    let tilt = 0; // whole body rotation (lying down)
    let sink = -0.42 * sit;
    if (sit > 0) {
      armBase = armBase * (1 - sit) - 0.5 * sit;
      armSwing *= 1 - sit;
      armGait *= 1 - sit;
      lean += 0.45 * Math.sin(Math.PI * this.sitAmount); // only while getting up or down
    }
    if (this.pose === "lie") {
      tilt = -1.45;
      sink += 0.2;
      armBase = -2.6;
      armSwing = Math.sin(this.stateTime * 10) * 0.3;
      armGait = 0;
      legBase = 0;
    } else if (this.pose === "handsUp") {
      armBase = -3.0;
      armSwing = 0;
      armGait = 0;
    } else if (this.pose === "cower") {
      lean = 0.6;
      armBase = -2.2;
      armSwing = Math.sin(this.stateTime * 20) * 0.1;
      armGait = 0;
      sink = -0.1;
    }
    // A salute: the right arm goes up to the forehead (the ending scenes use it), the left one hangs.
    const salute = this.pose === "salute";
    if (salute) {
      armBase = 0;
      armSwing = 0;
      armGait = 0;
    }

    // Idle life, different for everyone (from the name): breathing, shifting weight, looking around.
    const idle = detail && standing && sit === 0 && (this.isCalm || this.state === "suspicious") ? 1 - w : 0;
    const seed = this.seed;
    let sway = 0;
    if (idle > 0) {
      lean += Math.sin(this.clock * (1.6 + seed * 0.6) + seed * 40) * 0.012 * idle; // breathing
      sway = Math.sin(this.clock * (0.4 + seed * 0.25) + seed * 70) * 0.035 * idle; // weight from foot to foot
    }

    // The head turns first (toward the goose, a sound, a look back while fleeing); the body follows later, if at all.
    let look = 0;
    if (detail) {
      let tx = NaN;
      let tz = 0;
      if (this.state === "suspicious" || (this.isCalm && this.suspicion > 0.1 && !this.behavior?.ignoresGoose)) {
        tx = this.lookTarget.x;
        tz = this.lookTarget.z;
      } else if (chasing || (this.isCalm && this.gooseDistance < CURIOUS_RANGE && this.seesGoose)) {
        tx = this.goose.position.x;
        tz = this.goose.position.z;
      } else if (fleeing && (this.stateTime + seed * 3) % 1.7 > 1.2) {
        tx = this.fleeFrom.x; // a quick glance back
        tz = this.fleeFrom.z;
      }
      if (!Number.isNaN(tx)) {
        let rel = Math.atan2(tx - pos.x, tz - pos.z) - this.root.rotation.y;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        look = Math.max(-1.25, Math.min(1.25, rel));
      } else if (idle > 0) {
        look = Math.sin(this.clock * 0.31 + seed * 20) * smooth01(Math.sin(this.clock * 0.17 + seed * 9) * 2) * 0.6 * idle;
      }
    }

    this.root.position.y = hop + sink - drop;
    this.root.rotation.x += (tilt - this.root.rotation.x) * (1 - Math.exp(-10 * dt));

    // The legs follow the walk cycle directly (easing them would make the feet slide); the rest eases.
    const legScale = w * (1 - sit);
    this.leftLeg.rotation.x = legBase + legL * legScale;
    this.rightLeg.rotation.x = legBase + legR * legScale;
    this.leftLeg.position.y = 0.85 + liftL * legScale;
    this.rightLeg.position.y = 0.85 + liftR * legScale;
    const t = 1 - Math.exp(-14 * dt);
    this.leftArmBase += (armBase - armSwing - this.leftArmBase) * t;
    this.rightArmBase += ((salute ? -2.5 : armBase + armSwing) - this.rightArmBase) * t;
    this.leftArm.rotation.x = this.leftArmBase - legL * armGait * legScale;
    this.rightArm.rotation.x = this.rightArmBase - legR * armGait * legScale;
    this.upper.rotation.x += (lean - this.upper.rotation.x) * t;
    this.upper.rotation.z += (sway - this.upper.rotation.z) * t;
    this.upper.rotation.y = detail ? (legL - legR) * 0.12 * legScale : 0; // the shoulders twist against the hips
    this.headYaw += (look + headShake - this.headYaw) * (1 - Math.exp(-12 * dt));
    this.headNode.rotation.y = this.headYaw;
  }
}

// A small flat patch facing forward (+z), for eyes and brows: 4 vertices.
function facePatch(scene: Scene, width: number, height: number): Mesh {
  const patch = MeshBuilder.CreatePlane("facePatch", { width, height }, scene);
  patch.rotation.y = Math.PI; // planes face -z; turn it to face out of the front of the head
  return patch;
}

// One white, matte material for every person; the colors come from the vertices (see addParts).
const bodyMaterials = new WeakMap<Scene, StandardMaterial>();
function sharedBodyMaterial(scene: Scene): StandardMaterial {
  let mat = bodyMaterials.get(scene);
  if (!mat) {
    mat = flatMaterial(scene, "humanBody", "#ffffff");
    bodyMaterials.set(scene, mat);
  }
  return mat;
}
