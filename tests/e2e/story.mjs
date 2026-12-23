import { mkdirSync } from "node:fs";
import { launch, URL } from "./browser.mjs";

// The story "The Pond Papers" (docs/STORY.md): all six chapters are played from their opening scene to the newspaper with the
// real keys and mechanics (the goose is put near things to save walking time, but grabs, drops, honks, sneaks and stands by
// itself), the finale with both endings, continuing a saved game at every step, the menus, the settings, and blocked storage.
// Each part has its own browser context and they run side by side. STORY_ONLY=ch1,save runs only those parts.
const OUT = process.env.STORY_SHOTS ?? "/tmp/goose-story";
mkdirSync(OUT, { recursive: true });
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const PATIENCE = Number(process.env.PATIENCE ?? 4); // how many times longer than expected to wait before a check fails
const only = process.env.STORY_ONLY?.split(",") ?? null;

const NEST = { x: -15, z: -4.5 };
const POND = { x: -16, z: 3 };

async function part(name, run, { save = null, viewport = { width: 1100, height: 620 }, touch = false, init = null, local = {} } = {}) {
  if (only && !only.includes(name)) return;
  const log = [];
  const check = (what, ok, detail = "") => {
    log.push(`${ok ? "PASS" : "FAIL"}  ${name}: ${what}${detail && !ok ? `  (${detail})` : ""}`);
    ok ? passed++ : failed++;
  };
  const context = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (init) await page.addInitScript(init);
  const store = { "goose.tutorialDone": "1", ...(save ? { "goose.story": JSON.stringify(save) } : {}), ...local };
  if (!init) await page.addInitScript((store) => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); } }, store);
  const t = tools(page, check, name);
  try {
    await page.goto(URL, { timeout: 120000 });
    await t.ready();
    await run(t);
  } catch (e) {
    check("ran without crashing", false, e.message.split("\n")[0]);
    await page.screenshot({ path: `${OUT}/${name}-crash.png` }).catch(() => {});
  }
  check("no browser errors", errors.length === 0, [...new Set(errors)].slice(0, 3).join(" | "));
  await context.close();
  console.log(`\n--- ${name}\n${log.join("\n")}`);
}

