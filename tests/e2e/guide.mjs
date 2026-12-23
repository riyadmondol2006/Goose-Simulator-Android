import { launch, URL } from "./browser.mjs";

// Tests the player guidance: the first-run tutorial, the goal tracker (steps, marker, distance), the hint, the context
// prompts, the "How to play" panel and the phone layouts. Needs the dev server (the debug object window.__game).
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

// ONLY=5 runs only section 5 (for working on one part).
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const run = (n) => !ONLY || ONLY.includes(String(n));

const DESKTOP = { width: 1000, height: 600 };
const LANDSCAPE = { width: 844, height: 390 };
const PORTRAIT = { width: 390, height: 844 };

// Opens the game in a fresh browser context (so a fresh local storage). `skip` marks the tutorial as done beforehand.
async function open({ viewport = DESKTOP, touch = false, skip = false, play = true } = {}) {
  const context = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  if (skip) await context.addInitScript(() => localStorage.setItem("goose.tutorialDone", "1"));
  const page = await context.newPage();
  watch(page);
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  await sleep(500);
  if (play) {
    if (touch) await page.tap('.menu.main [data-action="play"]');
    else await page.click('.menu.main [data-action="play"]');
    await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
    await sleep(400);
  }
  return { context, page };
}

const waitFor = async (page, fn, arg, timeoutMs = 6000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  return false;
};
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; }, sel);
const tp = (page, x, z) => page.evaluate(([x, z]) => { const g = window.__game.goose; g.root.position.set(x, 0, z); }, [x, z]);
const nextToItem = (page, name) => page.evaluate((n) => {
  const g = window.__game;
  const it = g.items.find((i) => i.name === n);
  g.goose.root.position.set(it.position.x - 0.8, 0, it.position.z);
  g.goose.root.rotation.y = Math.PI / 2;
}, name);
const stepIndex = (page) => page.evaluate(() => window.__game.tutorial.index);
const waitStep = (page, index) => waitFor(page, (i) => window.__game.tutorial.index >= i, index, 4000);
// On a keyboard the mouse is captured while playing (pointer lock sends every click to the canvas), so the card's buttons
// cannot be reached with a real mouse there; that is why they have keys (N, K). Here the button is clicked in the page.
// Taps the goal line (it moves when the tutorial card hides, so it is measured every time).
const tapGoal = async (page) => {
  const b = await page.locator("#guide .goal-main").boundingBox();
  await page.touchscreen.tap(b.x + 40, b.y + b.height / 2);
};
const jsClick = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const pressKey = async (page, code) => { await page.keyboard.press(code); await sleep(120); };

// Rectangles of everything that must not overlap, in one list.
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
    for (const sel of [".hud-tasks", ".hud-chaos", ".hud-clock", ".hud-eye", ".minimap", ".hud-sneak", ".hud-chain"]) add("hud." + sel.slice(1), document.querySelector(sel));
    add("guide.coach", document.querySelector("#guide .coach"));
    add("guide.goal", document.querySelector("#guide .goal"));
    add("guide.prompt", document.querySelector("#guide .prompt"));
    return out;
  });
const overlapping = (boxes) => {
  const bad = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) bad.push(`${a.name} / ${b.name}`);
    }
  }
  return bad;
};
const checkNoOverlap = async (page, label, w, h) => {
  const boxes = await layout(page);
  const mine = boxes.filter((b) => b.name.startsWith("guide."));
  check(`${label}: guidance is on screen (${mine.map((b) => b.name.slice(6)).join(", ")})`, mine.length > 0 && mine.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5), JSON.stringify(mine));
  const bad = overlapping(boxes);
  check(`${label}: nothing overlaps (goal, card, bubble, prank chip, map, pause, buttons)`, bad.length === 0, bad.join(", "));
};

