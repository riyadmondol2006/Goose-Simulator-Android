import { launch, URL } from "./browser.mjs";

// Tests the Downtown district: the scenery, the path from the village and the eight pranks
// (each one is set up by teleporting the goose and the people, and checked with a "not too easy" side).
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

// Open the game with a clean memory (NpcMemory is saved in localStorage and would change how people react)
const errors = [];
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.addInitScript(() => localStorage.clear());
let loads = 0;
page.on("load", () => { loads++; if (loads > 1) console.log("   (the page was reloaded, probably by a dev-server hot reload: results from here on are unreliable)"); });
await page.goto(URL);
await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
await page.click('.menu.main [data-action="play"]');
await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });

const { DT } = await page.evaluate(() => import("/src/world/districts/Downtown.ts"));

// ---------- Helpers (they run inside the page) ----------
// Stops everybody in Downtown except `keep`, and parks them in a far corner of the district
// (far enough not to hear honks: people who hear two honks chase the goose).
const isolate = (keep = []) =>
  page.evaluate((keep) => {
    const g = window.__game;
    let i = 0;
    for (const h of g.humans) {
      if (!h.name.startsWith("downtown_")) h.position.set(0, 0, -30); // village people: far away
      else if (!keep.includes(h.name) && !h.hidden) {
        h.behavior = { update: (x) => x.stop() };
        h.calmDown();
        h.position.set(98 + (i % 5) * 2, 0, -40 + 2 * Math.floor(i++ / 5)); // the far south-east corner, out of earshot
      }
    }
  }, keep);
// Places a person, makes them stand still and face a direction (yaw 0 = looking towards +z).
const place = (name, x, z, yaw = 0) =>
  page.evaluate(([name, x, z, yaw]) => {
    const h = window.__game.humans.find((p) => p.name === name);
    h.behavior = { update: (p) => p.stop() };
    h.calmDown();
    h.setHidden(false);
    h.position.set(x, 0, z);
    h.root.rotation.y = yaw;
  }, [name, x, z, yaw]);
const gooseTo = async (x, z, yaw = 0) => {
  await page.evaluate(() => { window.__game.goose.root.position.y = 0; });
  // A goose that was just caught is stunned and cannot honk or grab: wait for it to recover
  const start = Date.now();
  while (Date.now() - start < 4000 && (await page.evaluate(() => window.__game.goose.isStunned))) await sleep(100);
  await page.evaluate(([x, z, yaw]) => {
    const g = window.__game.goose;
    g.root.position.set(x, 0, z);
    g.root.rotation.y = yaw;
  }, [x, z, yaw]);
};
const task = (id) => page.evaluate((id) => { const t = window.__game.tasks.get(id); return { done: t.done, progress: t.progress, target: t.target }; }, id);
const human = (name) => page.evaluate((name) => {
  const h = window.__game.humans.find((p) => p.name === name);
  return { state: h.state, pose: h.pose, hidden: h.hidden, x: h.position.x, z: h.position.z, anger: h.anger, blocked: h.blockedTime };
}, name);
// The machine may be busy and the game slow: game time (what dt adds up to) can run slower than real time,
// so waits that matter are done in game seconds.
const gameTime = () => page.evaluate(() => window.__game.flow.stats.time);
const sleepGame = async (seconds) => {
  const start = await gameTime();
  const limit = Date.now() + seconds * 1000 * 6 + 3000;
  while ((await gameTime()) - start < seconds && Date.now() < limit) await sleep(50);
};
await page.evaluate(() => { window.__honks = 0; window.__game.goose.onHonk.add(() => window.__honks++); });
// One honk: waits for the goose's honk cooldown, presses H and waits until the honk happened, then a short pause.
const honk = async () => {
  await waitUntil(() => window.__game.goose.honkCooldown <= 0 && !window.__game.goose.isStunned, null, 4000);
  const before = await page.evaluate(() => window.__honks);
  await page.keyboard.press("KeyH");
  await waitUntil((n) => window.__honks > n, before, 2500);
  await sleepGame(0.3);
};
// Runs the goose in a direction (compass x/z) for `seconds`. The camera decides what "forward" is.
const run = async (dx, dz, seconds, fast = true) => {
  await page.evaluate(([dx, dz]) => { window.__game.scene.activeCamera.alpha = Math.atan2(-dz, -dx); }, [dx, dz]);
  await sleep(100);
  if (fast) await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleepGame(seconds);
  await page.keyboard.up("KeyW");
  if (fast) await page.keyboard.up("ShiftLeft");
};
const itemNamed = (name) => page.evaluate((name) => { const i = window.__game.items.find((x) => x.name === name); return i ? { x: i.position.x, y: i.position.y, z: i.position.z } : null; }, name);
const waitUntil = async (fn, arg, ms) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(150);
  }
  return false;
};

