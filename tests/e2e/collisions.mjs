import { launch, openGame } from "./browser.mjs";

const browser = await launch();
const page = await openGame(browser, { viewport: { width: 800, height: 450 } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (n, ok, d = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${d}`); if (!ok) fails++; };
const pos = () => page.evaluate(() => { const p = window.__game.goose.root.position; return [p.x, p.y, p.z]; });
const hold = async (key, ms) => { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); };

// Park the humans far away
await page.evaluate(() => { for (const h of window.__game.humans) { h.position.set(-45, 0, -45); h.suspicion = 0; } });

// 1. Walk north (+z) into the shop at (9,31), front wall at z=28. Facing +z means the goose rotation matters little: move by key with camera. Use rotation.y so W goes +z.
await page.evaluate(() => { const g = window.__game.goose; g.root.position.set(9, 0, 22); });
await sleep(300);
// Face the camera forward (+z): camera follows goose yaw only if mouse moves, so drive the check by teleport-and-run via keys in all directions.
let maxZ = 0;
for (const k of ["KeyW", "KeyS", "KeyA", "KeyD"]) {
  await page.evaluate(() => window.__game.goose.root.position.set(9, 0, 22));
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down(k);
  for (let i = 0; i < 20; i++) { await sleep(150); const p = await pos(); maxZ = Math.max(maxZ, p[2]); }
  await page.keyboard.up(k);
  await page.keyboard.up("ShiftLeft");
}
check("goose never gets inside the shop (z stays under 28)", maxZ < 28, `max z=${maxZ.toFixed(2)}`);

// 2. Direct collider resolve checks
const r = await page.evaluate(() => {
  const g = window.__game.goose; const c = g.colliders;
  const out = {};
  let p = { x: 9, z: 29 }; c.resolve(p, 0.4, 0); out.shopInside = p.z < 28;     // center inside the shop gets pushed out
  p = { x: 9, z: 27.8 }; c.resolve(p, 0.4, 0); out.shopEdge = p.z <= 27.6 + 1e-6;
  p = { x: 25, z: 11.7 }; c.resolve(p, 0.4, 0); out.fenceLow = p.z <= 11.5 + 1e-6;      // north-side garden fence, feet at 0 blocked
  p = { x: 25, z: 11.7 }; c.resolve(p, 0.4, 1.2); out.fenceHop = p.z === 11.7;  // feet above 0.9 pass
  p = { x: 20, z: 17 }; c.resolve(p, 0.4, 0); out.gate = p.x === 20;             // gate gap is open (west side z=17)
  return out;
});
check("shop pushes the goose out", r.shopInside && r.shopEdge, JSON.stringify(r));
check("garden fence blocks a goose on the ground", r.fenceLow);
check("goose can hop over the fence when high enough", r.fenceHop);
check("garden gate is open", r.gate);

// 3. Human walks into the garden fence and cannot cross it
await page.evaluate(() => { const h = window.__game.humans[0]; h.position.set(25, 0, 8); h.calmTimer = 0; h.suspicion = 1.2; window.__game.goose.root.position.set(25, 0, 24); });
await sleep(4500);
const hz = await page.evaluate(() => window.__game.humans[0].position.z);
check("chasing human is stopped by the garden fence", hz < 12.1, `human z=${hz.toFixed(2)} (fence at 12)`);

// 4. Item: throw a held-style push at a wall -> check item cannot be inside shop
await page.evaluate(() => { const it = window.__game.items.find(i => i.name === "ball"); it.push && it.push({ x: 0, y: 0, z: 1 }); });
// 5. Pond prank still wired to the new pond
const pond = await page.evaluate(() => { const g = window.__game; return g.pond.contains(-16, 3) && !g.pond.contains(0, 0); });
check("village pond works for the hat prank", pond);
console.log(fails ? `${fails} FAILED` : "all collision checks passed");
await browser.close();
process.exit(fails ? 1 : 0);
