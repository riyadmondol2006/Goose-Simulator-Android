import { launch, URL } from "./browser.mjs";

// Tests the Fountain Park district: its scenery, the way in from the village, and the eight park pranks
// (each one is set up by teleporting the goose and the people, then checked, plus "should NOT count" cases).
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};
const errors = [];

let page = null;
// Opens a fresh game (clean localStorage, so NPC grudges from other runs cannot matter) and presses Play.
async function fresh() {
  if (page) await page.close();
  page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  await page.addInitScript(() => localStorage.clear());
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game && !!window.__park, null, { timeout: 30000 });
  await page.click('.menu.main [data-action="play"]');
  await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
  // Everyone who is not part of the park goes far away, and every speech bubble is recorded.
  await page.evaluate(() => {
    const g = window.__game;
    for (const h of g.humans) if (!h.name.startsWith("park_")) h.position.set(60, 0, 60);
    window.__says = [];
    window.__chased = [];
    for (const h of g.humans) {
      h.onSay.add((e) => window.__says.push(`${h.name}: ${e.text}`));
      h.onStateChange.add((c) => { if (c.to === "chase") window.__chased.push(h.name); });
    }
  });
}
const chased = async (name) => (await page.evaluate(() => window.__chased)).includes(name);
const says = async (text) => (await page.evaluate(() => window.__says)).some((s) => s.includes(text));
// Everybody in the park forgets what they just saw (so an earlier honk cannot start a chase that ruins the next step).
const calm = () => page.evaluate(() => { for (const h of window.__game.humans) if (h.name.startsWith("park_")) h.calmDown(); });
const place = (x, z, alpha) =>
  page.evaluate(([x, z, a]) => {
    const g = window.__game;
    g.goose.root.position.set(x, 0, z);
    if (a !== undefined) g.scene.activeCamera.alpha = a;
  }, [x, z, alpha]);
const task = (id) => page.evaluate((id) => { const t = window.__game.tasks.get(id); return { done: t.done, progress: t.progress }; }, id);
const press = async (code, wait = 150) => { await page.keyboard.press(code); await sleep(wait); };
const waitFor = async (fn, arg, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(200);
  }
  return false;
};
const SOUTH = Math.PI / 2; // camera angles: W walks south / east / north
const EAST = Math.PI;
const NORTH = -Math.PI / 2;

// ---------- Scenery ----------
await fresh();
const scenery = await page.evaluate(() => {
  const s = window.__game.scene;
  const merged = s.meshes.filter((m) => m.name.startsWith("merged_park"));
  const tasks = window.__game.tasks.tasks.filter((t) => t.district === "park");
  const people = window.__game.humans.filter((h) => h.name.startsWith("park_"));
  return {
    merged: merged.length,
    vertices: merged.reduce((n, m) => n + m.getTotalVertices(), 0),
    total: s.meshes.length,
    tasks: tasks.map((t) => ({ id: t.id, hint: t.hint })),
    people: people.length,
    labels: people.every((h) => h.label && h.label !== h.name),
  };
});
check("the park has merged scenery meshes", scenery.merged >= 1 && scenery.vertices > 5000, `${scenery.merged} meshes, ${scenery.vertices} vertices`);
check("8 park pranks, all with ids 'park_...' and a hint", scenery.tasks.length === 8 && scenery.tasks.every((t) => t.id.startsWith("park_") && t.hint.length > 10), scenery.tasks.map((t) => t.id).join(","));
check("at most 10 park people, all with friendly labels", scenery.people >= 8 && scenery.people <= 10 && scenery.labels, `${scenery.people} people`);

