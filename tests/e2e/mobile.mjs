import { launch, URL } from "./browser.mjs";

// Tests the whole game on phone and tablet shapes: landscape phone, portrait phone, tablet, a rotation in the
// middle of a game, and that a desktop window is left alone. Needs the dev server (the debug object window.__game).
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
};

const SHAPES = [
  { name: "landscape phone", w: 844, h: 390, dpr: 3, compact: true, key: "land" },
  { name: "portrait phone", w: 390, h: 844, dpr: 3, compact: true, key: "port" },
  { name: "tablet", w: 1024, h: 768, dpr: 2, compact: false, key: "tab" },
];

// Rectangles of everything on screen that the player must be able to see or touch, in one list.
const layout = (page) =>
  page.evaluate(() => {
    const out = [];
    const add = (name, el) => {
      if (!el) return;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      out.push({ name, x: r.x, y: r.y, w: r.width, h: r.height });
    };
    for (const b of document.querySelectorAll(".touch button")) add("btn." + b.className.split(" ")[0], b);
    for (const sel of [".hud-tasks", ".hud-chaos", ".hud-clock", ".hud-eye", ".minimap"]) add("hud." + sel.slice(1), document.querySelector(sel));
    return out;
  });

const overlapping = (boxes) => {
  const bad = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) bad.push(`${a.name} / ${b.name}`);
    }
  }
  return bad;
};

const checkLayout = async (page, label, w, h) => {
  const boxes = await layout(page);
  const buttons = boxes.filter((b) => b.name.startsWith("btn."));
  check(`${label}: all 7 touch buttons are shown`, buttons.length === 7, buttons.map((b) => b.name).join(" "));
  const outside = boxes.filter((b) => b.x < 4 || b.y < 4 || b.x + b.w > w - 4 || b.y + b.h > h - 4);
  check(`${label}: everything is inside the screen`, outside.length === 0, JSON.stringify(outside.map((b) => b.name)));
  const small = buttons.filter((b) => b.w < 48 || b.h < 48);
  check(`${label}: every button is at least 48 px`, small.length === 0, small.map((b) => `${b.name} ${b.w}x${b.h}`).join(" "));
  const bad = overlapping(boxes);
  check(`${label}: no overlaps between buttons and the HUD`, bad.length === 0, bad.join(", "));
  const map = boxes.find((b) => b.name === "hud.minimap");
  check(`${label}: the map is a 48 px target`, !!map && map.w >= 48 && map.h >= 48);
  // Nothing may sit on the middle of the screen (where the goose is): buttons stay in the bottom corner.
  const middle = boxes.filter((b) => b.x < w * 0.62 && b.x + b.w > w * 0.38 && b.y < h * 0.6 && b.y + b.h > h * 0.3 && b.name !== "btn.pause");
  check(`${label}: the goose in the middle of the screen is not covered`, middle.length === 0, middle.map((b) => b.name).join(" "));
};

// Scrolls a panel to the top and to the bottom and checks that the first and last things (and the Back button)
// can be reached, i.e. they end up inside the screen.
const checkScrollable = async (page, label, scrollerSel, firstSel, lastSel, buttonSel) => {
  const r = await page.evaluate(([scrollerSel, firstSel, lastSel, buttonSel]) => {
    const inside = (el) => {
      const b = el.getBoundingClientRect();
      return b.top >= -1 && b.left >= -1 && b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1;
    };
    const scroller = document.querySelector(scrollerSel);
    scroller.scrollTop = 0;
    const first = inside(document.querySelector(firstSel));
    scroller.scrollTop = scroller.scrollHeight;
    const last = inside(document.querySelector(lastSel));
    return { first, last, button: inside(document.querySelector(buttonSel)), scrolls: scroller.scrollHeight > scroller.clientHeight };
  }, [scrollerSel, firstSel, lastSel, buttonSel]);
  check(`${label}: first and last entries can be reached, the Back/Play button is on screen`, r.first && r.last && r.button, JSON.stringify(r));
};

const openShape = async ({ w, h, dpr }) => {
  const context = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: dpr });
  const page = await context.newPage();
  watch(page);
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  await sleep(600);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp };
};

