import { launch } from "./browser.mjs";

// Tests Maple Street (the "suburbs" district): the scenery, the people, and all eight pranks.
// The goose and the people are teleported into place, then the real game logic does the rest.
const URL = process.env.GAME_URL ?? "http://localhost:5173/";
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const errors = [];
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

// Start from a clean save (grudges from earlier runs would change how people react), then press Play.
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
await page.click('.menu.main [data-action="play"]');
await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });

// Everyone who is not from this district goes far away
await page.evaluate(() => { for (const h of window.__game.humans) if (!h.name.startsWith("suburbs_")) h.position.set(40, 0, -40); });

const task = (id) => page.evaluate((id) => { const t = window.__game.tasks.get(id); return { done: t.done, progress: t.progress, target: t.target }; }, id);
const key = async (code) => { await page.keyboard.press(code); await sleep(150); };
const setGoose = (x, z, yaw) => page.evaluate(([x, z, yaw]) => { const g = window.__game.goose; g.root.position.set(x, 0, z); if (yaw !== undefined) g.root.rotation.y = yaw; }, [x, z, yaw]);
const carried = () => page.evaluate(() => window.__game.goose.carriedItem?.name ?? null);
const hours = (h) => page.evaluate((h) => window.__game.clock.setHour(h), h);
const hide = (hidden, ids) => page.evaluate(([hidden, ids]) => { for (const r of window.__game.ctx.suburbs.residents) if (!ids || ids.includes(r.cfg.id)) r.h.setHidden(hidden); }, [hidden, ids ?? null]);
const waitFor = async (fn, arg, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(150);
  }
  return false;
};

// Layout data from the district file (the same numbers the scenery and the pranks use)
const L = await page.evaluate(async () => {
  const m = await import("/src/world/districts/Suburbs.ts");
  const houses = m.MAPLE_HOUSES.map((h) => ({
    ...h, door: m.doorStand(h), mat: m.doormat(h), chair: m.chairSpot(h), mailbox: m.mailboxPost(h), step: m.doorstepSpot(h), front: m.frontPoint(h, 0, 0), hedges: m.hedgeRects(h),
    walk: [2, 3, 4, 5, 6].map((t) => m.frontPoint(h, 0, t)),
  }));
  return { houses, outhouseZone: m.outhouseZone, toilet: m.TOILET_PAPER_SPOT, outhouse: m.OUTHOUSE, van: m.VAN, stack: m.PARCEL_STACK, wait: m.COURIER_WAIT, street: m.STREET, sidewalkZ: m.SIDEWALK.southZ };
});
const house = (id) => L.houses.find((h) => h.id === id);
const occupied = L.houses.filter((h) => h.occupied);

// ---------- Scenery ----------
const merged = await page.evaluate(() => window.__game.scene.meshes.filter((m) => m.name.startsWith("merged_suburbs")).map((m) => m.name));
check("the district has merged scenery meshes (merged_suburbs_*)", merged.length >= 1 && merged.length < 60, `${merged.length} meshes`);
check("6 or 7 houses with different wall colors", L.houses.length >= 6 && L.houses.length <= 7 && new Set(L.houses.map((h) => h.wall)).size === L.houses.length, `${L.houses.length} houses`);

const solids = await page.evaluate((L) => {
  const c = window.__game.goose.colliders;
  const push = (x, z, feet = 0) => { const p = { x, z }; c.resolve(p, 0.4, feet); return Math.hypot(p.x - x, p.z - z); };
  return {
    houses: L.houses.map((h) => push(h.x, h.z)),
    hedge: L.houses.map((h) => push((h.hedges[0].minX + h.hedges[0].maxX) / 2, (h.hedges[0].minZ + h.hedges[0].maxZ) / 2)),
    hedgeJump: L.houses.map((h) => push((h.hedges[0].minX + h.hedges[0].maxX) / 2, (h.hedges[0].minZ + h.hedges[0].maxZ) / 2, 1.2)),
    van: push(L.van.x, L.van.z),
    outhouseWall: push(L.outhouse.x, L.outhouse.z + L.outhouse.size / 2 - 0.06),
    outhouseInside: push(L.outhouse.x - 0.3, L.outhouse.z - 0.3),
    outhouseDoor: push(L.outhouse.x, L.outhouse.z - L.outhouse.size / 2),
  };
}, L);
check("all houses are solid", solids.houses.every((d) => d > 0.4), solids.houses.map((d) => d.toFixed(1)).join(" "));
check("hedges are solid, but a jumping goose can hop over them", solids.hedge.every((d) => d > 0.2) && solids.hedgeJump.every((d) => d === 0));
check("the delivery van is solid", solids.van > 0.4);
check("the outhouse has walls, but the inside and the doorway are free", solids.outhouseWall > 0.2 && solids.outhouseInside === 0 && solids.outhouseDoor === 0);

