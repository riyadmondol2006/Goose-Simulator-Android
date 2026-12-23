import { mkdirSync } from "node:fs";
import { launch, openGame } from "./browser.mjs";

// Tests how the goose and the people move (docs/MOVEMENT_PLAN.md): feet that follow the real movement (no running in
// place, no sliding), turns as curves, the honk posture, chasers that reach only when close, crowds that idle out
// of step and drift apart, and that the goose still turns and stops quickly.
// Screenshots of a few frame sequences go to /tmp/goose-move/ (set SHOTS=0 to skip them).

const browser = await launch();
const page = await openGame(browser, { viewport: { width: 1000, height: 600 } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};
const SHOT_DIR = "/tmp/goose-move";
const shots = process.env.SHOTS !== "0";
if (shots) mkdirSync(SHOT_DIR, { recursive: true });
const sequence = async (name, count, gapMs) => {
  if (!shots) return;
  for (let i = 0; i < count; i++) {
    await page.screenshot({ path: `${SHOT_DIR}/${name}-${i}.png` });
    await sleep(gapMs);
  }
};

// Helpers inside the page: a recorder that samples every rendered frame, and a way to script one person.
await page.evaluate(() => {
  const g = window.__game;
  const camera = g.scene.activeCamera;
  window.__mv = {
    rec: null,
    sample: null,
    start(fn) { this.rec = []; this.sample = fn; },
    stop() { const r = this.rec; this.rec = null; this.sample = null; return r; },
    // Where a point given in a node's own space is in the world (x, y, z).
    world(node, x, y, z) {
      const m = node.getWorldMatrix().m;
      return [x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14]];
    },
    person(name) { return g.humans.find((h) => h.name === name); },
    nodes(h, name) { return h.root.getChildTransformNodes(false, (n) => n.name === name); },
    // A person that walks where window.__mv.target says (or stands still when it is null).
    script(h) {
      h.calmDown();
      h.pose = "stand";
      h.behavior = { ignoresGoose: true, update: (human, dt) => { const t = window.__mv.target; if (t) human.moveTo(t.x, t.z, dt, t.speed); else human.stop(); } };
    },
    // Fixes the camera behind a goose that faces +z (so W walks +z and S walks -z).
    cameraNorth() { camera.alpha = -Math.PI / 2; camera.beta = 1.15; },
    // The camera east of the goose, looking west (for pictures of people coming from the west).
    cameraWest() { camera.alpha = 0; camera.beta = 1.1; },
  };
  g.scene.onAfterRenderObservable.add(() => {
    const mv = window.__mv;
    if (mv.rec && mv.sample) mv.rec.push(mv.sample(performance.now()));
  });
});
// Everyone far away and calm, so nobody walks into the tests (the village trio stays near the plaza for the crowd tests).
const parkEveryone = () => page.evaluate(() => {
  const g = window.__game;
  for (const h of g.humans) { h.suspicion = 0; h.anger = 0; }
});
await parkEveryone();

// ---------- 1. The goose pushing against a wall stops stepping ----------
// The shop's front wall is at z = 28 (x = 9). Walk north into it for 1.5 s.
await page.evaluate(() => {
  const g = window.__game;
  g.goose.root.position.set(9, 0, 25.6);
  g.goose.root.rotation.y = 0;
  window.__mv.cameraNorth();
  window.__stepTimes = [];
  g.goose.onStep.add(() => window.__stepTimes.push(performance.now()));
});
await sleep(400);
await page.evaluate(() => window.__mv.start((t) => ({ t, z: window.__game.goose.position.z })));
await page.keyboard.down("KeyW");
await sleep(1600);
await page.keyboard.up("KeyW");
let rec = await page.evaluate(() => window.__mv.stop());
let steps = await page.evaluate(() => window.__stepTimes.splice(0));
{
  // The first frame the goose made no more progress (within 1 cm of its furthest point).
  const maxZ = Math.max(...rec.map((r) => r.z));
  const blockedAt = rec.find((r) => r.z > maxZ - 0.01)?.t ?? Infinity;
  const late = steps.filter((t) => t > blockedAt + 150);
  check("the goose walks up to the wall", maxZ > 27 && maxZ < 28, `furthest z ${maxZ.toFixed(2)}`);
  check("against the wall the goose stops stepping within 150 ms", late.length === 0, `${steps.length} steps in total, ${late.length} later than 150 ms after it was stopped (${((rec.at(-1).t - blockedAt) / 1000).toFixed(1)} s pushing)`);
}

