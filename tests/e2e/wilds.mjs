import { launch, openGame } from "./browser.mjs";

// Tests the zoo scenery and the pranks of src/game/pranks/wilds.ts:
// the zoo walk-in, the goose pen (Great Escape), the zoo geese (Goose Mafia), and the pranks that work anywhere
// (Staring Contest, Hat Collector, Invisible Threat, Fake Escape).
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

// Other people edit files while the tests run, and Vite then reloads the page and wipes the test state.
// So the pages of this test ignore Vite's hot-reload messages.
const newPage = browser.newPage.bind(browser);
browser.newPage = async (...args) => {
  const page = await newPage(...args);
  await page.addInitScript(() => {
    const RealSocket = window.WebSocket;
    window.WebSocket = function (url, protocols) {
      if (protocols === "vite-hmr") return { addEventListener() {}, removeEventListener() {}, send() {}, close() {}, readyState: 1 };
      return new RealSocket(url, protocols);
    };
  });
  return page;
};

const errors = [];
async function newGame() {
  const page = await openGame(browser, { viewport: { width: 1000, height: 600 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.evaluate(() => localStorage.clear()); // no grudges from earlier runs
  await page.waitForFunction(() => !!window.__wilds);
  return page;
}

// Waits (in real time) until `fn` is true in the page. Returns false on timeout.
async function until(page, fn, arg, timeout = 30000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 100 });
    return true;
  } catch {
    return false;
  }
}

// Moves everybody except `keep` to a far corner (they are culled there and stand still).
const isolate = (page, keep = []) => page.evaluate((keep) => {
  for (const h of window.__game.humans) if (!keep.includes(h.name)) { h.position.set(-95, 0, 95); h.calmDown(); }
}, keep);

// Puts a person somewhere, facing a direction (yaw 0 = looking toward +z), and makes them stand still.
const place = (page, name, x, z, yaw = 0) => page.evaluate(([name, x, z, yaw]) => {
  const h = window.__game.humans.find((h) => h.name === name);
  h.position.set(x, 0, z);
  h.root.rotation.y = yaw;
  h.pose = "stand";
  h.behavior = { update(self) { self.stop(); } };
  h.calmDown();
}, [name, x, z, yaw]);

const putGoose = (page, x, z, yaw = 0, alpha) => page.evaluate(([x, z, yaw, alpha]) => {
  const g = window.__game;
  g.goose.root.position.set(x, 0, z);
  g.goose.root.rotation.y = yaw;
  if (alpha !== undefined) g.scene.activeCamera.alpha = alpha;
}, [x, z, yaw, alpha]);

const gooseAt = (page) => page.evaluate(() => ({ x: window.__game.goose.root.position.x, z: window.__game.goose.root.position.z }));
const task = (page, id) => page.evaluate((id) => { const t = window.__game.tasks.get(id); return { done: t.done, progress: t.progress }; }, id);
const honk = async (page, gap = 700) => { await page.keyboard.press("KeyH"); await sleep(gap); };

// Camera alpha for "W walks toward ..." (forward = (-cos a, -sin a)).
const WALK = { east: Math.PI, west: 0, north: -Math.PI / 2, south: Math.PI / 2 };

// ================= Page 1 =================
const page = await newGame();
await isolate(page);

// ---------- Scenery ----------
const scenery = await page.evaluate(() => {
  const g = window.__game;
  const merged = g.scene.meshes.filter((m) => m.name.startsWith("merged_zoo"));
  const colliders = g.goose.colliders.all.filter((c) => c.x > 44 && c.x < 104 && c.z > -104 && c.z < -44);
  return { merged: merged.length, vertices: merged.reduce((n, m) => n + m.getTotalVertices(), 0), colliders: colliders.length, tall: colliders.filter((c) => c.height >= 2.1).length };
});
check("the zoo is built from merged meshes (merged_zoo_*)", scenery.merged >= 1 && scenery.vertices > 5000, `${scenery.merged} meshes, ${scenery.vertices} vertices`);
check("the zoo has many solid colliders, including the 2.2 m pen fence", scenery.colliders > 40 && scenery.tall >= 4, `${scenery.colliders} colliders, ${scenery.tall} of them 2.1 m or taller`);
check("the zoo scenery needs at most 45 joined meshes", scenery.merged <= 45, `${scenery.merged}`);