const lanes = await page.evaluate((L) => {
  const c = window.__game.goose.colliders;
  const blocked = [];
  for (const h of L.houses) {
    const spots = [h.door, h.mat, h.chair, h.step, ...h.walk];
    for (const s of spots) {
      const p = { x: s.x, z: s.z };
      c.resolve(p, 0.4, 0);
      if (Math.hypot(p.x - s.x, p.z - s.z) > 0.001) blocked.push(`${h.id}@${s.x.toFixed(1)},${s.z.toFixed(1)}`);
    }
  }
  return blocked;
}, L);
check("every doorstep, doormat, chair spot and front walk is free to walk on", lanes.length === 0, lanes.slice(0, 4).join(" "));

// ---------- The path from the village ----------
const pathBlocked = await page.evaluate(() => {
  const c = window.__game.goose.colliders;
  const blocked = [];
  for (let z = 38; z <= 70; z += 0.5) for (const dx of [-1.2, 0, 1.2]) {
    const p = { x: dx, z };
    c.resolve(p, 0.4, 0);
    if (Math.hypot(p.x - dx, p.z - z) > 0.001) blocked.push(`${dx},${z}`);
  }
  return blocked;
});
check("nothing blocks the path from the village to the street", pathBlocked.length === 0, pathBlocked.slice(0, 4).join(" | "));

await setGoose(0, 38);
await page.evaluate(() => { window.__game.scene.activeCamera.alpha = -Math.PI / 2; }); // the camera looks north
await sleep(300);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await sleep(5200);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const walked = await page.evaluate(() => ({ x: window.__game.goose.root.position.x, z: window.__game.goose.root.position.z }));
check("the goose can run from the village (0, 38) north to the street", walked.z > 66 && Math.abs(walked.x) < 2, `reached (${walked.x.toFixed(1)}, ${walked.z.toFixed(1)})`);

// ---------- The people ----------
const people = await page.evaluate(() => window.__game.humans.filter((h) => h.name.startsWith("suburbs_")).map((h) => ({ name: h.name, label: h.label })));
check("8 or fewer people, with unique names and friendly labels", people.length >= 7 && people.length <= 8 && new Set(people.map((p) => p.name)).size === people.length && people.every((p) => p.label !== p.name), people.map((p) => p.label).join(", "));
const allDefined = await page.evaluate(() => ["shoe", "alarm", "chair", "tp", "follow", "silent", "bodyguard", "delivery"].every((id) => window.__game.tasks.get(`suburbs_${id}`)?.district === "suburbs"));
check("all 8 pranks are defined for the suburbs", allDefined);

// ---------- Sleep: everyone is in bed at 5 AM ----------
await hours(5);
await sleep(300);
const night = await page.evaluate(() => window.__game.ctx.suburbs.residents.map((r) => r.h.hidden));
check("the residents are asleep (hidden) at 5 AM", night.length >= 5 && night.every((x) => x));
const courierNight = await page.evaluate(() => ({ courier: !window.__game.ctx.suburbs.courier.hidden, jogger: !window.__game.ctx.suburbs.jogger.hidden }));
check("the courier and the jogger are out and about at 5 AM", courierNight.courier && courierNight.jogger);

// ---------- Prank 2: Morning Alarm ----------
await page.evaluate(() => { window.__game.__random = Math.random; Math.random = () => 0.99; }); // woken people do not chase now: keeps the test steady
const honkNear = async (id, t = 4.5) => {
  const h = house(id);
  await setGoose(h.front.x, h.front.z + h.dir * t);
  await sleep(120);
  await key("KeyH");
  await sleep(600);
};
await setGoose(0, 72); // the middle of the street: 14 m from the nearest door
await sleep(120);
await key("KeyH");
await sleep(400);
check("a honk far from any door wakes nobody", (await task("suburbs_alarm")).progress === 0);

