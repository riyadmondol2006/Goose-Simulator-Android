import { mkdirSync } from "node:fs";
import { launch, URL } from "./browser.mjs";

// Opens the game on every screen shape we support (phones and their landscape, foldables and tablets, small
// laptops, desktops, 4K, ultra-wide and narrow desktop windows) in the main menu, while playing (with the tutorial
// card and the goal panel up), in the pause menu and in "How to play", and checks:
//   - nothing important is off-screen or overlaps another important thing
//   - the canvas fills the window and draws at a sensible resolution
//   - text is at least 12 px, touch targets at least 44 px on touch screens
//   - big screens get a bigger HUD, and ultra-wide screens don't stretch it
// Screenshots go to /tmp/goose-screens/<size>-<state>.png (taken at css size, so they are easy to look at).
// Run a subset with SIZES=390x844,1920x1080 (names as below).
const OUT = process.env.SCREENS_OUT ?? "/tmp/goose-screens";
mkdirSync(OUT, { recursive: true });

const phone = (w, h, dpr = 3) => ({ w, h, dpr, touch: true });
const tablet = (w, h, dpr = 2) => ({ w, h, dpr, touch: true });
const desk = (w, h, dpr = 1) => ({ w, h, dpr, touch: false });
const ALL = {
  // small phones, portrait and landscape
  "360x640": phone(360, 640, 2), "640x360": phone(640, 360, 2),
  "375x667": phone(375, 667, 2), "667x375": phone(667, 375, 2),
  "390x844": phone(390, 844), "844x390": phone(844, 390),
  "430x932": phone(430, 932), "932x430": phone(932, 430),
  // foldables and tablets
  "768x1024": tablet(768, 1024), "1024x768": tablet(1024, 768),
  "820x1180": tablet(820, 1180), "1180x820": tablet(1180, 820),
  "1366x1024": tablet(1366, 1024),
  // laptops and desktops
  "1280x720": desk(1280, 720), "1366x768": desk(1366, 768), "1920x1080": desk(1920, 1080),
  "1920x1080@2": desk(1920, 1080, 2),
  "2560x1440": desk(2560, 1440), "2560x1440@2": desk(2560, 1440, 2),
  "3840x2160": desk(3840, 2160), "3840x2160@2": desk(3840, 2160, 2),
  // ultra-wide
  "3440x1440": desk(3440, 1440), "2560x1080": desk(2560, 1080),
  // narrow desktop windows
  "800x700": desk(800, 700), "600x800": desk(600, 800),
};
const pick = process.env.SIZES ? process.env.SIZES.split(",") : Object.keys(ALL);
const PARALLEL = Number(process.env.PARALLEL ?? 3);

const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const failures = [];
const check = (name, ok, detail = "") => {
  if (!ok || process.env.VERBOSE) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  if (ok) passed++;
  else {
    failed++;
    failures.push(name);
  }
};

// The rectangles of everything important on screen, plus every text that is too small.
// `groups` maps a name to a selector; every visible match becomes a box.
const measure = (page, groups, touch) =>
  page.evaluate(
    ([groups, touch]) => {
      const visible = (el) =>
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
      const boxes = [];
      for (const [name, selector] of Object.entries(groups)) {
        document.querySelectorAll(selector).forEach((el, i) => {
          if (!visible(el)) return;
          const r = el.getBoundingClientRect();
          const tappable = el.matches("button, .minimap, .hud-tasks") && getComputedStyle(el).pointerEvents !== "none";
          boxes.push({ name: `${name}${i ? "#" + i : ""}`, x: r.x, y: r.y, w: r.width, h: r.height, tap: tappable });
        });
      }
      // Text smaller than 12 px (font size times the CSS zoom of the element).
      const small = [];
      for (const el of document.body.querySelectorAll("*")) {
        if (el.closest("canvas, svg, .hud-popups")) continue; // (popups fade in and out)
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!own || !visible(el)) continue;
        const size = parseFloat(getComputedStyle(el).fontSize) * (el.currentCSSZoom ?? 1);
        if (size < 11.95) small.push(`${el.className || el.tagName}:${size.toFixed(1)}`);
      }
      const canvas = document.querySelector("#game-canvas");
      const engine = window.__game.scene.getEngine();
      return {
        boxes,
        small: [...new Set(small)].slice(0, 8),
        canvas: { cw: canvas.clientWidth, ch: canvas.clientHeight, w: canvas.width, h: canvas.height, level: engine.getHardwareScalingLevel() },
        win: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
        pageScroll: document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1,
        touchUi: document.documentElement.classList.contains("touch-ui"),
        touch,
      };
    },
    [groups, touch],
  );

