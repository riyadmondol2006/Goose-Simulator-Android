import { launch, openGame, URL } from "./browser.mjs";

// Tests of the new goose mechanics: long honk, honk voices, stealth, NPC meters, prank chain,
// progression and cosmetics, the wardrobe, the minimap, district banners and the prank book.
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

const page = await openGame(browser, { play: false });
watch(page);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__game);
await page.click('.menu.main [data-action="play"]');
await page.waitForFunction(() => window.__game.flow.state === "playing");

const waitFor = async (fn, timeoutMs, arg) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  return false;
};
const popups = () => page.evaluate(() => [...document.querySelectorAll(".hud-popup")].map((e) => e.textContent));

// Park every person far away (more than 70 m away they are not updated, so they stay put).
const parkHumans = () => page.evaluate(() => {
  for (const h of window.__game.humans) { h.position.set(-100, 0, 100); h.suspicion = 0; h.anger = 0; }
  window.__game.goose.root.position.set(10, 0, 0);
});
await parkHumans();
await sleep(300);

// ---------- Honks ----------
await page.evaluate(() => {
  window.__honks = [];
  window.__game.goose.onHonk.add(() => window.__honks.push({ kind: window.__game.goose.honkKind, loud: window.__game.goose.honkLoudness }));
  // The lunge of the head, sampled every frame for a while.
  window.__sampleLunge = (ms) => new Promise((resolve) => {
    const head = window.__game.scene.getTransformNodeByName("gooseHead");
    let max = 0;
    const end = performance.now() + ms;
    const tick = () => { max = Math.max(max, head.position.z); performance.now() < end ? requestAnimationFrame(tick) : resolve(max); };
    tick();
  });
});

// A person 30 m away: a short honk (heard up to 22 m) is not heard, a long honk (44 m) is.
const placeListener = () => page.evaluate(() => {
  const g = window.__game;
  const h = g.humans.find((x) => x.name === "oldMan");
  h.position.set(g.goose.position.x, 0, g.goose.position.z + 30);
  h.suspicion = 0;
  return h.name;
});
await placeListener();
let lungePromise = page.evaluate(() => window.__sampleLunge(700));
await page.keyboard.press("KeyH");
const shortLunge = await lungePromise;
await sleep(200);
let honks = await page.evaluate(() => window.__honks);
check("a tap makes one short honk right away", honks.length === 1 && honks[0].kind === "short" && honks[0].loud === 1, JSON.stringify(honks));
check("a person 30 m away does not hear a short honk", (await page.evaluate(() => window.__game.humans.find((h) => h.name === "oldMan").suspicion)) === 0);

await page.evaluate(() => { window.__honks.length = 0; });
await sleep(900);
await placeListener();
lungePromise = page.evaluate(() => window.__sampleLunge(1800));
await page.keyboard.down("KeyH");
const gotLong = await waitFor(() => window.__honks.some((h) => h.kind === "long"), 8000);
await page.keyboard.up("KeyH");
// Its own cooldown: holding again right away does not make another long honk.
const firstLongs = (await page.evaluate(() => window.__honks.filter((h) => h.kind === "long").length));
await page.keyboard.down("KeyH");
await sleep(1100);
await page.keyboard.up("KeyH");
const secondLongs = (await page.evaluate(() => window.__honks.filter((h) => h.kind === "long").length));
const longLunge = await lungePromise;
honks = await page.evaluate(() => window.__honks);
check("holding H makes a short honk, then a long one", gotLong && honks[0].kind === "short" && honks.some((h) => h.kind === "long"), JSON.stringify(honks));
const longHonk = honks.find((h) => h.kind === "long");
check("the long honk has loudness 2 (set before onHonk fires)", longHonk?.loud === 2, JSON.stringify(longHonk));
check("a person 30 m away hears the long honk", (await page.evaluate(() => window.__game.humans.find((h) => h.name === "oldMan").suspicion)) > 0.1);
check("the long honk lunges further than the short one", longLunge > shortLunge * 1.4, `${shortLunge.toFixed(2)} -> ${longLunge.toFixed(2)}`);

check("a long honk has its own cooldown (1.5 s)", firstLongs === 1 && secondLongs === 1, `${firstLongs} -> ${secondLongs}`);

