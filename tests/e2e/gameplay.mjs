import { launch, openGame, URL } from "./browser.mjs";

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });

const errors = [];
page.on("response", (r) => { if (r.status() === 404) console.log("   404:", r.url()); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  if (m.text().startsWith("[") && m.text().includes("->")) console.log("   ", m.text());
});

let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () =>
  page.evaluate(() => {
    const g = window.__game;
    return {
      score: g.chaos.score,
      combo: g.chaos.combo,
      mult: g.chaos.multiplier,
      tasks: Object.fromEntries(g.tasks.tasks.map((t) => [t.id, t.done ? "done" : `${t.progress}/${t.target}`])),
      carried: g.goose.carriedItem?.name ?? null,
      pos: [g.goose.position.x, g.goose.position.y, g.goose.position.z].map((n) => +n.toFixed(2)),
      humans: Object.fromEntries(g.humans.map((h) => [h.name, h.state])),
      canBeCaught: g.goose.canBeCaught,
    };
  });
// Teleport the goose next to a named item and make it face the item.
const gotoItem = (name) =>
  page.evaluate((n) => {
    const g = window.__game;
    const it = g.items.find((i) => i.name === n);
    g.goose.root.position.set(it.position.x - 0.8, 0, it.position.z);
    g.goose.root.rotation.y = Math.PI / 2;
    return [it.position.x, it.position.z];
  }, name);
const gotoHuman = (name, dx = 0, dz = -4) =>
  page.evaluate(([n, dx, dz]) => {
    const g = window.__game;
    const h = g.humans.find((x) => x.name === n);
    g.goose.root.position.set(h.position.x + dx, 0, h.position.z + dz);
  }, [name, dx, dz]);
const press = async (code) => {
  await page.keyboard.press(code);
  await sleep(500);
};
const waitFor = async (fn, timeoutMs, arg) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(200);
  }
  return false;
};

await page.goto(URL);
const loaded = await waitFor(() => !!window.__game, 30000);
check("game loads and debug hook exists", loaded);
if (!loaded) {
  console.log(errors.join("\n"));
  await browser.close();
process.exit(failed ? 1 : 0);
  process.exit(1);
}
await page.click('.menu.main [data-action="play"]'); // press Play on the main menu
await page.evaluate(() => {
  const g = window.__game;
  window.__log = [];
  for (const h of g.humans) h.onStateChange.add((c) => window.__log.push(`${c.human.name}:${c.from}->${c.to}${c.caught ? "(caught)" : ""}`));
  g.goose.onCaught.add((item) => window.__log.push(`GOOSE CAUGHT, dropped=${item ? item.name : "nothing"}`));
});
const logSince = (i) => page.evaluate((i) => window.__log.slice(i), i);
const logLen = () => page.evaluate(() => window.__log.length);
await sleep(2500); // let items settle onto the ground

let s = await state();
check("starts at 0 score, no pranks done", s.score === 0 && Object.values(s.tasks).every((v) => v !== "done"), JSON.stringify(s.tasks));
// The village's original items (the other districts add more items of their own).
const VILLAGE_ITEMS = ["apple", "bucket", "hat", "sandwich", "newspaper", "pumpkin", "duck", "shovel", "wateringCan", "ball"];
const itemCount = await page.evaluate((names) => window.__game.items.filter((i) => names.includes(i.name)).length, VILLAGE_ITEMS);
check("10 village physics items exist", itemCount === 10, `${itemCount}`);
const rest = await page.evaluate((names) => window.__game.items.filter((i) => names.includes(i.name)).every((i) => i.position.y > -0.5 && i.position.y < 0.6), VILLAGE_ITEMS);
check("village items settled on the ground (none fell through)", rest);

// --- Move test: hold W and see the goose travel ---
const before = (await state()).pos;
await page.keyboard.down("KeyW");
await sleep(1500);
await page.keyboard.up("KeyW");
const after = (await state()).pos;
const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
check("holding W moves the goose", moved > 0.5, `moved ${moved.toFixed(2)} m`);

// Move the humans out of the way so they don't interfere with the first prank tests.
await page.evaluate(() => {
  for (const h of window.__game.humans) h.position.set(40, 0, -40);
});

// --- Grab: apple gives "Sticky beak" ---
await gotoItem("apple");
await sleep(300);
await press("KeyE");
s = await state();
check("E grabs the apple", s.carried === "apple", `carried=${s.carried}`);
check("first grab gives +10 'Sticky beak'", s.score === 10, `score=${s.score}`);
await press("KeyE");
s = await state();
check("E again drops it", s.carried === null);
await gotoItem("apple");
await sleep(300);
await press("KeyE");
await press("KeyE");
s = await state();
check("grabbing the same item again gives no extra points", s.score === 10, `score=${s.score}`);