await honkNear("S1");
const afterFirst = await page.evaluate(() => { const r = window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "higgins"); return { hidden: r.h.hidden, state: r.h.state }; });
check("a honk near a front door at 5 AM wakes that household (they pop out)", (await task("suburbs_alarm")).progress === 1 && !afterFirst.hidden);
await honkNear("S1");
check("honking at an awake house again does not count twice", (await task("suburbs_alarm")).progress === 1);

await hours(8);
await sleep(400);
check("a missed alarm starts over in the morning (progress back to 0)", (await task("suburbs_alarm")).progress === 0 && !(await task("suburbs_alarm")).done);
const morning = await page.evaluate(() => window.__game.ctx.suburbs.residents.map((r) => r.h.hidden));
check("everyone is up at 8 AM", morning.every((x) => !x));
await honkNear("S2");
await honkNear("S3");
await honkNear("N1");
check("honking after 7 AM does not count", (await task("suburbs_alarm")).progress === 0);

// Night again: put everybody at their door and set the clock to 11 PM
await setGoose(-30, 100); // the goose goes away, so nobody stands around suspicious
await page.evaluate((L) => {
  for (const r of window.__game.ctx.suburbs.residents) { const h = L.houses.find((h) => h.id === r.house.id); r.h.calmDown(); r.h.pose = "stand"; r.mode = "plan"; r.h.teleport(h.door.x, h.door.z); }
}, L);
await hours(23);
await sleep(500);
const night2 = await page.evaluate(() => window.__game.ctx.suburbs.residents.map((r) => `${r.cfg.id}:${r.h.hidden ? "asleep" : r.mode + "/" + r.h.state + "/woken=" + r.woken + "/culled=" + r.h.culled + "/h=" + window.__game.clock.hour.toFixed(1)}`));
check("people go to bed after 10 PM", night2.every((x) => x.endsWith("asleep")), night2.join(" "));
await honkNear("S1");
await honkNear("S2");
check("the alarm works again the next night (2 of 3)", (await task("suburbs_alarm")).progress === 2);
const woken = await page.evaluate(() => window.__game.ctx.suburbs.residents.filter((r) => !r.h.hidden).map((r) => r.cfg.id));
check("woken people are up, the other houses stay asleep", woken.length === 2 && woken.includes("higgins") && woken.includes("okafor"), woken.join(","));
await honkNear("S3");
const alarm = await task("suburbs_alarm");
check("Morning Alarm: 3 different sleeping houses woken before 7 AM", alarm.done, `${alarm.progress}/${alarm.target}`);
await sleep(1500);
const stillUp = await page.evaluate(() => window.__game.ctx.suburbs.residents.filter((r) => !r.h.hidden).length);
check("woken people stay up", stillUp === 3, `${stillUp} awake`);
await page.evaluate(() => { Math.random = window.__game.__random; });

// ---------- Morning: everybody wakes up and is visible ----------
await hours(10);
await sleep(600);
const day = await page.evaluate(() => window.__game.ctx.suburbs.residents.map((r) => r.h.hidden));
check("the residents are visible again at 10 AM", day.every((x) => !x));

// ---------- Prank 1: Shoe Thief ----------
await hide(true);
const grabItem = async (name) => {
  const p = await page.evaluate((name) => { const it = window.__game.items.find((i) => i.name === name); return { x: it.position.x, z: it.position.z }; }, name);
  await setGoose(p.x, p.z - 0.5);
  await sleep(120);
  await key("KeyE");
  return (await carried()) === name;
};
const dropAt = async (x, z, yaw) => {
  await setGoose(x, z, yaw);
  await sleep(120);
  await key("KeyE");
  await sleep(1800);
};
const resetTask = (id) => page.evaluate((id) => { const t = window.__game.tasks.get(id); t.done = false; t.progress = 0; }, id);