const geometry = await page.evaluate(() => {
  const c = window.__game.goose.colliders;
  const blockedAt = (x, z, feet = 0) => { const p = { x, z }; c.resolve(p, 0.4, feet); return Math.hypot(p.x - x, p.z - z) > 0.001; };
  // the straight line south from the signpost into the fountain square
  const entrance = [];
  for (let z = -9; z >= -33; z -= 0.5) for (const x of [-0.5, 0, 0.5, 1]) if (blockedAt(x, z)) entrance.push(`${x},${z}`);
  // the way east toward the zoo path along z = -50
  const east = [];
  for (let x = 24; x <= 40; x += 0.5) for (const dz of [-1.5, 0, 1.5]) if (blockedAt(x, -50 + dz)) east.push(`${x},${-50 + dz}`);
  // the fountain wall: solid for a walking goose, hoppable for a jumping one
  const wall = { walking: blockedAt(0, -40 - 3.6), jumping: blockedAt(0, -40 - 3.6, 0.6), inside: blockedAt(1.7, -40) };
  const flowers = window.__park.flowers();
  return { entrance, east, wall, flowers: flowers.count };
});
check("nothing blocks the path from the village signpost to the fountain", geometry.entrance.length === 0, geometry.entrance.slice(0, 4).join(" | "));
check("the east edge around z = -50 is open for the zoo path", geometry.east.length === 0, geometry.east.slice(0, 4).join(" | "));
check("the fountain wall blocks a walking goose but not a jumping one, and the inside is open", geometry.wall.walking && !geometry.wall.jumping && !geometry.wall.inside, JSON.stringify(geometry.wall));
check("there are plenty of flowers in the beds", geometry.flowers >= 100, `${geometry.flowers}`);

// Really walk it: from the plaza south down the path, running for 4 s (about 32 m).
// (x = 0.7: the village signpost stands exactly at (0, -6) and a player walks around it.)
await place(0.7, -5, SOUTH);
await sleep(300);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await sleep(4000);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const walked = await page.evaluate(() => window.__game.goose.root.position.z);
check("the goose runs from the plaza down the path without getting stuck", walked < -30, `reached z=${walked.toFixed(1)}`);
const district = await page.evaluate(() => document.body.innerText.toLowerCase().includes("fountain park"));
check("the HUD shows the Fountain Park prank list", district);

// ---------- 1. Steal the Sandwich ----------
await fresh();
await place(-5.9, -40.3, EAST);
await sleep(400);
// The moment the goose takes the lunch it is put 16 m from the victim (otherwise the victim catches it within a blink).
await page.evaluate(() => {
  const g = window.__game.goose;
  g.onGrab.addOnce((item) => {
    window.__grabbed = item.name;
    const h = window.__park.sitterHuman(0);
    g.root.position.set(h.position.x, 0, h.position.z - 16);
  });
});
await press("KeyE", 300);
const grabbed = await page.evaluate(() => window.__grabbed);
check("the goose can snatch the lunch out of a sitter's hand", grabbed === "park_lunchSandwich", `${grabbed}`);
const lou = await page.evaluate(() => window.__park.sitterHuman(0).state);
check("the robbed sitter reacts (chases)", lou === "chase" || lou === "flee", lou);
check("carrying the lunch 15 m away completes Steal the Sandwich", await waitFor(() => window.__game.tasks.isDone("park_sandwich"), null, 3000));

// not when the goose is caught (or drops it) before getting away
await fresh();
await place(-5.9, -40.3, EAST);
await sleep(400);
await press("KeyE", 800); // the sitter catches the goose at once and the lunch flies out of its beak
await page.evaluate(() => { const h = window.__park.sitterHuman(0); window.__game.goose.root.position.set(h.position.x, 0, h.position.z - 16); });
await sleep(800);
check("losing the lunch before getting away does not count", !(await task("park_sandwich")).done);

// ---------- 2. Fake Friend ----------
await fresh();
await place(-12, -40.2, EAST);
await sleep(300);
await page.keyboard.down("KeyW"); // walk up to the bench
await sleep(850);
await page.keyboard.up("KeyW");
await sleep(500);
const friendlyBefore = await page.evaluate(() => window.__park.friendly()[0]);
check("a calm goose is not 'friendly' yet right after arriving", !friendlyBefore);
check("the friendly moment comes after 4 s of calm", await waitFor(() => window.__park.friendly()[0], null, 9000));
check("the sitter says 'Aww, hello little goose!'", await says("Aww, hello little goose!"));
const lowSuspicion = await page.evaluate(() => window.__park.sitterHuman(0).suspicion);
check("the sitter's suspicion stays low while friendly", lowSuspicion < 0.3, lowSuspicion.toFixed(2));
check("Fake Friend is not done before the theft", !(await task("park_fakeFriend")).done);
await press("KeyE");
check("stealing the food during the friendly moment completes Fake Friend", await waitFor(() => window.__game.tasks.isDone("park_fakeFriend"), null, 3000));