function tools(page, check, name) {
  const ev = (fn, arg) => page.evaluate(fn, arg);
  // (Waits are generous: they end as soon as the thing happens, and the game runs behind the clock on a busy machine.)
  const until = async (fn, arg, ms = 8000) => {
    const end = Date.now() + ms * PATIENCE;
    while (Date.now() < end) {
      if (await page.evaluate(fn, arg).catch(() => false)) return true;
      await sleep(60);
    }
    return false;
  };
  const t = {
    page, ev, until, check,
    ready: () => page.waitForFunction(() => !!window.__game, null, { timeout: 120000 }),
    shot: (n) => page.screenshot({ path: `${OUT}/${name}-${n}.png` }),
    state: () => ev(() => window.__game.flow.state),
    step: () => ev(() => window.__game.story.director.index),
    save: () => ev(() => JSON.parse(localStorage.getItem("goose.story"))),
    // The goose is put somewhere, looking at a point.
    put: (x, z, lookX, lookZ) => ev(([x, z, lx, lz]) => {
      const g = window.__game.goose;
      g.root.position.set(x, 0, z);
      if (lx !== undefined) g.root.rotation.y = Math.atan2(lx - x, lz - z);
    }, [x, z, lookX, lookZ]),
    press: async (key, hold = 60) => { await page.keyboard.down(key); await sleep(hold); await page.keyboard.up(key); await sleep(90); },
    // Nobody but the people of the story takes part (they would chase the goose at random moments).
    calm: () => ev(() => { for (const h of window.__game.humans) if (h.name !== "story_mayor") h.onCatch.clear(); }),
    waitStep: async (index, what, ms = 12000) => check(what, await until((i) => window.__game.story.director.index >= i && window.__game.story.director.index > 0, index, ms), `step ${await t.step()}`),
    // Waits until the step really started (there is a short pause between two steps).
    started: (ms = 6000) => until(() => window.__game.story.director.started && !!window.__game.guide.title, null, ms),
    grab: async (item, dx = 0.7, dz = 0) => {
      for (let i = 0; i < 6; i++) {
        const p = await ev((n) => { const it = window.__game.ctx.items.find((x) => x.name === n); const w = it?.worldPosition; return w ? { x: w.x, z: w.z, held: it.held } : null; }, item);
        if (!p) return false;
        if (p.held) return true;
        await t.put(p.x + dx, p.z + dz, p.x, p.z);
        await sleep(60);
        await t.press("KeyE");
        if (await ev((n) => window.__game.goose.carriedItem?.name === n, item)) return true;
      }
      return false;
    },
    // Drops the paper in the nest. (Somebody may have caught the goose meanwhile: then it is picked up again first.)
    home: async (item) => {
      const step = await t.step();
      for (let i = 0; i < 5 && (await t.step()) === step; i++) {
        if (!(await ev((n) => window.__game.goose.carriedItem?.name === n, item))) {
          await until(() => !window.__game.goose.isStunned, null, 3000);
          if (!(await t.grab(item))) return;
        }
        await t.put(NEST.x + 0.2, NEST.z + 0.2, NEST.x + 1, NEST.z);
        await sleep(80);
        await t.press("KeyE");
        await until((i) => window.__game.story.director.index > i, step, 1500);
      }
    },
    honk: (hold = 60) => t.press("KeyH", hold),
    scene: async (what, max = 40) => { // Space until the scene is over (a page opened, or the game goes on)
      for (let i = 0; i < max; i++) {
        const s = await ev(() => ({ state: window.__game.flow.state, page: window.__game.story.scene.pageOpen }));
        if (s.state !== "story" || s.page) return check(what, true);
        await page.keyboard.press("Space");
        await sleep(140);
      }
      check(what, false, await t.state());
    },
    begin: async (chapter) => {
      await page.click('.menu.main [data-action="story"]');
      check("the story button starts the opening scene", (await t.state()) === "story");
      check("it is the right chapter", (await ev(() => window.__game.story.director.number)) === chapter);
      await t.scene("the opening scene ends and the game goes on");
      check("the game is played", (await t.state()) === "playing");
      await t.calm();
      await t.started();
    },
    // The newspaper is up; "Next" reloads the page and goes straight into the next chapter.
    news: async (headline, next) => {
      check("the chapter ends with a newspaper", await until(() => window.__game.flow.state === "story" && window.__game.story.scene.pageOpen, null, 40000), await t.state());
      const text = await ev(() => document.querySelector(".ss-page").textContent);
      check("it has the right headline", text.includes(headline), text.slice(0, 80));
      await sleep(500);
      await t.shot("news");
      const save = await t.save();
      check("the save points at the next chapter", save.chapter === next && save.step === 0 && save.unlocked === next, JSON.stringify(save));
      await Promise.all([page.waitForNavigation({ timeout: 90000 }), page.click(".ss-page button")]);
      await t.ready();
      check("Next goes straight into the next chapter", await until((n) => window.__game.flow.state === "story" && window.__game.story.director.number === n, next));
    },
  };
  return t;
}

const page2 = async (t) => {
  await t.page.click('.menu.main [data-action="story"]');
  await t.page.keyboard.press("Escape");
  await sleep(300);
};
const at = (chapter, step = 0) => ({ chapter, step, unlocked: chapter, finished: false, treaty: null });
const jobs = [];
const add = (...args) => jobs.push(() => part(...args));

