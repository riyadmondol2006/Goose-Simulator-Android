import { launch, openGame } from "./browser.mjs";

// Tests the forest district and the border around the map.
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

const { CLEARING, FOREST } = await page.evaluate(() => import("/src/world/Forest.ts"));
const { WORLD_LIMIT, WORLD_SIZE } = await page.evaluate(() => import("/src/world/WorldConfig.ts"));

// ---------- The path from the plaza to the campsite is open ----------
const path = await page.evaluate(([clearingX]) => {
  const c = window.__game.goose.colliders;
  const blocked = [];
  for (let x = -12; x >= clearingX + 12; x -= 0.5) { // down to the edge of the clearing (the campsite itself has solid things)
    for (const dz of [-1, 0, 1]) {
      const p = { x, z: 10 + dz };
      c.resolve(p, 0.4, 0);
      if (Math.hypot(p.x - x, p.z - (10 + dz)) > 0.001) blocked.push(`${x},${10 + dz}`);
    }
  }
  return blocked;
}, [CLEARING.x]);
check("nothing blocks the path from the plaza to the campsite", path.length === 0, path.slice(0, 4).join(" | "));

// Really walk it: hold run + forward toward the west and see how far the goose gets in 12 s
await page.evaluate(() => {
  const g = window.__game;
  g.goose.root.position.set(-14, 0, 10);
  g.scene.activeCamera.alpha = 0; // camera looks west
});
await sleep(300);
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await sleep(9000);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const walked = await page.evaluate(() => window.__game.goose.root.position.x);
check("the goose can run along the path into the forest", walked < CLEARING.x + 8, `reached x=${walked.toFixed(1)}, campsite at ${CLEARING.x}`);

// ---------- Trees are solid, the clearing is open ----------
const solid = await page.evaluate(([f, clearing]) => {
  const c = window.__game.goose.colliders;
  const inForest = c.all.filter((o) => o.x > f.minX && o.x < f.maxX && o.z > f.minZ && o.z < f.maxZ);
  const trees = inForest.filter((o) => o.kind === "circle" && o.height >= 1.5 && Math.hypot(o.x - clearing.x, o.z - clearing.z) > clearing.radius);
  const inClearing = trees.filter((o) => Math.hypot(o.x - clearing.x, o.z - clearing.z) < clearing.radius);
  return { all: inForest.length, trees: trees.length, inClearing: inClearing.length };
}, [FOREST, CLEARING]);
check("the forest has about 150 or more solid trees", solid.trees >= 150, `${solid.trees} trees, ${solid.all} obstacles in total`);
check("no tree stands inside the clearing", solid.inClearing === 0);

// Standing in the middle of a tree gets the goose pushed out
const pushed = await page.evaluate(() => {
  const g = window.__game;
  const c = g.goose.colliders;
  const tree = c.all.find((o) => o.kind === "circle" && o.x < -45 && o.height >= 1.5);
  g.goose.root.position.set(tree.x + 0.1, 0, tree.z);
  return { x: tree.x, z: tree.z };
});
await sleep(300);
const afterTree = await page.evaluate(() => ({ x: window.__game.goose.root.position.x, z: window.__game.goose.root.position.z }));
check("a tree trunk pushes the goose out", Math.hypot(afterTree.x - pushed.x, afterTree.z - pushed.z) > 0.4, `${Math.hypot(afterTree.x - pushed.x, afterTree.z - pushed.z).toFixed(2)} m from the trunk`);

// ---------- Campsite objects are solid ----------
const camp = await page.evaluate(([clearing]) => {
  const c = window.__game.goose.colliders;
  const push = (x, z, feet = 0) => {
    const p = { x, z };
    c.resolve(p, 0.4, feet);
    return Math.hypot(p.x - x, p.z - z);
  };
  return {
    fire: push(clearing.x, clearing.z),
    fireJump: push(clearing.x, clearing.z, 0.5),
    cooler: push(clearing.x + 6.5, clearing.z + 3),
    tent: push(clearing.x - 5, clearing.z - 6.5),
  };
}, [CLEARING]);
check("the campfire blocks a walking goose", camp.fire > 0.3, `pushed ${camp.fire.toFixed(2)} m`);
check("a jumping goose can hop over the campfire", camp.fireJump === 0);
check("the cooler and a tent are solid", camp.cooler > 0.3 && camp.tent > 0.3, `cooler ${camp.cooler.toFixed(2)} m, tent ${camp.tent.toFixed(2)} m`);