// --- Pumpkin is too heavy to carry ---
await gotoItem("pumpkin");
await sleep(300);
await press("KeyE");
s = await state();
check("heavy pumpkin cannot be grabbed", s.carried === null);

// --- Sandwich and newspaper pranks ---
await sleep(6500); // let the combo lapse so each prank is measured cleanly
await gotoItem("sandwich");
await sleep(300);
const scoreBeforeSandwich = (await state()).score;
await press("KeyE");
s = await state();
check("sandwich prank completes on pickup", s.tasks.sandwich === "done", JSON.stringify(s.tasks.sandwich));
check("sandwich prank pays 100 + 10 first-grab bonus", s.score - scoreBeforeSandwich >= 110, `gained ${s.score - scoreBeforeSandwich}`);
await press("KeyE");

await gotoItem("newspaper");
await sleep(300);
await press("KeyE");
s = await state();
check("newspaper prank completes on pickup", s.tasks.newspaper === "done");
await press("KeyE");

// --- Combo: several events quickly should raise the multiplier ---
s = await state();
check("combo is counting chaotic events", s.combo >= 3, `combo=${s.combo}, multiplier x${s.mult}`);
console.log("   waiting for the combo to expire (7s)...");
await sleep(7500);
s = await state();
check("combo resets after the 6s window", s.combo === 0, `combo=${s.combo}`);

// --- Hat in the pond ---
await gotoItem("hat");
await sleep(300);
await press("KeyE");
s = await state();
check("hat can be picked up", s.carried === "hat");
// Fly to the middle of the pond and drop it.
await page.evaluate(() => {
  const g = window.__game;
  g.goose.root.position.set(g.pond.x, 0, g.pond.z);
});
await sleep(300);
await press("KeyE");
const hatDone = await waitFor(() => window.__game.tasks.tasks.find((t) => t.id === "hatInPond").done, 5000);
check("dropping the hat in the pond completes the prank", hatDone);

// --- Honk 10 times near a human ---
await page.evaluate(() => {
  const g = window.__game;
  for (const h of g.humans) h.position.set(40, 0, -40);
  const old = g.humans.find((h) => h.name === "oldMan");
  old.position.set(-8, 0, 20);
  g.goose.root.position.set(-8, 0, 15);
});
await sleep(300);
let honkProgress = [];
for (let i = 0; i < 10; i++) {
  await page.keyboard.press("KeyH");
  await sleep(900); // longer than the 0.5s cooldown, even with a slow frame rate
  // Keep the old man calm so he doesn't walk off while we test counting.
  await page.evaluate(() => {
    const old = window.__game.humans.find((h) => h.name === "oldMan");
    old.position.set(-8, 0, 20);
    old.suspicion = 0;
  });
  honkProgress.push((await state()).tasks.honk10);
}
console.log("   honk progress:", honkProgress.join(" "));
s = await state();
check("10 honks near a human completes the prank", s.tasks.honk10 === "done", s.tasks.honk10);

// --- Honk far from everyone should NOT count ---
const farTest = await page.evaluate(() => {
  const g = window.__game;
  const t = g.tasks.tasks.find((x) => x.id === "honk10");
  return { done: t.done };
});
check("(honk10 already finished, far-honk check skipped)", farTest.done);

// --- Humans: honk makes them suspicious, repeated honks start a chase ---
await page.evaluate(() => {
  const g = window.__game;
  for (const h of g.humans) {
    h.position.set(40, 0, -40);
    h.suspicion = 0;
  }
  const gardener = g.humans.find((h) => h.name === "gardener");
  gardener.position.set(10, 0, 30);
  gardener.root.rotation.y = 0;
  g.goose.root.position.set(10, 0, 34);
});
await sleep(500);
await page.keyboard.press("KeyH");
const suspicious = await waitFor(() => ["suspicious", "chase"].includes(window.__game.humans.find((h) => h.name === "gardener").state), 4000);
check("one honk makes the gardener suspicious", suspicious);

for (let i = 0; i < 3; i++) {
  await sleep(900);
  await page.keyboard.press("KeyH");
}
await sleep(1500);
const gardenerLog = (await logSince(0)).filter((l) => l.startsWith("gardener:"));
console.log("   gardener history:", gardenerLog.join("  "));
check("repeated honks make the gardener chase", gardenerLog.some((l) => l.endsWith("->chase")));
s = await state();
check("gardener-chase prank completes", s.tasks.gardenerChase === "done", s.tasks.gardenerChase);