for (const shape of SHAPES) {
  const { name, w, h, key } = shape;
  const { context, page, cdp } = await openShape(shape);
  const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; }, sel);

  // ---------- Main menu ----------
  check(`${name}: touch mode and the touch-ui class`, await page.evaluate(() => window.__game.menus.input.touchMode && document.documentElement.classList.contains("touch-ui")));
  check(`${name}: the main menu shows touch help, not the key list`, (await visible(".menu.main .touch-help")) && !(await visible(".menu.main .controls")));
  const fsExists = await page.evaluate(() => !!document.fullscreenEnabled);
  check(`${name}: fullscreen button is shown where the browser supports it`, (await visible('.menu.main [data-action="fullscreen"]')) === fsExists);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.body.scrollHeight > innerHeight + 1);
  check(`${name}: the page itself does not scroll or zoom`, !overflow);
  const buttonsOk = await page.evaluate(() => [...document.querySelectorAll(".menu.main button")].filter((b) => b.checkVisibility()).every((b) => {
    b.scrollIntoView({ block: "nearest" });
    const r = b.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height >= 44;
  }));
  check(`${name}: every main menu button is reachable and at least 44 px tall`, buttonsOk);
  await page.evaluate(() => { document.querySelector(".menu.main").scrollTop = 0; });
  await page.screenshot({ path: `/tmp/goose-mobile-${key}-menu.png` });

  // ---------- Wardrobe ----------
  await page.tap('.menu.main [data-action="wardrobe"]');
  await sleep(500);
  await checkScrollable(page, `${name} wardrobe`, ".wardrobe-body", ".wardrobe-tile", ".wardrobe-row:last-child .wardrobe-tile:last-child", ".wardrobe-close");
  const tileSize = await page.evaluate(() => { const t = document.querySelector(".wardrobe-tile"); const r = t.getBoundingClientRect(); return [r.width, r.height]; });
  check(`${name} wardrobe: tiles are big enough to tap`, tileSize[0] >= 48 && tileSize[1] >= 48, tileSize.join("x"));
  await page.evaluate(() => { document.querySelector(".wardrobe-body").scrollTop = 0; });
  await page.screenshot({ path: `/tmp/goose-mobile-${key}-wardrobe.png` });
  // A tap on the selected (unlocked) tile must work like a click
  const hat = await page.evaluate(() => { const t = document.querySelector('.wardrobe-tile[data-kind="skin"]:not(.locked)'); return t.dataset.id; });
  await page.tap(`.wardrobe-tile[data-kind="skin"][data-id="${hat}"]`);
  check(`${name} wardrobe: tapping a tile selects it`, (await page.evaluate(() => window.__game.cosmetics.selected.skin)) === hat);
  await page.tap(".wardrobe-close");
  await sleep(300);
  check(`${name} wardrobe: Back closes it`, !(await visible(".wardrobe.show")));

  // ---------- Play ----------
  await page.tap('.menu.main [data-action="play"]');
  await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
  await sleep(700);
  check(`${name}: tapping Play unlocks the audio context`, await page.evaluate(() => window.__game.audio.ctx?.state === "running"));
  await checkLayout(page, name, w, h);

  // Rendering resolution: capped on phones (they have 3 pixels per css pixel) and never more than 2 per css pixel
  const gl = await page.evaluate(() => {
    const c = document.querySelector("#game-canvas");
    return { dpr: window.devicePixelRatio, level: window.__game.scene.getEngine().getHardwareScalingLevel(), per: c.width / c.clientWidth, cw: c.clientWidth, ch: c.clientHeight, w: innerWidth, h: innerHeight };
  });
  check(`${name}: the 3D view is not drawn at the full ${gl.dpr}x resolution`, gl.per <= 2.001 && gl.per >= 0.7, `${gl.per.toFixed(2)} pixels per css pixel, scaling level ${gl.level.toFixed(2)}`);
  check(`${name}: the canvas fills the window`, gl.cw === gl.w && gl.ch === gl.h, `${gl.cw}x${gl.ch}`);

  // ---------- Buttons ----------
  const center = async (sel) => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })) });
  await page.evaluate(() => { for (const h of window.__game.humans) h.position.set(40, 0, -40); window.__game.goose.root.position.set(0, 0, 0); });

  // HONK: a tap is a short honk, holding it is a long honk
  await page.evaluate(() => { window.__honks = []; window.__game.goose.onHonk.add(() => window.__honks.push(window.__game.goose.honkKind)); });
  const [hx, hy] = await center(".touch button.honk");
  await touch("touchStart", [[hx, hy, 1]]);
  await sleep(120);
  check(`${name}: holding HONK holds the H key and lights the button`, (await page.evaluate(() => window.__game.menus.input.isDown("KeyH"))) && (await page.evaluate(() => document.querySelector(".touch .honk").classList.contains("pressed"))));
  await sleep(600);
  await touch("touchEnd", []);
  await sleep(150);
  const kinds = await page.evaluate(() => window.__honks.join(","));
  check(`${name}: holding HONK for 0.7 s gives a short honk and then a long honk`, kinds === "short,long", kinds);
  check(`${name}: letting go releases the H key`, !(await page.evaluate(() => window.__game.menus.input.isDown("KeyH"))));
  await sleep(1700); // the long honk has a cooldown
  await page.evaluate(() => { window.__honks.length = 0; });
  await page.touchscreen.tap(hx, hy);
  await sleep(700);
  check(`${name}: a quick tap on HONK is only a short honk`, (await page.evaluate(() => window.__honks.join(","))) === "short");

  // SNEAK
  const sneak = () => page.evaluate(() => ({ stealth: window.__game.goose.stealth, active: document.querySelector(".touch .sneak").classList.contains("active"), tag: getComputedStyle(document.querySelector(".hud-sneak")).display !== "none" }));
  const [sx, sy] = await center(".touch button.sneak");
  await page.touchscreen.tap(sx, sy);
  await sleep(400);
  let s = await sneak();
  check(`${name}: SNEAK turns stealth on and the button shows it`, s.stealth && s.active && s.tag, JSON.stringify(s));
  await page.touchscreen.tap(sx, sy);
  await sleep(400);
  s = await sneak();
  check(`${name}: SNEAK again turns it off`, !s.stealth && !s.active, JSON.stringify(s));

  // VOICE: unlock the squeaky voice first (3 pranks), then it must switch
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__game.progression.addPrank(); });
  const [vx, vy] = await center(".touch button.voice");
  const voice0 = await page.evaluate(() => window.__game.cosmetics.voice);
  await page.touchscreen.tap(vx, vy);
  await sleep(300);
  const voice1 = await page.evaluate(() => window.__game.cosmetics.voice);
  const popup = await page.evaluate(() => [...document.querySelectorAll(".hud-popup")].map((e) => e.textContent).join("|"));
  check(`${name}: VOICE switches the honk voice`, voice1 !== voice0 && popup.includes("Honk voice"), `${voice0} -> ${voice1}, "${popup}"`);

  // MAP: tap the minimap
  const [mx, my] = await center(".minimap");
  await page.touchscreen.tap(mx, my);
  await sleep(300);
  check(`${name}: tapping the minimap opens the big map`, (await page.evaluate(() => window.__game.minimap.large)) && (await visible(".minimap-overlay.show")));
  const big = await page.evaluate(() => { const r = document.querySelector(".minimap-large").getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
  check(`${name}: the big map fits the screen`, big);
  await page.screenshot({ path: `/tmp/goose-mobile-${key}-map.png` });
  await page.touchscreen.tap(w / 2, h / 2);
  await sleep(300);
  check(`${name}: tapping the big map closes it`, !(await page.evaluate(() => window.__game.minimap.large)));

  // Prank chip
  const hudState = () => page.evaluate(() => ({ open: document.querySelector(".hud-tasks").classList.contains("open"), list: getComputedStyle(document.querySelector(".hud-tasks ul")).display !== "none" }));
  if (shape.compact) {
    const chip = await page.locator(".hud-tasks").boundingBox();
    check(`${name}: the prank list starts as a small chip`, !(await hudState()).list && chip.height >= 44 && chip.height < 70, `${chip.width.toFixed(0)}x${chip.height.toFixed(0)}`);
    const [cx, cy] = await center(".hud-tasks");
    await page.touchscreen.tap(cx, cy);
    await sleep(250);
    check(`${name}: tapping the chip opens the list (the touch layer does not take the tap)`, (await hudState()).list);
    await page.screenshot({ path: `/tmp/goose-mobile-${key}-play.png` });
    await page.touchscreen.tap(cx, cy);
    await sleep(250);
    check(`${name}: tapping the chip again closes it`, !(await hudState()).list);
  } else {
    check(`${name}: the prank list stays open on a big screen`, (await hudState()).list);
    await page.screenshot({ path: `/tmp/goose-mobile-${key}-play.png` });
  }

  // ---------- Pause menu and prank book ----------
  await page.tap(".touch button.pause");
  await page.waitForFunction(() => window.__game.flow.state === "paused");
  const pauseOk = await page.evaluate(() => [...document.querySelectorAll(".menu.dim.show button")].filter((b) => b.checkVisibility()).every((b) => { b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.height >= 44; }));
  check(`${name}: every pause menu button is reachable`, pauseOk);
  await page.evaluate(() => { document.querySelector(".menu.dim.show").scrollTop = 0; });
  await page.screenshot({ path: `/tmp/goose-mobile-${key}-pause.png` });
  await page.tap('.menu.dim.show [data-action="prankbook"]');
  await sleep(400);
  await checkScrollable(page, `${name} prank book`, ".prankbook-body", ".prankbook-task", ".prankbook-forget", ".prankbook-close");
  const forget = await page.locator(".prankbook-forget").boundingBox();
  check(`${name} prank book: the Forget me button is a big enough target`, forget.height >= 44, `${forget.height}px`);
  await page.evaluate(() => { document.querySelector(".prankbook-body").scrollTop = 0; });
  await page.screenshot({ path: `/tmp/goose-mobile-${key}-book.png` });
  await page.tap(".prankbook-close");
  await sleep(200);
  await page.tap('.menu.dim.show [data-action="resume"]');
  await page.waitForFunction(() => window.__game.flow.state === "playing");

  // ---------- Results screen ----------
  await page.evaluate(() => {
    const g = window.__game;
    for (const t of g.tasks.tasks) g.tasks.progress(t.id, t.target);
  });
  // The last prank gives a completion ending: tap Watch ending, tap Skip, and the results screen follows.
  await page.waitForFunction(() => window.__game.flow.state === "offer", null, { timeout: 8000 });
  await page.tap('.ending-offer [data-action="watch"]');
  await page.waitForFunction(() => window.__game.endings.scene.t > 0.8, null, { timeout: 4000 });
  await page.tap(".es-skip");
  await page.waitForFunction(() => window.__game.flow.state === "complete", null, { timeout: 8000 });
  const resultsOk = await page.evaluate(() => {
    const menu = document.querySelector(".menu.dim.show");
    const inner = menu.querySelector(".menu-inner");
    menu.scrollTop = 0;
    const top = inner.getBoundingClientRect().top >= 0;
    const button = menu.querySelector("button");
    menu.scrollTop = menu.scrollHeight;
    const r = button.getBoundingClientRect();
    return top && r.bottom <= innerHeight && r.right <= innerWidth;
  });
  check(`${name}: the results screen can be scrolled to its top and its Play again button`, resultsOk);

  // ---------- Rotation (phones only): resize in the middle of a game ----------
  if (key === "land") {
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await sleep(600);
    await page.tap('.menu.main [data-action="play"]');
    await page.waitForFunction(() => window.__game.flow.state === "playing");
    await sleep(500);
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(700);
    await checkLayout(page, "rotated to portrait", 390, 844);
    const after = await page.evaluate(() => { const c = document.querySelector("#game-canvas"); return [c.clientWidth, c.clientHeight, c.width, innerWidth]; });
    check("rotated to portrait: the canvas matches the window", after[0] === 390 && after[1] === 844 && after[2] <= 390 * 2.001, after.join(" "));
    const padBox = await page.locator(".touch .pad").boundingBox();
    check("rotated to portrait: the buttons moved to the narrow layout", padBox.width < 200 && padBox.height > 180, `${padBox.width}x${padBox.height}`);
    await page.setViewportSize({ width: 844, height: 390 });
    await sleep(700);
    await checkLayout(page, "rotated back to landscape", 844, 390);
  }

  await context.close();
}

// ---------- Desktop: nothing changes ----------
{
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  watch(page);
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  await sleep(500);
  check("desktop: no touch-ui class, no fullscreen button, key list shown", await page.evaluate(() => {
    const shown = (s) => getComputedStyle(document.querySelector(s)).display !== "none";
    return !document.documentElement.classList.contains("touch-ui") && !shown('.menu.main [data-action="fullscreen"]') && shown(".menu.main .controls") && !shown(".menu.main .touch-help");
  }));
  await page.click('.menu.main [data-action="play"]');
  await page.waitForFunction(() => window.__game.flow.state === "playing");
  await sleep(500);
  check("desktop: no touch controls", (await page.locator(".touch").count()) === 0);
  const hud = await page.evaluate(() => {
    const tasks = document.querySelector(".hud-tasks");
    const title = document.querySelector(".hud-title");
    return {
      list: getComputedStyle(tasks.querySelector("ul")).display !== "none",
      total: getComputedStyle(tasks.querySelector(".hud-total")).display !== "none",
      chevron: getComputedStyle(title, "::after").content,
      events: getComputedStyle(tasks).pointerEvents,
      hudZ: getComputedStyle(document.querySelector("#hud")).zIndex,
      minimap: document.querySelector(".minimap").getBoundingClientRect().width,
      level: window.__game.scene.getEngine().getHardwareScalingLevel(),
    };
  });
  check("desktop: the prank list is open and is not a chip", hud.list && hud.total && (hud.chevron === "none" || hud.chevron === "normal") && hud.events === "none", JSON.stringify(hud));
  check("desktop: HUD layers and minimap size are as before", hud.hudZ === "1" && hud.minimap >= 150, `z ${hud.hudZ}, minimap ${hud.minimap}`);
  check("desktop: render resolution is untouched", hud.level === 1);
  await page.screenshot({ path: "/tmp/goose-mobile-desktop.png" });
  await page.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