// ---------- 1. Scenery and setup ----------
const scenery = await page.evaluate(() => {
  const g = window.__game;
  const meshes = g.scene.meshes.filter((m) => m.name.startsWith("merged_downtown"));
  return { count: meshes.length, vertices: meshes.reduce((n, m) => n + m.getTotalVertices(), 0), people: g.humans.filter((h) => h.name.startsWith("downtown_")).length };
});
check("downtown scenery exists (merged_downtown meshes)", scenery.count >= 1 && scenery.vertices > 2000, `${scenery.count} meshes, ${scenery.vertices} vertices`);
check("at most 10 downtown people", scenery.people >= 8 && scenery.people <= 10, `${scenery.people} people`);

const prankIds = ["downtown_honkAttack", "downtown_marketRobbery", "downtown_trafficController", "downtown_garbageExplosion", "downtown_cartThief", "downtown_phoneSnatcher", "downtown_fireAlarm", "downtown_fakePolice"];
const defined = await page.evaluate((ids) => ids.every((id) => { const t = window.__game.tasks.get(id); return t && t.district === "downtown" && t.hint.length > 5; }), prankIds);
check("the 8 downtown pranks are defined with hints", defined);

const setup = await page.evaluate(() => {
  const g = window.__game;
  const names = (tag) => g.items.filter((i) => i.hasTag(tag)).map((i) => i.name);
  const handle = g.items.find((i) => i.name === "downtown_alarmHandle");
  const workers = g.humans.filter((h) => /downtown_worker/.test(h.name));
  const hatOnOfficer = g.humans.find((h) => h.name === "downtown_officer").heldItem("head");
  return {
    veg: names("vegetable").length, bins: names("bin").length, carts: names("cart").length,
    bin: g.items.filter((i) => i.hasTag("bin")).every((i) => i.mass >= 3 && !i.canGrab),
    cart: g.items.filter((i) => i.hasTag("cart")).every((i) => i.mass > 1.5 && !i.canGrab),
    alarmY: handle.worldPosition.y, alarmAttached: !!handle.attachedTo,
    workersHidden: workers.length >= 2 && workers.every((w) => w.hidden),
    capIsHat: hatOnOfficer?.hasTag("hat") === true,
    policeHat: g.items.find((i) => i.hasTag("policeHat")),
    hatTags: g.items.filter((i) => i.hasTag("policeHat")).every((i) => !i.hasTag("hat")),
    businessmanHat: g.humans.find((h) => h.name === "downtown_businessman").heldItem("head")?.hasTag("hat") === true,
    phone: g.humans.find((h) => h.name === "downtown_phoneWalker").heldItem("hand")?.hasTag("phone") === true,
  };
});
check("6 to 8 vegetables, 5 to 6 heavy bins, carts you can push but not lift", setup.veg >= 6 && setup.veg <= 8 && setup.bins >= 5 && setup.bins <= 6 && setup.bin && setup.carts >= 2 && setup.cart, `${setup.veg} veg, ${setup.bins} bins, ${setup.carts} carts`);
check("the fire alarm handle is on the wall at beak height", setup.alarmAttached && setup.alarmY > 0.7 && setup.alarmY < 1.0, `y=${setup.alarmY.toFixed(2)}`);
check("office workers are hidden before the alarm", setup.workersHidden);
check("officer cap and businessman hat are tagged hat, the spare police hat is policeHat", setup.capIsHat && setup.businessmanHat && !!setup.policeHat && setup.hatTags);
check("the phone walker holds a phone", setup.phone);