check("a shoe lies on the doormat and can be picked up", await grabItem("suburbs_shoe_higgins"));
await dropAt(-24, 72, 0);
check("a shoe dropped in the middle of the street is not hidden", !(await task("suburbs_shoe")).done);
check("(grab it again)", await grabItem("suburbs_shoe_higgins"));
const h1 = house("S1");
const hedgeC = { x: (h1.hedges[0].minX + h1.hedges[0].maxX) / 2, z: (h1.hedges[0].minZ + h1.hedges[0].maxZ) / 2 };
await dropAt(hedgeC.x, hedgeC.z + h1.dir * 0.95, h1.dir > 0 ? Math.PI : 0);
check("Shoe Thief: a stolen shoe dropped at a hedge counts", (await task("suburbs_shoe")).done);

await resetTask("suburbs_shoe");
check("(grab a second shoe)", await grabItem("suburbs_shoe_walt"));
await dropAt(L.outhouse.x, L.outhouse.z - 0.3, 0);
check("Shoe Thief: a shoe hidden in the outhouse counts", (await task("suburbs_shoe")).done);

await resetTask("suburbs_shoe");
check("(grab a third shoe)", await grabItem("suburbs_shoe_okafor"));
const pond = await page.evaluate(() => ({ x: window.__game.pond.x, z: window.__game.pond.z }));
await dropAt(pond.x, pond.z, 0);
check("Shoe Thief: a shoe dropped in the village pond counts", (await task("suburbs_shoe")).done);
await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(0, 0, 20); }); // leave the pond
await sleep(300);

// The owner chases a thief who carries their shoe in plain sight
await hide(false, ["rivera"]);
await page.evaluate((L) => { const r = window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "rivera"); r.h.teleport(L.houses.find((h) => h.id === "S4").door.x, 63); }, L);
check("(grab the fourth shoe)", await grabItem("suburbs_shoe_rivera"));
await sleep(100);
await page.evaluate(() => {
  const r = window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "rivera");
  window.__rivera = false;
  r.h.onStateChange.add((e) => { if (e.to === "chase") window.__rivera = true; });
  window.__game.goose.root.position.set(r.h.position.x, 0, r.h.position.z + 2); // 2 m from her, in plain sight
});
const chase = await waitFor(() => window.__rivera, null, 10000); // (her calm-down timer from the night test has to run out first)
const rdebug = await page.evaluate(() => { const g = window.__game; const r = g.ctx.suburbs.residents.find((r) => r.cfg.id === "rivera"); return `state=${r.h.state} susp=${r.h.suspicion.toFixed(2)} hidden=${r.h.hidden} culled=${r.h.culled} mode=${r.mode} d=${r.h.gooseDistance.toFixed(1)} carried=${g.goose.carriedItem?.name} stunned=${g.goose.isStunned}`; });
check("the owner of a stolen shoe chases the goose", chase, rdebug);
await sleep(3500); // she may have caught the goose: wait for the stun and the grace time to pass
await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(-30, 0, 100); });
await sleep(200);
if ((await carried()) !== null) await key("KeyE"); // drop the shoe far away
await hide(true);
await page.evaluate(() => { for (const r of window.__game.ctx.suburbs.residents) { r.h.calmDown(); } });

// ---------- Prank 3: Chair Thief ----------
await hide(false, ["higgins"]);
await page.evaluate((L) => {
  const g = window.__game; const s = g.ctx.suburbs;
  const r = s.residents.find((r) => r.cfg.id === "higgins");
  const h = L.houses.find((h) => h.id === "S1");
  r.h.calmDown();
  r.h.teleport(h.chair.x, h.front.z + 5.5);
  s.forceStep("higgins", "chair");
}, L);
// A chair that stays put: she simply sits down
const s1 = house("S1");
const sat = await waitFor(() => window.__game.ctx.suburbs.mode("higgins") === "seated", null, 12000);
const seatPose = await page.evaluate(() => window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "higgins").h.pose);
check("a resident walks to the porch chair and sits down", sat && seatPose === "sit");
check("sitting in an untouched chair does not count as a prank", !(await task("suburbs_chair")).done);