// All voices can be played (short and long) without errors.
const voiceOk = await page.evaluate(() => {
  try {
    for (const v of ["classic", "squeaky", "deep", "kazoo"]) { window.__game.audio.playHonk(v, false); window.__game.audio.playHonk(v, true); }
    const a = window.__game.audio;
    a.playSplash(); a.playCrash(); a.playAlarmBell(1); a.stopAlarmBell(); a.playGasp(); a.playPaperRip(); a.playCarHorn(); a.playUnlock(); a.playPrankComplete();
    return true;
  } catch (e) { return String(e); }
});
check("every honk voice and every district sound plays without errors", voiceOk === true, String(voiceOk));

// ---------- Honk voices (Q) ----------
await page.evaluate(() => { for (const h of window.__game.humans) { h.suspicion = 0; } });
const voice = () => page.evaluate(() => window.__game.cosmetics.voice);
check("the classic voice is selected at the start", (await voice()) === "classic");
await page.keyboard.press("KeyQ");
await sleep(300);
check("Q with only one voice unlocked keeps the classic voice", (await voice()) === "classic");
await page.evaluate(() => {
  const p = window.__game.progression;
  p.totalPranks = 7; // squeaky (3 pranks) and deep (7) are unlocked, kazoo (10) is not
  p.onChange.notifyObservers();
});
check("unlocking shows a popup", (await popups()).some((t) => t.startsWith("Unlocked:")), (await popups()).join(" | "));
const seen = [];
for (let i = 0; i < 4; i++) {
  await page.keyboard.press("KeyQ");
  await sleep(250);
  seen.push(await voice());
}
check("Q cycles only through unlocked voices", seen.join(",") === "squeaky,deep,classic,squeaky", seen.join(","));
check("Q shows 'Honk voice: Squeaky'", (await popups()).some((t) => t === "Honk voice: Squeaky"), (await popups()).join(" | "));
check("the selected voice is saved", (await page.evaluate(() => JSON.parse(localStorage.getItem("goose.cosmetics")).voice)) === "squeaky");
await page.evaluate(() => window.__game.cosmetics.select("voice", "classic"));

// ---------- Stealth ----------
const sneak = () => page.evaluate(() => ({ stealth: window.__game.goose.stealth, scale: window.__game.goose.detectionScale }));
await parkHumans();
await sleep(200);
const stepArgs = [];
await page.evaluate(() => {
  window.__steps = [];
  const audio = window.__game.audio;
  const original = audio.playStep.bind(audio);
  audio.playStep = (running, paved, quiet) => { window.__steps.push(!!quiet); original(running, paved, quiet); };
});
await page.keyboard.press("KeyC");
await sleep(500);
let st = await sneak();
check("C starts sneaking (detectionScale 0.5)", st.stealth && st.scale === 0.5, JSON.stringify(st));
check("the HUD shows a SNEAKING tag", await page.evaluate(() => { const e = document.querySelector(".hud-sneak"); return !!e && getComputedStyle(e).display !== "none" && e.textContent.includes("SNEAKING"); }));
const crouch = await page.evaluate(() => ({
  amount: window.__game.goose.crouchAmount,
  neck: window.__game.scene.getTransformNodeByName("gooseHead").position.z,
  y: window.__game.scene.getTransformNodeByName("gooseStance").position.y,
}));
check("the goose crouches (body lower, neck stretched forward)", crouch.amount > 0.9 && crouch.neck > 0.15 && crouch.y < -0.08, JSON.stringify(crouch));

// Speed: sneaking is slower, and Shift (run) does nothing.
const maxSpeed = async (keys, ms) => {
  await page.evaluate(() => { window.__maxSpeed = 0; window.__speedTimer = setInterval(() => { window.__maxSpeed = Math.max(window.__maxSpeed, window.__game.goose.speed); }, 30); });
  for (const k of keys) await page.keyboard.down(k);
  await sleep(ms);
  for (const k of keys) await page.keyboard.up(k);
  const v = await page.evaluate(() => { clearInterval(window.__speedTimer); return window.__maxSpeed; });
  await sleep(600);
  return v;
};
const sneakSpeed = await maxSpeed(["ShiftLeft", "KeyW"], 1500);
const steps = await page.evaluate(() => window.__steps);
check("sneaking is slow even when holding Shift", sneakSpeed > 1 && sneakSpeed < 2.6, sneakSpeed.toFixed(2));
check("sneaking footsteps are marked quiet", steps.length > 0 && steps.every((q) => q), `${steps.length} steps`);