// ---------- 2. The goose's 180 degree turn and stop stay quick ----------
const turnAndStop = async () => {
  await page.evaluate(() => {
    const g = window.__game;
    g.goose.root.position.set(-30, 0, -20);
    g.goose.root.rotation.y = 0;
    window.__mv.cameraNorth();
  });
  await sleep(300);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleep(1500);
  await page.evaluate(() => window.__mv.start((t) => { const g = window.__game.goose; return { t, yaw: g.root.rotation.y, vz: g.velocityZ, speed: g.speed }; }));
  const t0 = await page.evaluate(() => performance.now());
  await page.keyboard.up("KeyW");
  await page.keyboard.down("KeyS");
  await sleep(1000);
  await page.keyboard.up("KeyS");
  await page.keyboard.up("ShiftLeft");
  const r = await page.evaluate(() => window.__mv.stop());
  const facing = r.find((s) => Math.cos(s.yaw - Math.PI) > Math.cos((15 * Math.PI) / 180));
  const moving = r.find((s) => s.vz < -4);
  // Stop: running north again, then let go of everything.
  await page.evaluate(() => { const g = window.__game; g.goose.root.rotation.y = 0; window.__mv.cameraNorth(); });
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleep(1200);
  await page.evaluate(() => window.__mv.start((t) => ({ t, speed: window.__game.goose.speed })));
  const t1 = await page.evaluate(() => performance.now());
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  await sleep(800);
  const s = await page.evaluate(() => window.__mv.stop());
  const stopped = s.find((x) => x.speed < 0.3);
  return { turn: facing ? facing.t - t0 : Infinity, reverse: moving ? moving.t - t0 : Infinity, stop: stopped ? stopped.t - t1 : Infinity };
};
const turn = await turnAndStop();
console.log(`   goose: turned 180 degrees in ${turn.turn.toFixed(0)} ms, running back (4 m/s) after ${turn.reverse.toFixed(0)} ms, stopped from a run in ${turn.stop.toFixed(0)} ms`);
check("the running goose turns around in under 0.45 s", turn.turn < 450, `${turn.turn.toFixed(0)} ms`);
check("and runs the other way at 4 m/s in under 0.5 s", turn.reverse < 500, `${turn.reverse.toFixed(0)} ms`);
check("letting go stops the running goose in under 0.35 s", turn.stop < 350, `${turn.stop.toFixed(0)} ms`);

// ---------- 3. The honk posture: neck low and forward, wings raised ----------
const honkPose = async (long) => {
  await page.evaluate(() => {
    const g = window.__game;
    g.goose.root.position.set(-75, 0, -95);
    g.goose.root.rotation.y = 0;
    window.__mv.cameraNorth();
  });
  await sleep(1300); // (the honk cooldowns run out, the goose stands still)
  await page.evaluate(() => {
    const g = window.__game;
    const head = g.goose.meshes.find((m) => m.name === "head");
    const wing = g.goose.root.getChildTransformNodes(false, (n) => n.name === "wingPivot")[0];
    window.__mv.start((t) => {
      const p = window.__mv.world(head, 0, 0, 0);
      const r = g.goose.root.position;
      return { t, y: p[1] - r.y, z: p[2] - r.z, wing: Math.abs(wing.rotation.z) };
    });
  });
  const rest = await page.evaluate(() => { const r = window.__mv.rec; return r.length ? r[r.length - 1] : null; });
  await sleep(100);
  if (long) await page.keyboard.down("KeyH");
  else await page.keyboard.press("KeyH");
  await sleep(long ? 900 : 400);
  if (long) await page.keyboard.up("KeyH");
  const r = await page.evaluate(() => window.__mv.stop());
  const base = r[0] ?? rest;
  const low = Math.min(...r.map((s) => s.y));
  const forward = Math.max(...r.map((s) => s.z));
  const wing = Math.max(...r.map((s) => s.wing));
  return { drop: base.y - low, forward: forward - base.z, wing, restWing: base.wing };
};
for (const long of [false, true]) {
  const h = await honkPose(long);
  check(`${long ? "long" : "short"} honk: the head goes low and forward, the wings lift`, h.drop > 0.06 && h.forward > 0.1 && h.wing > h.restWing + 0.3,
    `head ${(h.drop * 100).toFixed(0)} cm lower, ${(h.forward * 100).toFixed(0)} cm forward, wings ${h.wing.toFixed(2)} rad`);
  if (long) await sequence("honk-long", 1, 0);
}
{
  // Frames of a long honk, from the side.
  await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(-75, 0, -95); g.goose.root.rotation.y = Math.PI / 2; window.__mv.cameraNorth(); });
  await sleep(1600);
  await page.keyboard.down("KeyH");
  await sequence("honk", 5, 110);
  await page.keyboard.up("KeyH");
}

