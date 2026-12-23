import "./guide.css";

// The page layer that holds all the guidance: the tutorial card, the goal panel, the hint bubble at the bottom and
// the marker over the target. One layer, so the phone layout can stack the card and the goal panel in one column
// (see guide.css). The layer does not catch clicks; only the buttons inside it do.
export class GuideLayer {
  readonly root: HTMLElement;
  readonly stack: HTMLElement; // phones: the column at the top left; desktop: its children are placed on their own

  constructor() {
    this.root = document.createElement("div");
    this.root.id = "guide";
    this.stack = document.createElement("div");
    this.stack.className = "guide-stack";
    this.root.appendChild(this.stack);
    document.body.appendChild(this.root);
  }

  // Like the HUD: hidden on the main menu.
  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "" : "none";
  }
}