// negative: honking ruins it (no friendly moment, stealing does not count)
await fresh();
await place(-12, -40.2, EAST);
await sleep(300);
await page.keyboard.down("KeyW");
await sleep(850);
await page.keyboard.up("KeyW");
await press("KeyH");
await sleep(5000);
check("after a honk the sitter does not become friendly (for a while)", !(await page.evaluate(() => window.__park.friendly()[0])));
await press("KeyE");
await sleep(500);
check("stealing the food without the friendly moment does not complete Fake Friend", !(await task("park_fakeFriend")).done);

// negative: a goose carrying something is not a friend
await fresh();
await place(2, 3.2, EAST); // the apple lies in the plaza at (2, 4)
await sleep(500);
await press("KeyE");
const carrying = await page.evaluate(() => window.__game.goose.carriedItem?.name);
await place(-5.9, -40.3, EAST);
await sleep(7000);
check("a goose with something in its beak does not make friends", carrying === "apple" && !(await page.evaluate(() => window.__park.friendly()[0])), `carrying ${carrying}`);

// ---------- 3. Picnic Destroyer ----------
await fresh();
// running past (6 m away from the blanket) does nothing
await place(30, -60, SOUTH);
await sleep(300);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await sleep(1500);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
check("running past the picnic scatters nothing", (await page.evaluate(() => window.__park.scattered())) === 0 && (await task("park_picnic")).progress === 0);
const picnicItems = await page.evaluate(() => window.__park.picnicItems.length);
check("the blanket has 6 or more picnic items", picnicItems >= 6, `${picnicItems}`);
for (const x of [17, 16.4, 17.6, 17]) {
  if ((await task("park_picnic")).done) break;
  await place(x, -60.5, SOUTH);
  await sleep(300);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleep(1500);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  await sleep(1200);
}
check("running through the picnic scatters 4 things (Picnic Destroyer)", await waitFor(() => window.__game.tasks.isDone("park_picnic"), null, 5000), JSON.stringify(await task("park_picnic")));
check("the picnickers shout 'OUR PICNIC!'", await says("OUR PICNIC!"));
check("the picnickers jump up and chase", (await chased("park_picnicPam")) && (await chased("park_picnicPete")));

// ---------- 4. Imposter Goose ----------
await fresh();
// nobody watching: the timer does not run
await page.evaluate(() => { for (const h of window.__game.humans) if (h.name.startsWith("park_")) h.position.set(30, 0, -100); });
await place(-20, -40);
await sleep(2500);
check("standing on the plinth with nobody watching does not count", (await page.evaluate(() => window.__park.statueTime())) === 0);

await fresh();
await place(-20, -40, SOUTH);
await sleep(3500);
const t1 = await page.evaluate(() => window.__park.statueTime());
check("standing still on the plinth in front of a watcher starts the timer", t1 > 1.5, `${t1.toFixed(1)} s`);
const ray = await page.evaluate(() => ({ s: window.__park.sitterHuman(2).suspicion, state: window.__park.sitterHuman(2).state }));
check("the watcher stays calm (statue pretending)", ray.s < 0.3 && ray.state !== "chase", `suspicion ${ray.s.toFixed(2)}, ${ray.state}`);
await press("KeyH", 400);
check("honking resets the statue timer", (await page.evaluate(() => window.__park.statueTime())) < 1.5);
await sleep(3000);
await page.keyboard.down("KeyD"); // moving resets it too
await sleep(300);
await page.keyboard.up("KeyD");
await place(-20, -40);
await sleep(600);
check("after the interruptions it is not done", !(await task("park_imposter")).done);
check("standing still for 10 s completes Imposter Goose", await waitFor(() => window.__game.tasks.isDone("park_imposter"), null, 25000));
check("the watcher says 'Did that statue just blink?!'", await says("Did that statue just blink?!"));