// ---------- 2. The path from the village ----------
const blocked = await page.evaluate(([from, bend, to, pathZ]) => {
  const c = window.__game.goose.colliders;
  const bad = [];
  for (let x = from; x <= to; x += 0.5) {
    if (x > bend - 1.5 && x < bend + 1.5) continue; // the bend itself
    const centre = x < bend ? pathZ : 4;
    for (const dz of [-0.7, 0, 0.7]) {
      const p = { x, z: centre + dz };
      c.resolve(p, 0.4, 0);
      if (Math.hypot(p.x - x, p.z - (centre + dz)) > 0.001) bad.push(`${x},${centre + dz}`);
    }
  }
  return bad;
}, [DT.pathFromX, DT.pathBendX, DT.pathToX + 3, DT.pathZ]);
check("nothing blocks the path from the village to the sidewalk", blocked.length === 0, blocked.slice(0, 4).join(" | "));

await isolate();
await gooseTo(28, 4, Math.PI / 2);
await sleep(300);
await run(1, 0, 4.3, true);
const reached = await page.evaluate(() => window.__game.goose.position.x);
check("the goose runs along the path from (28,4) to the road", reached > DT.pathToX, `reached x=${reached.toFixed(1)}`);

// ---------- 3. Cars stop for people and for the goose ----------
await isolate();
await place("downtown_ped1", 66, 4, 0); // someone standing on the crosswalk
await page.evaluate(() => {
  const n = window.__game.scene.getTransformNodeByName("downtown_car0");
  n.setEnabled(true);
  n.position.set(64, 0, 22);
});
await gooseTo(100, 52); // goose far away
await sleep(200);
let minFront = 99;
for (let i = 0; i < 25; i++) {
  await sleep(250);
  minFront = Math.min(minFront, await page.evaluate(() => window.__game.scene.getTransformNodeByName("downtown_car0").position.z - 2.1));
}
check("a car stops before the crosswalk while someone stands on it", minFront > DT.crosswalk.maxZ, `front bumper never below z=${minFront.toFixed(2)}`);

await place("downtown_ped1", 49, -38, 0);
await gooseTo(64, 20, Math.PI);
await page.evaluate(() => {
  const n = window.__game.scene.getTransformNodeByName("downtown_car0");
  n.setEnabled(true);
  n.position.set(64, 0, 40);
});
let minGap = 99;
for (let i = 0; i < 30; i++) {
  await sleep(250);
  minGap = Math.min(minGap, await page.evaluate(() => window.__game.scene.getTransformNodeByName("downtown_car0").position.z - 2.1 - window.__game.goose.position.z));
}
const caught = await page.evaluate(() => window.__game.goose.isStunned);
check("a car stops for the goose in its lane and never touches it", minGap > 0.5 && !caught, `closest gap ${minGap.toFixed(2)} m`);
await gooseTo(100, 52);

// ---------- 4. The Honk Attack ----------
await isolate(["downtown_ped1", "downtown_ped2"]);
await place("downtown_ped1", 52, -20, 0); // looks towards +z
await place("downtown_ped2", 50, 38, 0); // far from the first person, so the honks do not alert them

await gooseTo(52, -18, Math.PI); // in FRONT of the person: honks do not count
for (let i = 0; i < 3; i++) await honk();
check("honking from the front does not count", (await task("downtown_honkAttack")).progress === 0);

await place("downtown_ped1", 52, -20, 0);
await gooseTo(52, -22);
await honk();
await honk();
let t = await task("downtown_honkAttack");
check("two honks from right behind count", t.progress === 2, `${t.progress}/5`);
await gooseTo(52, -18, Math.PI);
await honk();
t = await task("downtown_honkAttack");
check("a honk that is not from behind resets the attack", t.progress === 0, `${t.progress}/5`);