// ---------- 4. People: walk, stop, and the legs stop with them ----------
const PERSON = "gardener";
await page.evaluate((name) => {
  const g = window.__game;
  const h = window.__mv.person(name);
  g.goose.root.position.set(-30, 0, -20); // 25 m away: not noticed, but close enough to be updated
  h.teleport(-30, -40);
  h.root.rotation.y = 0;
  window.__mv.target = null;
  window.__mv.script(h);
}, PERSON);
await sleep(500);
await page.evaluate((name) => {
  const h = window.__mv.person(name);
  const [left] = window.__mv.nodes(h, "legPivot");
  window.__mv.target = { x: -30, z: -10, speed: 1.6 };
  window.__mv.start((t) => ({ t, x: h.position.x, z: h.position.z, steps: h.steps, foot: window.__mv.world(left, 0, -0.85, 0.05), leg: left.rotation.x }));
}, PERSON);
await sleep(4500);
await page.evaluate(() => { window.__mv.target = null; });
await sleep(1200);
rec = await page.evaluate(() => window.__mv.stop());
{
  // Straight walking: during each step the planted foot should stay where it is. Each time the foot is down (within
  // 5 mm of its lowest), note how far it moves along the ground before it lifts again.
  const walkFrames = rec.filter((r) => r.z > -38.5 && r.z < -32); // the steady middle of the walk
  const minY = Math.min(...walkFrames.map((r) => r.foot[1]));
  const slides = [];
  let plant = null;
  let last = null;
  for (const r of walkFrames) {
    const down = r.foot[1] < minY + 0.005;
    if (down && !plant) plant = r.foot;
    if (!down && plant) {
      slides.push(Math.hypot(last[0] - plant[0], last[2] - plant[2]));
      plant = null;
    }
    if (down) last = r.foot;
  }
  const walked = walkFrames.length ? walkFrames.at(-1).z - walkFrames[0].z : 0;
  const worst = slides.length ? Math.max(...slides) : Infinity;
  const mean = slides.reduce((a, b) => a + b, 0) / Math.max(1, slides.length);
  console.log(`   foot drift while planted: mean ${(mean * 100).toFixed(1)} cm, worst ${(worst * 100).toFixed(1)} cm over ${slides.length} steps (${walked.toFixed(1)} m walked)`);
  check("walking straight, a planted foot barely slides", slides.length >= 3 && worst < 0.04, `worst ${(worst * 100).toFixed(1)} cm`);

  // Stopping: the last frame that moved and the last footfall come together.
  let lastMove = rec[0].t;
  let lastStep = rec[0].t;
  for (let i = 1; i < rec.length; i++) {
    if (Math.hypot(rec[i].x - rec[i - 1].x, rec[i].z - rec[i - 1].z) > 0.002) lastMove = rec[i].t;
    if (rec[i].steps !== rec[i - 1].steps) lastStep = rec[i].t;
  }
  const stepsWhileWalking = rec.at(-1).steps - rec[0].steps;
  check("a walking person takes steps (about 2.7 a second at 1.6 m/s)", stepsWhileWalking >= 9 && stepsWhileWalking <= 16, `${stepsWhileWalking} steps`);
  check("when they stop, the steps stop too (no stepping on the spot)", lastStep <= lastMove + 34, `last step ${(lastStep - lastMove).toFixed(0)} ms after the last movement`);
  const legAtEnd = Math.abs(rec.at(-1).leg);
  check("and the legs come back together", legAtEnd < 0.03, `${legAtEnd.toFixed(3)} rad`);
}