add("ch1", async (t) => {
  await t.begin(0);
  t.check("the list shows the chapter and only the first step", (await t.ev(() => document.querySelector(".hud-tasks").textContent)).includes("CHAPTER ONE") && (await t.ev(() => document.querySelectorAll(".hud-tasks li").length)) === 1);
  t.check("the goal panel shows the step and points at the notice", await t.ev(() => window.__game.guide.title === "Take the mayor's notice" && window.__game.guide.distance > 0));
  t.check("there is no 'Next goal' in the story", await t.ev(() => getComputedStyle(document.querySelector(".goal-next")).display === "none"));
  t.check("the notice comes off its board", await t.grab("story_notice", 0.4, 1));
  await t.waitStep(1, "that was step 1");
  await t.started();
  await t.home("story_notice");
  await t.waitStep(2, "the notice is in the nest");
  t.check("the notice can no longer be picked up", await t.ev(() => !window.__game.ctx.items.some((i) => i.name === "story_notice")));
  await t.started();
  t.check("the newspaper can be stolen", await t.grab("newspaper"));
  await t.waitStep(3, "that is Old Ned's newspaper prank");
  await t.started();
  await t.home("newspaper");
  await t.waitStep(4, "the newspaper is in the nest");
  await t.started();
  t.check("the mayor comes to the pond", await t.until(() => { const m = window.__game.humans.find((h) => h.name === "story_mayor"); return !m.hidden && Math.hypot(m.position.x + 11.6, m.position.z + 1.2) < 1.5; }, null, 9000));
  await t.shot("mayor");
  for (let i = 0; i < 9 && (await t.step()) < 5; i++) {
    const m = await t.ev(() => { const p = window.__game.humans.find((h) => h.name === "story_mayor").position; return { x: p.x, z: p.z }; });
    await t.put(m.x - 2.5, m.z, m.x, m.z);
    await t.honk();
    await sleep(900);
  }
  await t.waitStep(5, "three honks send the mayor away");
  await t.news("NOTICE STOLEN", 1);
});

add("ch2", async (t) => {
  await t.begin(1);
  t.check("the papers of Monday lie in the nest", await t.ev(() => !!window.__game.scene.getTransformNodeByName("story_nest_notice") && !!window.__game.scene.getTransformNodeByName("story_nest_newspaper")));
  const doors = [[-24, 62], [-9, 62], [14, 62], [44, 62]];
  for (const [x, z] of doors) {
    if (await t.ev(() => window.__game.tasks.isDone("suburbs_alarm"))) break;
    await t.put(x, z, x, z - 5);
    await sleep(120);
    await t.honk(700);
    await sleep(500);
  }
  await t.waitStep(1, "honking at three doors wakes the street");
  t.check("the clock waits before 7 AM during that step", (await t.ev(() => window.__game.clock.hour)) < 7);
  await t.started();
  t.check("then the morning flies by", await t.until(() => window.__game.clock.hour >= 7.3, null, 8000));
  t.check("two neighbours stand and talk", await t.ev(() => ["suburbs_higgins", "suburbs_okafor"].every((n) => { const h = window.__game.humans.find((x) => x.name === n); return !h.hidden && Math.abs(h.position.z - 67.25) < 1; })));
  await t.put(-16.6, 64.6, -16.6, 67);
  await sleep(1500);
  t.check("standing around is not listening in", (await t.ev(() => window.__game.guide.count)) === "0%");
  await t.press("KeyC");
  await sleep(2500);
  await t.shot("gossip");
  t.check("sneaking close is", (await t.ev(() => window.__game.guide.count)) !== "0%");
  t.check("their talk is shown", await t.until(() => document.querySelector(".story-note").textContent.includes("petition")));
  await t.waitStep(2, "listening to the end", 22000);
  await t.press("KeyC");
  await t.started();
  t.check("the petition can be taken", await t.grab("story_petition"));
  await t.waitStep(3, "that is the petition");
  await t.started();
  await t.home("story_petition");
  await t.waitStep(4, "the petition is in the nest");
  await t.news("QUIET STREET WIDE AWAKE", 2);
}, { save: at(1) });

add("ch3", async (t) => {
  await t.begin(2);
  await t.ev(() => window.__game.tasks.complete("park_picnic")); // (the picnic itself is tested in park.mjs)
  await t.waitStep(1, "the picnic prank counts");
  await t.started();
  await t.put(-20, -40, -20, -36);
  await sleep(2500);
  await t.shot("statue");
  t.check("standing on the plinth counts up", /^[1-9]/.test(await t.ev(() => window.__game.guide.count)), await t.ev(() => window.__game.guide.count));
  t.check("the mayor practises his speech", await t.until(() => document.querySelector(".story-note").textContent.includes("Mayor Plumley"), null, 9000));
  await t.waitStep(2, "posing until the end of the page", 22000);
  await t.started();
  t.check("the speech can be snatched from his hand", await t.grab("story_speech", 0, 1));
  await t.waitStep(3, "that is the speech");
  t.check("the mayor runs after the goose", await t.until(() => window.__game.humans.find((h) => h.name === "story_mayor").state === "chase", null, 3000));
  await t.started();
  await t.home("story_speech");
  await t.waitStep(4, "the speech is in the nest");
  await t.news("MAYOR SPEECHLESS", 3);
}, { save: at(2) });