// =====================================================================================================
// 1. Desktop, fresh save: the tutorial walks through every step and detects each action
// =====================================================================================================
if (run(1)) {
  const { context, page } = await open();
  const state = () => page.evaluate(() => ({ active: window.__game.tutorial.active, index: window.__game.tutorial.index, phase: window.__game.tutorial.phase, title: window.__game.tutorial.title, line: window.__game.tutorial.line, flow: window.__game.flow.state, physics: window.__game.scene.physicsEnabled }));

  let s = await state();
  check("fresh save: the tutorial is active on step 1 (Move around)", s.active && s.index === 0 && s.title === "Move around", JSON.stringify(s));
  check("fresh save: the coach card is shown with the step and 10 progress dots", (await visible(page, "#guide .coach")) && (await page.locator("#guide .coach-dots i").count()) === 10);
  check("the card names the keyboard control", /W A S D/.test(s.line), s.line);
  check("the game is not paused or blocked by the tutorial", s.flow === "playing" && s.physics === true);

  // The card never takes clicks: the point over its text goes through to the page, only the two buttons take them.
  const through = await page.evaluate(() => {
    const t = document.querySelector("#guide .coach-title").getBoundingClientRect();
    const hit = document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2);
    const skip = document.querySelector("#guide .coach-skip").getBoundingClientRect();
    const skipHit = document.elementFromPoint(skip.x + skip.width / 2, skip.y + skip.height / 2);
    const guide = getComputedStyle(document.querySelector("#guide")).pointerEvents;
    return { textHit: hit?.closest("#guide") === null, skipHit: skipHit?.closest(".coach-skip") === document.querySelector("#guide .coach-skip"), guide };
  });
  check("the card does not intercept clicks, only Skip and Next do", through.textHit && through.skipHit && through.guide === "none", JSON.stringify(through));
  await checkNoOverlap(page, "desktop 1000x600 (tutorial)", DESKTOP.width, DESKTOP.height);

  // 1 move
  await page.keyboard.down("KeyW");
  await sleep(1300);
  await page.keyboard.up("KeyW");
  check("step 1: walking is detected (a green tick shows, then step 2)", await waitStep(page, 1));
  // A teleport is not walking
  await tp(page, 20, 20);
  await sleep(300);
  check("step 2 (look) is not completed by a teleport", (await stepIndex(page)) === 1);
  // 2 look
  await page.evaluate(() => { window.__game.menus.input.mouseDX = 300; });
  check("step 2: looking around is detected", await waitStep(page, 2));
  // 3 run
  await tp(page, 0, 0);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleep(1500);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  check("step 3: running is detected", await waitStep(page, 3));
  // 4 honk
  await pressKey(page, "KeyH");
  check("step 4: honking is detected", await waitStep(page, 4));
  // 5 grab the apple (marker on it)
  // The honk above often sends someone running at the goose (the tourist wanders right here). The practice steps are
  // about the controls, so everybody but the vendor (the first prank) is moved out of the way, as for step 10 below.
  // (Chasers now brake and turn round instead of reversing instantly, so such a catch can land on the jump step.)
  await page.evaluate(() => { for (const h of window.__game.humans) if (h.name !== "vendor") { h.calmDown(); h.position.set(-90, 0, 90); } });
  await nextToItem(page, "apple");
  await sleep(300);
  const marker = await page.evaluate(() => {
    const m = document.querySelector(".goal-marker");
    const apple = window.__game.items.find((i) => i.name === "apple");
    const spot = window.__game.tutorial.spot;
    return { shown: m.classList.contains("show"), spot: spot && Math.hypot(spot.x - apple.position.x, spot.z - apple.position.z) < 0.5, label: m.textContent };
  });
  check("step 5: a marker shows on the apple", marker.shown && marker.spot, JSON.stringify(marker));
  const minimapMarker = await page.evaluate(() => !!window.__game.minimap.marker);
  check("step 5: the minimap shows the marker too", minimapMarker);
  await pressKey(page, "KeyE");
  check("step 5: grabbing the apple is detected", await waitStep(page, 5));
  // 6 drop
  await pressKey(page, "KeyE");
  check("step 6: dropping is detected", await waitStep(page, 6));
  // 7 jump
  await sleep(200);
  await pressKey(page, "Space");
  check("step 7: jumping is detected", await waitStep(page, 7));
  // 8 flap
  await sleep(1200); // land first
  await pressKey(page, "KeyF");
  check("step 8: flapping is detected", await waitStep(page, 8));
  // 9 sneak on and off
  await pressKey(page, "KeyC");
  await sleep(300);
  const sneakLine = await page.evaluate(() => window.__game.tutorial.line);
  check("step 9: after sneaking on, the card asks to stand up again", /again/.test(sneakLine) && (await stepIndex(page)) === 8, sneakLine);
  await pressKey(page, "KeyC");
  check("step 9: sneaking off completes the step", await waitStep(page, 9));
  // 10 the first prank
  const first = await page.evaluate(() => ({ tracked: window.__game.guide.trackedId, pinned: window.__game.guide.pinned, title: window.__game.tutorial.title, line: window.__game.tutorial.line }));
  check("step 10: your first prank is the vendor's sandwich, and it becomes the tracked goal", first.title === "Your first prank" && first.tracked === "sandwich" && first.pinned, JSON.stringify(first));
  await page.evaluate(() => { for (const h of window.__game.humans) if (h.name !== "vendor") h.position.set(-90, 0, 90); }); // nobody else interferes
  await nextToItem(page, "sandwich");
  await sleep(200);
  await pressKey(page, "KeyE");
  await sleep(300);
  const chase = await page.evaluate(() => ({ line: window.__game.tutorial.line, vendor: window.__game.humans.find((h) => h.name === "vendor").state, done: window.__game.tasks.isDone("sandwich") }));
  check("step 10: grabbing the sandwich tells you the vendor chases you and to run", chase.done && /chasing/.test(chase.line) && /Shift/.test(chase.line), JSON.stringify(chase));
  await tp(page, -60, -60); // run away: the vendor loses sight and gives up
  const finished = await waitFor(page, () => window.__game.tutorial.phase === "finished", null, 12000);
  check("step 10: escaping the chase finishes the tutorial", finished);
  check("the tutorial is remembered as done", (await page.evaluate(() => localStorage.getItem("goose.tutorialDone"))) === "1");
  const gone = await waitFor(page, () => !window.__game.tutorial.active, null, 9000);
  check("the finished card goes away by itself", gone && !(await visible(page, "#guide .coach")));
  await page.screenshot({ path: "/tmp/goose-guide-desktop.png" });
  await context.close();
}

