import "./touch.css";
import type { Input } from "../core/Input";
import type { GameFlow } from "../game/GameFlow";

const STICK_RADIUS = 55; // pixels the thumb can move the stick
const DEAD_ZONE = 0.3; // below this the stick counts as "not pushed"
const RUN_AT = 0.9; // pushing the stick almost all the way makes the goose run
const LOOK_SPEED = 1.3; // how fast dragging turns the camera

// On-screen controls for phones and tablets. They do nothing new: they just press the same
// "keys" the keyboard would (W A S D, Shift, Space, H, F, E, C, Q), so the goose code stays the same.
// Only created when the device has a touch screen as its main input.
// The map has no button of its own: the minimap in the HUD is tappable (see Minimap.ts and hud.css).
export class TouchControls {
  private root: HTMLElement;
  private stick: HTMLElement;
  private knob: HTMLElement;
  private stickId = -1; // which finger is on the stick / the look area (-1 = none)
  private lookId = -1;

  constructor(
    private input: Input,
    flow: GameFlow,
  ) {
    this.root = document.createElement("div");
    this.root.className = "touch";
    this.root.innerHTML = `
      <div class="zone move"></div>
      <div class="zone look"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="pad">
        <button class="honk" data-hold="KeyH">HONK</button>
        <button class="jump" data-key="Space">JUMP</button>
        <button class="flap" data-key="KeyF">FLAP</button>
        <button class="grab" data-key="KeyE">GRAB</button>
        <button class="sneak" data-key="KeyC" aria-pressed="false">SNEAK</button>
        <button class="voice" data-key="KeyQ">VOICE</button>
      </div>
      <button class="pause" data-pause="1" aria-label="Pause">II</button>
    `;
    document.body.appendChild(this.root);
    this.stick = this.root.querySelector(".stick") as HTMLElement;
    this.knob = this.root.querySelector(".knob") as HTMLElement;

    this.setUpStick(this.root.querySelector(".zone.move") as HTMLElement);
    this.setUpLook(this.root.querySelector(".zone.look") as HTMLElement);

    for (const button of this.root.querySelectorAll<HTMLButtonElement>("button")) this.setUpButton(button, flow);

    // The SNEAK button lights up while the goose sneaks. The HUD already shows that state (it also
    // changes when the goose flaps or gets caught), so the button just follows the HUD's tag.
    const sneakTag = document.querySelector(".hud-sneak");
    const sneakButton = this.root.querySelector(".sneak") as HTMLElement;
    if (sneakTag) {
      const sync = () => {
        const on = sneakTag.classList.contains("show");
        sneakButton.classList.toggle("active", on);
        sneakButton.setAttribute("aria-pressed", String(on));
      };
      new MutationObserver(sync).observe(sneakTag, { attributes: true, attributeFilter: ["class"] });
      sync();
    }

    // Phones show a context menu on long press, which would get in the way.
    this.root.addEventListener("contextmenu", (event) => event.preventDefault());

    flow.onChange.add((state) => {
      this.root.classList.toggle("show", state === "playing");
      if (state !== "playing") this.releaseAll();
    });
  }

