import { launch, openGame } from "./browser.mjs";

const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const errors = [];
const page = await openGame(browser, { play: false, viewport: { width: 1100, height: 650 } });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

const visible = (selector) => page.evaluate((s) => {
  const el = document.querySelector(s);
  return !!el && getComputedStyle(el).display !== "none";
}, selector);
const gooseZ = () => page.evaluate(() => window.__game.goose.root.position.z);
const gameTime = () => page.evaluate(() => window.__game.flow.stats.time);

// ---------- Main menu ----------
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__game);
await sleep(800);
check("game starts on the main menu", (await page.evaluate(() => window.__game.flow.state)) === "menu");
check("main menu is visible", await visible(".menu.main"));
check("HUD is hidden behind the main menu", !(await visible("#hud")));
check("pause and results screens are hidden", !(await visible(".menu.dim")));

const camBefore = await page.evaluate(() => window.__game.scene.activeCamera.alpha);
await sleep(1000);
const camAfter = await page.evaluate(() => window.__game.scene.activeCamera.alpha);
check("camera slowly circles the village behind the menu", Math.abs(camAfter - camBefore) > 0.05, `turned ${(camAfter - camBefore).toFixed(2)} rad`);

const z0 = await gooseZ();
await page.keyboard.down("KeyW");
await sleep(800);
await page.keyboard.up("KeyW");
check("goose cannot be moved while on the main menu", Math.abs((await gooseZ()) - z0) < 0.01);
await page.screenshot({ path: "/tmp/goose-menu-main.png" });

// ---------- Sound toggle ----------
const soundLabel = () => page.textContent('.menu.main [data-action="sound"]');
check("sound button starts as 'on'", (await soundLabel()) === "Sound: on");
await page.click('.menu.main [data-action="sound"]');
check("sound button switches to 'off'", (await soundLabel()) === "Sound: off");
check("sound choice is remembered", (await page.evaluate(() => localStorage.getItem("goose.muted"))) === "1");
await page.click('.menu.main [data-action="sound"]');

// ---------- Play ----------
await page.click('.menu.main [data-action="play"]');
await sleep(300);
check("Play starts the game", (await page.evaluate(() => window.__game.flow.state)) === "playing");
check("main menu closes", !(await visible(".menu.main")));
check("HUD appears", await visible("#hud"));

const z1 = await gooseZ();
await page.keyboard.down("KeyW");
await sleep(1000);
await page.keyboard.up("KeyW");
check("goose moves while playing", Math.abs((await gooseZ()) - z1) > 0.5);

// ---------- Pause ----------
await page.keyboard.press("KeyP");
await sleep(300);
check("P opens the pause menu", (await page.evaluate(() => window.__game.flow.state)) === "paused" && (await visible(".menu.dim")));
const tPause = await gameTime();
const zPause = await gooseZ();
await page.keyboard.down("KeyW");
await sleep(1200);
await page.keyboard.up("KeyW");
check("goose is frozen while paused", Math.abs((await gooseZ()) - zPause) < 0.01);
check("game timer stops while paused", Math.abs((await gameTime()) - tPause) < 0.05);

check("pause menu has Resume, Sound and Restart", (await page.$$(".menu.dim button")).length >= 3);
await page.screenshot({ path: "/tmp/goose-menu-pause.png" });

await page.click('.menu.dim [data-action="resume"]');
await sleep(300);
check("Resume continues the game", (await page.evaluate(() => window.__game.flow.state)) === "playing" && !(await visible(".menu.dim")));
const zr = await gooseZ();
await page.keyboard.down("KeyW");
await sleep(800);
await page.keyboard.up("KeyW");
check("goose moves again after resume", Math.abs((await gooseZ()) - zr) > 0.3);

// Pausing again via Escape
await page.keyboard.press("Escape");
await sleep(300);
check("Esc also opens the pause menu", (await page.evaluate(() => window.__game.flow.state)) === "paused");
await page.click('.menu.dim [data-action="resume"]');
await sleep(300);

// ---------- Level complete ----------
// Finish every prank directly, so the results screen can be checked.
await page.evaluate(() => {
  const g = window.__game;
  for (const t of g.tasks.tasks) g.tasks.progress(t.id, t.target);
});
await sleep(300);
check("banner shows when all pranks are done", await page.evaluate(() => document.querySelector(".hud-banner")?.classList.contains("show")));
check("results screen waits a moment for the banner", (await page.evaluate(() => window.__game.flow.state)) === "playing");
// (The wait is game time, which runs behind the wall clock on a busy machine.)
await page.waitForFunction(() => window.__game.flow.state !== "playing", null, { timeout: 30000 }).catch(() => {});
await sleep(300);
// Finishing every prank is a completion ending now (see tests/e2e/endings.mjs): the game stops and offers to watch it.
check("the completion ending is offered after the banner", (await page.evaluate(() => window.__game.flow.state)) === "offer" && (await visible(".ending-offer.show")));
await page.keyboard.press("Enter"); // Watch ending
await page.waitForFunction(() => window.__game.flow.state === "ending", null, { timeout: 30000 }).catch(() => {});
await sleep(900);
await page.keyboard.press("Space"); // skip the ending scene
await page.waitForFunction(() => window.__game.flow.state === "complete", null, { timeout: 30000 }).catch(() => {});
await sleep(500);
check("results screen opens", (await page.evaluate(() => window.__game.flow.state)) === "complete" && (await visible(".menu.dim.show")));
const resultsText = await page.textContent(".menu.dim [data-id=\"results\"]");
const score = await page.evaluate(() => window.__game.chaos.score);
check("the old banner is hidden once the results screen is open", !(await page.evaluate(() => document.querySelector(".hud-banner").classList.contains("show"))));
check("results show the final score", resultsText.includes(String(score)), `score ${score}`);
const taskCount = await page.evaluate(() => window.__game.tasks.tasks.length);
check("results show every prank done", resultsText.includes(`${taskCount} / ${taskCount}`), `${taskCount} pranks`);
check("results show prank points and the best chain", resultsText.includes("Prank points") && resultsText.includes("Best prank chain"));
check("a new best score is announced", resultsText.includes("New best score"));
check("best score is saved", (await page.evaluate(() => localStorage.getItem("goose.best"))) === String(score));
await page.screenshot({ path: "/tmp/goose-menu-complete.png" });

// ---------- Restart ----------
await Promise.all([page.waitForNavigation(), page.click('.menu.dim.show [data-action="restart"]')]);
await page.waitForFunction(() => !!window.__game);
await sleep(500);
check("Play again returns to a fresh main menu", (await page.evaluate(() => window.__game.flow.state)) === "menu" && (await page.evaluate(() => window.__game.chaos.score)) === 0);
check("main menu shows the saved best score", (await page.textContent('.menu.main [data-id="best"]')).includes(String(score)));

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
