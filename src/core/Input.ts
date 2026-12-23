// Is a finger the main way to point? Phones and tablets say "(pointer: coarse)". A laptop with a touch screen and a
// mouse or trackpad says "fine" (or can hover), so it keeps the mouse controls. Some devices say nothing about the
// main pointer; for those, a touch screen that reports a coarse pointer counts.
function detectTouchMode(): boolean {
  const matches = (query: string) => window.matchMedia(query).matches;
  if (matches("(pointer: coarse)")) return true;
  if (matches("(pointer: fine)") || matches("(hover: hover)")) return false;
  return navigator.maxTouchPoints > 0 && matches("(any-pointer: coarse)");
}

// Collects keyboard and mouse state so the rest of the game can simply ask
// questions like "is W held down?" or "was Space pressed this frame?".
// Keys use KeyboardEvent.code (e.g. "KeyW"), which is the physical key position,
// so WASD works on any keyboard layout.
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private mousePressed = new Set<number>();
  private mouseHeld = new Set<number>(); // mouse buttons that are down right now (for the long honk)

  // Mouse movement since the last frame (only counted while the pointer is locked).
  // The on-screen stick (phones), -1..1 in screen directions: x = right, y = down.
  // stickActive is true while a thumb is on the stick; the goose then moves by these instead of W A S D.
  stickX = 0;
  stickY = 0;
  stickActive = false;

  mouseDX = 0;
  mouseDY = 0;

  isLocked = false;

  // True on phones and tablets (the main pointer is a finger). Touch buttons replace the keyboard and mouse there.
  readonly touchMode = detectTouchMode();
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      // Stop the page from scrolling when using Space or the arrow keys.
      // (Not in a form control: sliders use the arrows, checkboxes and buttons use Space.)
      const control = e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement;
      if (!control && (e.code === "Space" || e.code.startsWith("Arrow"))) e.preventDefault();
    });

    window.addEventListener("keyup", (e) => {
      this.down.delete(e.code);
    });

    // If the window loses focus we never get the keyup, so release everything.
    window.addEventListener("blur", () => {
      this.down.clear();
      this.mouseHeld.clear();
    });

    // Click the game to capture the mouse (pointer lock) for mouse-look.
    canvas.addEventListener("click", () => this.capture());

    document.addEventListener("pointerlockchange", () => {
      this.isLocked = document.pointerLockElement === this.canvas;
      this.onLockChange(this.isLocked);
    });

    document.addEventListener("mousemove", (e) => {
      if (!this.isLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });

    // Mouse buttons only count while the mouse is captured, so the very first
    // click (which captures the mouse) does not also make the goose honk.
    document.addEventListener("mousedown", (e) => {
      if (!this.isLocked) return;
      this.mousePressed.add(e.button);
      this.mouseHeld.add(e.button);
    });

    // Releasing always counts, even if the capture was lost in the meantime.
    document.addEventListener("mouseup", (e) => this.mouseHeld.delete(e.button));
  }

  // Captures the mouse. Browsers only allow this inside a click or key press handler.
  capture(): void {
    if (this.isLocked || this.touchMode) return; // fingers have no mouse to capture
    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  // Used by the touch controls to act like a keyboard.
  setKey(code: string, down: boolean): void {
    if (down) {
      if (!this.down.has(code)) this.pressed.add(code);
      this.down.add(code);
    } else {
      this.down.delete(code);
    }
  }

  // A single tap of a key (it counts for one frame, like pressing and releasing it quickly).
  tap(code: string): void {
    this.pressed.add(code);
  }

  // True while the key is held.
  isDown(code: string): boolean {
    return this.down.has(code);
  }

  // True only on the single frame the key was first pressed.
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  // True only on the frame a mouse button was clicked. 0 = left, 1 = middle, 2 = right.
  wasMousePressed(button: number): boolean {
    return this.mousePressed.has(button);
  }

  // True while a mouse button is held down (only buttons that were pressed while the mouse was captured).
  isMouseDown(button: number): boolean {
    return this.mouseHeld.has(button);
  }

  // Is the player doing anything right now (a key or button down, a tap, the stick, the mouse or a drag moving)?
  // Used by the "Nap Time" ending to see that nobody touched the controls.
  get isActive(): boolean {
    return (
      this.down.size > 0 || this.pressed.size > 0 || this.mouseHeld.size > 0 || this.mousePressed.size > 0 ||
      this.stickActive || this.mouseDX !== 0 || this.mouseDY !== 0
    );
  }

  // Call once at the end of every frame.
  endFrame(): void {
    this.pressed.clear();
    this.mousePressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
