import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Material } from "@babylonjs/core/Materials/material";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShape, PhysicsShapeBox, PhysicsShapeCylinder, PhysicsShapeSphere } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Observable } from "@babylonjs/core/Misc/observable";
import { WORLD_LIMIT } from "../world/WorldConfig";

// The simple shape Havok uses for collisions. Sizes are in meters.
export type ItemShape =
  | { kind: "box"; width: number; height: number; depth: number }
  | { kind: "sphere"; diameter: number }
  | { kind: "cylinder"; diameter: number; height: number };

export interface ItemSettings {
  name: string;
  shape: ItemShape;
  mass: number; // kilograms. Heavier items are harder to push.
  friction?: number; // 0 = ice, 1 = sticky
  restitution?: number; // bounciness: 0 = none, 1 = perfect bounce
  tags?: string[]; // what kind of thing this is, e.g. "food", "hat", "vegetable", "shoe", "phone", "package"
}

const MAX_GRAB_MASS = 1.5; // the goose cannot lift anything heavier than this
const SPAWN_HEIGHT = 0.05; // items start just above the ground and settle
const OUT_OF_REACH = 1.2; // this far past the edge of the goose's world an item cannot be grabbed any more
const FALL_LIMIT = -10; // below this height the item fell off the world and respawns

// Something the goose can push around, and (if light enough) pick up.
// The origin of `root` is at the BOTTOM CENTER of the item.
export class Item {
  readonly name: string;
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  readonly mass: number;
  readonly height: number;
  // Half the width of the item, used to decide when the goose is touching it.
  readonly radius: number;
  held = false; // true while the goose holds it in its beak (or wears it)
  readonly tags: ReadonlySet<string>;
  // The person holding or wearing this item (see Human.holdItem), or null. Such items have no physics body.
  attachedTo: { name: string } | null = null;
  // Fired when the goose takes this item out of a person's hands (or off their head or feet).
  readonly onSnatched = new Observable<{ name: string }>();

  // performance.now() of the last time the goose shoved this item (0 = never). Pranks use it to tell
  // "the goose knocked this over" from "it rolled by itself".
  lastPushedAt = 0;

  private shape: PhysicsShape;
  private body: PhysicsBody | null = null;
  private spawnPosition: Vector3;
  // Long items are held further forward so they do not clip into the goose's head.
  private holdForwardOffset = 0;

  constructor(
    private scene: Scene,
    settings: ItemSettings,
    x: number,
    z: number,
  ) {
    this.name = settings.name;
    this.mass = settings.mass;
    this.tags = new Set(settings.tags ?? []);

    this.root = new TransformNode(settings.name, scene);
    this.spawnPosition = new Vector3(x, SPAWN_HEIGHT, z);
    this.root.position.copyFrom(this.spawnPosition);

    const s = settings.shape;
    const friction = settings.friction ?? 0.5;
    const restitution = settings.restitution ?? 0.2;

    if (s.kind === "box") {
      this.height = s.height;
      this.radius = Math.max(s.width, s.depth) / 2;
      this.holdForwardOffset = Math.max(0, s.depth / 2 - 0.25);
      this.shape = new PhysicsShapeBox(new Vector3(0, s.height / 2, 0), Quaternion.Identity(), new Vector3(s.width, s.height, s.depth), scene);
    } else if (s.kind === "sphere") {
      this.height = s.diameter;
      this.radius = s.diameter / 2;
      this.shape = new PhysicsShapeSphere(new Vector3(0, s.diameter / 2, 0), s.diameter / 2, scene);
    } else {
      this.height = s.height;
      this.radius = s.diameter / 2;
      this.shape = new PhysicsShapeCylinder(new Vector3(0, 0, 0), new Vector3(0, s.height, 0), s.diameter / 2, scene);
    }
    this.shape.material = { friction, restitution };

    this.createBody();
  }

  get position(): Vector3 {
    return this.root.position;
  }

  // The position in the world, also while the item is held by someone (then `position` is local).
  get worldPosition(): Vector3 {
    if (!this.root.parent) return this.root.position;
    this.root.computeWorldMatrix(true);
    return this.root.getAbsolutePosition();
  }

  // Where the item was placed when the game started.
  get startPosition(): Vector3 {
    return this.spawnPosition;
  }

  hasTag(tag: string): boolean {
    return this.tags.has(tag);
  }

  get canGrab(): boolean {
    return this.mass <= MAX_GRAB_MASS;
  }

  // Add a piece of the item's looks, at a position relative to the item's origin.
  addPart(mesh: Mesh, material: Material, x: number, y: number, z: number): void {
    mesh.material = material;
    mesh.parent = this.root;
    mesh.position.set(x, y, z);
    this.meshes.push(mesh);
  }