// ---------- People and geese ----------
const cast = await page.evaluate(() => {
  const g = window.__game;
  const mine = g.humans.filter((h) => /^(zoo_|forest_|village_)/.test(h.name));
  const keeper = g.humans.find((h) => h.name === "zoo_keeper");
  const hatOf = (name) => g.humans.find((h) => h.name === name)?.heldItem("head");
  const geese = window.__wilds.geese;
  return {
    names: mine.map((h) => h.name),
    keeperHat: !!keeper.heldItem("head")?.hasTag("hat"),
    beanie: !!hatOf("forest_camperBo")?.hasTag("hat"),
    sunHat: !!hatOf("village_tourist")?.hasTag("hat"),
    geese: geese.length,
    maxMeshes: Math.max(...geese.map((x) => x.root.getChildMeshes().length)),
  };
});
check("at most 7 new people, all named zoo_/forest_/village_", cast.names.length >= 5 && cast.names.length <= 7, cast.names.join(", "));
check("the keeper, a camper and the tourist wear hats tagged 'hat'", cast.keeperHat && cast.beanie && cast.sunHat);
check("there are 4-5 zoo geese made of 1-3 meshes each", cast.geese >= 4 && cast.geese <= 5 && cast.maxMeshes <= 3, `${cast.geese} geese, up to ${cast.maxMeshes} meshes`);

// The geese wander inside the paddock
await putGoose(page, 90, -50, 0);
await sleep(300);
const before = await page.evaluate(() => window.__wilds.geese.map((x) => ({ x: x.position.x, z: x.position.z })));
await sleep(9000);
const after = await page.evaluate(() => window.__wilds.geese.map((x) => ({ x: x.position.x, z: x.position.z })));
const moved = after.filter((a, i) => Math.hypot(a.x - before[i].x, a.z - before[i].z) > 0.4).length;
const inside = after.every((a) => a.x > 81 && a.x < 99 && a.z > -72 && a.z < -58);
check("the zoo geese wander around in their paddock", moved >= 2 && inside, `${moved} of ${after.length} moved, all inside: ${inside}`);

// ---------- Walking in from the park ----------
const gap = await page.evaluate(() => {
  const c = window.__game.goose.colliders;
  const blocked = [];
  const test = (x, z) => { const p = { x, z }; c.resolve(p, 0.4, 0); if (Math.hypot(p.x - x, p.z - z) > 0.001) blocked.push(`${x},${z}`); };
  for (let x = 30; x <= 100; x += 0.5) for (const dz of [-1, 0, 1]) test(x, -50 + dz); // the whole avenue, through the arch
  for (let z = -43; z >= -96; z -= 0.5) for (const dx of [-1, 0, 1]) test(76 + dx, z); // from the downtown opening down the spine
  return blocked;
});
check("nothing blocks the avenue (through the arch) or the path from downtown", gap.length === 0, gap.slice(0, 4).join(" | "));

await putGoose(page, 30, -50, Math.PI / 2, WALK.east);
await sleep(300);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
const reached = await until(page, () => window.__game.goose.root.position.x > 80, null, 20000);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const walked = await gooseAt(page);
check("the goose can run from the park (30,-50) east into the zoo", reached, `reached x=${walked.x.toFixed(1)}, z=${walked.z.toFixed(1)}`);

// ---------- Great Escape: negatives ----------
const keeperFreeze = () => page.evaluate(() => {
  const k = window.__wilds.keeper;
  if (!window.__keeperBehavior) window.__keeperBehavior = k.behavior;
  k.behavior = { update(self) { self.stop(); } };
});