await place("downtown_ped1", 52, -20, 0);
await gooseTo(52, -22);
await honk();
await gooseTo(50, 36); // behind a different person
await honk();
t = await task("downtown_honkAttack");
check("a different person starts again from 1", t.progress === 1, `${t.progress}/5`);

await place("downtown_ped1", 52, -20, 0);
await gooseTo(52, -22);
await honk();
await sleepGame(2.8); // too slow
t = await task("downtown_honkAttack");
check("honking too slowly resets the attack", t.progress === 0, `${t.progress}/5`);

await place("downtown_ped1", 52, -20, 0);
await gooseTo(52, -22);
const trail = [];
for (let i = 0; i < 5; i++) { await honk(); trail.push((await task("downtown_honkAttack")).progress + "/" + (await human("downtown_ped1")).state + await page.evaluate(() => { const g = window.__game; const p = g.humans.find((h) => h.name === "downtown_ped1"); return `[${p.gooseDistance.toFixed(1)} ${p.root.rotation.y.toFixed(1)} ${p.gooseBehind(2.5)} g=${g.goose.position.x.toFixed(1)},${g.goose.position.z.toFixed(1)}]`; })); }
t = await task("downtown_honkAttack");
if (!t.done) console.log("    honk trail:", trail.join(" "));
const victim = await human("downtown_ped1");
check("five honks in a row from behind the same person complete the prank", t.done);
check("the victim loses it (angry and chasing)", victim.anger > 0 && (victim.state === "chase" || victim.state === "giveup"), `${victim.state}, anger ${victim.anger.toFixed(2)}`);

// ---------- 5. Market Robbery ----------
await isolate();
await gooseTo(100, 52);
const veg = await page.evaluate(() => window.__game.items.filter((i) => i.hasTag("vegetable")).map((i) => i.name));
const grabVeg = async (name) => {
  const p = await itemNamed(name);
  await gooseTo(p.x, p.z + 1.3, Math.PI);
  await sleep(250);
  await page.keyboard.press("KeyE");
  await sleep(300);
  return page.evaluate(() => window.__game.goose.carriedItem?.name ?? null);
};
check("vegetables rest on the stall counters", (await itemNamed(veg[0])).y > 0.9, `y=${(await itemNamed(veg[0])).y.toFixed(2)}`);

const carriedName = await grabVeg(veg[0]);
check("the goose can grab a vegetable from the counter", carriedName === veg[0], String(carriedName));
await sleep(500);
check("a vegetable carried around inside the market does not count", (await task("downtown_marketRobbery")).progress === 0);

// The vendor chases a goose carrying a vegetable
await place("downtown_vendor", 88, -16, 0);
await gooseTo(88, -13, Math.PI);
const chased = await waitUntil(() => window.__game.humans.find((h) => h.name === "downtown_vendor").state === "chase", null, 3000);
check("the vendor chases a goose carrying a vegetable", chased);
await place("downtown_vendor", 104, -40, 0);

await page.keyboard.press("KeyE"); // drop it inside the market
await sleep(500);
check("a vegetable dropped inside the market does not count", (await task("downtown_marketRobbery")).progress === 0);

// A vegetable that was only pushed out (never grabbed) does not count either
await page.evaluate((name) => {
  const i = window.__game.items.find((x) => x.name === name);
  i.startPosition.set(90, 0.05, -4);
  i.resetToStart();
}, veg[7]);
await sleep(600);
check("a vegetable the goose never took does not count", (await task("downtown_marketRobbery")).progress === 0);

for (let i = 0; i < 5; i++) {
  const n = await grabVeg(veg[i]);
  await gooseTo(90, -5); // out of the market, still carrying it
  await sleep(300);
  t = await task("downtown_marketRobbery");
  if (i === 2) check("each vegetable carried out of the market counts once", t.progress === 3 && n === veg[i], `${t.progress}/5`);
  await page.keyboard.press("KeyE"); // drop it outside
  await sleep(200);
}
t = await task("downtown_marketRobbery");
check("5 vegetables carried out complete the Market Robbery", t.done);
await gooseTo(100, 52);

