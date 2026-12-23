import { launch, URL } from "./browser.mjs";

// Tests the on-screen touch controls in an emulated phone (landscape, touch screen).
// Drags are sent with the DevTools protocol, because Playwright's touchscreen can only tap.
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

// ---------- Desktop: no touch controls at all ----------
const desktop = await browser.newPage({ viewport: { width: 1000, height: 600 } });
watch(desktop);
await desktop.goto(URL);
await desktop.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
await desktop.click('.menu.main [data-action="play"]');
await desktop.waitForFunction(() => window.__game.flow.state === "playing");
check("desktop: no touch controls are created", (await desktop.locator(".touch").count()) === 0);
await desktop.close();

// ---------- Phone ----------
const context = await browser.newContext({
  viewport: { width: 844, height: 390 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();
watch(page);
await page.goto(URL);
await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
const cdp = await context.newCDPSession(page);

const touch = (type, points) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })) });
const visible = (selector) => page.locator(selector).first().isVisible();

check("phone: touch mode is detected", await page.evaluate(() => window.__game.menus.input.touchMode));
check("phone: controls are hidden on the main menu", !(await visible(".touch")));
check("phone: key list is hidden in the menu", !(await visible(".menu.main .controls")));
check("phone: touch help is shown in the menu", await visible(".menu.main .touch-help"));

await page.tap('.menu.main [data-action="play"]');
await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
await sleep(400);

check("phone: controls show while playing", await visible(".touch"));
for (const name of ["honk", "jump", "flap", "grab", "sneak", "voice", "pause"]) {
  check(`phone: ${name} button is visible`, await visible(`.touch button.${name}`));
}


// Taps the middle of a button like a real finger would, and reports what is on top at that spot.
const tapButton = async (selector) => {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [x, y]);
  await page.touchscreen.tap(x, y);
  return top;
};

// Buttons must be on screen and must not overlap each other
const boxes = await page.evaluate(() =>
  [...document.querySelectorAll(".touch button")].map((b) => {
    const r = b.getBoundingClientRect();
    return { name: b.className, x: r.x, y: r.y, w: r.width, h: r.height };
  }),
);
const onScreen = boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 844 && b.y + b.h <= 390);
check("phone: every button fits on the screen", onScreen, onScreen ? "" : JSON.stringify(boxes));
let overlap = null;
for (let i = 0; i < boxes.length; i++) {
  for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i];
    const b = boxes[j];
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlap = `${a.name} / ${b.name}`;
  }
}
check("phone: buttons do not overlap", overlap === null, overlap ?? "");

// ---------- Buttons ----------
const count = (eventName) =>
  page.evaluate((e) => {
    window.__count = 0;
    window.__game.goose[e].add(() => window.__count++);
  }, eventName);
const counted = () => page.evaluate(() => window.__count);

await count("onHonk");
check("nothing covers the HONK button", (await tapButton(".touch button.honk")) === "honk");
await sleep(300);
check("HONK button honks", (await counted()) === 1);

await count("onFlap");
check("nothing covers the FLAP button", (await tapButton(".touch button.flap")) === "flap");
await sleep(300);
check("FLAP button flaps", (await counted()) === 1);

await page.evaluate(() => window.__game.goose.root.position.set(0, 0, 4));
await sleep(200);
let maxY = 0;
await tapButton(".touch button.jump");
for (let i = 0; i < 12; i++) {
  maxY = Math.max(maxY, await page.evaluate(() => window.__game.goose.root.position.y));
  await sleep(50);
}
check("JUMP button makes the goose jump", maxY > 0.5, `highest ${maxY.toFixed(2)} m`);
await sleep(1000);

// GRAB: stand next to the apple, facing it (humans moved away so they cannot interfere)
await page.evaluate(() => {
  const g = window.__game;
  for (const h of g.humans) h.position.set(40, 0, -40);
  const apple = g.items.find((i) => i.name === "apple");
  g.goose.root.position.set(apple.position.x - 0.8, 0, apple.position.z);
  g.goose.root.rotation.y = Math.PI / 2;
});
await sleep(300);
await count("onGrab");
await tapButton(".touch button.grab");
await sleep(400);
check("GRAB button grabs a nearby item", (await counted()) === 1);