await keeperFreeze();
await isolate(page);
await place(page, "zoo_keeper", 70, -48);
// Walking into the pen while the gate is shut is impossible, and going into an open pen and out again does not count.
await putGoose(page, 58.5, -65.5, 0);
await page.evaluate(() => { window.__wilds.gate.open(1000); });
await sleep(500);
await putGoose(page, 58.5, -56, 0);
await sleep(600);
let t = await task(page, "zoo_escape");
const lockedBefore = await page.evaluate(() => window.__wilds.isLocked());
check("walking out of the pen when you were never locked in does not finish the Great Escape", !t.done && !lockedBefore);
await page.evaluate(() => { window.__wilds.gate.close(true); });

// The zookeeper catches the goose in the zoo and puts it in the pen.
await isolate(page);
await place(page, "zoo_keeper", 70, -52, Math.PI);
await page.evaluate(() => { window.__wilds.keeper.behavior = { update(self) { self.stop(); } }; });
await putGoose(page, 70, -54.5, 0);
await page.evaluate(() => { window.__wilds.keeper.startChase(); });
const lockedByCatch = await until(page, () => window.__wilds.isLocked(), null, 20000);
const inPen = await page.evaluate(() => window.__wilds.insidePen());
check("when the zookeeper catches the goose in the zoo, it ends up locked in the pen", lockedByCatch && inPen && !(await task(page, "zoo_escape")).done);

// Locked in: it cannot walk, jump, flap or get thrown through the fences.
await keeperFreeze();
await page.evaluate(() => { const k = window.__wilds.keeper; k.position.set(70, 0, -48); k.calmDown(); });
const closed = await page.evaluate(() => !window.__wilds.gate.isOpen);
check("the gate is closed after the goose is locked in", closed);

const pushAgainst = async (label, from, dir, jump = false, flap = false) => {
  await page.evaluate(() => { window.__wilds.keeper.behavior = { update(self) { self.stop(); } }; });
  await putGoose(page, from.x, from.z, 0, WALK[dir]);
  await sleep(250);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  for (let i = 0; i < 6; i++) {
    if (jump) await page.keyboard.press("Space");
    if (flap) await page.keyboard.press("KeyF");
    await sleep(650);
  }
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  const p = await gooseAt(page);
  const stillIn = await page.evaluate(() => window.__wilds.insidePen());
  return { label, p, stillIn };
};
for (const r of [
  await pushAgainst("north (the shut gate)", { x: 58.2, z: -63 }, "north"),
  await pushAgainst("north with jumps and flaps", { x: 58.2, z: -63 }, "north", true, true),
  await pushAgainst("east (high fence) with jumps", { x: 60, z: -64 }, "east", true, true),
  await pushAgainst("south (high fence) with jumps", { x: 60, z: -65 }, "south", true),
  await pushAgainst("west next to the loose board", { x: 56, z: -66 }, "west", true),
]) {
  check(`the goose cannot get out of the closed pen: ${r.label}`, r.stillIn, `ended at ${r.p.x.toFixed(2)}, ${r.p.z.toFixed(2)}`);
}
check("the Great Escape is still not done after all that pushing", !(await task(page, "zoo_escape")).done);

// Thrown by a catch at full speed, the goose does not tunnel through the fence or the gate.
const knock = await page.evaluate(async () => {
  const g = window.__game;
  const out = [];
  const throwFrom = async (gx, gz, fromX, fromZ) => {
    g.goose.root.position.set(gx, 0, gz);
    await new Promise((r) => setTimeout(r, 2800)); // wait for any stun or grace time to end
    g.goose.getCaught(fromX, fromZ);
    await new Promise((r) => setTimeout(r, 1800));
    out.push({ x: g.goose.root.position.x, z: g.goose.root.position.z, inside: window.__wilds.insidePen() });
  };
  await throwFrom(62.5, -65, 55, -65); // toward the east fence
  await throwFrom(58.2, -62, 58.2, -68); // toward the closed gate
  await throwFrom(53.4, -65, 60, -65); // toward the loose board
  return out;
});
check("a goose thrown by a catch stays inside the closed pen (fence, gate and board)", knock.every((k) => k.inside), knock.map((k) => `${k.x.toFixed(1)},${k.z.toFixed(1)}`).join(" | "));
check("still locked in, and the escape is still not counted", (await page.evaluate(() => window.__wilds.isLocked())) && !(await task(page, "zoo_escape")).done);