add("ch3early", async (t) => {
  await t.begin(2);
  t.check("an impatient goose can take the speech at once", await t.grab("story_speech", 0, 1));
  await t.ev(() => window.__game.tasks.complete("park_picnic"));
  t.check("the story does not get stuck: it skips to bringing it home", await t.until(() => window.__game.story.director.index === 3, null, 20000), String(await t.step()));
}, { save: at(2) });

add("ch4", async (t) => {
  await t.begin(3);
  await t.ev(() => window.__game.tasks.complete("downtown_garbageExplosion"));
  await t.waitStep(1, "the bins count");
  await t.started();
  t.check("the fire alarm handle can be pulled", await t.grab("downtown_alarmHandle", -0.8, 0).then(async (ok) => ok || (await t.ev(() => window.__game.tasks.isDone("downtown_fireAlarm")))));
  await t.waitStep(2, "the alarm empties the tower");
  await t.started();
  t.check("the mayor is outside with the plans in his hand", await t.ev(() => { const m = window.__game.humans.find((h) => h.name === "story_mayor"); return !m.hidden && m.heldItem("hand")?.name === "story_plans"; }));
  const mayor = async () => t.ev(() => { const p = window.__game.humans.find((h) => h.name === "story_mayor").position; return { x: p.x, z: p.z }; });
  let m = await mayor();
  await t.put(m.x - 3, m.z, m.x, m.z);
  await t.press("KeyE");
  await t.honk();
  t.check("without the hat he keeps them", await t.ev(() => window.__game.humans.find((h) => h.name === "story_mayor").heldItem("hand")?.name === "story_plans"));
  await t.grab("downtown_policeHat");
  t.check("the goose wears the police hat", await t.until(() => !!window.__game.goose.wornItem?.hasTag("policeHat"), null, 2000));
  m = await mayor();
  await t.put(m.x - 3, m.z, m.x, m.z);
  await sleep(600);
  await t.honk();
  t.check("with the hat he puts his hands up and drops them", await t.until(() => { const h = window.__game.humans.find((x) => x.name === "story_mayor"); return h.pose === "handsUp" && !h.heldItem("hand"); }, null, 2000));
  await sleep(300);
  await t.shot("arrest");
  t.check("the plans can be taken", await t.grab("story_plans", 0, 0.8));
  await t.waitStep(3, "those are the plans");
  await t.started();
  await t.home("story_plans");
  await t.waitStep(4, "the plans are in the nest");
  await t.news("NEW OFFICER", 4);
}, { save: at(3) });

add("ch5", async (t) => {
  await t.begin(4);
  await t.put(-70, 14.5, -70, 10);
  await t.press("KeyC");
  await t.waitStep(1, "the campers tell about the van", 24000);
  await t.press("KeyC");
  await t.started();
  t.check("there are feathers to follow", (await t.ev(() => window.__game.guide.count)) === "0/8");
  await t.put(84.5, -53.5);
  await sleep(300);
  t.check("only the next feather counts", (await t.ev(() => window.__game.guide.count)) === "0/8");
  for (let i = 0; i < 8; i++) {
    const s = await t.ev(() => window.__game.guide.spot && { x: window.__game.guide.spot.x, z: window.__game.guide.spot.z });
    if (!s) break;
    await t.put(s.x, s.z);
    await sleep(260);
  }
  await t.waitStep(2, "the trail leads to the zoo");
  await t.started();
  for (let i = 0; i < 8 && (await t.step()) < 3; i++) {
    const s = await t.ev(() => window.__game.guide.spot && { x: window.__game.guide.spot.x, z: window.__game.guide.spot.z });
    if (s) await t.put(s.x + 1.2, s.z, s.x, s.z);
    await sleep(120);
    await t.honk();
    if (i === 0) await t.shot("geese");
    await sleep(500);
  }
  await t.waitStep(3, "three geese join");
  await t.started();
  t.check("the receipt comes off its board", await t.grab("story_receipt", 0, 0.9));
  await t.waitStep(4, "that is the receipt");
  await t.started();
  await t.put(NEST.x + 0.2, NEST.z + 0.2, NEST.x + 1, NEST.z); // (far away in one jump: the geese must catch up)
  t.check("the geese never get lost, however fast the goose runs", await t.until(() => window.__game.story.director.world.flockNear(-15, -4.5, 17) >= 3, null, 6000));
  await t.press("KeyE");
  await t.waitStep(5, "everybody is home");
  await t.news("ZOO MISPLACES", 5);
}, { save: at(4) });