// ---------- Stick: moves the goose ----------
const pos = () => page.evaluate(() => ({ x: window.__game.goose.root.position.x, z: window.__game.goose.root.position.z }));
const keys = () => page.evaluate(() => ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"].filter((k) => window.__game.menus.input.isDown(k)));
await page.evaluate(() => { window.__game.goose.root.position.set(0, 0, 0); });
await sleep(300);

const before = await pos();
await touch("touchStart", [[120, 250, 1]]);
await touch("touchMove", [[120, 200, 1]]); // push the stick up (50 px = nearly full)
await sleep(100);
check("stick up presses W", (await keys()).includes("KeyW"), JSON.stringify(await keys()));
await sleep(1200);
const after = await pos();
const moved = Math.hypot(after.x - before.x, after.z - before.z);
check("stick moves the goose", moved > 2, `${moved.toFixed(1)} m in 1.3 s`);
check("pushing the stick fully makes the goose run", (await keys()).includes("ShiftLeft"));

await touch("touchMove", [[120, 250, 1]]); // back to the middle
await sleep(100);
check("stick back in the middle releases all keys", (await keys()).length === 0, JSON.stringify(await keys()));
await touch("touchEnd", []);
await sleep(300);
check("stick vanishes when the finger lifts", !(await visible(".touch .stick.active")));

// A short push (inside the dead zone) must not move the goose
await touch("touchStart", [[120, 250, 2]]);
await touch("touchMove", [[120, 245, 2]]);
await sleep(100);
check("a tiny push is ignored (dead zone)", (await keys()).length === 0);
await touch("touchEnd", []);

// Left + right sideways
await touch("touchStart", [[120, 250, 3]]);
await touch("touchMove", [[170, 250, 3]]);
await sleep(100);
check("stick right presses D", (await keys()).includes("KeyD"));
await touch("touchEnd", []);
await sleep(200);
check("lifting the finger releases the keys", (await keys()).length === 0);

// ---------- Look: dragging on the right side turns the camera ----------
const alpha = () => page.evaluate(() => window.__game.scene.activeCamera.alpha);
const a0 = await alpha();
await touch("touchStart", [[500, 150, 4]]);
for (let i = 1; i <= 8; i++) await touch("touchMove", [[500 + i * 15, 150, 4]]);
await touch("touchEnd", []);
await sleep(300);
const a1 = await alpha();
check("dragging on the right side turns the camera", Math.abs(a1 - a0) > 0.05, `${a0.toFixed(2)} -> ${a1.toFixed(2)}`);

// Both thumbs at once: move and look together
const p0 = await pos();
await touch("touchStart", [[120, 250, 5]]);
await touch("touchStart", [[120, 250, 5], [500, 150, 6]]);
await touch("touchMove", [[120, 200, 5], [500, 150, 6]]);
const a2 = await alpha();
for (let i = 1; i <= 6; i++) await touch("touchMove", [[120, 200, 5], [500 + i * 15, 150, 6]]);
await sleep(600);
const p1 = await pos();
const a3 = await alpha();
check("both thumbs at once: moves and looks", Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.5 && Math.abs(a3 - a2) > 0.05);
await touch("touchEnd", []);
await sleep(200);

// ---------- Pause button ----------
await tapButton(".touch button.pause");
await page.waitForFunction(() => window.__game.flow.state === "paused", null, { timeout: 3000 });
check("pause button opens the pause menu", true);
check("touch controls hide while paused", !(await visible(".touch")));
check("no 'click to capture' hint on phones", !(await visible(".hint.show")));
await page.tap('.menu.dim [data-action="resume"]');
await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 3000 });
check("resume brings the controls back", await visible(".touch"));
check("resume works without mouse capture", (await page.evaluate(() => window.__game.flow.state)) === "playing");

// ---------- Performance on the phone-sized view ----------
const fps = await page.evaluate(
  () => new Promise((resolve) => {
    let n = 0;
    const t0 = performance.now();
    const tick = (now) => (now - t0 < 2000 ? (n++, requestAnimationFrame(tick)) : resolve(n / 2));
    requestAnimationFrame(tick);
  }),
);
check("phone view runs at about 60 fps", fps > 50, `${fps.toFixed(1)} fps`);

await page.screenshot({ path: "/tmp/goose-touch.png" });

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