// ---------- Great Escape: the loose board ----------
await putGoose(page, 53.3, -65, Math.PI * 1.5, WALK.west);
await sleep(300);
const plankHits = [];
for (let i = 0; i < 3; i++) {
  await honk(page, 800);
  plankHits.push(await page.evaluate(() => window.__wilds.plank.hits));
}
const plankBroken = await page.evaluate(() => window.__wilds.plank.broken);
check("honking at the loose board 3 times breaks it (it counts hit by hit)", plankBroken && plankHits.join() === "1,2,3", `hits: ${plankHits.join(",")}`);
await sleep(600);
await page.keyboard.down("KeyW");
const gotOut = await until(page, () => window.__game.goose.root.position.x < 51, null, 8000);
await page.keyboard.up("KeyW");
const doneOnce = await until(page, () => window.__game.tasks.get("zoo_escape").done, null, 3000);
check("the goose walks out through the broken board and the Great Escape is done", gotOut && doneOnce);

// ---------- Goose Mafia ----------
await isolate(page, ["village_tourist", "forest_camperLou", "zoo_visitorMia"]);
await putGoose(page, 90, -64, 0, WALK.north);
await page.evaluate(() => {
  window.__wilds.geese.forEach((x, i) => x.position.set(87 + i * 1.2, 0, -62 - (i % 2) * 2));
});
await place(page, "village_tourist", 94, -62, Math.PI);
await sleep(400);
await honk(page, 700); // recruits the geese (no scare during the recruiting honk)
await honk(page, 700);
let mafia = await page.evaluate(() => ({
  recruits: window.__wilds.geese.filter((x) => x.mode === "follow").length,
  victim: window.__game.humans.find((h) => h.name === "village_tourist").state,
  progress: window.__game.tasks.get("zoo_mafia").progress,
}));
check("honking within 4 m of zoo geese recruits them", mafia.recruits >= 3, `${mafia.recruits} recruits`);
check("the first honk (recruiting) did not scare; the second, with a gang near, did", mafia.victim === "flee" && mafia.progress === 1, `person is ${mafia.victim}, progress ${mafia.progress}`);

// Followers keep a distance and follow when the goose walks away.
await sleep(1500);
const spacing = await page.evaluate(() => {
  const g = window.__game.goose.position;
  return window.__wilds.geese.filter((x) => x.mode === "follow").map((x) => Math.hypot(x.position.x - g.x, x.position.z - g.z));
});
check("followers never crowd the goose (at least 1.2 m away)", spacing.every((d) => d >= 1.2), spacing.map((d) => d.toFixed(1)).join(" "));
await putGoose(page, 78, -50, 0, WALK.east);
await page.keyboard.down("KeyW");
await sleep(2500);
await page.keyboard.up("KeyW");
await sleep(2000);
const follow = await page.evaluate(() => {
  const g = window.__game.goose.position;
  return window.__wilds.geese.filter((x) => x.mode === "follow").map((x) => Math.hypot(x.position.x - g.x, x.position.z - g.z));
});
check("recruited geese follow the player through the zoo", follow.length >= 3 && follow.filter((d) => d < 8).length >= 3, follow.map((d) => d.toFixed(1)).join(" "));
// Left far behind (a long teleport away), the geese give up and walk home; a honk next to them recruits them again.
await putGoose(page, 40, -50, 0, WALK.east);
await sleep(700);
const modes = await page.evaluate(() => window.__wilds.geese.map((x) => x.mode));
check("geese left more than 32 m behind give up and go home", modes.every((m) => m === "home"), modes.join(","));
await putGoose(page, 90, -64, 0, WALK.north);
await page.evaluate(() => window.__wilds.geese.forEach((x, i) => x.position.set(87 + i * 1.2, 0, -62 - (i % 2) * 2)));
await sleep(300);
await honk(page, 700);
const again = await page.evaluate(() => window.__wilds.geese.filter((x) => x.mode === "follow").length);
check("geese that went home can be recruited again", again >= 3, `${again} recruits`);
await sleep(1200);