// The chair is gone before she even starts walking: she looks around confused, no fall
await setGoose(s1.chair.x + 1.2, s1.chair.z, 0);
await sleep(150);
await key("KeyE");
await setGoose(s1.chair.x + 7, s1.chair.z + 2 * s1.dir); // carry it off and drop it
await sleep(150);
await key("KeyE");
await sleep(1500);
await setGoose(-30, 100); // and leave
await page.evaluate((L) => {
  const s = window.__game.ctx.suburbs; const h = L.houses.find((h) => h.id === "S1");
  const r = s.residents.find((r) => r.cfg.id === "higgins");
  r.h.calmDown();
  r.h.pose = "stand"; r.h.teleport(h.chair.x, h.front.z + 5.5);
  s.forceStep("higgins", "chair");
}, L);
const confused = await waitFor(() => window.__game.ctx.suburbs.mode("higgins") === "confused", null, 4000);
await sleep(2500);
check("a chair that was already missing makes her look confused, not fall", confused && !(await task("suburbs_chair")).done);

// Pull the chair away during the final approach: she falls on her back
await page.evaluate((L) => {
  const s = window.__game.ctx.suburbs; const h = L.houses.find((h) => h.id === "S1");
  const r = s.residents.find((r) => r.cfg.id === "higgins");
  r.chair.resetToStart();
  r.h.calmDown();
  r.h.pose = "stand"; r.h.teleport(h.chair.x, h.front.z + 5.5);
  s.forceStep("higgins", "chair");
}, L);
await setGoose(s1.chair.x + 1.4, s1.chair.z); // standing beside the chair
const near = await waitFor((L) => { const r = window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "higgins"); const d = Math.hypot(r.h.position.x - L.x, r.h.position.z - L.z); return window.__game.ctx.suburbs.mode("higgins") === "chairWalk" && d < 2.3; }, s1.chair, 12000);
await key("KeyE"); // snatch the chair away at the last moment
const chairName = await carried();
await setGoose(s1.chair.x + 8, s1.chair.z); // run off with it
check("the goose can grab the porch chair (light enough to carry)", near && chairName === "suburbs_chair_higgins", `carrying ${chairName}`);
const fell = await waitFor(() => window.__game.ctx.suburbs.mode("higgins") === "fall", null, 6000);
const fallPose = await page.evaluate(() => window.__game.ctx.suburbs.residents.find((r) => r.cfg.id === "higgins").h.pose);
check("she falls on her back (pose lie) when the chair is pulled away", fell && fallPose === "lie");
check("Chair Thief completes", (await task("suburbs_chair")).done);
await key("KeyE"); // let go of the chair
await hide(true);

// ---------- Prank 4: Toilet Paper Disaster ----------
const out = L.outhouse;
const walkGoose = (fromX, toX, z, stepSize) => page.evaluate(async ([fromX, toX, z, step]) => {
  const g = window.__game.goose;
  const dir = Math.sign(toX - fromX);
  for (let x = fromX; dir * (toX - x) > 0; x += dir * step) {
    g.root.position.set(x, 0, z);
    await new Promise((r) => requestAnimationFrame(r));
  }
}, [fromX, toX, z, stepSize]);
await walkGoose(31.5, 66, 93.5, 0.4); // 35 m of walking without the roll
const noRoll = await task("suburbs_tp");
check("walking around without the roll does nothing", noRoll.progress === 0 && !noRoll.done);
const pieces0 = await page.evaluate(() => window.__game.scene.meshes.filter((m) => m.name.startsWith("suburbs_paper")).length);
check("no paper trail without carrying the roll", pieces0 === 0);
await setGoose(out.x, out.z - 0.45, 0);
await sleep(150);
await key("KeyE");
check("the toilet paper roll in the outhouse can be picked up", (await carried()) === "suburbs_toiletPaper");
await walkGoose(out.x, 66, 93.5, 0.4);
const tp = await task("suburbs_tp");
const trail = await page.evaluate(() => window.__game.scene.meshes.filter((m) => m.name.startsWith("suburbs_paper")).length);
check("a paper trail unrolls behind the goose", trail >= 20, `${trail} pieces`);
check("Toilet Paper Disaster completes after 25 m carried", tp.done, `${tp.progress}/${tp.target}`);
await walkGoose(66, 6, 93.5, 0.4);
const trailMax = await page.evaluate(() => window.__game.scene.meshes.filter((m) => m.name.startsWith("suburbs_paper")).length);
check("the number of paper pieces is capped (90)", trailMax <= 90 && trailMax >= 80, `${trailMax} pieces after 90 m`);
await key("KeyE");