// =====================================================================================================
// 2. Skip, Next, keys and replay
// =====================================================================================================
if (run(2)) {
  const { context, page } = await open();
  await jsClick(page, "#guide .coach-next");
  check("Next skips the current step", (await waitFor(page, () => window.__game.tutorial.phase === "success" || window.__game.tutorial.index === 1, null, 2000)) && (await waitStep(page, 1)));
  await jsClick(page, "#guide .coach-skip");
  const s = await page.evaluate(() => ({ active: window.__game.tutorial.active, stored: localStorage.getItem("goose.tutorialDone") }));
  check("Skip tutorial ends it and remembers it", !s.active && s.stored === "1" && !(await visible(page, "#guide .coach")), JSON.stringify(s));
  await page.reload();
  await page.waitForFunction(() => !!window.__game);
  await sleep(400);
  await page.click('.menu.main [data-action="play"]');
  await sleep(500);
  check("after a reload the skipped tutorial does not come back", !(await page.evaluate(() => window.__game.tutorial.active)) && !(await visible(page, "#guide .coach")));

  // Replay from the pause menu: How to play -> Replay tutorial
  await page.evaluate(() => window.__game.flow.pause());
  await sleep(200);
  await page.click('.menu.dim.show [data-action="howto"]');
  check("How to play opens from the pause menu", await visible(page, ".howto.show"));
  const text = await page.evaluate(() => document.querySelector(".howto-body").textContent);
  check("How to play explains the goal, the controls (keyboard), the meters and the town", /37 pranks/.test(text) && /W.*A.*S.*D/.test(text) && /Suspicion/.test(text) && /Anger/.test(text) && /The eye/i.test(text) && /Combo/.test(text) && /Prank chain/.test(text) && /Fountain Park/.test(text) && /Downtown/.test(text), text.slice(0, 80));
  await page.click('.howto [data-action="replay"]');
  await sleep(500);
  const replay = await page.evaluate(() => ({ active: window.__game.tutorial.active, index: window.__game.tutorial.index, flow: window.__game.flow.state, shown: !!document.querySelector("#guide .coach.show"), howto: document.querySelector(".howto").classList.contains("show") }));
  check("Replay tutorial restarts from step 1 and goes back into the game", replay.active && replay.index === 0 && replay.flow === "playing" && replay.shown && !replay.howto, JSON.stringify(replay));

  // Keys: N is next, K is skip (the mouse is captured while playing, so the buttons have keys too)
  await pressKey(page, "KeyN");
  check("the N key skips a step", await waitStep(page, 1));
  await pressKey(page, "KeyK");
  check("the K key skips the tutorial", !(await page.evaluate(() => window.__game.tutorial.active)));
  await context.close();
}