// ---------- 6. Traffic Controller ----------
await isolate(["downtown_ped1", "downtown_ped2", "downtown_phoneWalker", "downtown_businessman"]);
await page.evaluate(() => { for (const n of ["downtown_car0", "downtown_car1"]) window.__game.scene.getTransformNodeByName(n).setEnabled(false); });
const forceCross = (name, east) => page.evaluate(([name, east]) => window.__game.ctx.downtown.forceCrossing(name, east), [name, east]);
const turnedBack = async (name) => {
  const ok = await waitUntil((n) => !window.__game.ctx.downtown.isCrossing(n), name, 5000);
  return ok;
};

// Not on the crosswalk: nothing happens
await forceCross("downtown_ped1", true);
await gooseTo(66, 12, Math.PI);
await sleep(3500);
check("a goose away from the crosswalk does not turn pedestrians back", (await task("downtown_trafficController")).progress === 0);
await honk();
check("a honk away from the crosswalk does not turn pedestrians back", (await task("downtown_trafficController")).progress === 0);

// Standing in the way on the crosswalk
await forceCross("downtown_ped1", true);
await gooseTo(63.2, 4, -Math.PI / 2);
await sleep(200);
await gooseTo(63.2, 4, -Math.PI / 2);
const first = await waitUntil(() => window.__game.tasks.get("downtown_trafficController").progress >= 1, null, 5000);
check("a pedestrian who is blocked on the crosswalk turns back", first);
const say = await page.evaluate(() => document.body.innerText.includes("take the long way"));
check("and says they will take the long way", say);
await sleep(400);

await forceCross("downtown_ped2", false);
await gooseTo(68.8, 4, Math.PI / 2);
const second = await waitUntil(() => window.__game.tasks.get("downtown_trafficController").progress >= 2, null, 5000);
check("a pedestrian coming from the other side turns back too", second);

// Honking at someone who is about to cross (the goose stands on the crosswalk, but not in their way)
await forceCross("downtown_phoneWalker", true);
await gooseTo(64.4, 5.6, Math.PI);
await sleep(200);
await honk();
t = await task("downtown_trafficController");
check("a honk at someone about to cross turns them back", t.progress === 3, `${t.progress}/4`);

await forceCross("downtown_businessman", true);
await gooseTo(63.2, 4, -Math.PI / 2);
await waitUntil(() => window.__game.tasks.get("downtown_trafficController").done, null, 5000);
t = await task("downtown_trafficController");
const lastVictim = await human("downtown_businessman");
check("4 turn-backs complete the Traffic Controller", t.done, `${t.progress}/4`);
check("the last one to turn back is the victim (angry)", lastVictim.anger > 0);
await page.evaluate(() => { for (const n of ["downtown_car0", "downtown_car1"]) window.__game.scene.getTransformNodeByName(n).setEnabled(true); });

// ---------- 7. Garbage Explosion ----------
await isolate();
await page.evaluate(() => { for (const n of ["downtown_car0", "downtown_car1"]) window.__game.scene.getTransformNodeByName(n).setEnabled(false); });
const binUp = (name) => page.evaluate((name) => {
  const q = window.__game.items.find((i) => i.name === name).root.rotationQuaternion;
  return q ? 1 - 2 * (q.x * q.x + q.z * q.z) : 1;
}, name);
const binPos = (name) => itemNamed(name);

// Walking slowly into a bin only pushes it
let b4 = await binPos("downtown_bin4");
await gooseTo(b4.x - 3, b4.z, Math.PI / 2);
await run(1, 0, 1.6, false);
check("walking slowly into a bin does not knock it over", (await binUp("downtown_bin4")) > 0.9 && (await task("downtown_garbageExplosion")).progress === 0);