// Fewer than 3 recruits close by: no scare.
const gp = await gooseAt(page);
await place(page, "forest_camperLou", gp.x + 3, gp.z, Math.PI * 1.5);
await page.evaluate(() => {
  const g = window.__game.goose.position;
  window.__wilds.geese.filter((x) => x.mode === "follow").forEach((x, i) => (i < 2 ? x.position.set(g.x - 2, 0, g.z - 2 - i) : x.position.set(g.x - 14, 0, g.z)));
});
await honk(page, 400);
const lone = await page.evaluate(() => ({ state: window.__game.humans.find((h) => h.name === "forest_camperLou").state, progress: window.__game.tasks.get("zoo_mafia").progress }));
check("with only 2 recruits near the goose, a honk scares nobody", lone.state !== "flee" && lone.progress === 1, `person is ${lone.state}, progress ${lone.progress}`);

// A gang scares a second and third person.
for (const [name, dx] of [["forest_camperLou", 3], ["zoo_visitorMia", -3]]) {
  await page.evaluate(() => { const g = window.__game.goose.position; window.__wilds.geese.filter((x) => x.mode === "follow").forEach((x, i) => x.position.set(g.x - 1.5 + i * 0.5, 0, g.z - 2.5)); });
  const here = await gooseAt(page);
  await place(page, name, here.x + dx, here.z + 1, 0);
  await sleep(500);
  await honk(page, 600);
}
mafia = await page.evaluate(() => ({ done: window.__game.tasks.get("zoo_mafia").done, progress: window.__game.tasks.get("zoo_mafia").progress }));
check("scaring 3 different people with the gang finishes the Goose Mafia", mafia.done, `progress ${mafia.progress}`);

// ---------- Staring Contest ----------
await isolate(page, ["village_tourist"]);
await place(page, "village_tourist", 0, 9, Math.PI);

// Negative: looking away
await putGoose(page, 0, 6.5, Math.PI, WALK.south);
await sleep(8000);
check("staring: standing next to them but facing away does not count", !(await task(page, "village_staring")).done);

// Negative: moving (small steps toward them every 1.8 s keep resetting the 6 s)
await putGoose(page, 0, 5.5, 0, WALK.north);
await sleep(300);
for (let i = 0; i < 4; i++) {
  await page.keyboard.down("KeyW");
  await sleep(140);
  await page.keyboard.up("KeyW");
  await sleep(1700);
}
const afterWalk = await gooseAt(page);
check("staring: shuffling toward them every couple of seconds does not count", !(await task(page, "village_staring")).done, `goose z=${afterWalk.z.toFixed(1)}`);

// Negative: too far
await place(page, "village_tourist", 0, 12, Math.PI);
await putGoose(page, 0, 6.5, 0, WALK.north);
await sleep(7500);
check("staring: 5.5 m away does not count", !(await task(page, "village_staring")).done);

// Positive
await place(page, "village_tourist", 0, 9, Math.PI);
await putGoose(page, 0, 6.5, 0, WALK.north);
const stared = await until(page, () => window.__game.tasks.get("village_staring").done, null, 40000);
check("staring: standing still, facing them, 2.5 m away for 6 s finishes the Staring Contest", stared);
await sleep(800);
const walkedOff = await page.evaluate(() => { const h = window.__game.humans.find((h) => h.name === "village_tourist"); return { dist: h.gooseDistance, state: h.state }; });
check("the staring victim is uncomfortable and walks off", walkedOff.dist > 3 && walkedOff.state !== "chase", `${walkedOff.dist.toFixed(1)} m away, ${walkedOff.state}`);

