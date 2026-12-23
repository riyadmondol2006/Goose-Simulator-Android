import { launch, openGame } from "./browser.mjs";

// Tests the world foundation: size, edges, the collision grid and the joined meshes.
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const errors = [];
const page = await openGame(browser, { viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.evaluate(() => { for (const h of window.__game.humans) h.position.set(40, 0, -40); });

// ---------- Size and edges ----------
const ground = await page.evaluate(() => {
  const m = window.__game.scene.getMeshByName("ground");
  const box = m.getBoundingInfo().boundingBox;
  return { w: box.maximumWorld.x - box.minimumWorld.x, d: box.maximumWorld.z - box.minimumWorld.z };
});
const { WORLD_SIZE, WORLD_LIMIT } = await page.evaluate(() => import("/src/world/WorldConfig.ts"));
check("ground matches WORLD_SIZE", Math.abs(ground.w - WORLD_SIZE) < 0.1 && Math.abs(ground.d - WORLD_SIZE) < 0.1, `${ground.w} x ${ground.d}`);
check("world is bigger than the old 100 m map", WORLD_SIZE >= 200, `${WORLD_SIZE} m`);

// Run into each of the four edges (teleport near the edge, then hold the key toward it)
const edge = async (name, start, dir) => {
  await page.evaluate(([s]) => window.__game.goose.root.position.set(s[0], 0, s[1]), [start]);
  // Push the goose far past the edge in one step and let the game clamp it.
  await page.evaluate(([d]) => window.__game.goose.root.position.set(d[0] * 500, 0, d[1] * 500), [dir]);
  await sleep(300);
  const p = await page.evaluate(() => ({ x: window.__game.goose.root.position.x, z: window.__game.goose.root.position.z }));
  const inside = Math.abs(p.x) <= WORLD_LIMIT + 0.01 && Math.abs(p.z) <= WORLD_LIMIT + 0.01;
  check(`the goose is kept inside the world at the ${name} edge`, inside, `x=${p.x.toFixed(1)} z=${p.z.toFixed(1)}`);
};
await edge("north", [0, 0], [0, 1]);
await edge("south", [0, 0], [0, -1]);
await edge("east", [0, 0], [1, 0]);
await edge("west", [0, 0], [-1, 0]);

// The goose has ground under its feet far from the village (it must not fall)
await page.evaluate(() => window.__game.goose.root.position.set(100, 0, -100));
await sleep(600);
const farY = await page.evaluate(() => window.__game.goose.root.position.y);
check("far corner of the map has ground (the goose stands on it)", Math.abs(farY) < 0.05, `y=${farY.toFixed(2)}`);

// An item dropped far away lands and stays on the physics floor
await page.evaluate(() => {
  const item = window.__game.items.find((i) => i.name === "bucket");
  item.root.position.set(-100, 3, 100);
});
await sleep(2500);
const farItem = await page.evaluate(() => window.__game.items.find((i) => i.name === "bucket").root.position.y);
check("an item dropped far from the village lands on the floor", farItem > -0.1 && farItem < 0.5, `y=${farItem.toFixed(2)}`);

// ---------- Collision grid ----------
const grid = await page.evaluate(async () => {
  const { Colliders } = await import("/src/world/Colliders.ts");
  const real = window.__game.goose.colliders;

  // 1. The grid must give the same answer as checking every obstacle one by one.
  let same = 0;
  let total = 0;
  let nearAny = 0;
  for (let i = 0; i < 4000; i++) {
    const x = (Math.random() - 0.5) * 100;
    const z = (Math.random() - 0.5) * 100;
    const a = { x, z };
    real.resolve(a, 0.5, 0);
    const b = { x, z };
    for (const c of real.all) if (0 < c.height) real.push(c, b, 0.5);
    total++;
    if (Math.hypot(a.x - x, a.z - z) > 0.001) nearAny++;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.02) same++;
  }

  // 2. With thousands of obstacles the grid must be much faster.
  const big = new Colliders();
  for (let i = 0; i < 3000; i++) big.addCircle((Math.random() - 0.5) * 230, (Math.random() - 0.5) * 230, 0.4, 2);
  for (let i = 0; i < 300; i++) big.addBox((Math.random() - 0.5) * 230, (Math.random() - 0.5) * 230, 6, 4, 3);
  const points = Array.from({ length: 3000 }, () => ({ x: (Math.random() - 0.5) * 230, z: (Math.random() - 0.5) * 230 }));

  let t0 = performance.now();
  for (const p of points) big.resolve({ ...p }, 0.5, 0);
  const gridMs = performance.now() - t0;

  t0 = performance.now();
  for (const p of points) {
    const q = { ...p };
    for (const c of big.all) big.push(c, q, 0.5);
  }
  const bruteMs = performance.now() - t0;

  // 3. An obstacle that sits across several cells is found from every side.
  const wide = new Colliders();
  wide.addBox(0, 0, 30, 2, 3);
  const sides = [[-14, 1.2], [0, 1.2], [14, 1.2], [-14, -1.2], [14, -1.2], [0, -1.2]].map(([x, z]) => {
    const p = { x, z: z * 0.5 };
    wide.resolve(p, 0.5, 0);
    return Math.abs(p.z) >= 1.49;
  });

  // 4. Low obstacles are skipped when the feet are high enough
  const low = new Colliders();
  low.addBox(0, 0, 4, 4, 0.9);
  const hop = { x: 0, z: 0 };
  low.resolve(hop, 0.5, 1.2);
  const stay = hop.x === 0 && hop.z === 0;
  const walk = { x: 0, z: 0 };
  low.resolve(walk, 0.5, 0);

  return { total, same, nearAny, count: real.all.length, gridMs, bruteMs, obstacles: big.all.length, sides, stay, pushedOut: Math.abs(walk.x) > 2 || Math.abs(walk.z) > 2 };
});
check("the grid gives the same answers as checking every obstacle", grid.same / grid.total > 0.995, `${grid.same}/${grid.total} equal, ${grid.nearAny} points were pushed, ${grid.count} obstacles`);
check("some test points really touched obstacles (the test is not empty)", grid.nearAny > 20, `${grid.nearAny}`);
check("the grid is faster with thousands of obstacles", grid.gridMs * 5 < grid.bruteMs, `${grid.gridMs.toFixed(1)} ms vs ${grid.bruteMs.toFixed(1)} ms for 3000 lookups among ${grid.obstacles}`);
check("a long wall is found from every side and cell", grid.sides.every(Boolean), JSON.stringify(grid.sides));
check("a low fence is skipped by a jumping goose", grid.stay);
check("a low fence still blocks a goose on the ground", grid.pushedOut);

// ---------- Joined meshes ----------
const meshes = await page.evaluate(() => {
  const merged = window.__game.scene.meshes.filter((m) => m.name.startsWith("merged_"));
  return { names: merged.map((m) => m.name), frozen: merged.every((m) => m.isWorldMatrixFrozen), count: merged.length };
});
const districts = new Set(meshes.names.map((n) => n.split("_")[1]));
check("joined meshes are named by district", meshes.count > 0 && meshes.names.every((n) => /^merged_(village|forest|border|suburbs|park|downtown|zoo)/.test(n)), `${meshes.count} meshes, e.g. ${meshes.names[0]}`);
check("the village, the forest and the border each have their own meshes", ["village", "forest", "border"].every((d) => districts.has(d)), [...districts].join(", "));
check("joined meshes are frozen (they never move)", meshes.frozen);

// ---------- The village still works ----------
await page.evaluate(() => window.__game.goose.root.position.set(0, 0, 0));
await sleep(300);
await page.keyboard.down("KeyW");
await sleep(1000);
await page.keyboard.up("KeyW");
const moved = await page.evaluate(() => Math.hypot(window.__game.goose.root.position.x, window.__game.goose.root.position.z));
check("the goose still walks around", moved > 1, `${moved.toFixed(1)} m`);

// ---------- Speed ----------
const fps = await page.evaluate(
  () => new Promise((resolve) => {
    let n = 0;
    const t0 = performance.now();
    const tick = (now) => (now - t0 < 3000 ? (n++, requestAnimationFrame(tick)) : resolve(n / 3));
    requestAnimationFrame(tick);
  }),
);
check("the bigger world still runs at about 60 fps", fps > 55, `${fps.toFixed(1)} fps`);

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
