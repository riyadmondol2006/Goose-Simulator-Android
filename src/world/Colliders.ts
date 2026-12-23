// Simple 2D (top-down) collisions for things that are not physics bodies: the goose and the humans.
// Every obstacle is either a circle (tree, rock) or an axis-aligned box (building, stall, fence),
// and has a height so a goose that jumps high enough can hop over low things like fences.
// Items use Havok for their collisions, so the world builders also give every obstacle a physics body.
//
// The map is cut into square cells (a "grid"). Each obstacle is stored in the cells it touches, so
// resolve() only checks the few obstacles near the goose, not every obstacle in the world.

interface CircleCollider {
  kind: "circle";
  x: number;
  z: number;
  radius: number;
  height: number;
  stamp: number; // used by resolve() so an obstacle that sits in several cells is only checked once
}

interface BoxCollider {
  kind: "box";
  x: number; // center
  z: number;
  halfW: number;
  halfD: number;
  height: number;
  stamp: number;
}

export type Collider = CircleCollider | BoxCollider;

const CELL_SIZE = 8; // meters
const CELL_OFFSET = 512; // keeps the cell numbers positive, so they can be combined into one key

const cellOf = (value: number): number => Math.floor(value / CELL_SIZE);
const cellKey = (cx: number, cz: number): number => (cx + CELL_OFFSET) * 1024 + (cz + CELL_OFFSET);

export class Colliders {
  private list: Collider[] = [];
  private cells = new Map<number, Collider[]>();
  private stampCounter = 0;

  // Every obstacle (used by tests).
  get all(): readonly Collider[] {
    return this.list;
  }

  addCircle(x: number, z: number, radius: number, height: number): void {
    this.insert({ kind: "circle", x, z, radius, height, stamp: 0 }, x - radius, x + radius, z - radius, z + radius);
  }

  addBox(x: number, z: number, width: number, depth: number, height: number): void {
    const halfW = width / 2;
    const halfD = depth / 2;
    this.insert({ kind: "box", x, z, halfW, halfD, height, stamp: 0 }, x - halfW, x + halfW, z - halfD, z + halfD);
  }

  // Puts the obstacle into every cell that its outline touches.
  private insert(collider: Collider, minX: number, maxX: number, minZ: number, maxZ: number): void {
    this.list.push(collider);
    for (let cx = cellOf(minX); cx <= cellOf(maxX); cx++) {
      for (let cz = cellOf(minZ); cz <= cellOf(maxZ); cz++) {
        const key = cellKey(cx, cz);
        const cell = this.cells.get(key);
        if (cell) cell.push(collider);
        else this.cells.set(key, [collider]);
      }
    }
  }

  // Pushes a round body (radius `radius`, feet at height `feetY`) out of anything it overlaps.
  // Changes `pos` directly. Obstacles lower than the feet are skipped, so a jump clears them.
  resolve(pos: { x: number; z: number }, radius: number, feetY = 0): void {
    // Look a little beyond the body, because being pushed out of one obstacle can move it into the next cell.
    const reach = radius + 0.5;
    const stamp = ++this.stampCounter;

    for (let cx = cellOf(pos.x - reach); cx <= cellOf(pos.x + reach); cx++) {
      for (let cz = cellOf(pos.z - reach); cz <= cellOf(pos.z + reach); cz++) {
        const cell = this.cells.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const c of cell) {
          if (c.stamp === stamp || feetY >= c.height) continue;
          c.stamp = stamp;
          this.push(c, pos, radius);
        }
      }
    }
  }

  // Moves `pos` out of one obstacle, if it overlaps it.
  private push(c: Collider, pos: { x: number; z: number }, radius: number): void {
    if (c.kind === "circle") {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minDist = c.radius + radius;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) return;

      const dist = Math.sqrt(distSq);
      if (dist < 0.0001) {
        pos.x += minDist; // exactly in the middle: push out any direction
      } else {
        pos.x = c.x + (dx / dist) * minDist;
        pos.z = c.z + (dz / dist) * minDist;
      }
    } else {
      // Find the closest point on the box to our center.
      const nearestX = Math.max(c.x - c.halfW, Math.min(c.x + c.halfW, pos.x));
      const nearestZ = Math.max(c.z - c.halfD, Math.min(c.z + c.halfD, pos.z));
      const dx = pos.x - nearestX;
      const dz = pos.z - nearestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radius * radius) return;

      if (distSq > 0.0001) {
        // Outside the box but too close: push straight away from the closest point.
        const dist = Math.sqrt(distSq);
        pos.x = nearestX + (dx / dist) * radius;
        pos.z = nearestZ + (dz / dist) * radius;
      } else {
        // Center is inside the box: leave through the nearest side.
        const left = pos.x - (c.x - c.halfW);
        const right = c.x + c.halfW - pos.x;
        const back = pos.z - (c.z - c.halfD);
        const front = c.z + c.halfD - pos.z;
        const smallest = Math.min(left, right, back, front);
        if (smallest === left) pos.x = c.x - c.halfW - radius;
        else if (smallest === right) pos.x = c.x + c.halfW + radius;
        else if (smallest === back) pos.z = c.z - c.halfD - radius;
        else pos.z = c.z + c.halfD + radius;
      }
    }
  }
}