// ---------- 5. Garden Terrorist ----------
await fresh();
await place(0, -20);
await sleep(400);
check("walking on the path tramples nothing", (await page.evaluate(() => window.__park.flowers().trampled)) === 0);
const standing = await page.evaluate(() => window.__park.flowers().standing());
// stand on one flower at a time, spread out, until 12 are flat
const bedA = standing.filter((f) => f.x < 0 && f.z > -30);
for (let i = 0; i < bedA.length; i += 2) {
  await page.evaluate(([x, z]) => window.__game.goose.root.position.set(x, 0, z), [bedA[i].x, bedA[i].z]);
  await sleep(120);
  if ((await task("park_garden")).done) break;
}
const garden = await task("park_garden");
check("trampling 12 flowers completes Garden Terrorist", garden.done, `${garden.progress}/12`);
const flatCount = await page.evaluate(() => window.__park.flowers().trampled);
check("the trampled flowers are really flattened", flatCount >= 12, `${flatCount} flat`);
check("the gardener gets furious and chases", await waitFor(() => window.__chased.includes("park_gardener"), null, 3000));
check("the gardener shouts", await says("flowers"));

// ---------- 6. Fountain Swimmer ----------
await fresh();
// flapping outside the fountain splashes nobody
await page.evaluate(() => {
  const p = window.__park.people;
  p.stroller.position.set(6, 0, -34);
  p.picnicker1.position.set(7, 0, -34);
  p.picnicker2.position.set(5, 0, -35);
});
await place(6, -32);
await sleep(400);
await press("KeyF");
check("flapping outside the fountain splashes nobody", (await page.evaluate(() => window.__park.splashed())) === 0 && (await task("park_swimmer")).progress === 0);
await sleep(2300);

// hop over the wall for real: walk south from the north side and jump
await place(0, -35.3, SOUTH);
await sleep(500);
await page.keyboard.down("KeyW");
await page.keyboard.press("Space");
await sleep(900);
await page.keyboard.up("KeyW");
await sleep(600);
const inside = await page.evaluate(() => { const g = window.__game.goose; return { r: Math.hypot(g.position.x, g.position.z + 40), y: g.position.y }; });
check("the goose can jump over the low wall and land inside the fountain", inside.r < 3.0 && inside.y < 0.2, `${inside.r.toFixed(1)} m from the middle`);

// two people near: two splashed, not done yet
await page.evaluate(() => {
  const g = window.__game.goose.position;
  const p = window.__park.people;
  p.stroller.position.set(g.x + 4, 0, g.z - 1);
  p.picnicker1.position.set(g.x - 4, 0, g.z + 1);
  p.picnicker2.position.set(60, 0, -100); // too far
});
await sleep(300);
await press("KeyF");
await sleep(400);
let swim = await task("park_swimmer");
check("a flap in the water splashes the two people close by", swim.progress === 2 && !swim.done, `${swim.progress}/3`);
check("the splashed people shout 'MY CLOTHES!' and run", (await says("MY CLOTHES!")) && (await page.evaluate(() => window.__park.people.stroller.state)) === "flee");
const splashVisible = await page.evaluate(() => window.__game.scene.getMeshByName("park_splashRing")?.isEnabled());
check("a splash shows up in the water", splashVisible === true);
// the same people again do not count twice; a third person does
await sleep(2200);
await page.evaluate(() => {
  const g = window.__game.goose.position;
  window.__park.people.picnicker2.position.set(g.x + 3, 0, g.z + 2);
  window.__park.people.stroller.position.set(g.x + 4, 0, g.z - 1);
});
await sleep(300);
await press("KeyF");
check("splashing a third different person completes Fountain Swimmer", await waitFor(() => window.__game.tasks.isDone("park_swimmer"), null, 3000));