// =====================================================================================================
// 3. Every prank has guide steps and a target
// =====================================================================================================
if (run(3))
for (const touch of [false, true]) {
  const { context, page } = await open({ skip: true, touch, viewport: touch ? LANDSCAPE : DESKTOP });
  const label = touch ? "phone" : "desktop";
  const all = await page.evaluate(() => {
    const g = window.__game;
    return g.tasks.tasks.map((t) => ({ id: t.id, title: t.title, guide: g.guide.guideFor(t.id) }));
  });
  check(`${label}: all 37 pranks are known`, all.length === 37, String(all.length));
  const badSteps = all.filter((t) => !t.guide || t.guide.steps.length < 2 || t.guide.steps.length > 4 || t.guide.steps.some((s) => typeof s !== "string" || s.length < 8));
  check(`${label}: every prank has 2 to 4 steps`, badSteps.length === 0, badSteps.map((t) => t.id).join(", "));
  const badSpot = all.filter((t) => {
    const s = t.guide?.spot;
    return !s || ![s.x, s.y, s.z].every(Number.isFinite) || Math.abs(s.x) > 120 || Math.abs(s.z) > 120 || s.y < 0 || s.y > 40 || !s.label;
  });
  check(`${label}: every prank's target is a finite position inside the map`, badSpot.length === 0, badSpot.map((t) => t.id + " " + JSON.stringify(t.guide?.spot)).join(" | "));
  const stages = all.filter((t) => t.guide && !(t.guide.stage >= 0 && t.guide.stage < t.guide.steps.length));
  check(`${label}: the current step is one of the steps`, stages.length === 0, stages.map((t) => t.id).join(", "));
  const text = all.flatMap((t) => t.guide.steps).join(" | ");
  if (touch) {
    check("phone: steps name the buttons (GRAB, HONK...) and never keyboard keys", /GRAB/.test(text) && /HONK/.test(text) && !/\b(press|Press) [A-Z]\b/.test(text) && !/Shift|Space/.test(text) && !/ \(C\)/.test(text), text.match(/\b(press|Press) [A-Z]\b|Shift|Space/g)?.join(",") ?? "");
  } else {
    check("desktop: steps name the keys (E, H, Shift...) and never touch buttons", /[Pp]ress E/.test(text) && /[Pp]ress H/.test(text) && /hold Shift/.test(text) && !/GRAB|HONK|JUMP|FLAP|SNEAK|\b[Tt]ap /.test(text));
  }
  // The Morning Alarm depends on the time: daytime steps tell you to wait, and it is not picked automatically
  const day = await page.evaluate(() => {
    const g = window.__game;
    g.clock.setHour(12);
    const info = g.guide.guideFor("suburbs_alarm");
    return info.steps[0];
  });
  check(`${label}: in daylight the Morning Alarm says to wait for night`, /night|10 PM/i.test(day), day);
  await context.close();
}