  // Attach the item to the goose's beak. While held it has no physics body.
  pickUp(parent: TransformNode, holdPoint: Vector3): void {
    const owner = this.attachedTo;
    this.attachedTo = null;
    if (owner) this.onSnatched.notifyObservers(owner);
    this.held = true;
    this.disposeBody();
    this.root.parent = parent;
    this.root.rotationQuaternion = Quaternion.Identity();
    this.root.position.set(holdPoint.x, holdPoint.y - this.height * 0.6, holdPoint.z + this.holdForwardOffset);
  }

  // A person holds or wears the item: it follows `parent` (a hand, a head) and has no physics body.
  // `who` is the Human (typed loosely here so items do not depend on humans).
  attach(who: { name: string }, parent: TransformNode, x: number, y: number, z: number): void {
    this.disposeBody();
    this.held = false;
    this.attachedTo = who;
    this.root.parent = parent;
    this.root.rotationQuaternion = Quaternion.Identity();
    this.root.position.set(x, y, z);
  }

  // The person puts the item down where it is (it falls to the ground).
  detach(): void {
    if (!this.attachedTo) return;
    this.attachedTo = null;
    this.release(Vector3.Zero(), 0);
  }

  // Puts the item back where it started (used by pranks that reset props).
  resetToStart(): void {
    if (this.held || this.attachedTo) return;
    this.respawn();
  }

  // Let go of the item. It keeps its current place in the world and is tossed forward.
  release(push: Vector3, yaw: number): void {
    this.root.computeWorldMatrix(true);
    const worldPos = this.root.getAbsolutePosition().clone();
    this.root.parent = null;
    this.root.position.set(worldPos.x, Math.max(worldPos.y, SPAWN_HEIGHT), worldPos.z);
    this.root.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
    this.held = false;

    this.createBody();
    this.body?.setLinearVelocity(new Vector3(push.x, 1.5, push.z));
  }

  // Called when the goose runs into the item. (dirX, dirZ) is the goose's direction.
  // The item is sped up toward the goose's speed, but heavy items stay slower.
  push(dirX: number, dirZ: number, gooseSpeed: number): void {
    if (!this.body) return;
    if (gooseSpeed > 0.5) this.lastPushedAt = performance.now();

    const ease = 1 / (1 + this.mass * 0.4);
    const targetSpeed = gooseSpeed * ease;

    const v = this.body.getLinearVelocity();
    const alongPush = v.x * dirX + v.z * dirZ;
    const needed = targetSpeed - alongPush;
    if (needed <= 0) return;

    // Impulse = mass x change in velocity. Pushing at the item's middle avoids spinning it.
    const impulse = new Vector3(dirX * needed * this.mass, 0, dirZ * needed * this.mass);
    const middle = new Vector3(this.root.position.x, this.root.position.y + this.height / 2, this.root.position.z);
    this.body.applyImpulse(impulse, middle);
  }

  // Throws the item: adds this velocity (meters per second). Used for splashes, explosions and scatters.
  kick(vx: number, vy: number, vz: number): void {
    const body = this.body;
    if (!body) return;
    const v = body.getLinearVelocity();
    body.setLinearVelocity(new Vector3(v.x + vx, v.y + vy, v.z + vz));
    body.setAngularVelocity(new Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6));
  }

  // Current speed in meters per second (0 while held).
  get speed(): number {
    return this.body ? this.body.getLinearVelocity().length() : 0;
  }

  update(): void {
    // If the item was pushed off the edge of the world, put it back where it started.
    if (this.held || this.attachedTo) return;
    const p = this.root.position;
    // (Or thrown over the edge of the map, where the goose cannot follow: once it lies still there.)
    const outside = Math.max(Math.abs(p.x), Math.abs(p.z)) > WORLD_LIMIT + OUT_OF_REACH;
    if (p.y < FALL_LIMIT || (outside && this.speed < 0.3)) this.respawn();
  }

  private respawn(): void {
    this.disposeBody();
    this.root.position.copyFrom(this.spawnPosition);
    this.root.rotationQuaternion = Quaternion.Identity();
    this.createBody();
  }

  private createBody(): void {
    this.root.computeWorldMatrix(true);
    const body = new PhysicsBody(this.root, PhysicsMotionType.DYNAMIC, false, this.scene);
    body.shape = this.shape;
    body.setMassProperties({ mass: this.mass });
    body.setLinearDamping(0.1);
    body.setAngularDamping(0.6);
    this.body = body;
  }

  private disposeBody(): void {
    this.body?.dispose();
    this.body = null;
  }
}