// A person 10 m in front, looking at a goose that carries something, notices a normal goose but not a sneaking one.
const watchPerson = async () => {
  // The person keeps being put back 10 m in front of the goose, looking at it (they would walk off otherwise).
  let max = 0;
  let last = null;
  for (let i = 0; i < 50; i++) {
    last = await page.evaluate(() => {
      const g = window.__game;
      const h = g.humans.find((x) => x.name === "gardener");
      h.position.set(g.goose.position.x, 0, g.goose.position.z + 10);
      h.root.rotation.y = Math.PI; // faces the goose
      return { s: h.suspicion, state: h.state, carried: g.goose.carriedItem?.name ?? null, calm: h.calmTimer, culled: h.culled };
    });
    max = Math.max(max, last.s);
    await sleep(60);
  }
  watchPerson.last = last;
  return max;
};
await page.evaluate(() => {
  const g = window.__game;
  const apple = g.items.find((i) => i.name === "apple");
  g.goose.root.position.set(apple.position.x - 0.8, 0, apple.position.z);
});
await sleep(300);
await page.keyboard.press("KeyE");
await sleep(300);
check("the goose carries an apple", (await page.evaluate(() => window.__game.goose.carriedItem?.name)) === "apple");
await page.evaluate(() => window.__game.goose.root.position.set(10, 0, 0));
const sneakingSuspicion = await watchPerson();
check("a person 10 m away does not notice a sneaking goose", sneakingSuspicion < 0.05, sneakingSuspicion.toFixed(2));

await page.keyboard.press("KeyC");
await sleep(300);
st = await sneak();
check("C again stops sneaking", !st.stealth && st.scale === 1, JSON.stringify(st));
await page.evaluate(() => { const h = window.__game.humans.find((x) => x.name === "gardener"); h.suspicion = 0; });
const normalSuspicion = await watchPerson();
check("the same person notices a normal goose", normalSuspicion > 0.2, `${normalSuspicion.toFixed(2)} ${JSON.stringify(watchPerson.last)}`);
check("the normal walking speed is higher than the sneaking speed", (await (async () => { await parkHumans(); return maxSpeed(["KeyW"], 1200); })()) > sneakSpeed + 0.8);

// Getting caught or flapping ends sneaking.
await parkHumans();
await page.keyboard.press("KeyC");
await sleep(300);
await page.keyboard.press("KeyF");
await sleep(300);
check("flapping cancels sneaking", !(await sneak()).stealth);
await page.keyboard.press("KeyC");
await sleep(300);
check("sneaking can start again", (await sneak()).stealth);
await sleep(1800);
await page.evaluate(() => window.__game.goose.getCaught(10, 5));
await sleep(300);
check("getting caught cancels sneaking", !(await sneak()).stealth);
await sleep(3500); // stun and grace period
await page.evaluate(() => window.__game.goose.carriedItem && window.__game.goose.onDrop);

// ---------- Meters above people ----------
await parkHumans();
await sleep(200);
await page.evaluate(() => {
  const g = window.__game;
  const h = g.humans.find((x) => x.name === "oldMan");
  h.position.set(g.goose.position.x + 5, 0, g.goose.position.z);
  h.suspicion = 0.9;
  h.anger = 0.6;
});
await sleep(400);
const meter = await page.evaluate(() => {
  const g = window.__game;
  const h = g.humans.find((x) => x.name === "oldMan");
  const el = g.meters.elementOf(h);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return {
    susp: parseFloat(el.querySelector(".suspicion i").style.width),
    anger: parseFloat(el.querySelector(".anger i").style.width),
    angerShown: el.querySelector(".anger").classList.contains("show"),
    onScreen: rect.width > 0 && rect.y > 0 && rect.y < innerHeight,
  };
});
check("a person 5 m away has meters above the head", !!meter && meter.onScreen, JSON.stringify(meter));
check("the suspicion bar follows the suspicion", !!meter && meter.susp > 50, JSON.stringify(meter));
check("the anger bar shows when anger is above zero", !!meter && meter.angerShown && Math.abs(meter.anger - 60) < 8, JSON.stringify(meter));
check("the HUD eye is wide open when someone is suspicious", (await page.evaluate(() => document.querySelector(".hud-eye").dataset.level)) === "open");