  // Buttons either tap a key (jump, flap, grab, sneak, voice) or hold it (honk: a short press is a short honk,
  // holding it for a moment makes the long honk). The "pressed" class is set here because :active is not
  // reliable on touch screens.
  private setUpButton(button: HTMLButtonElement, flow: GameFlow): void {
    const holdKey = button.dataset.hold;
    const release = () => {
      button.classList.remove("pressed");
      if (holdKey) this.input.setKey(holdKey, false);
    };

    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.classList.add("pressed");
      if (button.dataset.pause) flow.pause();
      else if (holdKey) this.input.setKey(holdKey, true);
      else this.input.tap(button.dataset.key as string);
    });
    // A finger that slides off, a system gesture or a phone call must never leave the key stuck down.
    for (const type of ["pointerup", "pointercancel", "pointerleave", "lostpointercapture"]) button.addEventListener(type, release);
    button.addEventListener("touchend", release);
    button.addEventListener("touchcancel", release);
  }

  // Lets go of every held button and stick key (used when the controls hide, e.g. on pause).
  private releaseAll(): void {
    for (const key of ["KeyH", "KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"]) this.input.setKey(key, false);
    for (const button of this.root.querySelectorAll(".pressed")) button.classList.remove("pressed");
    this.stick.classList.remove("active");
    this.stickId = -1;
    this.lookId = -1;
  }

  // A floating stick: it appears wherever the left thumb touches down.
  // Touch events are used (not pointer events) because a touch keeps sending events to the element
  // where it started, even when the finger slides off it. That is what a stick needs.
  private setUpStick(zone: HTMLElement): void {
    let startX = 0;
    let startY = 0;

    zone.addEventListener(
      "touchstart",
      (event) => {
        event.preventDefault(); // no scrolling, zooming or fake mouse clicks
        if (this.stickId !== -1) return;
        const touch = event.changedTouches[0];
        this.stickId = touch.identifier;
        startX = touch.clientX;
        startY = touch.clientY;
        this.stick.style.left = `${startX}px`;
        this.stick.style.top = `${startY}px`;
        this.stick.classList.add("active");
        this.moveKnob(0, 0);
      },
      { passive: false },
    );

    zone.addEventListener(
      "touchmove",
      (event) => {
        event.preventDefault();
        const touch = this.findTouch(event.changedTouches, this.stickId);
        if (!touch) return;
        let dx = (touch.clientX - startX) / STICK_RADIUS;
        let dy = (touch.clientY - startY) / STICK_RADIUS;
        const length = Math.hypot(dx, dy);
        if (length > 1) {
          dx /= length;
          dy /= length;
        }
        this.moveKnob(dx, dy);

        // The goose reads the stick directly (analog: push a little to walk slowly).
        this.input.stickX = dx;
        this.input.stickY = dy;
        this.input.stickActive = true;

        // Screen up = forward. The stick is also turned into the four movement keys.
        this.input.setKey("KeyW", dy < -DEAD_ZONE);
        this.input.setKey("KeyS", dy > DEAD_ZONE);
        this.input.setKey("KeyA", dx < -DEAD_ZONE);
        this.input.setKey("KeyD", dx > DEAD_ZONE);
        this.input.setKey("ShiftLeft", Math.min(1, length) > RUN_AT);
      },
      { passive: false },
    );

    const release = (event: TouchEvent) => {
      if (!this.findTouch(event.changedTouches, this.stickId)) return;
      this.stickId = -1;
      this.stick.classList.remove("active");
      this.input.stickX = 0;
      this.input.stickY = 0;
      this.input.stickActive = false;
      for (const key of ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"]) this.input.setKey(key, false);
    };
    zone.addEventListener("touchend", release);
    zone.addEventListener("touchcancel", release);
  }

  // Dragging a finger on the right side turns the camera, like the mouse does.
  private setUpLook(zone: HTMLElement): void {
    let lastX = 0;
    let lastY = 0;

    zone.addEventListener(
      "touchstart",
      (event) => {
        event.preventDefault();
        if (this.lookId !== -1) return;
        const touch = event.changedTouches[0];
        this.lookId = touch.identifier;
        lastX = touch.clientX;
        lastY = touch.clientY;
      },
      { passive: false },
    );

    zone.addEventListener(
      "touchmove",
      (event) => {
        event.preventDefault();
        const touch = this.findTouch(event.changedTouches, this.lookId);
        if (!touch) return;
        this.input.mouseDX += (touch.clientX - lastX) * LOOK_SPEED;
        this.input.mouseDY += (touch.clientY - lastY) * LOOK_SPEED;
        lastX = touch.clientX;
        lastY = touch.clientY;
      },
      { passive: false },
    );

    const release = (event: TouchEvent) => {
      if (this.findTouch(event.changedTouches, this.lookId)) this.lookId = -1;
    };
    zone.addEventListener("touchend", release);
    zone.addEventListener("touchcancel", release);
  }

  // Finds the finger we are following among the fingers that just changed.
  private findTouch(list: TouchList, id: number): Touch | null {
    for (const touch of Array.from(list)) if (touch.identifier === id) return touch;
    return null;
  }

  private moveKnob(dx: number, dy: number): void {
    this.knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`;
  }
}