// ---------- Hat Collector ----------
await isolate(page);
const hatPeople = ["forest_camperBo", "village_tourist", "zoo_keeper"];
for (const [i, name] of hatPeople.entries()) {
  const spots = [[-72.6, 10], [-5, 3], [70, -48]];
  await place(page, name, spots[i][0], spots[i][1], 0);
}
let hatProgress = [];
for (const [i, name] of hatPeople.entries()) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await until(page, () => !window.__game.goose.isStunned, null, 5000);
    const at = await page.evaluate((name) => { const h = window.__game.humans.find((h) => h.name === name); return { x: h.position.x, z: h.position.z }; }, name);
    await putGoose(page, at.x, at.z - 0.9, 0);
    await sleep(250);
    const was = (await task(page, "village_hatCollector")).progress;
    await page.keyboard.press("KeyE");
    await sleep(300);
    if ((await task(page, "village_hatCollector")).progress > was) {
      if (await page.evaluate(() => !!window.__game.goose.carriedItem)) await page.keyboard.press("KeyE"); // drop it, so the next hat can be grabbed
      break;
    }
    if (await page.evaluate(() => !!window.__game.goose.carriedItem)) await page.keyboard.press("KeyE");
  }
  const p = await task(page, "village_hatCollector");
  hatProgress.push(p.progress);
  await isolate(page, hatPeople.slice(i + 1)); // the people already robbed are sent away
  await sleep(300);
}
check("Hat Collector counts hats one by one and finishes at 3", hatProgress.join() === "1,2,3" && (await task(page, "village_hatCollector")).done, `progress: ${hatProgress.join(",")}`);

// ---------- Invisible Threat ----------
await isolate(page, ["forest_camperBo"]);
const people = ["village_tourist", "forest_camperLou", "zoo_visitorMia"];
// (This part is on the forest path, away from everybody else's people.)
// Negative: the person can see the goose
await place(page, "forest_camperBo", -45, 12, Math.PI); // (Bo has no grudge: he never chases, so he keeps standing there)
await putGoose(page, -45, 8, 0, WALK.north);
await sleep(300);
const sees = await page.evaluate(() => window.__game.humans.find((h) => h.name === "forest_camperBo").seesGoose);
const startProgress = (await task(page, "forest_invisible")).progress; // (earlier honks near unaware people may have counted already)
await page.evaluate(() => { window.__says = []; for (const h of window.__game.humans) h.onSay.add((e) => window.__says.push(`${e.human.name}(${e.human.state}, sees ${e.human.seesGoose}): ${e.text}`)); });
for (let i = 0; i < 3; i++) await honk(page, 1700);
t = await task(page, "forest_invisible");
const says = await page.evaluate(() => window.__says.join(" / "));
check("invisible threat: honking at someone who can see the goose does not count", sees && t.progress === startProgress, `sees: ${sees}, progress ${startProgress} -> ${t.progress}; ${says}`);

// Negative: honks too close together count once at most
await place(page, "forest_camperBo", -45, 12, 0); // now looking away
await putGoose(page, -45, 8, 0, WALK.north);
await sleep(3500); // let the earlier suspicion cool down
const progressBefore = (await task(page, "forest_invisible")).progress;
for (let i = 0; i < 3; i++) await honk(page, 560);
t = await task(page, "forest_invisible");
check("invisible threat: rapid honks (under 1.5 s apart) do not all count", t.progress - progressBefore <= 1 && !t.done, `progress ${progressBefore} -> ${t.progress}`);

// Positive: three different people, each with their back to the goose
for (const [i, name] of people.entries()) {
  await isolate(page, [name]);
  await place(page, name, -45 + i * 3, 12, 0);
  await putGoose(page, -45 + i * 3, 8, 0, WALK.north);
  await sleep(300);
  const unseen = await page.evaluate((name) => !window.__game.humans.find((h) => h.name === name).seesGoose, name);
  await honk(page, 1700);
  if (!unseen) console.log("  (person could see the goose, unexpected)");
}
t = await task(page, "forest_invisible");
check("invisible threat: 3 honks near people who can't see the goose finish the prank", t.done, `progress ${t.progress}`);

// ---------- Fake Escape ----------
await isolate(page, ["forest_camperLou"]);
// Negative: a chase that ends with the goose caught is not an escape
await place(page, "forest_camperLou", -30, 10, Math.PI / 2);
await putGoose(page, -28.5, 10, 0, WALK.east);
await page.evaluate(() => { const h = window.__game.humans.find((h) => h.name === "forest_camperLou"); h.behavior = null; h.startChase(); });
await sleep(4500);
const caughtState = await page.evaluate(() => window.__game.humans.find((h) => h.name === "forest_camperLou").state);
check("fake escape: a chase that ends in a catch is not an escape (and returning does not count)", !(await task(page, "forest_fakeEscape")).done, `state after the catch: ${caughtState}`);