const overlaps = (boxes) => {
  const bad = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const inside = (p, q) => q.x >= p.x - 0.5 && q.y >= p.y - 0.5 && q.x + q.w <= p.x + p.w + 0.5 && q.y + q.h <= p.y + p.h + 0.5;
      if (ox > 1 && oy > 1 && !inside(a, b) && !inside(b, a)) bad.push(`${a.name} / ${b.name}`); // (a button inside its panel is fine)
    }
  }
  return bad;
};

const HUD = {
  tasks: ".hud-tasks",
  chaos: ".hud-chaos",
  clock: ".hud-clock",
  status: ".hud-status",
  minimap: ".minimap",
  goal: "#guide .goal",
  coach: "#guide .coach",
  coachButton: "#guide .coach button",
  goalButton: "#guide .goal button",
  touchBtn: ".touch.show button",
  graphics: ".gfx-toggle",
  captureHint: "#capture-hint",
};
const MENU = {
  title: ".menu.show h1, .menu.show h2",
  button: ".menu.show button",
  help: ".menu.show .controls, .menu.show .touch-help",
  best: ".menu.show .best",
  footer: ".menu.show .footer",
  gfx: ".gfx-toggle",
};

// The common checks for one state of one screen.
function judge(label, m, { allowScroll = false } = {}) {
  const { w, h } = m.win;
  check(`${label}: the canvas fills the window`, m.canvas.cw === w && m.canvas.ch === h, `${m.canvas.cw}x${m.canvas.ch} in ${w}x${h}`);
  // (Huge screens may draw fewer: the quality governor keeps the frame rate up, see core/Quality.ts.)
  const per = m.canvas.w / m.canvas.cw;
  const least = w * h > 4e6 ? 0.5 : 0.7;
  check(`${label}: the canvas draws ${least} to 2 pixels per css pixel`, per >= least && per <= 2.01 && Math.abs(m.canvas.h / m.canvas.ch - per) < 0.02, `${per.toFixed(2)} (level ${m.canvas.level.toFixed(2)})`);
  check(`${label}: the page itself does not scroll`, !m.pageScroll);
  check(`${label}: touch-ui matches the device`, m.touchUi === m.touch);
  const outside = m.boxes.filter((b) => b.x < -0.5 || b.x + b.w > w + 0.5 || (!allowScroll && (b.y < -0.5 || b.y + b.h > h + 0.5)));
  check(`${label}: nothing is off-screen`, outside.length === 0, outside.map((b) => `${b.name} ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}`).join("; "));
  const bad = overlaps(m.boxes);
  check(`${label}: nothing overlaps`, bad.length === 0, bad.slice(0, 6).join(", "));
  check(`${label}: text is at least 12 px`, m.small.length === 0, m.small.join(" "));
  if (m.touch) {
    const tiny = m.boxes.filter((b) => b.tap && (b.w < 43.5 || b.h < 43.5));
    check(`${label}: touch targets are at least 44 px`, tiny.length === 0, tiny.map((b) => `${b.name} ${Math.round(b.w)}x${Math.round(b.h)}`).join("; "));
  }
}