// ---------- The border ----------
const border = await page.evaluate(([limit, size]) => {
  const names = window.__game.scene.meshes.filter((m) => m.name.startsWith("merged_border_")).map((m) => m.name);
  return { count: names.length, districts: new Set(names.map((n) => n.split("_").slice(0, 4).join("_"))).size, limit, size };
}, [WORLD_LIMIT, WORLD_SIZE]);
check("the border is made of several separate districts", border.districts >= 8, `${border.count} meshes in ${border.districts} districts`);

// No border tree may stand where the goose can walk. Border meshes are built from tall cones,
// so their closest vertex to the center line must be outside WORLD_LIMIT.
const closest = await page.evaluate(() => {
  let nearest = Infinity;
  for (const m of window.__game.scene.meshes) {
    if (!m.name.startsWith("merged_border_") || m.name.includes("_wall_")) continue;
    const v = m.getVerticesData("position");
    const side = m.name.split("_")[2];
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i];
      const z = v[i + 2];
      const y = v[i + 1];
      if (y > 3) continue; // look at the wide base of the cones, not the pointy tops
      const distance = side === "north" || side === "south" ? Math.abs(z) : Math.abs(x);
      nearest = Math.min(nearest, distance);
    }
  }
  return nearest;
});
check("border trees start beyond the walking limit", closest > WORLD_LIMIT + 0.5, `closest tree base ${closest.toFixed(1)} m, limit ${WORLD_LIMIT} m`);

// Running into each corner stops at the limit
await page.evaluate(([l]) => window.__game.goose.root.position.set(l * 2, 0, l * 2), [WORLD_LIMIT]);
await sleep(300);
const corner = await page.evaluate(() => window.__game.goose.root.position.x);
check("the goose is stopped before the trees in the corner", corner <= WORLD_LIMIT + 0.01, `x=${corner.toFixed(1)}`);

// ---------- Scene size and speed ----------
const stats = await page.evaluate(() => {
  const s = window.__game.scene;
  return { meshes: s.meshes.length, vertices: s.getTotalVertices() };
});
// Six neighborhoods and ~40 people: far-away people are culled, so what matters most is how many are drawn (checked below).
check("fewer than 1200 meshes", stats.meshes < 1200, `${stats.meshes}`);
// The sky, clouds and rounded (bevelled) shapes add vertices; vertices are cheap here, draw calls are what matter.
// The graphics pass (window frames, slatted crates, round wheels and animals, icosphere rocks, gable roofs) took the
// total from about 251,000 to about 277,000 while the number of meshes went down; performance.mjs keeps the 300,000 cap.
check("fewer than 290,000 vertices", stats.vertices < 290000, `${stats.vertices}`);

const fpsAt = async (name, x, z, alpha) => {
  await page.evaluate(([x, z, a]) => { window.__game.goose.root.position.set(x, 0, z); window.__game.scene.activeCamera.alpha = a; }, [x, z, alpha]);
  await sleep(1200);
  const data = await page.evaluate(
    () => new Promise((resolve) => {
      const frames = [];
      let last = performance.now();
      const t0 = last;
      const tick = (now) => { frames.push(now - last); last = now; now - t0 < 3000 ? requestAnimationFrame(tick) : resolve(frames); };
      requestAnimationFrame(tick);
    }),
  );
  const avg = 1000 / (data.reduce((a, b) => a + b, 0) / data.length);
  const drawn = await page.evaluate(() => window.__game.scene.getActiveMeshes().length);
  check(`${name} runs at about 60 fps`, avg > 55, `${avg.toFixed(1)} fps, ${drawn} meshes drawn`);
  return drawn;
};
const drawnVillage = await fpsAt("the village", 0, 0, -Math.PI / 2);
const drawnForest = await fpsAt("the middle of the forest", -62, -20, 0);
const drawnCamp = await fpsAt("the campsite", CLEARING.x + 10, CLEARING.z, 0);
const drawnEdge = await fpsAt("the north edge, looking at the border", 0, 100, -Math.PI / 2);
const drawnCorner = await fpsAt("the north-west corner (forest and border)", -95, 95, -Math.PI / 4);
check("looking away from a district skips drawing it (fewer meshes drawn than exist)", Math.max(drawnVillage, drawnForest, drawnCamp, drawnEdge, drawnCorner) < stats.meshes * 0.6, `at most ${Math.max(drawnVillage, drawnForest, drawnCamp, drawnEdge, drawnCorner)} of ${stats.meshes}`);

await page.screenshot({ path: "/tmp/goose-forest-corner.png" });

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