await page.evaluate(() => { const h = window.__game.humans.find((x) => x.name === "oldMan"); h.suspicion = 0.2; h.anger = 0; });
await sleep(500);
const meter2 = await page.evaluate(() => {
  const g = window.__game;
  const el = g.meters.elementOf(g.humans.find((x) => x.name === "oldMan"));
  return { susp: parseFloat(el.querySelector(".suspicion i").style.width), angerShown: el.querySelector(".anger").classList.contains("show") };
});
check("the meters update (suspicion falls, anger bar hides)", meter2.susp < 40 && !meter2.angerShown, JSON.stringify(meter2));
check("the HUD eye is closed or half open for a calm person", ["closed", "half"].includes(await page.evaluate(() => document.querySelector(".hud-eye").dataset.level)));

await page.evaluate(() => { const g = window.__game; g.humans.find((x) => x.name === "oldMan").position.set(g.goose.position.x + 30, 0, g.goose.position.z); });
await sleep(400);
check("a person 30 m away has no meters", (await page.evaluate(() => { const g = window.__game; return g.meters.elementOf(g.humans.find((x) => x.name === "oldMan")); })) === null);
check("the meter elements are removed from the page", (await page.evaluate(() => document.querySelectorAll(".npc-meter").length)) === (await page.evaluate(() => window.__game.meters.visibleCount)));

// ---------- Prank chain ----------
await parkHumans();
// Start from a clean slate (other prank modules may have finished pranks while the goose was teleporting about).
await page.evaluate(() => { const c = window.__game.chaos; c.chain = 0; c.chainTimer = 0; c.bestChain = 0; c.pranksDone = 0; c.prankPoints = 0; });
const undone = await page.evaluate(() => window.__game.tasks.tasks.filter((t) => !t.done && t.district === "village").map((t) => ({ id: t.id, points: t.points })));
check("there are village pranks left to chain", undone.length >= 4, undone.map((t) => t.id).join(","));
const total0 = await page.evaluate(() => window.__game.progression.totalPranks);
const complete = (id) => page.evaluate((i) => window.__game.tasks.complete(i), id);
await complete(undone[0].id);
check("the first prank starts a chain of 1 (no bonus)", (await page.evaluate(() => window.__game.chaos.chain)) === 1 && !(await popups()).some((t) => t.startsWith("Prank chain")));
await complete(undone[1].id);
const chain2 = await page.evaluate(() => ({ chain: window.__game.chaos.chain, pp: window.__game.chaos.prankPoints }));
check("the second prank within 45 s raises the chain to 2", chain2.chain === 2 && chain2.pp === undone[0].points + undone[1].points + 50, JSON.stringify(chain2));
check("the popup says 'Prank chain x2!'", (await popups()).some((t) => t.startsWith("Prank chain x2!")), (await popups()).join(" | "));
await sleep(200);
check("the HUD shows the chain", await page.evaluate(() => { const e = document.querySelector(".hud-chain"); return getComputedStyle(e).display !== "none" && e.textContent.includes("x2"); }));
await complete(undone[2].id);
const chain3 = await page.evaluate(() => ({ chain: window.__game.chaos.chain, best: window.__game.chaos.bestChain, done: window.__game.chaos.pranksDone, pp: window.__game.chaos.prankPoints }));
check("the third prank gives chain x3 and the bonus is 50 x (chain - 1)", chain3.chain === 3 && chain3.best === 3 && chain3.done === 3 && chain3.pp === undone[0].points + undone[1].points + undone[2].points + 50 + 100, JSON.stringify(chain3));
check("the popup says 'Prank chain x3!'", (await popups()).some((t) => t.startsWith("Prank chain x3!")));
await page.evaluate(() => { window.__game.chaos.chainTimer = 0.05; }); // pretend 45 seconds passed
await sleep(400);
check("the chain ends after 45 s without a prank", (await page.evaluate(() => window.__game.chaos.chain)) === 0);
await complete(undone[3].id);
check("a prank after the chain ended starts a new chain at 1", (await page.evaluate(() => window.__game.chaos.chain)) === 1 && (await page.evaluate(() => window.__game.chaos.bestChain)) === 3);