const lastChapter = (treaty) => async (t) => {
  await t.begin(5);
  t.check("the five geese live at the pond", (await t.ev(() => window.__game.story.director.world.flockNear(-15, -4.5, 9))) === 5);
  t.check("the wheel comes off the pump", await t.grab("story_wheel", 0.9, -0.6));
  await t.waitStep(1, "that is the wheel");
  await t.started();
  for (let i = 0; i < 6 && (await t.step()) === 1; i++) { // (the mayor is after his wheel: he may knock it out of the beak)
    if (!(await t.ev(() => window.__game.goose.carriedItem?.name === "story_wheel"))) {
      await t.until(() => !window.__game.goose.isStunned, null, 3000);
      await t.grab("story_wheel");
    }
    await t.put(POND.x, POND.z, POND.x + 1, POND.z);
    await sleep(80);
    await t.press("KeyE");
    await t.until(() => window.__game.story.director.index > 1, null, 1500);
  }
  await t.waitStep(2, "it sinks in the pond");
  await t.started();
  t.check("the mayor cranks the pump with his spare wheel", await t.until(() => /[1-9]\d*%/.test(window.__game.guide.steps[1] ?? ""), null, 25000), await t.ev(() => window.__game.guide.steps[1]));
  await t.shot("pump");
  for (let i = 0; i < 40 && (await t.step()) < 3; i++) {
    const m = await t.ev(() => { const h = window.__game.humans.find((x) => x.name === "story_mayor"); return { x: h.position.x, z: h.position.z }; });
    await t.put(m.x + 2.5, m.z - 2.5, m.x, m.z);
    await t.honk();
    await sleep(1000);
  }
  await t.waitStep(3, "five scares break his nerve");
  await t.started();
  await t.put(NEST.x, NEST.z, NEST.x + 1, NEST.z);
  await t.honk();
  await sleep(500);
  t.check("a short honk is not enough", (await t.step()) === 3);
  await t.honk(1100);
  t.check("the longest honk brings the finale", await t.until(() => window.__game.flow.state === "story" && window.__game.story.scene.active, null, 12000));
  await sleep(1600);
  await t.shot("town");
  t.check("the town stands around the nest", (await t.ev(() => window.__game.humans.filter((h) => !h.hidden && Math.hypot(h.position.x + 15, h.position.z + 4.5) < 7).length)) >= 11);
  await t.scene("the town reads the nest");
  t.check("the treaty is on the table", (await t.ev(() => document.querySelector(".ss-page").dataset.kind)) === "treaty");
  await t.shot("treaty");
  await t.page.keyboard.press("Enter");
  t.check("Enter does not choose by accident", (await t.ev(() => document.querySelector(".ss-page").dataset.kind)) === "treaty" && (await t.ev(() => window.__game.story.scene.pageOpen)));
  await t.page.click(`.page-buttons button:nth-child(${treaty === "signed" ? 1 : 2})`);
  await sleep(1500);
  await t.shot("after");
  await t.scene("the last scene plays");
  const text = await t.ev(() => document.querySelector(".ss-page").textContent);
  t.check("the last newspaper: the pond stays", text.includes("THE POND STAYS") && text.includes("The End") && text.includes(treaty === "signed" ? "Broken on Sunday" : "eaten"), text.slice(0, 120));
  await sleep(400);
  await t.shot("end");
  const save = await t.save();
  t.check("the story is saved as finished", save.finished && save.treaty === treaty && save.chapter === 6, JSON.stringify(save));
  await Promise.all([t.page.waitForNavigation({ timeout: 90000 }), t.page.click(".ss-page button")]);
  await t.ready();
  t.check("back on the main menu, ready to play again", (await t.state()) === "menu" && (await t.ev(() => document.querySelector('.menu.main [data-action="story"]').textContent)).includes("again"));
  t.check("the mayor's hat is unlocked", await t.ev(() => window.__game.cosmetics.isUnlocked("hat", "mayor")));
  await t.page.click('.menu.main [data-action="chapters"]');
  t.check("all chapters and all five papers can be read", await t.ev(() => document.querySelectorAll(".chapters.show [data-chapter]").length === 6 && document.querySelectorAll(".chapters.show .evidence").length === 5));
  await sleep(200);
  await t.shot("chapters");
};
add("ch6signed", lastChapter("signed"), { save: at(5) });
add("ch6eaten", lastChapter("eaten"), { save: at(5) });