// =====================================================================================================
// 4. The tracker: auto pick, distance, completing, the Morning Alarm rule, hint, cycling, the prank book
// =====================================================================================================
if (run(4)) {
  const { context, page } = await open({ skip: true });
  const tracked = () => page.evaluate(() => { const g = window.__game; const t = g.guide.task; return t ? { id: t.id, district: t.district, distance: g.guide.distance, steps: g.guide.steps.length, title: t.title } : null; });
  await sleep(300);
  let t = await tracked();
  check("the tracker picks an unfinished prank of the current neighborhood (the village)", !!t && t.district === "village" && t.distance >= 0, JSON.stringify(t));
  check("the goal panel shows the title, the distance and the steps", await page.evaluate(() => {
    const p = document.querySelector("#guide .goal");
    return getComputedStyle(p).display !== "none" && p.querySelector(".goal-title").textContent === window.__game.guide.task.title && /\d+ m/.test(p.querySelector(".goal-dist").textContent) && p.querySelectorAll(".goal-steps li").length === window.__game.guide.steps.length;
  }));
  check("a marker floats over the target and the minimap shows it", (await page.evaluate(() => document.querySelector(".goal-marker").classList.contains("show") && !!window.__game.minimap.marker)));

  // Distance follows the goose
  const d1 = (await tracked()).distance;
  await page.evaluate(() => { const g = window.__game; g.goose.root.position.x += 12; });
  await sleep(400);
  const d2 = (await tracked()).distance;
  check("the distance is updated when the goose moves", Math.abs(d2 - d1) > 3, `${d1.toFixed(1)} -> ${d2.toFixed(1)}`);

  // Another neighborhood: the nearest unfinished prank there
  await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(84, 0, 33.2); });
  await sleep(500);
  t = await tracked();
  check("entering Downtown makes the tracker pick a Downtown prank (the fire alarm, right here)", t && t.id === "downtown_fireAlarm", JSON.stringify(t));
  const edge = await page.evaluate(() => { const g = window.__game; return { marker: document.querySelector(".goal-marker").className, spot: g.guide.spot && [g.guide.spot.x, g.guide.spot.z] }; });
  check("the fire alarm target is the red box on the tower wall", edge.spot && Math.abs(edge.spot[0] - 86.82) < 0.1 && Math.abs(edge.spot[1] - 33.2) < 0.1, JSON.stringify(edge));

  // Completing it switches to another prank
  await page.evaluate(() => { window.__game.tasks.complete("downtown_fireAlarm"); });
  await sleep(200);
  t = await tracked();
  check("completing the tracked prank switches to another one (not the finished one)", t && t.id !== "downtown_fireAlarm" && t.district === "downtown", JSON.stringify(t));
  const toast = await page.evaluate(() => ({ cls: document.querySelector("#guide .goal").className, text: document.querySelector(".goal-toast").textContent }));
  check("a short 'done' message celebrates it", /celebrate/.test(toast.cls) && /Fire Alarm Goose done/.test(toast.text), JSON.stringify(toast));

  // The marker is an edge arrow when the target is out of view: look away from it
  await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(0, 0, 0); g.guide.track("suburbs_tp"); });
  await sleep(500);
  const cls = await page.evaluate(() => document.querySelector(".goal-marker").className);
  const arrowOk = await page.evaluate(() => {
    const m = document.querySelector(".goal-marker");
    const r = m.getBoundingClientRect();
    return r.x >= -2 && r.y >= -2 && r.x <= innerWidth + 2 && r.y <= innerHeight + 2;
  });
  check("a far target (or one out of view) still has its marker, kept inside the screen", /show/.test(cls) && arrowOk, cls);

  // T cycles, G hints
  await page.evaluate(() => { window.__game.guide.pinned = false; window.__game.goose.root.position.set(0, 0, 0); });
  await sleep(300);
  const before = (await tracked()).id;
  await pressKey(page, "KeyT");
  const after = await tracked();
  check("T picks the next goal of the neighborhood and pins it", after.id !== before && (await page.evaluate(() => window.__game.guide.pinned)), `${before} -> ${after.id}`);
  await sleep(500);
  check("a pinned goal stays when time passes", (await tracked()).id === after.id);
  await pressKey(page, "KeyG");
  const hint = await page.evaluate(() => ({ bubble: document.querySelector(".world-label.speech.hint")?.textContent ?? "", ping: document.querySelector(".goal-marker").classList.contains("ping"), step: window.__game.guide.steps[window.__game.guide.stage] }));
  check("G shows the next step as a speech bubble from the goose and pings the marker", hint.bubble.includes(hint.step) && hint.ping, JSON.stringify(hint));

  // Morning Alarm is not picked in daylight
  await page.evaluate(() => { const g = window.__game; g.clock.setHour(12); g.guide.pinned = false; g.goose.root.position.set(0, 0, 70); });
  await sleep(400);
  t = await tracked();
  check("in daylight the tracker does not pick the Morning Alarm", t && t.id !== "suburbs_alarm" && t.district === "suburbs", JSON.stringify(t));
  await page.evaluate(() => { const g = window.__game; g.clock.setHour(23); g.guide.pinned = false; g.goose.root.position.set(-9, 0, 62); });
  await sleep(500);
  const night = await page.evaluate(() => { const g = window.__game; const i = g.guide.guideFor("suburbs_alarm"); return { spot: i.spot, steps: i.steps }; });
  check("at night the Morning Alarm points at a front door and gives its steps", night.spot && night.steps.length >= 3 && /honk|Honk|H/.test(night.steps.join(" ")), JSON.stringify(night));

  // Track from the prank book
  await page.evaluate(() => { window.__game.guide.pinned = false; window.__game.goose.root.position.set(0, 0, 0); window.__game.flow.pause(); });
  await sleep(200);
  await page.click('.menu.dim.show [data-action="prankbook"]');
  await sleep(200);
  const buttons = await page.evaluate(() => ({ track: document.querySelectorAll(".prankbook-track").length, tracking: document.querySelectorAll(".prankbook-tracking").length }));
  check("the prank book has a Track button for every unfinished prank and marks the tracked one", buttons.tracking === 1 && buttons.track === 35, JSON.stringify(buttons));
  await page.click('[data-track="park_wedding"]');
  await sleep(100);
  const booked = await page.evaluate(() => ({ id: window.__game.guide.trackedId, pinned: window.__game.guide.pinned, mark: document.querySelector('.prankbook-task[data-id="park_wedding"] .prankbook-tracking')?.textContent }));
  check("Track in the prank book makes that prank the goal", booked.id === "park_wedding" && booked.pinned && booked.mark === "Tracking", JSON.stringify(booked));
  await page.click(".prankbook-close");
  await page.click('.menu.dim.show [data-action="resume"]');
  await sleep(500);
  const resumed = await page.evaluate(() => ({ id: window.__game.guide.trackedId, title: document.querySelector("#guide .goal-title").textContent }));
  check("the chosen goal stays after resuming (also far away)", resumed.id === "park_wedding" && /Wedding/.test(resumed.title), JSON.stringify(resumed));
  await context.close();
}