// ---------- Progression ----------
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("goose.progress")));
check("every finished prank counts in the saved progress", saved.totalPranks === total0 + 4, `${total0} -> ${saved.totalPranks}`);
await page.reload();
await page.waitForFunction(() => !!window.__game);
const reloaded = await page.evaluate(() => ({ total: window.__game.progression.totalPranks, best: window.__game.progression.bestScore }));
check("progression persists across a reload", reloaded.total === total0 + 4 && reloaded.best > 0, JSON.stringify(reloaded));

// ---------- Cosmetics (from a clean save) ----------
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__game);
await page.click('.menu.main [data-action="play"]');
await page.waitForFunction(() => window.__game.flow.state === "playing");
await parkHumans();
const grey = await page.evaluate(() => {
  const g = window.__game;
  const color = () => g.goose.bodyMaterial.diffuseColor.r;
  const before = color();
  const ok = g.cosmetics.select("skin", "grey");
  return { ok, before, after: color(), unlocked: g.cosmetics.isUnlocked("skin", "grey") };
});
check("a locked skin cannot be selected", !grey.ok && !grey.unlocked && grey.before === grey.after, JSON.stringify(grey));
await page.evaluate(() => { const p = window.__game.progression; for (let i = 0; i < 5; i++) p.addPrank(); }); // grey unlocks at 5 pranks
const grey2 = await page.evaluate(() => {
  const g = window.__game;
  const ok = g.cosmetics.select("skin", "grey");
  return { ok, r: g.goose.bodyMaterial.diffuseColor.r, saved: JSON.parse(localStorage.getItem("goose.cosmetics")).skin };
});
check("an unlocked skin changes the goose color and is saved", grey2.ok && Math.abs(grey2.r - 0.65) < 0.06 && grey2.saved === "grey", JSON.stringify(grey2));
await page.evaluate(() => window.__game.cosmetics.select("hat", "cap"));
const hat = await page.evaluate(() => ({ parts: window.__game.goose.hatAnchor.getChildMeshes().filter((m) => m.name === "hatPart").length }));
check("a cosmetic hat is built from a few meshes on the hat anchor", hat.parts >= 2 && hat.parts <= 8, JSON.stringify(hat));
const worn = await page.evaluate(() => {
  const g = window.__game;
  const enabled = () => g.goose.hatAnchor.getChildMeshes().filter((m) => m.name === "hatPart").every((m) => m.isEnabled());
  const item = g.items.find((i) => i.name === "duck");
  g.goose.root.position.set(item.position.x - 0.8, 0, item.position.z);
  return { item: item.name, before: enabled() };
});
await sleep(300);
await page.keyboard.press("KeyE");
await sleep(300);
const wearResult = await page.evaluate(() => {
  const g = window.__game;
  const parts = () => g.goose.hatAnchor.getChildMeshes().filter((m) => m.name === "hatPart");
  const wore = g.goose.wear();
  const hiddenWhileWorn = parts().every((m) => !m.isEnabled());
  g.goose.takeOff();
  return { wore, hiddenWhileWorn, shownAgain: parts().every((m) => m.isEnabled()) };
});
check("the cosmetic hat hides while an item is worn and comes back", worn.before && wearResult.wore && wearResult.hiddenWhileWorn && wearResult.shownAgain, JSON.stringify(wearResult));
await page.evaluate(() => window.__game.cosmetics.select("hat", "none"));
check("choosing 'no hat' removes the hat meshes", (await page.evaluate(() => window.__game.goose.hatAnchor.getChildMeshes().filter((m) => m.name === "hatPart").length)) === 0);

await page.evaluate(() => window.__game.progression.noteScore(2600));
check("reaching a score unlocks the golden skin and shows a popup", (await page.evaluate(() => window.__game.cosmetics.isUnlocked("skin", "golden"))) && (await popups()).some((t) => t === "Unlocked: Golden goose!"), (await popups()).join(" | "));