const knock = async (name, dx) => {
  const p = await binPos(name);
  await gooseTo(p.x - dx * 4.5, p.z, dx > 0 ? Math.PI / 2 : -Math.PI / 2);
  await sleep(200);
  await run(dx, 0, 1.1, true);
  await sleep(600);
  return binUp(name);
};
const up0 = await knock("downtown_bin0", -1);
check("running into a bin at speed tips it over", up0 < 0.5, `up-vector y=${up0.toFixed(2)}`);
t = await task("downtown_garbageExplosion");
check("a knocked-over bin counts", t.progress === 1, `${t.progress}/4`);
const litter = await page.evaluate(() => window.__game.scene.meshes.filter((m) => m.name === "litter").length);
check("litter spills from the bin", litter >= 4, `${litter} pieces`);
await knock("downtown_bin1", -1);
await knock("downtown_bin2", -1);
await knock("downtown_bin3", 1);
t = await task("downtown_garbageExplosion");
check("4 knocked-over bins complete the Garbage Explosion", t.done, `${t.progress}/4`);

// ---------- 8. Shopping Cart Thief ----------
await isolate();
await page.evaluate(() => { for (const n of ["downtown_car0", "downtown_car1"]) window.__game.scene.getTransformNodeByName(n).setEnabled(false); });
const cart0 = await itemNamed("downtown_cart0");
check("the carts start in the cart park", Math.hypot(cart0.x - DT.cartPark.x, cart0.z - DT.cartPark.z) < 6, `(${cart0.x.toFixed(1)}, ${cart0.z.toFixed(1)})`);
await gooseTo(cart0.x + 1.1, cart0.z, -Math.PI / 2);
await sleep(300);
await run(-1, 0, 1.0, true); // shove it out of the open west side
await sleep(2500);
const moved = await itemNamed("downtown_cart0");
const away = Math.hypot(moved.x - DT.cartPark.x, moved.z - DT.cartPark.z);
check("pushing a cart a few metres does not count", away > 1.5 && away < 30 && !(await task("downtown_cartThief")).done, `${away.toFixed(1)} m from the cart park`);
// Move the cart to 27 m from the middle of the cart park (west lawn), then push it the rest of the way
await page.evaluate(([x, z]) => {
  const i = window.__game.items.find((c) => c.name === "downtown_cart1");
  i.startPosition.set(x - 27, 0.05, 8);
  i.resetToStart();
}, [DT.cartPark.x, DT.cartPark.z]);
await sleep(800);
await gooseTo(DT.cartPark.x - 27 + 1.8, 8, -Math.PI / 2);
await sleep(300);
check("a cart that was never pushed does not count, even 27 m away", !(await task("downtown_cartThief")).done);
await run(-1, 0, 1.2, true);
await sleep(500);
t = await task("downtown_cartThief");
check("pushing a cart 30 m from the cart park completes the Shopping Cart Thief", t.done);

// ---------- 9. Phone Snatcher ----------
await isolate(["downtown_phoneWalker"]);
await place("downtown_phoneWalker", 52, -20, 0);
const snatch = await page.evaluate(() => {
  const g = window.__game;
  const h = g.humans.find((p) => p.name === "downtown_phoneWalker");
  g.goose.root.position.set(52, 0, -18.8);
  g.goose.root.rotation.y = Math.PI;
  g.goose.tryGrab(g.items); // the same code the E key runs
  const carried = g.goose.carriedItem?.name ?? null;
  g.goose.root.position.set(52, 0, -32); // 12 m away
  return { carried, state: h.state };
});
check("the goose grabs the phone out of the person's hand", snatch.carried === "downtown_phone", String(snatch.carried));
check("the phone owner chases right away", snatch.state === "chase");
await sleep(300);
const gh = await page.evaluate(() => window.__game.humans.find((p) => p.name === "downtown_phoneWalker").gooseDistance);
check("carrying the phone 12 m away is not enough", gh < 20 && !(await task("downtown_phoneSnatcher")).done, `${gh.toFixed(1)} m`);
await page.evaluate(() => {
  const g = window.__game;
  const h = g.humans.find((p) => p.name === "downtown_phoneWalker");
  g.goose.root.position.set(h.position.x, 0, h.position.z - 25);
});
await sleep(400);
check("getting 20 m away with the phone completes the Phone Snatcher", (await task("downtown_phoneSnatcher")).done);
await page.evaluate(() => window.__game.humans.find((p) => p.name === "downtown_phoneWalker").calmDown());