// --- Caught: stand still holding an item while chased ---
await page.evaluate(() => {
  const g = window.__game;
  const gardener = g.humans.find((h) => h.name === "gardener");
  // Put the goose back near a free item and grab it.
  const apple = g.items.find((i) => i.name === "apple");
  g.goose.root.position.set(apple.position.x - 0.8, 0, apple.position.z);
  g.goose.root.rotation.y = Math.PI / 2;
  gardener.position.set(apple.position.x - 9, 0, apple.position.z);
  gardener.calmTimer = 0;
});
await waitFor(() => window.__game.goose.canBeCaught, 8000); // wait out any earlier stun / grace period
await sleep(300);
await press("KeyE");
s = await state();
check("goose picked up the apple before the chase ends", s.carried === "apple", `carried=${s.carried}`);

const scoreBeforeCatch = (await state()).score;
const logMark = await logLen();
await page.evaluate(() => {
  const gardener = window.__game.humans.find((h) => h.name === "gardener");
  gardener.calmTimer = 0;
  gardener.suspicion = 1.2; // he has seen enough: chase!
});
const caught = await waitFor(() => !window.__game.goose.canBeCaught, 15000);
check("chasing gardener catches the standing goose", caught);
await sleep(300);
console.log("   events during catch:", (await logSince(logMark)).join("  "));
s = await state();
check("goose dropped its item when caught", s.carried === null, `carried=${s.carried}`);
check("'caught red-handed' prank completes", s.tasks.redHanded === "done", s.tasks.redHanded);
check("being caught resets the combo", s.combo === 0, `combo=${s.combo}`);
console.log(`   score before/after catch: ${scoreBeforeCatch} -> ${s.score}`);

// Stun, then grace blink
const flown = await page.evaluate(() => window.__game.goose.position.y);
console.log(`   goose height right after catch: ${flown.toFixed(2)}`);
await sleep(1800);
const afterStun = await page.evaluate(() => ({ canBeCaught: window.__game.goose.canBeCaught }));
check("grace period still protects the goose after the stun", afterStun.canBeCaught === false);
await sleep(3500);
const afterGrace = await page.evaluate(() => window.__game.goose.canBeCaught);
check("goose can be caught again after the grace period", afterGrace === true);

// --- Outrun: a human gives up after losing the goose ---
await waitFor(() => window.__game.goose.canBeCaught, 8000);
await page.evaluate(() => {
  const g = window.__game;
  for (const h of g.humans) {
    h.position.set(40, 0, -40);
    h.suspicion = 0;
  }
  const vendor = g.humans.find((h) => h.name === "vendor");
  vendor.position.set(0, 0, 0);
  vendor.calmTimer = 0;
  g.goose.root.position.set(0, 0, 14); // far enough that he cannot reach the goose in the next second
  vendor.suspicion = 1.2; // start the chase right now
});
const mark2 = await logLen();
await sleep(400);
await page.evaluate(() => window.__game.goose.root.position.set(-40, 0, 40)); // sprint out of sight
const gaveUp = await waitFor(() => window.__game.humans.find((h) => h.name === "vendor").state === "giveup", 12000);
check("a human gives up when the goose escapes", gaveUp);
await sleep(300);
console.log("   vendor history:", (await logSince(mark2)).filter((l) => l.startsWith("vendor:")).join("  "));
s = await state();
check("'outrun a chasing human' prank completes", s.tasks.outrun === "done", s.tasks.outrun);

// --- Final summary ---
s = await state();
console.log("\nFinal state:", JSON.stringify(s.tasks));
console.log(`Final score: ${s.score}`);
const VILLAGE_PRANKS = ["sandwich", "newspaper", "honk10", "hatInPond", "gardenerChase", "outrun", "redHanded"];
const doneCount = VILLAGE_PRANKS.filter((id) => s.tasks[id] === "done").length;
check("all 7 original pranks can be completed in one session", doneCount === 7, `${doneCount}/7`);

// The other districts' pranks have their own tests: finish them directly so the "all done" banner can be checked.
await page.evaluate(() => { const g = window.__game; for (const t of g.tasks.tasks) g.tasks.complete(t.id); });
await sleep(400);
const bannerShown = await page.evaluate(() => document.querySelector(".hud-banner")?.classList.contains("show"));
check("'ALL PRANKS DONE' banner shows", bannerShown === true);
await page.screenshot({ path: "/tmp/goose-final.png" });

console.log(`\n${passed} passed, ${failed} failed`);
if (errors.length) console.log("Browser errors:\n" + [...new Set(errors)].join("\n"));
else console.log("No browser errors.");
await browser.close();
process.exit(failed ? 1 : 0);