// ---------- Minimap ----------
const mm = await page.evaluate(() => {
  const c = document.querySelector(".hud-right .minimap");
  const r = c?.getBoundingClientRect();
  return { exists: !!c, w: r?.width, h: r?.height, top: r?.top, right: innerWidth - (r?.right ?? 0) };
});
check("a minimap of about 150 px sits in the top-right column", mm.exists && Math.abs(mm.w - 150) < 20 && mm.h === mm.w, JSON.stringify(mm));
const clockBox = await page.evaluate(() => { const c = document.querySelector(".hud-clock").getBoundingClientRect(); const m = document.querySelector(".minimap").getBoundingClientRect(); const s = document.querySelector(".hud-score").getBoundingClientRect(); return { clockBelowScore: c.top >= s.bottom - 1, mapBelowClock: m.top >= c.bottom - 1, mapInside: m.bottom < innerHeight }; });
check("the right column is ordered: score, clock, minimap", clockBox.clockBelowScore && clockBox.mapBelowClock && clockBox.mapInside, JSON.stringify(clockBox));
const pixel = await page.evaluate(() => {
  const c = document.querySelector(".minimap");
  const scale = c.width / 240;
  const d = c.getContext("2d").getImageData(Math.round((-30 + 120) * scale), Math.round((120 + 10) * scale), 1, 1).data;
  return [...d].slice(0, 3);
});
check("the minimap draws the village in its district color", pixel.join() === "232,217,168", pixel.join());
const draws0 = await page.evaluate(() => window.__game.minimap.drawCount);
await sleep(2000);
const draws = (await page.evaluate(() => window.__game.minimap.drawCount)) - draws0;
check("the minimap redraws about 10 times a second, not every frame", draws >= 5 && draws <= 26, `${draws} draws in 2 s`);
check("the minimap is small at first", !(await page.evaluate(() => window.__game.minimap.large)));
await page.keyboard.press("KeyM");
await sleep(300);
check("M shows the large map", (await page.evaluate(() => window.__game.minimap.large)) && (await page.evaluate(() => { const e = document.querySelector(".minimap-overlay"); return getComputedStyle(e).display !== "none"; })));
await page.keyboard.press("KeyM");
await sleep(300);
check("M again hides it", !(await page.evaluate(() => window.__game.minimap.large)));
// (While the mouse is captured by the game, real clicks go to the game canvas, so the click is sent to the element itself.)
await page.evaluate(() => document.querySelector(".minimap").click());
await sleep(300);
check("clicking the minimap shows the large map", await page.evaluate(() => window.__game.minimap.large));
await page.screenshot({ path: "/tmp/goose-minimap-large.png" });
await page.evaluate(() => document.querySelector(".minimap-large").click());
await sleep(300);
check("clicking the large map closes it", !(await page.evaluate(() => window.__game.minimap.large)));

// ---------- Neighborhood banner ----------
await parkHumans();
await page.evaluate(() => window.__game.goose.root.position.set(75, 0, 20)); // Downtown
const banner = await waitFor(() => { const e = document.querySelector(".hud-district"); return e.classList.contains("show") && e.textContent.includes("Downtown"); }, 3000);
check("entering Downtown shows 'Now entering Downtown'", banner, await page.evaluate(() => document.querySelector(".hud-district").textContent));
check("the HUD prank list switches to Downtown", (await page.textContent(".hud-title")).includes("DOWNTOWN"));
await page.screenshot({ path: "/tmp/goose-hud-downtown.png" });
const gone = await waitFor(() => !document.querySelector(".hud-district").classList.contains("show"), 4000);
check("the banner goes away after about 2 s", gone);

