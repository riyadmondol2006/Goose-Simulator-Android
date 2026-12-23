import "./labels.css";
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";

interface Label {
  node: TransformNode;
  element: HTMLElement;
  offsetY: number;
  until: number; // performance.now() when it disappears; Infinity = until removed
}

const MAX_DISTANCE = 45; // labels further than this from the camera are hidden

// HTML labels that float above things in the 3D world: speech bubbles ("Hey!", "Not again!") and,
// through track(), anything else that should follow a person (meters, icons).
export class WorldLabels {
  private root: HTMLElement;
  private labels: Label[] = [];
  private projected = new Vector3();
  private worldPos = new Vector3();

  constructor(private scene: Scene) {
    this.root = document.createElement("div");
    this.root.id = "world-labels";
    document.body.appendChild(this.root);
  }

  // A speech bubble above `node` for a few seconds. A new bubble replaces the old one on the same node.
  // `extraClass` styles special bubbles (the goose's hint is a wider bubble that wraps).
  say(node: TransformNode, text: string, seconds = 2.5, offsetY = 2.75, extraClass = ""): void {
    for (const label of this.labels) {
      if (label.node === node && label.element.classList.contains("speech")) label.until = 0;
    }
    const element = document.createElement("div");
    element.className = extraClass ? `world-label speech ${extraClass}` : "world-label speech";
    element.textContent = text;
    this.add({ node, element, offsetY, until: performance.now() + seconds * 1000 });
  }

  // Keeps any element floating above `node` until untrack() is called. The element is positioned
  // with transform, so give it its own size and look in CSS.
  track(node: TransformNode, element: HTMLElement, offsetY = 2.6): void {
    element.classList.add("world-label");
    this.add({ node, element, offsetY, until: Infinity });
  }

  untrack(element: HTMLElement): void {
    for (const label of this.labels) if (label.element === element) label.until = 0;
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "" : "none";
  }

  // Call once per frame, after the camera moved.
  update(): void {
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const engine = this.scene.getEngine();
    const width = engine.getRenderWidth();
    const height = engine.getRenderHeight();
    const scaleX = this.root.clientWidth / width || 1;
    const scaleY = this.root.clientHeight / height || 1;
    const transform = this.scene.getTransformMatrix();
    const viewport = camera.viewport.toGlobal(width, height);
    const now = performance.now();

    this.labels = this.labels.filter((label) => {
      if (now > label.until) {
        label.element.remove();
        return false;
      }
      const node = label.node;
      const visible = node.isEnabled() && Vector3.Distance(camera.globalPosition, node.getAbsolutePosition()) < MAX_DISTANCE;
      if (!visible) {
        label.element.style.display = "none";
        return true;
      }
      this.worldPos.copyFrom(node.getAbsolutePosition());
      this.worldPos.y += label.offsetY;
      Vector3.ProjectToRef(this.worldPos, Matrix.IdentityReadOnly, transform, viewport, this.projected);
      const behind = this.projected.z < 0 || this.projected.z > 1;
      label.element.style.display = behind ? "none" : "";
      if (!behind) {
        label.element.style.transform = `translate(${(this.projected.x * scaleX).toFixed(1)}px, ${(this.projected.y * scaleY).toFixed(1)}px) translate(-50%, -100%)`;
      }
      return true;
    });
  }

  private add(label: Label): void {
    label.element.style.display = "none";
    this.root.appendChild(label.element);
    this.labels.push(label);
  }
}