// Positive: a real chase, the goose far away at the end
await until(page, () => { const h = window.__game.humans.find((h) => h.name === "forest_camperLou"); return h.state === "idle" || h.state === "wander"; }, null, 15000);
await sleep(3500); // the stun and grace time of the catch
await place(page, "forest_camperLou", -60, 10, Math.PI / 2);
await page.evaluate(() => { const h = window.__game.humans.find((h) => h.name === "forest_camperLou"); h.behavior = { update(self) { self.stop(); } }; });
await putGoose(page, -15, 10, 0, WALK.east);
await page.evaluate(() => { window.__game.humans.find((h) => h.name === "forest_camperLou").startChase(); });
const gaveUp = await until(page, () => window.__game.humans.find((h) => h.name === "forest_camperLou").state === "giveup", null, 20000);
const giveupDist = await page.evaluate(() => window.__game.humans.find((h) => h.name === "forest_camperLou").gooseDistance);
check("a chase against a far-away goose ends with the person giving up", gaveUp && giveupDist > 5, `${giveupDist.toFixed(1)} m apart`);
check("fake escape: not done while the goose stays away", !(await task(page, "forest_fakeEscape")).done);
await page.evaluate(() => {
  const h = window.__game.humans.find((h) => h.name === "forest_camperLou");
  window.__game.goose.root.position.set(h.position.x + 1.5, 0, h.position.z);
});
const faked = await until(page, () => window.__game.tasks.get("forest_fakeEscape").done, null, 6000);
check("fake escape: sneaking back within 3 m in 15 s finishes the prank", faked);

check("no browser errors (game 1)", errors.length === 0, errors.slice(0, 3).join(" | "));
await page.close();

// ================= Page 2: the gate routes =================
const page2 = await newGame();
const errorsBefore = errors.length;
await isolate(page2, ["zoo_keeper"]);
await page2.evaluate(() => { const k = window.__wilds.keeper; k.position.set(62, 0, -50); k.calmDown(); }); // (his own behavior stays)
await putGoose(page2, 58.2, -66, 0, WALK.north);
await page2.evaluate(() => { window.__wilds.lockUp(); });
const lockedNow = await page2.evaluate(() => window.__wilds.isLocked() && !window.__wilds.gate.isOpen);
check("locking the goose in shuts the gate", lockedNow);
await putGoose(page2, 58.2, -66, 0, WALK.north);
// At feeding time the zookeeper walks to the gate and opens it.
await page2.evaluate(() => window.__wilds.startFeeding());
const opened = await until(page2, () => window.__wilds.gate.isOpen, null, 30000);
check("at feeding time the zookeeper opens the gate", opened);
const barrierOpen = await page2.evaluate(() => !window.__wilds.gate.barrier.blocked);
check("an open gate no longer blocks the goose", barrierOpen);
await page2.keyboard.down("ShiftLeft");
await page2.keyboard.down("KeyW");
const escapedByGate = await until(page2, () => window.__game.tasks.get("zoo_escape").done, null, 12000);
await page2.keyboard.up("KeyW");
await page2.keyboard.up("ShiftLeft");
const outside = await page2.evaluate(() => !window.__wilds.insidePen());
check("slipping out through the open gate finishes the Great Escape", escapedByGate && outside);
await putGoose(page2, 58.2, -50, 0); // (a goose standing in the doorway keeps the gate open)
const gateCloses = await until(page2, () => !window.__wilds.gate.isOpen, null, 30000);
check("the gate shuts again by itself", gateCloses);

check("no browser errors (game 2)", errors.length === errorsBefore, errors.slice(errorsBefore, errorsBefore + 3).join(" | "));
await browser.close();

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 && errors.length === 0 ? 0 : 1);
