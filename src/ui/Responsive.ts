import "./responsive.css";

// Screen-size support for the page UI (the HUD, the guidance, the menus and panels).
// Sets two CSS variables on <html> and keeps them up to date when the window changes size or the device turns:
//   --ui       how much bigger the UI is drawn: 1 up to a 1600 x 900 window, growing with bigger screens (2.4 on a 4K
//              screen at 100 %), so a big monitor does not get a tiny HUD in its corners. Phones always use 1 (they have
//              their own compact layout).
//   --ui-side  on an ultra-wide screen, how far (css px) the HUD moves in from the left and right edges, so it stays
//              near the middle of the view instead of at the far edges.
// responsive.css applies them (with CSS zoom on each panel).
const REFERENCE_WIDTH = 1600;
const REFERENCE_HEIGHT = 900;
const MAX_SCALE = 2.4;
const ULTRA_WIDE = 2.1; // wider than this (width / height), the extra width becomes side margins for the HUD

export function installResponsive(touch: boolean): void {
  const root = document.documentElement;
  let last = "";
  const apply = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!w || !h) return;
    const compact = touch && (w <= 760 || h <= 500); // the phone layout (same test as the CSS)
    const scale = compact ? 1 : Math.min(MAX_SCALE, Math.max(1, Math.min(w / REFERENCE_WIDTH, h / REFERENCE_HEIGHT)));
    const side = Math.max(0, Math.round((w - h * ULTRA_WIDE) / 2));
    const key = `${scale.toFixed(2)}|${side}`;
    if (key === last) return;
    last = key;
    root.style.setProperty("--ui", scale.toFixed(2));
    root.style.setProperty("--ui-side", `${side}px`);
  };
  apply();
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", () => window.setTimeout(apply, 250));
  window.visualViewport?.addEventListener("resize", apply);
}