// ---------- 7. Park Takeover ----------
await fresh();
const seatedAtStart = await page.evaluate(() => window.__park.sitters().filter((s) => s.seated).length);
check("three benches start with a sitter", seatedAtStart === 3, `${seatedAtStart}`);
// a honk from far away does nothing
await place(-14.5, -40, EAST);
await sleep(300);
await press("KeyH", 700);
check("a honk from 7 m away does not make a sitter leave", (await page.evaluate(() => window.__park.sitters()[0].seated)));
const spots = [[-5.5, -40], [5.5, -40], [-20, -44.5]];
for (let i = 0; i < 3; i++) {
  await place(spots[i][0], spots[i][1]);
  await sleep(250);
  await press("KeyH", 700);
  if (i === 1) check("two empty benches are not enough", !(await task("park_takeover")).done && (await page.evaluate(() => window.__park.sitters().filter((s) => !s.seated).length)) === 2);
}
check("honking all three sitters away completes Park Takeover", await waitFor(() => window.__game.tasks.isDone("park_takeover"), null, 4000));
const away = await page.evaluate(() => window.__park.sitters().map((s) => s.awayFor));
check("the sitters stay away for about 30 s", away.every((a) => a > 15 && a <= 30), away.map((a) => a.toFixed(0)).join(","));
// ...then they come back (skip the waiting time; the goose is far away so nobody sees them pop back if they got stuck)
await place(38, -50);
await page.evaluate(() => { window.__park.clock.time += 40; });
check("after the 30 s the sitters walk back to their benches", await waitFor(() => window.__park.sitters().every((s) => s.seated), null, 60000), (await page.evaluate(() => window.__park.sitters().map((s) => s.seated).join(","))));

// ---------- 8. The Wedding Crasher ----------
await fresh();
check("the ceremony is on at the start", await page.evaluate(() => window.__park.isCeremony()));
const couple = await page.evaluate(() => { const p = window.__park.people; return { bride: p.bride.position.z, groom: p.groom.position.z, off: p.officiant.position.z }; });
check("the couple and the officiant stand at the arch", couple.bride < -94 && couple.groom < -94 && couple.off < -96, JSON.stringify(couple));
// break: a honk at the arch does not count
await page.evaluate(() => window.__park.setWeddingTime(55));
await place(0, -94.5, SOUTH);
await sleep(400);
check("it is the break now", !(await page.evaluate(() => window.__park.isCeremony())));
await press("KeyH", 700);
check("honking at the arch during the break does not count", !(await task("park_wedding")).done);
await calm();
// ceremony but too far from the arch
await page.evaluate(() => window.__park.setWeddingTime(5));
await place(0, -85, SOUTH);
await sleep(300);
await press("KeyH", 700);
check("honking far from the arch during the ceremony does not count", !(await task("park_wedding")).done);
await calm();
// ceremony and close
await place(0, -94.5, SOUTH);
await sleep(300);
await press("KeyH", 700);
check("honking at the arch during the ceremony completes The Wedding Crasher", await waitFor(() => window.__game.tasks.isDone("park_wedding"), null, 3000));
check("the bride says 'NOT TODAY!'", await says("NOT TODAY!"));
check("the groom chases the goose", await waitFor(() => window.__chased.includes("park_groom"), null, 3000));

// the ceremony loops: after 50 s a break starts and the couple go and mingle
await fresh();
await page.evaluate(() => window.__park.setWeddingTime(49.5));
await place(20, -90);
await sleep(8000);
const loop = await page.evaluate(() => ({ ceremony: window.__park.isCeremony(), brideX: window.__park.people.bride.position.x }));
check("after the ceremony comes a break and the bride walks off", !loop.ceremony && loop.brideX > 3, JSON.stringify(loop));

const gstats = await page.evaluate(() => ({ meshes: window.__game.scene.meshes.length }));
console.log(`(${gstats.meshes} meshes in the whole scene)`);
console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