// ---------- 5. A turn is a curve, not a sidestep ----------
await page.evaluate((name) => {
  const h = window.__mv.person(name);
  window.__game.goose.root.position.set(-86, 0, -93); // (watching from the east, for the pictures)
  window.__mv.cameraWest();
  h.teleport(-95, -95);
  h.root.rotation.y = Math.PI / 2;
  window.__mv.target = { x: -60, z: -95, speed: 1.6 };
}, PERSON);
await sleep(1500); // walking east at full pace
rec = await page.evaluate((name) => {
  const h = window.__mv.person(name);
  const x0 = h.position.x;
  const z0 = h.position.z;
  window.__mv.target = { x: x0, z: z0 + 6, speed: 1.6 }; // 90 degrees to the left
  // (ahead = east = x, side = north = z)
  window.__mv.start((t) => ({ t, x: h.position.z - z0, z: h.position.x - x0, yaw: h.root.rotation.y }));
  return null;
}, PERSON);
await sequence("person-turn", 4, 180);
await sleep(2200);
rec = await page.evaluate(() => window.__mv.stop());
{
  const ahead = Math.max(...rec.map((r) => r.z)); // how far they carried on north before curving east
  const firstSide = rec.find((r) => r.x > 0.1);
  let maxTurnRate = 0;
  for (let i = 1; i < rec.length; i++) {
    const dt = (rec[i].t - rec[i - 1].t) / 1000;
    let d = rec[i].yaw - rec[i - 1].yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (dt > 0.008) maxTurnRate = Math.max(maxTurnRate, Math.abs(d) / dt);
  }
  check("a walker sent 90 degrees to the side curves round (keeps going forward a bit first)", ahead > 0.15 && firstSide && firstSide.z > 0.1,
    `went ${ahead.toFixed(2)} m on before turning; 10 cm to the side at ${firstSide ? firstSide.z.toFixed(2) : "?"} m ahead`);
  check("and turns no faster than 4.5 rad/s", maxTurnRate < 4.5 * 1.15, `${maxTurnRate.toFixed(2)} rad/s`);
}

// ---------- 6. Chasers pump their arms and only reach when close ----------
await page.evaluate((name) => {
  const g = window.__game;
  const h = window.__mv.person(name);
  window.__mv.target = null;
  h.behavior = null;
  h.teleport(-88, -95);
  h.root.rotation.y = Math.PI / 2;
  g.goose.root.position.set(-75, 0, -95);
  g.goose.root.rotation.y = -Math.PI / 2;
  window.__mv.cameraWest();
  g.goose.graceTimer = 6; // can't be caught for a moment, so the chaser comes right up to it
  const right = window.__mv.nodes(h, "armPivot")[1];
  h.startChase();
  window.__mv.start((t) => ({ t, d: h.gooseDistance, arm: right.rotation.x }));
}, PERSON);
const chaseStart = Date.now();
await sleep(900);
await sequence("chase", 4, 220);
await sleep(Math.max(0, 3000 - (Date.now() - chaseStart)));
rec = await page.evaluate(() => window.__mv.stop());
{
  const far = rec.filter((r) => r.d > 3.5).map((r) => r.arm);
  const near = rec.filter((r) => r.d < 1.4).slice(10).map((r) => r.arm); // (after a moment to get the arms up)
  const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const spread = (a) => (a.length ? Math.max(...a) - Math.min(...a) : 0);
  check("a chaser far from the goose pumps their arms (not reaching)", far.length > 5 && avg(far) > -0.9 && spread(far) > 0.5, `mean ${avg(far).toFixed(2)}, swing ${spread(far).toFixed(2)} rad`);
  check("and reaches forward only within 1.5 m", near.length > 5 && avg(near) < -1.1, `mean ${avg(near).toFixed(2)} rad over ${near.length} frames`);
}
await page.evaluate((name) => { const g = window.__game; window.__mv.person(name).calmDown(); g.goose.graceTimer = 0; }, PERSON);