// Closing the tab in the middle of a chapter: "Continue" must leave the player with a chapter that can be finished.
for (const half of [0, 1]) add(`resume${half + 1}`, async (t) => {
  const counts = await t.ev(() => window.__game.story.chapters.map((c) => c.steps.length));
  for (let c = half; c < counts.length; c += 2) {
    for (let s = 1; s < counts[c]; s++) {
      await t.ev((save) => localStorage.setItem("goose.story", JSON.stringify(save)), at(c, s));
      await t.page.reload();
      await t.ready();
      await t.page.click('.menu.main [data-action="story"]');
      await t.page.keyboard.press("Escape");
      await t.started();
      const r = await t.ev(() => ({ state: window.__game.flow.state, step: window.__game.story.director.index, title: window.__game.guide.title, spot: !!window.__game.guide.spot, d: window.__game.guide.distance }));
      t.check(`chapter ${c + 1} goes on at step ${s + 1} with something to do`, r.state === "playing" && r.step === s && !!r.title && r.spot && r.d < 260, JSON.stringify(r));
    }
  }
});

add("menus", async (t) => {
  const label = () => t.ev(() => document.querySelector('.menu.main [data-action="story"]').textContent);
  t.check("a new player sees 'Play the story'", (await label()).includes("Play the story") && (await label()).includes("Chapter One"));
  t.check("and no Chapters button yet", await t.ev(() => getComputedStyle(document.querySelector('.menu.main [data-action="chapters"]')).display === "none"));
  await t.page.click('.menu.main [data-action="settings"]');
  t.check("the settings open", await t.ev(() => getComputedStyle(document.querySelector(".settings")).display !== "none"));
  await t.ev(() => { const i = document.querySelector('[data-setting="music"]'); i.value = "40"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await t.page.click('[data-setting="invertY"]');
  await t.shot("settings");
  t.check("changes are saved", await t.ev(() => { const s = JSON.parse(localStorage.getItem("goose.settings")); return s.music === 0.4 && s.invertY === true; }));
  await t.page.keyboard.press("Escape");
  t.check("Esc closes them", await t.ev(() => getComputedStyle(document.querySelector(".settings")).display === "none"));

  await t.page.click('.menu.main [data-action="play"]');
  t.check("free roam has no mayor, and its endings work", await t.ev(() => !window.__game.humans.some((h) => h.name === "story_mayor") && window.__game.endings.director.enabled && window.__game.tasks.tasks.length === 37));
  const beta = () => t.ev(() => window.__game.scene.activeCamera.beta);
  const before = await beta();
  await t.ev(() => { window.__game.menus.input.mouseDY = 60; });
  await sleep(150);
  t.check("inverted look turns the other way", (await beta()) > before);

  await t.page.reload();
  await t.ready();
  await t.page.click('.menu.main [data-action="story"]');
  await t.page.keyboard.press("Escape");
  t.check("Esc skips the opening scene", (await t.state()) === "playing");
  t.check("no ending can interrupt the story", await t.ev(() => { window.__game.endings.tracker.caught = 50; window.__game.endings.tracker.playTime = 999; return true; }) && (await sleep(500), (await t.state()) === "playing"));
  await t.page.keyboard.press("KeyP");
  await sleep(150);
  t.check("the pause menu offers 'Restart chapter' and 'Main menu'", await t.ev(() => { const m = document.querySelector(".menu.dim.show"); return m.querySelector('[data-action="restart"]').textContent === "Restart chapter" && !m.querySelector('[data-action="mainmenu"]').hidden; }));
  await Promise.all([t.page.waitForNavigation({ timeout: 90000 }), t.page.click('.menu.dim.show [data-action="restart"]')]);
  await t.ready();
  t.check("Restart chapter plays its opening again", await t.until(() => window.__game.flow.state === "story"));
  await sleep(300);
  await t.page.keyboard.press("Escape");
  await t.page.keyboard.press("KeyP");
  await sleep(150);
  await Promise.all([t.page.waitForNavigation({ timeout: 90000 }), t.page.click('.menu.dim.show [data-action="mainmenu"]')]);
  await t.ready();
  t.check("Main menu goes to the main menu", (await t.state()) === "menu");
  await t.page.click('.menu.main [data-action="settings"]');
  await t.page.click('[data-action="erase"]');
  t.check("erasing asks once more", (await t.ev(() => document.querySelector('[data-action="erase"]').textContent)).includes("Really"));
  await Promise.all([t.page.waitForNavigation({ timeout: 90000 }), t.page.click('[data-action="erase"]')]);
  await t.ready();
  t.check("the progress is gone, the settings stay", await t.ev(() => !localStorage.getItem("goose.story") && !localStorage.getItem("goose.tutorialDone") && !!localStorage.getItem("goose.settings")));
});

// The very first visit: the controls are taught inside chapter one, without the "first prank" of free roam.
add("newplayer", async (t) => {
  await t.page.click('.menu.main [data-action="story"]');
  await t.page.keyboard.press("Escape");
  await sleep(400);
  t.check("the tutorial runs with 9 steps", await t.ev(() => window.__game.tutorial.active && window.__game.tutorial.stepCount === 9));
  t.check("the story waits for it", await t.ev(() => window.__game.story.director.index === 0 && !window.__game.guide.title));
  t.check("every step can be finished", await t.until(() => { const u = window.__game.tutorial; u.next(); return u.phase === "finished"; }, null, 30000));
  t.check("then the first step of the story starts", await t.until(() => window.__game.guide.title === "Take the mayor's notice", null, 12000));
}, { local: { "goose.tutorialDone": "" } });

// Things that could spoil a saved story, or leave the player with nothing to do.
add("robust", async (t) => {
  const { page } = t;
  await page.click('.menu.main [data-action="chapters"]');
  t.check("the menu behind the panel is out of reach, the focus is inside", await t.ev(() => document.querySelector(".menu.main").inert && document.querySelector(".chapters.show").contains(document.activeElement)));
  await page.click('[data-chapter="0"]');
  await page.keyboard.press("Escape");
  await t.started();
  t.check("playing chapter one again keeps the place in chapter five", JSON.stringify(await t.save()) === JSON.stringify(at(4, 3)), JSON.stringify(await t.save()));
  await t.grab("story_notice", 0.4, 1);
  await t.waitStep(1, "the replay goes on");
  t.check("also after a step", (await t.save()).step === 3 && (await t.save()).chapter === 4);
  // Thrown over the edge of the map, where the goose cannot follow.
  await t.put(105.9, -20, 110, -20);
  await sleep(100);
  await t.press("KeyE");
  t.check("a paper thrown off the map comes back", await t.until(() => { const n = window.__game.story.director.world.papers.get("notice"); return !n.held && Math.abs(n.position.x) < 100; }, null, 15000));

  // Another tab finished the story meanwhile: this one must not take that back.
  await t.ev(() => localStorage.setItem("goose.story", JSON.stringify({ chapter: 6, step: 0, unlocked: 5, finished: true, treaty: "signed" })));
  await t.ev(() => { const d = window.__game.story.director; d.replay = false; d.skipStep(); });
  await sleep(2500);
  t.check("what another tab reached is never lost", (await t.save()).finished && (await t.save()).unlocked === 5, JSON.stringify(await t.save()));
}, { save: at(4, 3) });

// The first lesson can take long: the morning alarm must still be possible afterwards.
add("latealarm", async (t) => {
  await page2(t);
  t.check("the clock waits at 6:12 AM, however long the tutorial takes", await t.ev(() => { const c = window.__game.clock; for (let i = 0; i < 4000; i++) c.update(0.05); return c.hour < 6.3; }));
}, { save: at(1), local: { "goose.tutorialDone": "" } });

// A page inside another site's page can be denied all storage: the game must still start and play.
add("nostorage", async (t) => {
  t.check("the game starts with storage blocked", (await t.state()) === "menu");
  await t.page.click('.menu.main [data-action="story"]');
  await t.page.keyboard.press("Escape");
  t.check("and the story plays", (await t.state()) === "playing");
  await t.page.keyboard.press("KeyP");
  await sleep(100);
  await t.page.click('.menu.dim.show [data-action="sound"]');
  await t.page.click('.menu.dim.show [data-action="resume"]');
  await t.ev(() => window.__game.tutorial.skip()); // (nothing is remembered, so it is always the first visit)
  await t.until(() => { const d = window.__game.story.director; if (d.index < d.chapter.steps.length) d.skipStep(); return window.__game.story.scene.pageOpen; }, null, 60000);
  await Promise.all([t.page.waitForNavigation({ timeout: 90000 }), t.page.click(".ss-page button")]);
  await t.ready();
  t.check("even without a save, Next leads to chapter two", await t.until(() => window.__game.flow.state === "story" && window.__game.story.director.number === 1));
  t.check("the address is clean again", !t.page.url().includes("#"));
}, { init: () => { for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { get() { throw new DOMException("denied", "SecurityError"); } }); } });

for (const broken of ["not json", "null", "[]", '{"chapter":99,"step":-4,"unlocked":"x"}', '{"chapter":3,"step":50}']) {
  add(`broken save ${broken.slice(0, 14)}`, async (t) => {
    await t.page.click('.menu.main [data-action="story"]');
    await t.page.keyboard.press("Escape");
    t.check("a broken save does not stop the game", (await t.state()) === "playing" && (await t.started()));
  }, { local: { "goose.story": broken } });
}

add("phone", async (t) => {
  await t.page.tap('.menu.main [data-action="story"]');
  await sleep(3400);
  await t.shot("scene");
  const box = await t.ev(() => { const r = document.querySelector(".ss-caption").getBoundingClientRect(); return { l: r.left, r: innerWidth - r.right, b: innerHeight - r.bottom, shown: getComputedStyle(document.querySelector(".ss-caption")).opacity }; });
  t.check("the caption fits the screen", box.l >= 0 && box.r >= 0 && box.b >= 0, JSON.stringify(box));
  for (let i = 0; i < 24 && (await t.state()) === "story"; i++) { await t.page.touchscreen.tap(190, 300); await sleep(250); }
  t.check("tapping goes through the scene", (await t.state()) === "playing");
  await t.started();
  await t.ev(() => window.__game.story.note.say("Old Ned", "Oi! I haven't done the crossword yet! Come back here with that!"));
  await sleep(500);
  await t.shot("play");
  const clash = await t.ev(() => {
    const boxes = [".story-note", "#guide .goal", ".hud-tasks", ".hud-chaos", ".minimap", ".touch.show .pad"].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r && r.width);
    const bad = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, p] = boxes[i], [b, q] = boxes[j];
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push(`${a}/${b}`);
    }
    return bad;
  });
  t.check("nothing overlaps while playing", clash.length === 0, clash.join());
  for (let i = 0; i < 5; i++) { await t.ev(() => window.__game.story.director.skipStep()); await sleep(1300); }
  t.check("the newspaper comes", await t.until(() => window.__game.story.scene.pageOpen, null, 40000));
  await sleep(500);
  await t.shot("news");
  t.check("the newspaper is not wider than the screen, its buttons are big enough", await t.ev(() => document.querySelector(".ss-page").scrollWidth <= innerWidth && [...document.querySelectorAll(".page-buttons button")].every((b) => b.getBoundingClientRect().height >= 44)));
}, { viewport: { width: 390, height: 844 }, touch: true });

// Four at a time: more than that and the frame rate (and with it the timing of the game) suffers.
const queue = [...jobs];
await Promise.all(Array.from({ length: Number(process.env.PARALLEL ?? 5) }, async () => { while (queue.length) await queue.shift()(); }));
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