async function runSize(name) {
  const s = ALL[name];
  const context = await browser.newContext({
    viewport: { width: s.w, height: s.h },
    deviceScaleFactor: s.dpr,
    isMobile: s.touch,
    hasTouch: s.touch,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
  await sleep(800);
  const shot = (state) => page.screenshot({ path: `${OUT}/${name}-${state}.png`, scale: "css" });
  const press = async (sel) => (s.touch ? page.tap(sel) : page.click(sel));

  // ---------- Main menu ----------
  // A short screen scrolls the menu: every button must come into view.
  let m = await measure(page, MENU, s.touch);
  judge(`${name} menu`, m, { allowScroll: true });
  const reachable = await page.evaluate(() =>
    [...document.querySelectorAll(".menu.show button")].filter((b) => b.checkVisibility()).every((b) => {
      b.scrollIntoView({ block: "nearest" });
      const r = b.getBoundingClientRect();
      return r.top >= -0.5 && r.bottom <= innerHeight + 0.5;
    }),
  );
  await page.evaluate(() => { const menu = document.querySelector(".menu.show"); if (menu) menu.scrollTop = 0; });
  check(`${name} menu: every button can be scrolled into view`, reachable);
  await shot("menu");

  // ---------- Playing: HUD, goal panel, tutorial card, touch controls ----------
  await press('.menu.main [data-action="play"]');
  await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
  await sleep(1800);
  m = await measure(page, HUD, s.touch);
  judge(`${name} playing`, m);
  const names = m.boxes.map((b) => b.name.split("#")[0]);
  for (const need of ["tasks", "chaos", "minimap", "goal"]) check(`${name} playing: ${need} is shown`, names.includes(need));
  if (s.touch) check(`${name} playing: all 7 touch buttons are shown`, m.boxes.filter((b) => b.name.startsWith("touchBtn")).length === 7);
  // Big screens: the HUD grows with the screen (not a tiny strip in the corner), ultra-wide: it doesn't stretch.
  const scale = await page.evaluate(() => {
    const li = document.querySelector(".hud-tasks li, .hud-title");
    const score = document.querySelector(".hud-score");
    const fs = (el) => parseFloat(getComputedStyle(el).fontSize) * (el.currentCSSZoom ?? 1);
    return { task: fs(li), score: fs(score), tasksW: document.querySelector(".hud-tasks").getBoundingClientRect().width };
  });
  if (!s.touch && s.h >= 1400) check(`${name} playing: the HUD is scaled up on a big screen`, scale.task >= 19 && scale.score >= 56, JSON.stringify(scale));
  if (!s.touch) check(`${name} playing: the prank list is not stretched`, scale.tasksW <= Math.max(330, s.w * 0.24), JSON.stringify(scale));
  // The camera: the goose and its surroundings stay in view on tall and wide screens (a 16:9 screen sees about 10 m
  // left to right at the goose; a phone held upright at least 6 m), without a fish-eye (vertical view at most 75
  // degrees, horizontal at most 105).
  const fov = await page.evaluate(() => {
    const cam = window.__game.scene.activeCamera;
    const aspect = innerWidth / innerHeight;
    const v = cam.fov;
    const h = 2 * Math.atan(Math.tan(v / 2) * aspect);
    return { v, h, width: 2 * cam.radius * Math.tan(h / 2) };
  });
  check(`${name} playing: at least 6 m of town seen across at the goose, no fish-eye`, fov.width >= 6 && fov.v <= 1.31 && fov.h <= 1.84, `v ${(fov.v * 57.3).toFixed(0)} h ${(fov.h * 57.3).toFixed(0)} width ${fov.width.toFixed(1)} m`);
  await shot("play");

  // ---------- Pause menu ----------
  await page.evaluate(() => window.__game.flow.pause());
  await sleep(400);
  m = await measure(page, MENU, s.touch);
  judge(`${name} pause`, m, { allowScroll: true });
  await shot("pause");

  // ---------- How to play ----------
  await press('.menu.show [data-action="howto"]');
  await sleep(500);
  m = await measure(page, { panel: ".howto.show .howto-panel", close: ".howto.show .howto-close", replay: ".howto.show .howto-replay" }, s.touch);
  judge(`${name} how to play`, m, { allowScroll: true });
  const panelFits = m.boxes.filter((b) => b.name === "panel").every((b) => b.y >= -0.5 && b.y + b.h <= s.h + 0.5);
  check(`${name} how to play: the panel fits the screen (it scrolls inside)`, panelFits);
  await shot("howto");
  await page.evaluate(() => window.__game.howTo.close());

  // ---------- Resize / rotate mid-game ----------
  await page.evaluate(() => window.__game.flow.resume());
  const turned = { width: s.h, height: s.w };
  await page.setViewportSize(turned);
  await sleep(700);
  const c = await page.evaluate(() => {
    const canvas = document.querySelector("#game-canvas");
    const level = window.__game.scene.getEngine().getHardwareScalingLevel();
    return { cw: canvas.clientWidth, ch: canvas.clientHeight, w: canvas.width, h: canvas.height, level, iw: innerWidth, ih: innerHeight };
  });
  const expect = (css) => Math.abs(css / c.level - (css === c.cw ? c.w : c.h)) <= 1.01;
  check(`${name}: after turning to ${turned.width}x${turned.height} the canvas is re-sized`, c.cw === c.iw && c.ch === c.ih && expect(c.cw) && expect(c.ch), JSON.stringify(c));
  if (s.touch || s.w <= 1400) {
    m = await measure(page, HUD, s.touch);
    judge(`${name} turned`, m);
    await shot("turned");
  }

  check(`${name}: no errors`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

const queue = [...pick];
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (queue.length) {
      const name = queue.shift();
      if (!ALL[name]) {
        check(`unknown size ${name}`, false);
        continue;
      }
      try {
        await runSize(name);
        console.log(`done  ${name}`);
      } catch (e) {
        check(`${name}: ran without crashing`, false, e.message.split("\n")[0]);
      }
    }
  }),
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log("Failed:\n  " + failures.join("\n  "));
await browser.close();
process.exit(failed ? 1 : 0);
