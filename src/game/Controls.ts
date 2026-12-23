// The names of the controls on the current device, so every piece of guidance text can say
// "press E" on a keyboard and "tap GRAB" on a phone. One place decides the wording.

export type Action = "grab" | "drop" | "honk" | "jump" | "flap" | "sneak" | "voice" | "hint" | "track" | "map" | "pause";

export interface Controls {
  touch: boolean;
  // The key or button label: "E" or "GRAB".
  key(action: Action): string;
  // A short command: "press E" or "tap GRAB".
  press(action: Action): string;
  // "hold Shift" or "push the stick all the way".
  run: string;
  // "W A S D" or "the left thumb stick".
  move: string;
  // "the mouse" or "a drag on the right side of the screen".
  look: string;
}

const KEYS: Record<Action, [string, string]> = {
  // [keyboard, phone]
  grab: ["E", "GRAB"],
  drop: ["E", "GRAB"],
  honk: ["H", "HONK"],
  jump: ["Space", "JUMP"],
  flap: ["F", "FLAP"],
  sneak: ["C", "SNEAK"],
  voice: ["Q", "VOICE"],
  hint: ["G", "?"],
  track: ["T", "NEXT"],
  map: ["M", "the little map"],
  pause: ["Esc", "II"],
};

export function controlsFor(touch: boolean): Controls {
  const key = (action: Action): string => KEYS[action][touch ? 1 : 0];
  return {
    touch,
    key,
    press: (action) => (touch ? `tap ${key(action)}` : `press ${key(action)}`),
    run: touch ? "push the stick all the way" : "hold Shift",
    move: touch ? "the left thumb stick" : "W A S D",
    look: touch ? "a drag on the right side of the screen" : "the mouse",
  };
}

// A sentence starting with a capital letter ("press E" becomes "Press E").
export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