// ---------- Prank book in the pause menu ----------
await page.evaluate(() => {
  const g = window.__game;
  g.memory.forgetAll();
  g.humans.slice(0, 6).forEach((h, i) => { for (let k = 0; k < 6 - i; k++) g.memory.record(h.name); });
});
await page.keyboard.press("KeyP");
await sleep(300);
await page.click('.menu.dim [data-action="prankbook"]');
await sleep(300);
const book = await page.evaluate(() => {
  const g = window.__game;
  const body = document.querySelector(".prankbook-body");
  return {
    shown: getComputedStyle(document.querySelector(".prankbook")).display !== "none",
    tasks: document.querySelectorAll(".prankbook-task").length,
    total: g.tasks.tasks.length,
    done: document.querySelectorAll(".prankbook-task.done").length,
    doneExpected: g.tasks.tasks.filter((t) => t.done).length,
    hints: [...document.querySelectorAll(".prankbook-task small")].filter((e) => e.textContent.length > 3).length,
    districts: document.querySelectorAll(".prankbook-district h3").length,
    scrollable: getComputedStyle(body).overflowY === "auto" && body.scrollHeight > body.clientHeight,
    wanted: [...document.querySelectorAll(".wanted")].map((e) => e.textContent),
    firstLabel: g.humans[0].label,
  };
});
check("the prank book opens from the pause menu", book.shown);
check("it lists every prank with a done tick", book.tasks === book.total && book.done === book.doneExpected && book.total >= 7, JSON.stringify({ t: book.tasks, total: book.total, done: book.done }));
check("every prank shows its hint, grouped by neighborhood", book.hints === book.total && book.districts >= 2, `${book.hints} hints, ${book.districts} districts`);
check("the prank book scrolls", book.scrollable);
check("'Most wanted by' lists the top 5 people by label", book.wanted.length === 5 && book.wanted[0].includes(book.firstLabel) && book.wanted[0].includes("pranked 6 times") && book.wanted[4].includes("pranked 2 times"), JSON.stringify(book.wanted));
await page.screenshot({ path: "/tmp/goose-prankbook.png" });
await page.click(".prankbook-forget");
await sleep(200);
check("'Forget me' clears the memory", (await page.evaluate(() => window.__game.memory.all().length)) === 0 && (await page.evaluate(() => document.querySelectorAll(".wanted").length)) === 0);
await page.click(".prankbook-close");
await sleep(200);
check("Back closes the prank book", !(await page.evaluate(() => window.__game.prankBook.open)));
await page.click('.menu.dim [data-action="resume"]');
await sleep(300);

// ---------- Results screen ----------
await page.evaluate(() => { const g = window.__game; for (const t of g.tasks.tasks) g.tasks.complete(t.id); });
await sleep(3000);
// The last prank gives a completion ending: watch it (Enter), skip the scene (Space), and the results screen follows.
await waitFor(() => window.__game.flow.state === "offer", 3000);
await page.keyboard.press("Enter");
await sleep(900);
await page.keyboard.press("Space");
const results = await waitFor(() => window.__game.flow.state === "complete", 5000);
check("finishing every prank shows the results screen", results);
const text = await page.textContent('.menu.dim [data-id="results"]');
const stats = await page.evaluate(() => ({ ...window.__game.flow.stats, runs: window.__game.progression.runsFinished, rainbow: window.__game.cosmetics.isUnlocked("skin", "rainbow") }));
check("results show the prank points and the best chain", text.includes("Prank points") && text.includes("Best prank chain") && stats.prankPoints > 0 && stats.bestChain >= 3, JSON.stringify(stats));
check("finishing a run is counted and unlocks the rainbow goose", stats.runs === 1 && stats.rainbow);
await page.screenshot({ path: "/tmp/goose-results.png" });
await page.close();