// =====================================================================================================
// 5. Context prompts
// =====================================================================================================
if (run(5))
for (const touch of [false, true]) {
  const { context, page } = await open({ skip: true, touch, viewport: touch ? LANDSCAPE : DESKTOP });
  const label = touch ? "phone" : "desktop";
  const prompt = () => page.evaluate(() => { const g = window.__game; const el = document.querySelector("#guide .prompt"); return { current: g.prompts.current, shown: el.classList.contains("show") && getComputedStyle(el).display !== "none", text: el.textContent, gardener: (() => { const h = g.humans.find((x) => x.name === "gardener"); return [h.state, h.suspicion, h.culled, h.gooseDistance]; })() }; });
  await sleep(400);
  let p = await prompt();
  check(`${label}: at night the first time, a one-time tip tells you Maple Street sleeps`, p.shown && /It's night: Maple Street is asleep/.test(p.text) && /Morning Alarm before 7 AM/.test(p.text), p.text);
  check(`${label}: the tip is remembered in local storage`, (await page.evaluate(() => JSON.parse(localStorage.getItem("goose.tipsSeen")))).includes("night"));
  await page.evaluate(() => { for (const h of window.__game.humans) h.position.set(-90, 0, 90); });
  await sleep(9000); // the tip goes away by itself
  p = await prompt();
  check(`${label}: the tip goes away after a few seconds`, !p.shown, p.text);

  await nextToItem(page, "apple");
  await sleep(400);
  p = await prompt();
  check(`${label}: near an item the prompt says how to grab it`, p.shown && (touch ? /GRAB\s*apple/.test(p.text) : /E\s*Grab apple/.test(p.text)), p.text);
  await pressKey(page, "KeyE");
  await sleep(300);
  p = await prompt();
  check(`${label}: while carrying it says how to drop`, p.shown && (touch ? /GRAB.*drop/i.test(p.text) : /E\s*Drop apple/.test(p.text)), p.text);
  await pressKey(page, "KeyE");
  await page.evaluate(() => window.__game.goose.root.position.set(20, 0, -20));
  await sleep(300);
  p = await prompt();
  check(`${label}: with nothing near, no prompt`, !p.shown, p.text);

  // Somebody chases: Run!
  await page.evaluate(() => { const g = window.__game; const v = g.humans.find((h) => h.name === "vendor"); v.position.set(g.goose.position.x + 4, 0, g.goose.position.z); v.startChase(); });
  await sleep(500);
  p = await prompt();
  check(`${label}: when somebody chases you it says to run, with the right control`, p.shown && (touch ? /Run! Push the stick all the way/.test(p.text) : /Run! Hold Shift/.test(p.text)), p.text);

  // Getting caught the first time: a one-time explanation
  await page.evaluate(() => { const g = window.__game; g.humans.find((h) => h.name === "vendor").calmDown(); g.goose.getCaught(g.goose.position.x + 1, g.goose.position.z); });
  await sleep(400);
  p = await prompt();
  check(`${label}: the first time you are caught it explains what happened`, p.shown && /You got caught/.test(p.text), p.text);
  check(`${label}: that tip is remembered too`, (await page.evaluate(() => JSON.parse(localStorage.getItem("goose.tipsSeen")))).includes("caught"));

  // Suspicion rising (one-time)
  await sleep(3600);
  await page.evaluate(() => { const g = window.__game; const v = g.humans.find((h) => h.name === "gardener"); g.goose.root.position.set(v.position.x, 0, v.position.z - 6); v.suspicion = 0.6; });
  await sleep(500);
  p = await prompt();
  check(`${label}: when someone gets suspicious a tip says to sneak or back off`, p.shown && p.text.includes(`suspicious: sneak (${touch ? "SNEAK" : "C"}) or back off`), JSON.stringify(p));

  // The tips are not shown again after a reload
  await page.reload();
  await page.waitForFunction(() => !!window.__game);
  await sleep(500);
  if (touch) await page.tap('.menu.main [data-action="play"]');
  else await page.click('.menu.main [data-action="play"]');
  await sleep(700);
  p = await prompt();
  check(`${label}: one-time tips do not come back after a reload`, !p.shown || !/night|suspicious|caught/.test(p.text), p.text);
  await context.close();
}

// =====================================================================================================
// 6. Prompts are cheap: a checked ten times a second at most, and they only touch the page on a change
// =====================================================================================================
if (run(6)) {
  const { context, page } = await open({ skip: true });
  await page.evaluate(() => {
    const g = window.__game;
    g.prompts.resetTips();
    window.__mutations = 0;
    new MutationObserver((list) => { window.__mutations += list.length; }).observe(document.querySelector("#guide .prompt"), { attributes: true, childList: true, subtree: true, characterData: true });
    window.__changes = 0;
    g.prompts.onChange.add(() => window.__changes++);
    g.goose.root.position.set(20, 0, -20);
  });
  await sleep(2000);
  await page.evaluate(() => { const g = window.__game; const a = g.items.find((i) => i.name === "apple"); g.goose.root.position.set(a.position.x - 0.8, 0, a.position.z); });
  await sleep(3000);
  const counts = await page.evaluate(() => ({ mutations: window.__mutations, changes: window.__changes }));
  check("a prompt that stays on screen for 3 seconds changes the page only a few times", counts.mutations < 12 && counts.changes < 4, JSON.stringify(counts));
  await context.close();
}

// =====================================================================================================
// 7. How to play from the main menu (desktop and phone)
// =====================================================================================================
if (run(7)) {
  const { context, page } = await open({ play: false });
  await page.click('.menu.main [data-action="howto"]');
  check("How to play opens from the main menu", await visible(page, ".howto.show"));
  await page.screenshot({ path: "/tmp/goose-guide-howto.png" });
  await page.click(".howto-close");
  check("Back closes How to play", !(await visible(page, ".howto.show")));
  await page.click('.menu.main [data-action="howto"]');
  await page.click('.howto [data-action="replay"]');
  await sleep(400);
  check("Replay tutorial from the main menu starts the game with the tutorial", (await page.evaluate(() => window.__game.flow.state)) === "playing" && (await page.evaluate(() => window.__game.tutorial.active)));
  await context.close();
}
for (const [name, viewport] of [["landscape phone", LANDSCAPE], ["portrait phone", PORTRAIT]]) {
  const { context, page } = await open({ play: false, touch: true, viewport });
  await page.tap('.menu.main [data-action="howto"]');
  await sleep(300);
  check(`${name}: How to play opens from the main menu`, await visible(page, ".howto.show"));
  const text = await page.evaluate(() => document.querySelector(".howto-body").textContent);
  check(`${name}: it lists the touch controls (GRAB, HONK, the stick) and not W A S D`, /GRAB/.test(text) && /HONK/.test(text) && /Push the stick all the way/.test(text) && !/Move the mouse/.test(text), text.slice(0, 60));
  const r = await page.evaluate(() => {
    const inside = (el) => { const b = el.getBoundingClientRect(); return b.top >= -1 && b.left >= -1 && b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1; };
    const body = document.querySelector(".howto-body");
    body.scrollTop = 0;
    const first = inside(document.querySelector(".howto-body h3"));
    body.scrollTop = body.scrollHeight;
    const last = inside(document.querySelector(".howto-replay"));
    const overflow = body.scrollWidth > body.clientWidth + 1;
    return { first, last, button: inside(document.querySelector(".howto-close")), scrolls: body.scrollHeight > body.clientHeight, overflow, replay: document.querySelector(".howto-replay").getBoundingClientRect().height };
  });
  check(`${name}: How to play scrolls, its first and last parts and the Back button can be reached`, r.first && r.last && r.button && r.scrolls && !r.overflow && r.replay >= 44, JSON.stringify(r));
  await page.screenshot({ path: `/tmp/goose-guide-howto-${viewport.width}.png` });
  await page.tap(".howto-close");
  await sleep(200);
  check(`${name}: Back closes it`, !(await visible(page, ".howto.show")));
  await context.close();
}

// =====================================================================================================
// 8. Phones: the tutorial card, the goal and everything else do not overlap
// =====================================================================================================
if (run(8))
for (const [name, viewport] of [["landscape phone 844x390", LANDSCAPE], ["portrait phone 390x844", PORTRAIT]]) {
  const { context, page } = await open({ touch: true, viewport });
  const { width: w, height: h } = viewport;
  const key = viewport.width > viewport.height ? "land" : "port";

  check(`${name}: the tutorial card uses the touch words`, /left thumb/.test(await page.evaluate(() => window.__game.tutorial.line)));
  await checkNoOverlap(page, `${name} with the tutorial`, w, h);
  await page.screenshot({ path: `/tmp/goose-guide-${key}-tutorial.png` });

  // Tapping the Next button works with a finger (and the stick underneath does not start)
  const next = await page.locator("#guide .coach-next").boundingBox();
  check(`${name}: Skip and Next are big enough to tap`, next.height >= 36 && next.width >= 60, `${next.width.toFixed(0)}x${next.height.toFixed(0)}`);
  await page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2);
  check(`${name}: tapping Next moves to the next step`, await waitStep(page, 1));

  // Walk through to the grab step: the card names the GRAB button
  for (let i = 0; i < 3; i++) { await page.evaluate(() => window.__game.tutorial.next()); await sleep(1100); }
  const line = await page.evaluate(() => window.__game.tutorial.line);
  check(`${name}: step 5 says to tap GRAB`, /GRAB/.test(line), line);
  await checkNoOverlap(page, `${name} at the grab step (marker on the apple)`, w, h);

  // The goal panel: collapsed line, then expanded
  const goal = await page.locator("#guide .goal-main").boundingBox();
  check(`${name}: the goal is a one-line chip that is a tappable target`, goal.height >= 44 && goal.height < 60, `${goal.width.toFixed(0)}x${goal.height.toFixed(0)}`);
  const hintBtn = await page.locator("#guide .goal-hint").boundingBox();
  check(`${name}: the ? hint button is at least 44 px`, hintBtn.width >= 44 && hintBtn.height >= 44, `${hintBtn.width.toFixed(0)}x${hintBtn.height.toFixed(0)}`);
  await page.touchscreen.tap(hintBtn.x + hintBtn.width / 2, hintBtn.y + hintBtn.height / 2);
  await sleep(300);
  check(`${name}: tapping ? shows the hint bubble and pings the marker`, await page.evaluate(() => !!document.querySelector(".world-label.speech.hint") && document.querySelector(".goal-marker").classList.contains("ping")));
  await tapGoal(page);
  await sleep(300);
  const expanded = await page.evaluate(() => ({ open: document.querySelector("#guide .goal").classList.contains("open"), steps: getComputedStyle(document.querySelector("#guide .goal-steps")).display !== "none" }));
  check(`${name}: tapping the goal opens its steps`, expanded.open && expanded.steps, JSON.stringify(expanded));
  await checkNoOverlap(page, `${name} with the goal open`, w, h);
  const tail = await page.evaluate(() => { const r = document.querySelector("#guide .goal").getBoundingClientRect(); return r.bottom; });
  check(`${name}: the open goal fits on the screen`, tail <= h, `bottom ${tail.toFixed(0)} of ${h}`);
  await page.screenshot({ path: `/tmp/goose-guide-${key}-goal-open.png` });
  // The Next goal button in the open panel
  const before = await page.evaluate(() => window.__game.guide.trackedId);
  const nextGoal = await page.locator("#guide .goal-next").boundingBox();
  await page.touchscreen.tap(nextGoal.x + nextGoal.width / 2, nextGoal.y + nextGoal.height / 2);
  await sleep(300);
  check(`${name}: the Next goal button picks another goal`, (await page.evaluate(() => window.__game.guide.trackedId)) !== before);
  await tapGoal(page); // close the goal again
  await sleep(300);
  check(`${name}: tapping the goal again closes it and the tutorial card is back`, !(await page.evaluate(() => document.querySelector("#guide .goal").classList.contains("open"))) && (await visible(page, "#guide .coach")));

  // Skip the tutorial with a finger, then the layout in other neighborhoods
  const skip = await page.locator("#guide .coach-skip").boundingBox();
  await page.touchscreen.tap(skip.x + skip.width / 2, skip.y + skip.height / 2);
  await sleep(300);
  check(`${name}: tapping Skip tutorial ends it`, !(await page.evaluate(() => window.__game.tutorial.active)));
  await checkNoOverlap(page, `${name} (goal only)`, w, h);

  for (const [district, x, z] of [["Whispering Woods", -70, 10], ["City Zoo", 60, -60], ["Maple Street", 0, 60]]) {
    await tp(page, x, z);
    await sleep(700);
    await checkNoOverlap(page, `${name} in ${district}`, w, h);
  }
  // A prompt bubble and a popup at the same time
  await page.evaluate(() => { const g = window.__game; g.hud.popup("+10 Honk"); g.hud.popup("+50 PRANK!", true); const a = g.items.find((i) => i.name === "apple"); g.goose.root.position.set(a.position.x - 0.8, 0, a.position.z); });
  await sleep(500);
  await checkNoOverlap(page, `${name} with a grab prompt showing`, w, h);
  await page.screenshot({ path: `/tmp/goose-guide-${key}-prompt.png` });

  // The prank chip opens: the goal steps aside, nothing overlaps
  await page.tap(".hud-tasks");
  await sleep(500);
  await checkNoOverlap(page, `${name} with the prank list open`, w, h);
  await context.close();
}

// =====================================================================================================
// 9. Desktop layouts
// =====================================================================================================
if (run(9))
for (const viewport of [{ width: 1280, height: 720 }, { width: 1000, height: 600 }, { width: 900, height: 600 }]) {
  const { context, page } = await open({ viewport });
  await checkNoOverlap(page, `desktop ${viewport.width}x${viewport.height} (tutorial)`, viewport.width, viewport.height);
  await page.evaluate(() => window.__game.tutorial.skip());
  await sleep(300);
  const a = await page.evaluate(() => { const g = window.__game; const x = g.items.find((i) => i.name === "apple"); g.goose.root.position.set(x.position.x - 0.8, 0, x.position.z); });
  void a;
  await sleep(500);
  await checkNoOverlap(page, `desktop ${viewport.width}x${viewport.height} (goal and a prompt)`, viewport.width, viewport.height);
  await context.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