// ---------- Prank 8: The Delivery Thief ----------
await page.evaluate(() => window.__game.ctx.suburbs.resetCourier(3)); // the next parcel goes to the fourth house (S4)
const delivered = await waitFor(() => window.__game.ctx.suburbs.onDoorstep("suburbs_parcel_0"), null, 40000);
const cdebug = await page.evaluate(() => { const s = window.__game.ctx.suburbs; return `${s.courierState.mode} at ${s.courier.position.x.toFixed(1)},${s.courier.position.z.toFixed(1)} culled=${s.courier.culled} state=${s.courier.state} goose=${window.__game.goose.position.x.toFixed(0)},${window.__game.goose.position.z.toFixed(0)}`; });
check("the courier carries a parcel from the van to a doorstep and puts it down", delivered, cdebug);
await sleep(300);
check("(grab the parcel from the doorstep)", await grabItem("suburbs_parcel_0"));
check("a parcel already on a doorstep does not count", (await task("suburbs_delivery")).progress === 0);
await key("KeyE"); // drop it again
// Step off the doorstep: a goose loitering 1.5 m from the courier makes him stop and watch it (people walk off with a
// bounded acceleration now, so whether he got clear of the 2.5 m "always noticed" range first was a coin toss).
await setGoose(52, 58);

const carrying = await waitFor(() => window.__game.ctx.suburbs.courier.heldItem("hand") !== null, null, 20000);
check("the courier picks up the next parcel at the van", carrying);
await page.evaluate(() => {
  const c = window.__game.ctx.suburbs.courier;
  window.__chased = false;
  c.onStateChange.add((e) => { if (e.to === "chase") window.__chased = true; });
  window.__game.goose.root.position.set(c.position.x + 0.9, 0, c.position.z);
});
await sleep(100);
await key("KeyE");
check("a parcel snatched out of the courier's hands counts (1 of 3)", (await task("suburbs_delivery")).progress === 1);
// He may already have been chasing (he can notice a goose this close before the snatch), which sends no new event.
check("the courier chases the goose", await page.evaluate(() => window.__chased || window.__game.ctx.suburbs.courier.state === "chase"));
await page.evaluate(() => { window.__game.ctx.suburbs.courier.setHidden(true); });
await sleep(3500); // he may have caught the goose: wait for the stun and the grace time to pass
if ((await carried()) !== null) await key("KeyE"); // drop what is still in the beak
check("(grab a parcel from the stack at the van)", await grabItem("suburbs_parcel_4"));
check("a parcel from the stack counts (2 of 3)", (await task("suburbs_delivery")).progress === 2);
await key("KeyE");
check("(grab another parcel from the stack)", await grabItem("suburbs_parcel_5"));
const delivery = await task("suburbs_delivery");
check("The Delivery Thief: 3 parcels stolen", delivery.done, `${delivery.progress}/${delivery.target}`);
await key("KeyE");
await page.evaluate(() => { window.__game.ctx.suburbs.courier.setHidden(false); });

// ---------- Prank 5, 6, 7: the jogger is the test person ----------
await page.evaluate(() => {
  window.__says = [];
  const j = window.__game.ctx.suburbs.jogger;
  j.onSay.add((e) => window.__says.push(e.text));
});
// Keeps the goose `behind` meters behind the jogger for `seconds`.
const stayBehind = (seconds, behind) => page.evaluate(async ([seconds, behind]) => {
  const g = window.__game;
  const j = g.ctx.suburbs.jogger;
  const t0 = performance.now();
  while (performance.now() - t0 < seconds * 1000) {
    const f = j.forward;
    g.goose.root.position.set(j.position.x - f.x * behind, 0, j.position.z - f.z * behind);
    await new Promise((r) => requestAnimationFrame(r));
  }
}, [seconds, behind]);

await hours(10);
await stayBehind(12, 3);
await setGoose(-20, 100); // 2 s out of range
await sleep(2000);
await stayBehind(14, 3);
check("Follow Me restarts when the goose is out of range for more than a second", !(await task("suburbs_follow")).done);
await stayBehind(26, 3);
check("Follow Me: staying within 6 m of the same person for 25 s completes it", (await task("suburbs_follow")).done);
const says = await page.evaluate(() => window.__says);
check("the followed person gets unnerved (speech bubbles)", says.some((s) => s.includes("following")), says.join(" | "));