// ---------- 10. Fake Police Goose ----------
await isolate(["downtown_officer"]);
await page.evaluate(() => { const o = window.__game.humans.find((p) => p.name === "downtown_officer"); o.behavior = { update: (x) => x.stop() }; o.position.set(104, 0, -40); });
const group = ["downtown_ped1", "downtown_ped2", "downtown_businessman", "downtown_shopper", "downtown_vendor"];
for (const [i, n] of group.entries()) await place(n, 52 + (i % 2) * 2 - 1, -20 - Math.floor(i / 2) * 2, Math.PI); // spread around (52,-22)
await sleep(300);
await gooseTo(52, -22, 0);
await honk();
let hands = await page.evaluate((names) => names.filter((n) => window.__game.humans.find((h) => h.name === n).pose === "handsUp").length, group);
check("honking without the police hat does not raise hands", hands === 0 && (await task("downtown_fakePolice")).progress === 0);

for (const n of ["downtown_businessman", "downtown_shopper", "downtown_vendor"]) await place(n, 104, -40, 0); // out of the way until later
// Pick up the hat from the desk: it goes on the head by itself
const deskHat = await itemNamed("downtown_policeHat");
check("the police hat lies on the desk outside the station", Math.abs(deskHat.x - DT.policeDesk.x) < 0.3 && Math.abs(deskHat.z - DT.policeDesk.z) < 0.5 && deskHat.y > 0.9, `y=${deskHat.y.toFixed(2)}`);
await gooseTo(DT.policeDesk.x + 1.4, DT.policeDesk.z, -Math.PI / 2);
await sleep(300);
await page.keyboard.press("KeyE");
await sleep(400);
const worn = await page.evaluate(() => ({ worn: window.__game.goose.wornItem?.name ?? null, carried: window.__game.goose.carriedItem?.name ?? null }));
check("grabbing the police hat puts it on the head", worn.worn === "downtown_policeHat" && worn.carried === null, `${worn.worn} / ${worn.carried}`);

// Honk near two people: hands up; three more later
const near = ["downtown_ped1", "downtown_ped2"];
await place("downtown_ped1", 51, -21, 0);
await place("downtown_ped2", 53, -21, 0);
await gooseTo(52, -22, 0);
await sleep(300);
await honk();
hands = await page.evaluate((names) => names.filter((n) => window.__game.humans.find((h) => h.name === n).pose === "handsUp").length, near);
t = await task("downtown_fakePolice");
check("honking in the police hat makes people put their hands up", hands === 2 && t.progress === 2, `${hands} with hands up, ${t.progress}/5`);
await sleepGame(3.4);
hands = await page.evaluate((names) => names.filter((n) => window.__game.humans.find((h) => h.name === n).pose === "handsUp").length, near);
check("hands come down after a few seconds", hands === 0);
await honk();
t = await task("downtown_fakePolice");
check("the same people twice do not count twice", t.progress === 2, `${t.progress}/5`);

await place("downtown_businessman", 49, -33, 0);
await place("downtown_shopper", 49, -35, 0);
await place("downtown_vendor", 49, -37, 0);
await gooseTo(49, -35, 0);
await sleep(300);
await honk(); // businessman, shopper, vendor are within 6 m
t = await task("downtown_fakePolice");
check("5 different people with hands up complete the Fake Police Goose", t.done, `${t.progress}/5`);

