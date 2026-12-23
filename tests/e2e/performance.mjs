import { launch, openGame } from "./browser.mjs";

// Measures frame rate and scene size in the real game, in three situations.
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const page = await openGame(browser, { viewport: { width: 1280, height: 720 } });
await sleep(5000); // the first few seconds after Play are slower (shaders compile, the browser warms up)

const fps = (seconds = 3) =>
  page.evaluate(
    (seconds) =>
      new Promise((resolve) => {
        const frames = [];
        let last = performance.now();
        const t0 = last;
        const tick = (now) => {
          frames.push(now - last);
          last = now;
          now - t0 < seconds * 1000 ? requestAnimationFrame(tick) : resolve(frames);
        };
        requestAnimationFrame(tick);
      }),
    seconds,
  ).then((frames) => {
    const sorted = [...frames].sort((a, b) => a - b);
    const avg = 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length);
    const worst = sorted[Math.floor(sorted.length * 0.99)];
    return { avg, worstMs: worst };
  });

// 1. Standing in the plaza
let r = await fps();
check("standing in the plaza runs at about 60 fps", r.avg > 55, `${r.avg.toFixed(1)} fps, slowest 1% frame ${r.worstMs.toFixed(1)} ms`);

// 2. Running through the village with everything moving
await page.evaluate(() => { for (const h of window.__game.humans) h.suspicion = 0; });
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
r = await fps();
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
check("running through the village stays smooth", r.avg > 55, `${r.avg.toFixed(1)} fps, slowest 1% frame ${r.worstMs.toFixed(1)} ms`);

// 3. Worst case: all 10 items thrown around and the music on, in the busiest corner (garden + stall + trees)
await page.evaluate(() => {
  const g = window.__game;
  g.goose.root.position.set(20, 0, 8);
  for (const item of g.items) item.push({ x: (Math.random() - 0.5) * 6, y: 4, z: (Math.random() - 0.5) * 6 });
});
r = await fps();
check("with items flying around it stays smooth", r.avg > 55, `${r.avg.toFixed(1)} fps, slowest 1% frame ${r.worstMs.toFixed(1)} ms`);

// Scene size
const stats = await page.evaluate(() => {
  const scene = window.__game.scene;
  return {
    meshes: scene.meshes.length,
    drawn: scene.getActiveMeshes().length,
    materials: scene.materials.length,
    vertices: scene.getTotalVertices(),
    textures: scene.textures.length,
  };
});
console.log("   scene:", JSON.stringify(stats));
// Six neighborhoods and ~40 people exist, but far-away people and districts are not drawn.
check("fewer than 1200 meshes in the scene", stats.meshes < 1200, `${stats.meshes}`);
check("fewer than 350 meshes drawn in the busiest view", stats.drawn < 350, `${stats.drawn}`);
check("fewer than 300,000 vertices", stats.vertices < 300000, `${stats.vertices}`);

// Memory should not grow while playing (a leak would make the game slower over time).
// The browser collects garbage whenever it likes, so each reading is taken right after a forced collection.
const cdp = await page.context().newCDPSession(page);
const heap = async () => {
  await cdp.send("HeapProfiler.collectGarbage");
  return (await page.evaluate(() => performance.memory.usedJSHeapSize)) / 1e6;
};
const before = await heap();
await sleep(12000);
const after = await heap();
check("memory stays flat over 12 seconds", after - before < 10, `${before.toFixed(0)} MB -> ${after.toFixed(0)} MB`);

console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