// Bodyguard: the jogger runs east along the south sidewalk. The goose stands in her way.
const block = (seconds, ahead) => page.evaluate(async ([seconds, ahead]) => {
  const g = window.__game; const s = g.ctx.suburbs; const j = s.jogger;
  const t0 = performance.now();
  while (performance.now() - t0 < seconds * 1000) {
    g.goose.root.position.set(j.position.x + ahead, 0, j.position.z);
    await new Promise((r) => requestAnimationFrame(r));
  }
}, [seconds, ahead]);
await page.evaluate((z) => { const s = window.__game.ctx.suburbs; s.jogger.teleport(20, z); s.jogNav.i = 1; }, L.sidewalkZ); // heading east
await setGoose(20, 62); // standing off to the side
await sleep(4000);
check("standing beside a person's path does not block them", (await task("suburbs_bodyguard")).progress === 0 && !(await task("suburbs_bodyguard")).done);
await page.evaluate((z) => { const s = window.__game.ctx.suburbs; s.jogger.teleport(20, z); s.jogNav.i = 1; }, L.sidewalkZ);
await block(3, 1.0);
check("blocking someone for 3 s is not enough yet", !(await task("suburbs_bodyguard")).done);
await setGoose(40, 62); // step aside: she runs on
await sleep(2500);
await block(3.2, 1.0);
check("Personal Bodyguard: 5 s of blocking in total completes it", (await task("suburbs_bodyguard")).done);
const says2 = await page.evaluate(() => window.__says);
check("a blocked person says things like \"Excuse me?\"", says2.some((s) => s.includes("Excuse me")) && says2.some((s) => s.includes("MOVE")), says2.slice(-4).join(" | "));

// ---------- Prank 6: The Silent Goose (a person standing still on the sidewalk) ----------
await page.evaluate((z) => {
  const g = window.__game; const o = g.ctx.suburbs.residents.find((r) => r.cfg.id === "okafor");
  o.h.setHidden(false);
  o.h.behavior = { update(h) { h.stop(); } }; // stands still and ignores the rest of his routine
  o.h.calmDown();
  o.h.teleport(10, z);
  o.h.root.rotation.y = Math.PI / 2; // looking east (+x)
  g.goose.stealth = true;
  g.goose.detectionScale = 0.5;
}, L.sidewalkZ);
const behindOkafor = (seconds, behind) => page.evaluate(async ([seconds, behind]) => {
  const g = window.__game; const h = g.ctx.suburbs.residents.find((r) => r.cfg.id === "okafor").h;
  const t0 = performance.now();
  let maxSuspicion = 0;
  while (performance.now() - t0 < seconds * 1000) {
    const f = h.forward;
    g.goose.root.position.set(h.position.x - f.x * behind, 0, h.position.z - f.z * behind);
    maxSuspicion = Math.max(maxSuspicion, h.suspicion);
    await new Promise((r) => requestAnimationFrame(r));
  }
  return maxSuspicion;
}, [seconds, behind]);
const sneakA = await behindOkafor(12, 3.5);
check("a sneaking goose behind someone does not raise suspicion", sneakA < 0.3, `max suspicion ${sneakA.toFixed(2)}`);
await key("KeyH"); // honking breaks the silence
await setGoose(10, 96); // far away, so he calms down
await sleep(5000);
await behindOkafor(14, 3.5);
check("a honk resets The Silent Goose", !(await task("suburbs_silent")).done);
await behindOkafor(9, 3.5);
check("The Silent Goose: 20 s near someone without honking and unnoticed completes it", (await task("suburbs_silent")).done);
await page.evaluate(() => { const g = window.__game.goose; g.stealth = false; g.detectionScale = 1; });

// ---------- Done ----------
await page.screenshot({ path: "/tmp/goose-suburbs.png" });
const allDone = await page.evaluate(() => ["shoe", "alarm", "chair", "tp", "follow", "silent", "bodyguard", "delivery"].filter((id) => !window.__game.tasks.get(`suburbs_${id}`).done));
check("all 8 Maple Street pranks were completed in this run", allDone.length === 0, allDone.join(","));

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