// Make sure the goose still wears the hat (something may have caught it before)
await page.evaluate(() => {
  const g = window.__game;
  if (g.goose.wornItem) return;
  const hat = g.items.find((i) => i.name === "downtown_policeHat");
  hat.startPosition.set(60, 0.05, 33);
  hat.resetToStart();
});
await sleep(600);
await gooseTo(60, 34, 0);
await page.evaluate(() => { const g = window.__game; if (!g.goose.wornItem) { g.goose.root.position.set(60, 0, 34.5); g.goose.tryGrab(g.items); } });
const wearing = await page.evaluate(() => window.__game.goose.wornItem?.name ?? null);
check("(setup) the goose wears the police hat again", wearing === "downtown_policeHat", String(wearing));
// The real officer chases a goose wearing his hat, and when he catches it the hat falls off.
// (Once the prank is done the officer lets a goose in uniform be, so that the "Promoted" ending can happen: this part of the
// test takes the prank back to "not done" first.)
await page.evaluate(() => { const t = window.__game.tasks.get("downtown_fakePolice"); t.done = false; t.progress = 4; });
await page.evaluate(() => {
  const g = window.__game;
  const o = g.humans.find((p) => p.name === "downtown_officer");
  o.behavior = { update: (x) => x.stop() };
  o.position.set(60, 0, 30);
  o.root.rotation.y = 0;
  o.calmDown();
  g.goose.root.position.set(60, 0, 34);
});
const officerChases = await waitUntil(() => window.__game.humans.find((p) => p.name === "downtown_officer").state === "chase", null, 5000);
check("the officer chases a goose wearing the police hat", officerChases);
const hatFell = await waitUntil(() => window.__game.goose.wornItem === null, null, 6000);
check("when the goose is caught the hat falls off", hatFell);
await page.evaluate(() => window.__game.humans.find((p) => p.name === "downtown_officer").calmDown());

// ---------- 11. Fire Alarm Goose ----------
await isolate();
await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(100, 0, 20); });
await sleep(1500); // the goose gets out of its stun, if any
const nearby = "downtown_ped1";
await place(nearby, 80, 33, 0);
await sleep(200);
const stillHidden = await page.evaluate(() => window.__game.humans.filter((h) => /downtown_worker/.test(h.name)).every((h) => h.hidden));
check("workers are still hidden before the alarm", stillHidden && !(await task("downtown_fireAlarm")).done);
await page.evaluate(() => {
  const g = window.__game;
  const a = g.items.find((i) => i.name === "downtown_alarmHandle");
  const p = a.worldPosition;
  g.goose.root.position.set(p.x - 1.0, 0, p.z);
  g.goose.root.rotation.y = Math.PI / 2;
});
await sleep(300);
await page.keyboard.press("KeyE");
await sleep(300);
const carriedHandle = await page.evaluate(() => window.__game.goose.carriedItem?.name ?? null);
check("the goose can grab the alarm handle off the wall", carriedHandle === "downtown_alarmHandle", String(carriedHandle));
await sleep(500);
const nearbyReaction = await human(nearby);
check("nearby people flee", nearbyReaction.state === "flee", nearbyReaction.state);
const evac = await waitUntil(() => window.__game.tasks.get("downtown_fireAlarm").done, null, 8000);
check("the alarm sends the office workers out and completes the prank", evac);
const workersOut = await page.evaluate(() => window.__game.humans.filter((h) => /downtown_worker/.test(h.name) && !h.hidden).length);
check("the office workers are visible after the alarm", workersOut >= 2, `${workersOut} out`);
const lightOn = await page.evaluate(() => window.__game.scene.getMaterialByName("dtAlarmLight") !== null);
check("the alarm light exists", lightOn);

// Drop the handle and wait: things calm down after about a minute, the workers go back in and the handle goes back on the wall
await page.keyboard.press("KeyE");
await sleep(300);
await gooseTo(100, 6); // people who keep an eye on the goose do not walk home, so leave
const calm = await waitUntil(() => {
  const g = window.__game;
  const h = g.items.find((i) => i.name === "downtown_alarmHandle");
  return g.humans.filter((w) => /downtown_worker/.test(w.name)).every((w) => w.hidden) && !!h.attachedTo;
}, null, 240000);
check("after about 60 s the workers go back inside and the handle is back on the wall", calm);
if (!calm) console.log("   ", JSON.stringify(await page.evaluate(() => ({ workers: window.__game.humans.filter((w) => /downtown_worker/.test(w.name)).map((w) => [w.hidden, w.state, +w.position.x.toFixed(1), +w.position.z.toFixed(1)]), handle: (() => { const h = window.__game.items.find((i) => i.name === "downtown_alarmHandle"); return [h.held, !!h.attachedTo, h.position.x, h.position.z]; })() }))));

// ---------- 12. No browser errors ----------
check("no browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));

console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