// ---------- 7. Idle crowds are not in step ----------
await page.evaluate(() => {
  const g = window.__game;
  g.goose.root.position.set(-75, 0, -70);
  const names = ["gardener", "oldMan", "vendor"];
  names.forEach((n, i) => {
    const h = window.__mv.person(n);
    h.behavior = null;
    h.teleport(-79 + i * 3, -93);
    h.root.rotation.y = Math.PI;
    window.__mv.script(h); // stands still
  });
  window.__mv.target = null;
  const people = names.map((n) => window.__mv.person(n));
  const uppers = people.map((h) => window.__mv.nodes(h, "upper")[0]);
  const heads = people.map((h) => window.__mv.nodes(h, "head")[0]);
  window.__mv.start((t) => ({ t, sway: uppers.map((u) => u.rotation.z), head: heads.map((n) => n.rotation.y) }));
});
await sleep(4000);
rec = await page.evaluate(() => window.__mv.stop());
{
  const corr = (a, b) => {
    const ma = a.reduce((x, y) => x + y, 0) / a.length;
    const mb = b.reduce((x, y) => x + y, 0) / b.length;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return num / Math.sqrt(da * db || 1);
  };
  const series = (k, i) => rec.map((r) => r[k][i]);
  const moves = [0, 1, 2].map((i) => Math.max(...series("sway", i)) - Math.min(...series("sway", i)));
  const pairs = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => corr(series("sway", a), series("sway", b)));
  check("idle people shift their weight", moves.every((m) => m > 0.01), moves.map((m) => m.toFixed(3)).join(", "));
  check("but not in step with each other", pairs.every((c) => c < 0.9), `correlations ${pairs.map((c) => c.toFixed(2)).join(", ")}`);
}

// ---------- 8. Three people on one spot drift apart ----------
await page.evaluate(() => {
  for (const n of ["gardener", "oldMan", "vendor"]) {
    const h = window.__mv.person(n);
    h.teleport(-75, -95);
  }
});
await sleep(2000);
{
  const d = await page.evaluate(() => {
    const p = ["gardener", "oldMan", "vendor"].map((n) => window.__mv.person(n).position);
    return [[0, 1], [0, 2], [1, 2]].map(([a, b]) => Math.hypot(p[a].x - p[b].x, p[a].z - p[b].z));
  });
  check("three people put on one spot are apart after 2 s", Math.min(...d) > 0.75, d.map((x) => x.toFixed(2)).join(", "));
}
if (shots) {
  await page.evaluate(() => { window.__game.goose.root.position.set(-75, 0, -89); window.__mv.cameraNorth(); });
  await sequence("crowd", 2, 400);
}

// ---------- 9. Sitting down blends ----------
await page.evaluate(() => {
  const h = window.__mv.person("gardener");
  window.__mv.target = null;
  h.pose = "sit";
  window.__mv.start((t) => ({ t, y: h.root.position.y }));
});
await sleep(800);
rec = await page.evaluate(() => window.__mv.stop());
{
  const firstFrames = rec.slice(0, 4).map((r) => r.y);
  const end = rec.at(-1).y;
  const half = rec.find((r) => r.y < end / 2);
  const t = half ? half.t - rec[0].t : 0;
  check("sitting down takes about half a second", end < -0.35 && firstFrames[0] > end * 0.5 && t > 120 && t < 450, `halfway after ${t.toFixed(0)} ms`);
}
await page.evaluate(() => { const h = window.__mv.person("gardener"); h.pose = "stand"; });

// ---------- 10. The goose running: a few frames ----------
if (shots) {
  await page.evaluate(() => { const g = window.__game; g.goose.root.position.set(-98, 0, -95); g.goose.root.rotation.y = Math.PI / 2; window.__mv.cameraNorth(); });
  await sleep(300);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyD");
  await sleep(600);
  await sequence("goose-run", 4, 70);
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ShiftLeft");
  await sleep(4500);
  await sequence("goose-idle", 4, 600);
}

check("no browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