// ---------- Wardrobe (mouse) ----------
const wpage = await openGame(browser, { play: false });
watch(wpage);
await wpage.evaluate(() => localStorage.clear());
await wpage.reload();
await wpage.waitForFunction(() => !!window.__game);
await sleep(500);
const wardrobeVisible = () => wpage.evaluate(() => getComputedStyle(document.querySelector(".wardrobe")).display !== "none");
await wpage.click('.menu.main [data-action="wardrobe"]');
await sleep(1200);
check("the Wardrobe button opens the wardrobe", await wardrobeVisible());
check("the main menu steps aside while it is open", await wpage.evaluate(() => getComputedStyle(document.querySelector(".menu.main")).display === "none"));
const rows = await wpage.evaluate(() => [...document.querySelectorAll(".wardrobe-row")].map((r) => ({ title: r.querySelector("h3").textContent, tiles: r.querySelectorAll(".wardrobe-tile").length })));
check("it has rows for skins, hats and honk voices", rows.length === 3 && rows[0].tiles === 5 && rows[1].tiles === 7 && rows[2].tiles === 4, JSON.stringify(rows));
const sizes = await wpage.evaluate(() => [...document.querySelectorAll(".wardrobe-tile")].map((t) => { const r = t.getBoundingClientRect(); return Math.min(r.width, r.height); }));
check("every tile is at least 56 px", Math.min(...sizes) >= 56, `smallest ${Math.min(...sizes)}`);
const locked = await wpage.evaluate(() => { const t = document.querySelector('.wardrobe-tile[data-id="grey"]'); return { cls: t.className, sub: t.querySelector(".sub").textContent }; });
check("locked tiles show how to unlock them", locked.cls.includes("locked") && locked.sub.includes("Do 5 pranks"), JSON.stringify(locked));
await wpage.click('.wardrobe-tile[data-id="grey"]');
check("clicking a locked tile does nothing", (await wpage.evaluate(() => window.__game.cosmetics.selected.skin)) === "white");
await wpage.evaluate(() => { const p = window.__game.progression; for (let i = 0; i < 5; i++) p.addPrank(); });
await sleep(200);
await wpage.click('.wardrobe-tile[data-id="grey"]');
const picked = await wpage.evaluate(() => ({ skin: window.__game.cosmetics.selected.skin, r: window.__game.goose.bodyMaterial.diffuseColor.r, cls: document.querySelector('.wardrobe-tile[data-id="grey"]').className }));
check("an unlocked tile is applied to the goose live", picked.skin === "grey" && picked.r < 0.8 && picked.cls.includes("selected"), JSON.stringify(picked));
await wpage.click('.wardrobe-tile[data-id="party"]');
check("a hat tile puts the hat on the goose", (await wpage.evaluate(() => window.__game.goose.hatAnchor.getChildMeshes().filter((m) => m.name === "hatPart").length)) >= 2);
await wpage.screenshot({ path: "/tmp/goose-wardrobe.png" });
await wpage.click(".wardrobe-close");
await sleep(300);
check("Back closes the wardrobe and brings the main menu back", !(await wardrobeVisible()) && (await wpage.evaluate(() => getComputedStyle(document.querySelector(".menu.main")).display !== "none")));
await wpage.reload();
await wpage.waitForFunction(() => !!window.__game);
const restored = await wpage.evaluate(() => ({ skin: window.__game.cosmetics.selected.skin, hat: window.__game.cosmetics.selected.hat, r: window.__game.goose.bodyMaterial.diffuseColor.r }));
check("the saved skin and hat are applied after a reload", restored.skin === "grey" && restored.hat === "party" && restored.r < 0.8, JSON.stringify(restored));
await wpage.close();

// ---------- Wardrobe (touch) ----------
const touchContext = await browser.newContext({ viewport: { width: 820, height: 420 }, hasTouch: true, isMobile: true });
const tpage = await touchContext.newPage();
watch(tpage);
await tpage.goto(URL);
await tpage.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
await tpage.evaluate(() => localStorage.clear());
await tpage.reload();
await tpage.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
await sleep(500);
await tpage.tap('.menu.main [data-action="wardrobe"]');
await sleep(500);
check("the wardrobe opens by touch", await tpage.evaluate(() => getComputedStyle(document.querySelector(".wardrobe")).display !== "none"));
await tpage.evaluate(() => { const p = window.__game.progression; p.noteScore(2500); });
await sleep(200);
await tpage.tap('.wardrobe-tile[data-id="golden"]');
const gold = await tpage.evaluate(() => ({ skin: window.__game.cosmetics.selected.skin, g: window.__game.goose.bodyMaterial.diffuseColor.g }));
check("tapping an unlocked tile selects it by touch", gold.skin === "golden" && gold.g > 0.7, JSON.stringify(gold));
await tpage.tap('.wardrobe-tile[data-id="shadow"]');
check("tapping a locked tile by touch does nothing", (await tpage.evaluate(() => window.__game.cosmetics.selected.skin)) === "golden");
await tpage.tap(".wardrobe-close");
await sleep(300);
check("Back closes the wardrobe by touch", await tpage.evaluate(() => getComputedStyle(document.querySelector(".wardrobe")).display === "none"));
await touchContext.close();

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
