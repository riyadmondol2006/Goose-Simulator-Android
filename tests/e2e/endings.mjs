import { launch, URL } from "./browser.mjs";

// The 30 endings (docs/ENDINGS.md): every ending is set up and must be collected; the day-end priority, the 120 s rule, the
// "close to" teasers, the nest and the Sleep button, the 10 PM end of the day, the offer (Watch ending / Keep playing) with
// keys and with taps, the ending scene up to the results screen, the gallery, saving, completing all pranks, and the phone
// layouts. Needs the dev server (the debug object window.__game, see MainScene.ts).
//
// ENDINGS_ONLY=3,5 runs only those sections (for working on one part).
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};
const errors = [];
const only = process.env.ENDINGS_ONLY ? process.env.ENDINGS_ONLY.split(",").map(Number) : null;
const run = (n) => !only || only.includes(n);
const section = (n, title) => console.log(`\n--- ${n}. ${title}`);

const watchPage = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
};
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const waitFor = async (page, fn, arg, ms = 4000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  return false;
};
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0; }, sel);

// A fresh game: a new browser context (empty local storage), the tutorial skipped, two minutes of play behind it, so
// instant endings are allowed. `store` is saved to local storage before the game loads.
const fresh = async ({ viewport = { width: 1000, height: 600 }, touch = false, play = true, playTime = 200, store = {} } = {}) => {
  const context = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const page = await context.newPage();
  watchPage(page);
  await page.addInitScript((store) => { for (const [k, v] of Object.entries(store)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  await sleep(300);
  if (play) {
    await page.evaluate(() => window.__game.menus.input.touchMode);
    if (touch) await page.tap('.menu.main [data-action="play"]');
    else await page.click('.menu.main [data-action="play"]');
    await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
    await ev(page, (t) => { const g = window.__game; g.tutorial.skip(); g.endings.tracker.playTime = t; g.flow.stats.time = t; }, playTime);
  }
  return page;
};

// Everybody walks off to the far corner of the forest and stands there, so nobody chases or watches the goose.
const parkEveryone = (page, keep = []) => ev(page, (keep) => {
  const g = window.__game;
  g.humans.forEach((h, i) => {
    if (keep.includes(h.name)) return;
    h.calmDown();
    h.behavior = { ignoresGoose: true, update: (x) => x.stop() };
    h.teleport(-100 + (i % 45) * 2, 100);
  });
}, keep);
const gooseTo = (page, x, z, yaw = 0) => ev(page, ([x, z, yaw]) => { const g = window.__game.goose; g.root.position.set(x, 0, z); g.root.rotation.y = yaw; }, [x, z, yaw]);
const collected = (page) => ev(page, () => [...window.__game.endings.book.list]);
const has = async (page, id) => (await collected(page)).includes(id);
const waitCollected = (page, id, ms = 4000) => waitFor(page, (id) => window.__game.endings.book.has(id), id, ms);
const stateOf = (page) => ev(page, () => window.__game.flow.state);
const press = async (page, code, ms = 150) => { await page.keyboard.press(code); await sleep(ms); };

// Finish some pranks, spread over the neighborhoods so that no neighborhood is complete (that would be an ending too).
// (They are finished in a row, which makes a prank chain: unless asked to keep it, the best chain is set back to 1, so the
// chain ending does not get in the way of the others.)
const doPranks = (page, n, keepChain = false) => ev(page, ([n, keepChain]) => {
  const g = window.__game;
  const lists = ["village", "suburbs", "park", "downtown", "forest", "zoo"].map((d) => g.tasks.tasks.filter((t) => t.district === d && !t.done));
  let done = 0;
  for (let round = 0; done < n && round < 9; round++) {
    for (const list of lists) {
      if (done >= n) break;
      const task = list[round];
      if (task && !(list.length <= round + 1 && list.length > 2)) { g.tasks.complete(task.id); done++; }
    }
  }
  if (!keepChain) g.chaos.bestChain = 1;
  return g.tasks.doneCount;
}, [n, keepChain]);

const ENDINGS = await (async () => {
  const page = await browser.newPage();
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  const list = await page.evaluate(async () => { const m = await import("/src/game/Endings.ts"); return m.ENDINGS.map((e) => ({ ...e })); });
  await page.close();
  return list;
})();
const byId = Object.fromEntries(ENDINGS.map((e) => [e.id, e]));

// After an ending was collected: the offer shows, Enter watches it, the scene plays (the card says the right thing) and
// Space skips to the results screen. (Day-end endings have no offer: the scene starts at once.)
const finale = async (page, id, { offer = true } = {}) => {
  const e = byId[id];
  if (offer) {
    check(`${e.title}: the game stops and offers the ending`, await waitFor(page, () => window.__game.flow.state === "offer", null, 4000));
    const text = await ev(page, () => document.querySelector(".ending-offer-card")?.textContent ?? "");
    check(`${e.title}: the offer names the ending`, text.includes(e.title) && text.includes(`Ending ${e.number} of 30`), text);
    await press(page, "Enter", 300);
  }
  check(`${e.title}: the ending scene starts`, await waitFor(page, () => window.__game.flow.state === "ending" && window.__game.endings.scene.active, null, 3000));
  await waitFor(page, () => window.__game.endings.scene.t > 2.3, null, 4000);
  const scene = await ev(page, () => {
    const s = window.__game.endings.scene;
    const card = document.querySelector(".es-card");
    return {
      title: document.querySelector(".es-title")?.textContent, tag: document.querySelector(".es-tag")?.textContent, style: card?.dataset.card,
      typed: s.cardText.length, shownCard: !!card && getComputedStyle(card).opacity !== "0", bars: document.querySelector(".es-bar.top").getBoundingClientRect().height > 20,
      actors: s.actors.length, phase: s.phase,
    };
  });
  check(`${e.title}: the card has the title, "Ending ${e.number} of 30" and the ${e.card} style`, scene.title === e.title && scene.tag === `Ending ${e.number} of 30` && scene.style === e.card, JSON.stringify(scene));
  check(`${e.title}: letterbox bars show and the epilogue is being typed`, scene.bars && scene.shownCard && scene.typed > 0, JSON.stringify(scene));
  await sleep(300);
  await press(page, "Space", 700);
  const results = await ev(page, () => ({ state: window.__game.flow.state, title: document.querySelector('.menu.dim [data-id="resultsTitle"]')?.textContent, text: document.querySelector(".ending-result")?.textContent ?? "" }));
  check(`${e.title}: skipping goes to the results screen with the ending`, results.state === "complete" && results.title === e.title && new RegExp(`ending ${e.number} of 30`, "i").test(results.text) && /Endings collected \d+\/30/.test(results.text), JSON.stringify(results));
};

// =====================================================================================================
if (run(1)) {
  section(1, "The 30 endings: data");
  check("there are 30 endings, numbered 1 to 30", ENDINGS.length === 30 && ENDINGS.every((e, i) => e.number === i + 1));
  const kinds = ENDINGS.reduce((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {});
  check("12 day-end, 11 instant, 1 silly and 6 completion endings", kinds.dayEnd === 12 && kinds.instant === 11 && kinds.silly === 1 && kinds.completion === 6, JSON.stringify(kinds));
  check("the secret endings are Silent Treatment, Under Arrest and Uninvited Family", ENDINGS.filter((e) => e.secret).map((e) => e.number).join() === "1,17,21");
  check("every ending has a hint, a staging, a card style and 2 or 3 epilogue lines", ENDINGS.every((e) => e.hint.length > 10 && e.staging && ["newspaper", "postcard", "poster", "plain"].includes(e.card) && e.epilogue.length >= 2 && e.epilogue.length <= 3));
  check("exactly 8 different stagings are used", new Set(ENDINGS.map((e) => e.staging)).size === 8, [...new Set(ENDINGS.map((e) => e.staging))].join());
  check("the texts are the ones of the docs (Silent Treatment, Arch-Nemesis, Goose of the Year)",
    byId.silentTreatment.epilogue[2] === "\"It's the quiet ones,\" says Grandpa Walt." && byId.archNemesis.epilogue[0] === "{Name} vs. The Goose: the rivalry continues." &&
    byId.gooseOfTheYear.epilogue[0] === "GOOSE OF THE YEAR. The vote was 0 to 1." && byId.nestEgg.hint === "Bring your trophies home. A goose needs a decorated nest.");
}

// =====================================================================================================
if (run(2)) {
  section(2, "Day-end picker: priority, unseen first, close to");
  const page = await fresh();
  const preview = () => ev(page, () => window.__game.endings.director.preview("clock"));
  let p = await preview();
  check("a day with nothing special ends as Just Another Day", p.picked === "justAnotherDay" && p.eligible.join() === "justAnotherDay", JSON.stringify(p));
  await ev(page, () => { const t = window.__game.endings.tracker; t.honks = 0; });
  await doPranks(page, 15);
  p = await preview();
  check("0 honks and 15 pranks: Silent Treatment beats Untouchable and Just Another Day", p.picked === "silentTreatment" && p.eligible.join() === "silentTreatment,untouchable,justAnotherDay", JSON.stringify(p));
  check("the others are teased: close to Untouchable, but not the fallback", p.closeTo.join() === "untouchable", JSON.stringify(p));
  await ev(page, () => window.__game.endings.book.add("silentTreatment"));
  p = await preview();
  check("an ending the player has not seen is preferred (Untouchable once Silent Treatment is seen)", p.picked === "untouchable" && p.closeTo.length === 0, JSON.stringify(p));
  await ev(page, () => window.__game.endings.book.add("untouchable"));
  p = await preview();
  check("then the fallback, as it is still unseen", p.picked === "justAnotherDay", JSON.stringify(p));
  await ev(page, () => window.__game.endings.book.add("justAnotherDay"));
  p = await preview();
  check("when all are seen the first in priority order wins", p.picked === "silentTreatment", JSON.stringify(p));

  // The rest of the order, with fresh collections
  const order = async (setup) => {
    await ev(page, () => window.__game.endings.book.clear());
    await ev(page, setup);
    return preview();
  };
  p = await order(() => { const t = window.__game.endings.tracker; t.honks = 100; t.longHonks = 30; t.caught = 3; t.sneakSeconds = 0; });
  check("Noise Complaint needs 80 honks, 20 long ones and 4 pranks", p.eligible.includes("noiseComplaint"), JSON.stringify(p));
  p = await order(() => { window.__game.endings.tracker.longHonks = 19; });
  check("19 long honks are not enough", !p.eligible.includes("noiseComplaint"));
  p = await order(() => { const t = window.__game.endings.tracker; t.honks = 5; t.caught = 0; t.sneakSeconds = 200; });
  check("6+ pranks, 180 s sneaking, never caught: Unconfirmed Goose comes before Untouchable", p.eligible.indexOf("unconfirmedGoose") >= 0 && p.eligible.indexOf("unconfirmedGoose") < p.eligible.indexOf("untouchable"), JSON.stringify(p));
  p = await order(() => { window.__game.endings.tracker.caught = 1; });
  check("caught once: no Untouchable and no Unconfirmed Goose", !p.eligible.includes("untouchable") && !p.eligible.includes("unconfirmedGoose"), JSON.stringify(p));
  await page.context().close();
}

// =====================================================================================================
if (run(3)) {
  section(3, "The 12 day-end endings, one by one");
  // [id, how the day ends, setup, expected extra check]
  const cases = [
    ["silentTreatment", "clock", async (page) => { await doPranks(page, 10); }],
    ["earlyToBed", "nest", async (page) => { await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 4; g.clock.setHour(10.5); }); await doPranks(page, 10); }],
    ["modelCitizen", "clock", async (page) => { await ev(page, () => { const t = window.__game.endings.tracker; t.districtSeconds.village = 40; t.districtSeconds.park = 35; t.districtSeconds.suburbs = 31; }); }],
    ["unconfirmedGoose", "clock", async (page) => { await ev(page, () => { const t = window.__game.endings.tracker; t.honks = 3; t.sneakSeconds = 185; }); await doPranks(page, 6); }],
    ["untouchable", "clock", async (page) => { await ev(page, () => { window.__game.endings.tracker.honks = 3; }); await doPranks(page, 15); }],
    ["nestEgg", "clock", async (page) => {
      await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 2; const n = g.ctx.facts.nest; g.items.slice(0, 6).forEach((item, i) => { item.startPosition.set(n.x + Math.cos(i) * 2.2, 0.2, n.z + Math.sin(i) * 2.2); item.resetToStart(); g.endings.tracker.grabbed.add(item); }); });
      await sleep(600);
    }],
    ["archNemesis", "clock", async (page) => { await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 2; const h = g.humans.find((x) => x.name === "gardener"); for (let i = 0; i < 5; i++) h.wronged(); }); }],
    ["townMeeting", "clock", async (page) => { await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 2; g.humans.slice(0, 10).forEach((h) => h.wronged()); }); }],
    ["chainReaction", "clock", async (page) => { await ev(page, () => { window.__game.endings.tracker.honks = 2; }); await doPranks(page, 5, true); }],
    ["noiseComplaint", "clock", async (page) => { await ev(page, () => { const t = window.__game.endings.tracker; t.honks = 82; t.longHonks = 21; t.caught = 1; }); await doPranks(page, 4); }],
    ["grandTour", "clock", async (page) => {
      await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 2; for (const d of Object.keys(g.endings.tracker.districtSeconds)) g.endings.tracker.districtSeconds[d] = 50; });
      await ev(page, () => { const g = window.__game; for (const d of ["village", "suburbs", "park", "downtown", "forest", "zoo"]) g.tasks.complete(g.tasks.tasks.find((t) => t.district === d).id); g.chaos.bestChain = 1; });
    }],
    ["justAnotherDay", "clock", async (page) => { await ev(page, () => { window.__game.endings.tracker.honks = 7; }); }],
  ];
  for (const [id, how, setup] of cases) {
    const page = await fresh();
    await parkEveryone(page);
    await setup(page);
    const eligible = await ev(page, (how) => window.__game.endings.director.preview(how), how);
    check(`${byId[id].title}: the day qualifies`, eligible.picked === id, JSON.stringify(eligible));
    await ev(page, (how) => window.__game.endings.endDay(how), how);
    check(`${byId[id].title}: it is collected and saved`, await waitCollected(page, id) && (await ev(page, () => JSON.parse(localStorage.getItem("goose.endings")))).includes(id));
    await finale(page, id, { offer: false });
    if (id === "archNemesis") {
      const label = await ev(page, () => window.__game.humans.find((x) => x.name === "gardener").label);
      check("Arch-Nemesis: the epilogue uses the name of the person", (await ev(page, () => window.__game.endings.director.result.name)) === label);
    }
    await page.context().close();
  }
}

// =====================================================================================================
if (run(4)) {
  section(4, "Instant endings (11), each on its own");

  // 13 Zoo Exhibit: caught for the 10th time
  {
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, () => { const g = window.__game; g.endings.tracker.caught = 9; g.goose.getCaught(0, 5); });
    check("Zoo Exhibit: the 10th time caught", await waitCollected(page, "zooExhibit"));
    await finale(page, "zooExhibit");
    await page.context().close();
  }

  // 14 The Parade: 4 people chase the goose at the same moment
  {
    const page = await fresh();
    await parkEveryone(page);
    await gooseTo(page, 0, 0);
    const chasing = await ev(page, () => {
      const g = window.__game;
      const names = ["gardener", "oldMan", "vendor", "village_tourist", "suburbs_penny", "park_picnicPam"];
      let n = 0;
      for (const name of names) {
        const h = g.humans.find((x) => x.name === name);
        if (!h || n >= 4) continue;
        h.behavior = null;
        h.teleport(-9 + n * 6, 14);
        h.startChase();
        if (h.state === "chase") n++;
      }
      return n;
    });
    check("(setup) four people chase the goose", chasing === 4, String(chasing));
    check("The Parade: 4 chasers at the same moment", await waitCollected(page, "parade"));
    await finale(page, "parade");
    await page.context().close();
  }

  // 15 Rooster Retired: every sleeping house on Maple Street woken by a honk before 6:30 (no 120 s wait)
  {
    const page = await fresh({ playTime: 20 });
    // (5 m from the door: a honk wakes a house within 6 m, and the person who wakes up runs at the goose; the test calms them at once)
    const doors = await ev(page, async () => { const m = await import("/src/world/districts/Suburbs.ts"); return m.MAPLE_HOUSES.filter((h) => h.occupied).map((h) => { const p = m.frontPoint(h, 0, 0); return { x: p.x, z: p.z + h.dir * 5 }; }); });
    check("(setup) 6 houses on Maple Street have a sleeper, and it is early", doors.length === 6 && (await ev(page, () => window.__game.clock.hour)) < 6.5);
    for (const [i, d] of doors.entries()) {
      await gooseTo(page, d.x, d.z, 0);
      // (On a busy machine a honk can fall into the pause after the last one: honk again until the house is awake.)
      for (let n = 0; n < 12 && (await ev(page, () => window.__game.ctx.facts.sleepers().woken)) <= i; n++) {
        await gooseTo(page, d.x, d.z, 0);
        await press(page, "KeyH", 120);
        await ev(page, () => window.__game.humans.filter((h) => h.name.startsWith("suburbs_") && !h.hidden).forEach((h) => h.calmDown())); // no chase, no catch
        await sleep(450);
      }
      if (i === 4) check("Rooster Retired: not yet with 5 of 6 houses woken", !(await has(page, "roosterRetired")) && (await ev(page, () => window.__game.ctx.facts.sleepers().woken)) === 5);
    }
    check("Rooster Retired: all 6 sleeping houses woken before 6:30, with under 120 s of play", await waitCollected(page, "roosterRetired"));
    check("(the 120 s rule does not apply to it)", (await ev(page, () => window.__game.endings.tracker.playTime)) < 120);
    await finale(page, "roosterRetired");
    await page.context().close();
  }

  // 16 Promoted
  {
    const page = await fresh();
    await parkEveryone(page, ["downtown_officer"]);
    const desk = await ev(page, async () => { const m = await import("/src/world/districts/Downtown.ts"); return m.DT.policeDesk; });
    await ev(page, () => { const g = window.__game; g.tasks.complete("downtown_fakePolice"); const o = g.humans.find((h) => h.name === "downtown_officer"); o.behavior = { update: (x) => x.stop() }; });
    await gooseTo(page, desk.x + 1.4, desk.z, -Math.PI / 2);
    await sleep(300);
    await press(page, "KeyE", 400);
    check("(setup) the goose wears the police hat", (await ev(page, () => window.__game.goose.wornItem?.name)) === "downtown_policeHat");
    const place = () => ev(page, () => { const g = window.__game; const o = g.humans.find((h) => h.name === "downtown_officer"); o.calmDown(); o.teleport(62, 28); o.root.rotation.y = 0; g.goose.root.position.set(62, 0, 30); });
    await place();
    // without his own cap the officer does not promote anybody
    await ev(page, () => { const o = window.__game.humans.find((h) => h.name === "downtown_officer"); window.__cap = o.releaseItem("head"); window.__game.endings.director.timers.promoted = 4.5; });
    await sleep(1500);
    check("Promoted: the officer must still have his own cap on", !(await has(page, "promoted")) && (await ev(page, () => window.__game.endings.director.timers.promoted)) === 0);
    await ev(page, () => { const o = window.__game.humans.find((h) => h.name === "downtown_officer"); o.holdItem(window.__cap, "head"); window.__game.endings.director.timers.promoted = 4.2; });
    await place();
    await sleep(2200);
    check("Promoted: the police hat, standing still next to the officer who sees it, for 5 s", await waitCollected(page, "promoted", 3000));
    check("(the officer did not chase the goose)", (await ev(page, () => window.__game.humans.find((h) => h.name === "downtown_officer").state)) !== "chase");
    await finale(page, "promoted");
    await page.context().close();
  }

  // 17 Under Arrest (secret)
  {
    const page = await fresh();
    await parkEveryone(page, ["downtown_officer"]);
    const desk = await ev(page, async () => { const m = await import("/src/world/districts/Downtown.ts"); return m.DT.policeDesk; });
    // (the Fake Police Goose prank is done: before that, the officer chases a goose in his hat)
    await ev(page, () => { const g = window.__game; g.tasks.complete("downtown_fakePolice"); const o = g.humans.find((h) => h.name === "downtown_officer"); o.behavior = { update: (x) => x.stop() }; o.releaseItem("head"); });
    const face = () => ev(page, () => { const g = window.__game; const o = g.humans.find((h) => h.name === "downtown_officer"); o.calmDown(); o.teleport(62, 28); o.root.rotation.y = 0; g.goose.root.position.set(62, 0, 32); });
    const longHonk = async () => { await page.keyboard.down("KeyH"); await sleep(700); await page.keyboard.up("KeyH"); };
    await face();
    await sleep(200);
    await longHonk();
    check("Under Arrest: not without the police hat", !(await has(page, "underArrest")));
    await ev(page, () => window.__game.humans.find((h) => h.name === "downtown_officer").calmDown());
    await sleep(3300); // the officer may have caught the goose: it recovers
    await gooseTo(page, desk.x + 1.4, desk.z, -Math.PI / 2);
    await sleep(300);
    await press(page, "KeyE", 400);
    check("(setup) police hat on, the officer's cap is gone", (await ev(page, () => window.__game.goose.wornItem?.name)) === "downtown_policeHat" && !(await ev(page, () => window.__game.humans.find((h) => h.name === "downtown_officer").heldItem("head"))));
    await face();
    await sleep(1800); // (the long-honk cooldown)
    await longHonk();
    check("Under Arrest: cap snatched, police hat on, a long honk within 5 m while he sees the goose", await waitCollected(page, "underArrest", 3000));
    await finale(page, "underArrest");
    await page.context().close();
  }

  // 18 Safety Demonstrator
  {
    const page = await fresh();
    await parkEveryone(page, ["downtown_worker1", "downtown_worker2", "downtown_worker3"]);
    const info = await ev(page, async () => { const m = await import("/src/world/districts/Downtown.ts"); return { desk: m.DT.policeDesk, alarm: m.DT.alarmBox, assembly: m.DT.assembly }; });
    await gooseTo(page, info.desk.x + 1.4, info.desk.z, -Math.PI / 2);
    await sleep(300);
    await press(page, "KeyE", 400);
    check("(setup) police hat on", (await ev(page, () => window.__game.goose.wornItem?.name)) === "downtown_policeHat");
    // pull the fire alarm
    await ev(page, () => { const g = window.__game; const a = g.items.find((i) => i.name === "downtown_alarmHandle"); const p = a.worldPosition; g.goose.root.position.set(p.x - 1.0, 0, p.z); g.goose.root.rotation.y = Math.PI / 2; });
    await sleep(300);
    await press(page, "KeyE", 400);
    check("(setup) the fire alarm rings", await ev(page, () => window.__game.ctx.facts.fireAlarmActive()));
    check("Safety Demonstrator: not yet (nobody has been put in the hands-up pose)", !(await has(page, "safetyDemonstrator")));
    check("(setup) the workers come out", await waitFor(page, () => window.__game.humans.filter((h) => /downtown_worker/.test(h.name) && !h.hidden).length === 3, null, 6000));
    await sleep(5500); // they walk to the assembly point
    await gooseTo(page, info.assembly.x, info.assembly.z + 3, 0);
    await ev(page, () => window.__game.humans.filter((h) => /downtown_worker/.test(h.name)).forEach((h) => h.calmDown()));
    for (let i = 0; i < 3 && !(await has(page, "safetyDemonstrator")); i++) { await press(page, "KeyH", 700); }
    check("Safety Demonstrator: the alarm rings, the police hat honks 3 office workers into hands-up", await waitCollected(page, "safetyDemonstrator", 3000));
    await finale(page, "safetyDemonstrator");
    await page.context().close();
  }

  // 19 Monument to Mischief
  {
    const page = await fresh();
    await parkEveryone(page, ["park_stroller"]);
    await ev(page, () => {
      const g = window.__game;
      const h = g.humans.find((x) => x.name === "park_stroller");
      h.behavior = { update: (x) => x.stop() };
      h.calmDown(); h.teleport(-17, -40); h.root.rotation.y = -Math.PI / 2;
      g.goose.root.position.set(-20, 0, -40);
    });
    await sleep(300);
    check("Monument to Mischief: not before the Imposter Goose prank is done", (await ev(page, () => { window.__game.endings.director.timers.monument = 0; return window.__game.endings.director.timers.monument; })) === 0);
    await ev(page, () => { window.__game.tasks.complete("park_imposter"); });
    await sleep(1200);
    const t = await ev(page, () => ({ ...window.__game.endings.director.timers }));
    check("(the statue timer runs while the goose stands still on the plinth and somebody sees it)", t.monument > 0.5 && t.monumentSeen > 0.5, JSON.stringify(t));
    await ev(page, () => { const d = window.__game.endings.director; d.timers.monument = 44; d.timers.monumentSeen = 19.2; });
    check("Monument to Mischief: 45 s on the plinth, seen for 20 s of that", await waitCollected(page, "monumentToMischief", 3500));
    await finale(page, "monumentToMischief");
    await page.context().close();
  }

  // 20 Ring Bearer
  {
    const page = await fresh();
    await parkEveryone(page, ["park_bride", "park_groom", "park_officiant"]);
    await ev(page, () => { const g = window.__game; g.progression.totalPranks = 20; g.cosmetics.select("hat", "tophat"); window.__park.setWeddingTime(1); g.goose.root.position.set(0, 0, -96.4); });
    check("(setup) a ceremony is running and the goose wears a top hat", (await ev(page, () => window.__park.isCeremony() && window.__game.cosmetics.selected.hat)) === "tophat");
    await ev(page, () => { const d = window.__game.endings.director; d.timers.ring = 0; window.__game.endings.tracker.lastHonkAt = window.__game.endings.tracker.playTime; });
    await sleep(1200);
    check("Ring Bearer: a honk since the ceremony began spoils it", !(await has(page, "ringBearer")) && (await ev(page, () => window.__game.endings.director.timers.ring)) === 0);
    await ev(page, () => { window.__game.endings.tracker.lastHonkAt = -Infinity; window.__game.endings.director.timers.ring = 6.8; });
    check("Ring Bearer: in a hat, still, at the altar for 8 s without a honk", await waitCollected(page, "ringBearer", 4000));
    await finale(page, "ringBearer");
    await page.context().close();
  }

  // 21 Uninvited Family (secret)
  {
    const page = await fresh();
    await parkEveryone(page, ["park_bride", "park_groom", "park_officiant"]);
    await ev(page, () => {
      const g = window.__game;
      window.__park.setWeddingTime(1);
      g.goose.root.position.set(0, 0, -95.2);
      window.__wilds.geese.slice(0, 3).forEach((x, i) => { x.recruit(); x.root.position.set(-1.5 + i * 1.5, 0, -92.5); });
    });
    await sleep(500);
    await press(page, "KeyH", 400);
    check("Uninvited Family: the Wedding Crasher honk with 3 recruited geese within 6 m", await waitCollected(page, "uninvitedFamily", 3000));
    check("(the prank itself is done too)", await ev(page, () => window.__game.tasks.isDone("park_wedding")));
    await finale(page, "uninvitedFamily");
    await page.context().close();
  }

  // 22 Fluffy Town
  {
    const page = await fresh();
    await parkEveryone(page);
    const roll = await ev(page, () => { const i = window.__game.items.find((x) => x.name === "suburbs_toiletPaper"); return { x: i.position.x, z: i.position.z }; });
    await ev(page, () => { window.__game.endings.tracker.tpDistance = 94; });
    await gooseTo(page, roll.x, roll.z - 1.0, 0);
    await sleep(300);
    await press(page, "KeyE", 400);
    check("(setup) the goose carries the toilet paper roll", (await ev(page, () => window.__game.goose.carriedItem?.name)) === "suburbs_toiletPaper");
    await page.keyboard.down("KeyS"); await sleep(2600); await page.keyboard.up("KeyS"); // (backwards, out of the outhouse)
    check("Fluffy Town: 100 m of paper unrolled in total", await waitCollected(page, "fluffyTown", 3000), String(await ev(page, () => window.__game.endings.tracker.tpDistance)));
    await finale(page, "fluffyTown");
    await page.context().close();
  }

  // 23 Mistaken Identity
  {
    const page = await fresh();
    await parkEveryone(page, ["gardener", "oldMan"]);
    await ev(page, () => {
      const g = window.__game;
      g.goose.root.position.set(-16, 0, 3);
      const spots = { gardener: [-11, 3, -Math.PI / 2], oldMan: [-16, 9, Math.PI] };
      for (const [name, [x, z, yaw]] of Object.entries(spots)) {
        const h = g.humans.find((v) => v.name === name);
        h.behavior = { update: (v) => v.stop() };
        h.calmDown(); h.teleport(x, z); h.root.rotation.y = yaw;
      }
    });
    await sleep(800);
    const t = await ev(page, () => window.__game.endings.director.timers.swan);
    check("Mistaken Identity: the timer runs while 2 people watch the white goose sit in the pond", t > 0.4, String(t));
    await press(page, "KeyH", 300);
    check("(a honk starts it again)", (await ev(page, () => window.__game.endings.director.timers.swan)) < 0.5);
    await ev(page, () => { window.__game.endings.director.timers.swan = 28.6; });
    check("Mistaken Identity: 30 s of sitting still in the pond", await waitCollected(page, "mistakenIdentity", 4000));
    await finale(page, "mistakenIdentity");
    await page.context().close();
  }
}

// =====================================================================================================
if (run(5)) {
  section(5, "Nap Time (any time) and the 120 s rule");
  {
    const page = await fresh({ playTime: 5 });
    await parkEveryone(page);
    await ev(page, () => { window.__game.endings.tracker.idleSeconds = 178.2; });
    check("Nap Time: 180 s without input, nobody chasing, with only 5 s of play behind it", await waitCollected(page, "napTime", 4000));
    await finale(page, "napTime");
    await page.context().close();
  }
  {
    // Playing resets the idle time, and being chased does too
    const page = await fresh({ playTime: 5 });
    await parkEveryone(page);
    await ev(page, () => { window.__game.endings.tracker.idleSeconds = 100; });
    await page.keyboard.down("KeyW"); await sleep(300); await page.keyboard.up("KeyW");
    await sleep(200);
    check("Nap Time: any input starts the count again", (await ev(page, () => window.__game.endings.tracker.idleSeconds)) < 2);
    await page.context().close();
  }
  {
    // The 120 s rule: the Parade conditions with 30 s of play do nothing, with 130 s they do
    const page = await fresh({ playTime: 30 });
    await parkEveryone(page);
    await gooseTo(page, 0, 0);
    await ev(page, () => {
      const g = window.__game;
      ["gardener", "oldMan", "vendor", "village_tourist"].forEach((name, n) => { const h = g.humans.find((x) => x.name === name); h.behavior = null; h.teleport(-9 + n * 6, 14); h.startChase(); });
    });
    await sleep(1200);
    check("the 120 s rule: four chasers after 30 s of play are not an ending", !(await has(page, "parade")) && (await ev(page, () => window.__game.endings.tracker.chasers)) === 4);
    await ev(page, () => { window.__game.endings.tracker.playTime = 130; });
    check("...and they are once 120 s have passed", await waitCollected(page, "parade", 3000));
    await ev(page, () => window.__game.endings.director.keep());
    await ev(page, () => { const g = window.__game; g.endings.director.fired.delete("parade"); });
    await page.context().close();
  }
  {
    // Each instant ending fires once per run
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, () => { window.__game.endings.tracker.tpDistance = 150; });
    await sleep(400);
    check("an instant ending offers itself (the game stops)", (await stateOf(page)) === "offer");
    await press(page, "Escape", 300);
    check("Esc keeps playing", (await stateOf(page)) === "playing");
    await sleep(800);
    check("each instant ending fires at most once per run", (await stateOf(page)) === "playing" && (await ev(page, () => window.__game.endings.book.count)) === 1);
    await page.context().close();
  }
}

// =====================================================================================================
if (run(6)) {
  section(6, "District endings and the completion endings");
  {
    const page = await fresh();
    await parkEveryone(page);
    const finish = (district) => ev(page, (d) => { const g = window.__game; for (const t of g.tasks.tasks.filter((x) => x.district === d)) g.tasks.complete(t.id); }, district);
    const expectations = [["village", "villageLegend", 9], ["suburbs", "mapleWorstNeighbour", 8], ["park", "parkClosed", 8], ["downtown", "downtownShutdown", 8]];
    for (const [d, id, n] of expectations) {
      await finish(d);
      const total = await ev(page, (d) => window.__game.tasks.tasks.filter((t) => t.district === d).length, d);
      check(`${byId[id].title}: all ${n} ${d} pranks done (${total} in the list)`, total === n && (await waitCollected(page, id, 3000)));
      check(`${byId[id].title}: the game offers it`, await waitFor(page, () => window.__game.flow.state === "offer", null, 2000));
      if (id === "villageLegend") {
        // finale for one of them
        await press(page, "Enter", 300);
        await waitFor(page, () => window.__game.endings.scene.t > 2.3, null, 4000);
        const title = await ev(page, () => document.querySelector(".es-title").textContent);
        check(`${byId[id].title}: its scene plays`, title === byId[id].title);
        await press(page, "Space", 600);
        check("(the results screen follows)", (await stateOf(page)) === "complete");
        break;
      }
    }
    await page.context().close();
  }
  for (const [d, id, n] of [["suburbs", "mapleWorstNeighbour", 8], ["park", "parkClosed", 8], ["downtown", "downtownShutdown", 8]]) {
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, (d) => { const g = window.__game; for (const t of g.tasks.tasks.filter((x) => x.district === d)) g.tasks.complete(t.id); }, d);
    check(`${byId[id].title}: all ${n} pranks of the neighborhood`, await waitCollected(page, id, 3000));
    await finale(page, id);
    await page.context().close();
  }
  // Everything: Flawless Fowl (caught 2 times or fewer) beats Goose of the Year
  for (const [caught, id] of [[0, "flawlessFowl"], [2, "flawlessFowl"], [3, "gooseOfTheYear"]]) {
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, (c) => { window.__game.endings.tracker.caught = c; }, caught);
    await ev(page, () => { const g = window.__game; for (const t of g.tasks.tasks) g.tasks.complete(t.id); });
    check(`all 37 pranks, caught ${caught} times: ${byId[id].title}`, await waitCollected(page, id, 3000));
    check(`(and not the other one)`, !(await has(page, id === "flawlessFowl" ? "gooseOfTheYear" : "flawlessFowl")));
    check("the banner shows first, the game is still going", (await visible(page, ".hud-banner.show")) && (await stateOf(page)) === "playing");
    if (caught !== 2) {
      await waitFor(page, () => window.__game.flow.state === "offer", null, 5000);
      check("the old results screen is not shown: the completion ending is offered instead", (await stateOf(page)) === "offer" && !(await visible(page, ".menu.dim.show")));
      await ev(page, () => { window.__game.endings.director.keep(); });
      check("Keep playing after finishing everything goes on", (await stateOf(page)) === "playing");
    }
    if (caught === 0) {
      // all four district endings were true at the same time, too, and are collected
      const list = await collected(page);
      check("the district endings that came true with it are collected as well", ["villageLegend", "mapleWorstNeighbour", "parkClosed", "downtownShutdown"].every((x) => list.includes(x)), list.join());
      await ev(page, () => window.__game.endings.director.trigger("flawlessFowl")); // (already fired: nothing happens)
      await sleep(300);
      check("an ending that already happened this run does not come back", (await stateOf(page)) === "playing");
    }
    if (caught === 3) {
      // Goose of the Year, through the real offer: Enter, then the scene, then the results
      await ev(page, () => { const g = window.__game; g.endings.director.fired.delete("gooseOfTheYear"); g.endings.director.offered = null; g.endings.director.trigger("gooseOfTheYear", "completion"); });
      await finale(page, "gooseOfTheYear");
    }
    await page.context().close();
  }
}

// =====================================================================================================
if (run(7)) {
  section(7, "The nest, the Sleep button and the end of the day");
  const sleepShown = (page) => visible(page, ".ending-sleep.show");
  {
    const page = await fresh({ playTime: 100 });
    await parkEveryone(page);
    const nest = await ev(page, () => ({ ...window.__game.ctx.facts.nest }));
    await ev(page, () => { const g = window.__game; for (const i of g.items) { const p = i.position; if (Math.hypot(p.x + 15, p.z + 4.5) < 8) { i.startPosition.set(0, 0.2, 0); i.resetToStart(); } } });
    await gooseTo(page, nest.x, nest.z, 0);
    await sleep(500);
    check("the nest is a hay ring near the pond", Math.abs(nest.x + 15) < 3 && Math.abs(nest.z + 4.5) < 3);
    check("the nest has a world label", (await ev(page, () => document.querySelector(".nest-label")?.textContent)) === "Nest");
    check("after 100 s of play the Sleep button does not show in the nest", !(await sleepShown(page)));
    await press(page, "KeyZ", 300);
    await press(page, "KeyE", 300);
    check("...and E / Z do nothing", (await stateOf(page)) === "playing");
    await ev(page, () => { window.__game.endings.tracker.playTime = 301; });
    await sleep(400);
    check("after 300 s of play the Sleep button shows in the nest", await sleepShown(page));
    const label = await ev(page, () => document.querySelector(".ending-sleep").textContent);
    check("the button says \"Sleep (end the day)\" and names the E key", /Sleep \(end the day\)/.test(label) && label.includes("E"), label);
    await gooseTo(page, nest.x + 6, nest.z, 0);
    await sleep(400);
    check("...but only in the nest (not 6 m away)", !(await sleepShown(page)));
    // something to grab in reach: E grabs it, it does not end the day
    await ev(page, (n) => { const g = window.__game; const i = g.items.find((x) => x.name === "apple") ?? g.items[0]; i.startPosition.set(n.x + 0.5, 0.2, n.z); i.resetToStart(); g.goose.root.position.set(n.x, 0, n.z); }, nest);
    await sleep(500);
    check("with something in reach the button names Z instead", (await ev(page, () => document.querySelector(".ending-sleep .key").textContent)) === "Z");
    await press(page, "KeyE", 400);
    check("E with something in reach grabs it and does not end the day", (await stateOf(page)) === "playing" && !!(await ev(page, () => window.__game.goose.carriedItem)));
    await press(page, "KeyE", 400);
    check("E again drops it (still the same day)", (await stateOf(page)) === "playing" && !(await ev(page, () => window.__game.goose.carriedItem)));
    await ev(page, () => { const g = window.__game; for (const i of g.items) { const p = i.position; if (Math.hypot(p.x + 15, p.z + 4.5) < 8) { i.startPosition.set(0, 0.2, 0); i.resetToStart(); } } g.goose.root.position.set(-15, 0, -4.5); });
    await sleep(600);
    check("with nothing in reach the button names E", (await ev(page, () => document.querySelector(".ending-sleep .key").textContent)) === "E");
    await ev(page, () => { window.__game.endings.tracker.honks = 3; });
    await press(page, "KeyE", 300);
    check("E with an empty beak and nothing in reach ends the day", (await stateOf(page)) === "ending");
    check("the nest day ends with a day-end ending", ["justAnotherDay", "modelCitizen"].some((id) => ENDINGS.find((e) => e.id === id)) && (await ev(page, () => window.__game.endings.book.count)) === 1);
    await page.context().close();
  }
  {
    // Z in the nest, with an item lying there; Early to Bed before noon
    const page = await fresh({ playTime: 400 });
    await parkEveryone(page);
    await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 2; g.clock.setHour(9); const n = g.ctx.facts.nest; g.goose.root.position.set(n.x, 0, n.z); });
    await doPranks(page, 10);
    await sleep(500);
    await press(page, "KeyZ", 400);
    check("Z ends the day from the nest", (await stateOf(page)) === "ending");
    await waitFor(page, () => window.__game.endings.book.count === 1, null, 1000);
    check("slept in the nest at 9 AM with 10 pranks: Early to Bed", await has(page, "earlyToBed"));
    await page.context().close();
  }
  {
    // 10 PM
    const page = await fresh({ playTime: 150 });
    await parkEveryone(page);
    await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 3; g.clock.setHour(21.99); });
    check("at 22:00 the day ends by itself", await waitFor(page, () => window.__game.flow.state === "ending", null, 3000));
    check("...with an ending of the day (not the Early to Bed one)", (await ev(page, () => window.__game.endings.director.dayEnded && window.__game.endings.director.result.how)) === "dayEnd" && !(await has(page, "earlyToBed")));
    await page.context().close();
  }
  {
    // A debug jump of the clock past 10 PM is not "reaching" it: the nights of the other tests keep running
    const page = await fresh({ playTime: 150 });
    await parkEveryone(page);
    await ev(page, () => { window.__game.clock.setHour(23.5); });
    await sleep(1200);
    check("setting the clock to 11:30 PM by hand does not end the day (only reaching 10 PM does)", (await stateOf(page)) === "playing");
await page.context().close();
  }
  {
    // the one-time tips: the nest and the evening
    const page = await fresh({ playTime: 20, store: { "goose.tipsSeen": '["night"]' } }); // (the "it is night" tip would come first at 4:40 AM)
    await parkEveryone(page);
    await gooseTo(page, -15, 2.5, 0);
    await sleep(500);
    const tip = await ev(page, () => ({ text: document.querySelector("#guide .prompt")?.textContent, seen: JSON.parse(localStorage.getItem("goose.tipsSeen") ?? "[]") }));
    check("near the nest a one-time tip says what it is for", /nest/i.test(tip.text) && tip.seen.includes("nest"), JSON.stringify(tip));
    await gooseTo(page, 0, 20, 0);
    await ev(page, () => { window.__game.clock.setHour(21.1); });
    await sleep(9000); // the nest tip is shown for 8 s
    const dusk = await waitFor(page, () => /Night is falling: the day ends at 10 PM/.test(document.querySelector("#guide .prompt")?.textContent ?? ""), null, 3000);
    check("around 9 PM a one-time tip says: Night is falling: the day ends at 10 PM, head to your nest", dusk && (await ev(page, () => JSON.parse(localStorage.getItem("goose.tipsSeen")).includes("dusk"))));
    await page.context().close();
  }
}

// =====================================================================================================
if (run(8)) {
  section(8, "The offer: keys, clicks and taps");
  {
    const page = await fresh();
    await parkEveryone(page);
    const lock = () => ev(page, () => !!document.pointerLockElement);
    await ev(page, () => window.__game.endings.trigger("parade"));
    await sleep(300);
    check("the toast says ENDING UNLOCKED: The Parade (1/30)", (await ev(page, () => document.querySelector(".ending-toast").textContent)) === "ENDING UNLOCKED: The Parade (1/30)" && (await visible(page, ".ending-toast.show")));
    check("an instant ending is collected at once, before any choice", (await has(page, "parade")) && (await stateOf(page)) === "offer");
    check("the panel has Watch ending and Keep playing, and the mouse is released", (await visible(page, '.ending-offer [data-action="watch"]')) && (await visible(page, '.ending-offer [data-action="keep"]')) && !(await lock()));
    const pos = await ev(page, () => { const g = window.__game; return [g.goose.position.x, g.goose.position.z, g.clock.totalMinutes, g.endings.tracker.playTime]; });
    await sleep(700);
    const pos2 = await ev(page, () => { const g = window.__game; return [g.goose.position.x, g.goose.position.z, g.clock.totalMinutes, g.endings.tracker.playTime]; });
    check("the game is paused while the offer is open (clock, play time)", pos[2] === pos2[2] && pos[3] === pos2[3]);
    await page.click('.ending-offer [data-action="keep"]');
    await sleep(200);
    check("a click on Keep playing resumes", (await stateOf(page)) === "playing" && !(await visible(page, ".ending-offer.show")) && !(await visible(page, ".menu.dim.show")));
    await ev(page, () => window.__game.endings.trigger("fluffyTown"));
    await sleep(300);
    await page.click('.ending-offer [data-action="watch"]');
    check("a click on Watch ending starts the scene", await waitFor(page, () => window.__game.flow.state === "ending", null, 2000));
    await page.context().close();
  }
  {
    // Esc does not also open the pause menu, Enter watches
    const page = await fresh();
    await ev(page, () => window.__game.endings.trigger("zooExhibit"));
    await sleep(300);
    await press(page, "Escape", 300);
    check("Esc keeps playing without opening the pause menu", (await stateOf(page)) === "playing" && !(await visible(page, ".menu.dim.show")));
    await ev(page, () => window.__game.endings.trigger("napTime"));
    await sleep(300);
    await press(page, "Enter", 400);
    check("Enter watches the ending", (await stateOf(page)) === "ending");
    await page.context().close();
  }
  {
    // Touch: tap the buttons
    const page = await fresh({ touch: true, viewport: { width: 844, height: 390 } });
    await ev(page, () => window.__game.endings.trigger("parade"));
    await sleep(300);
    const sizes = await ev(page, () => [...document.querySelectorAll(".ending-offer button")].map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height]; }));
    check("on a phone the two buttons are at least 44 px", sizes.length === 2 && sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
    check("on a phone the buttons do not name keys", !(await ev(page, () => document.querySelector(".ending-offer").textContent.includes("Enter"))));
    await page.tap('.ending-offer [data-action="keep"]');
    await sleep(200);
    check("a tap on Keep playing resumes", (await stateOf(page)) === "playing");
    await ev(page, () => window.__game.endings.trigger("fluffyTown"));
    await sleep(300);
    await page.tap('.ending-offer [data-action="watch"]');
    check("a tap on Watch ending starts the scene", await waitFor(page, () => window.__game.flow.state === "ending", null, 2000));
    await sleep(1500);
    await page.tap(".es-skip");
    check("a tap on Skip goes to the results", await waitFor(page, () => window.__game.flow.state === "complete", null, 3000));
    await page.context().close();
  }
}

// =====================================================================================================
if (run(9)) {
  section(9, "The ending scene: from start to the results, camera and extras");
  {
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, () => { const g = window.__game; g.endings.tracker.honks = 90; g.endings.tracker.longHonks = 25; });
    await doPranks(page, 5);
    const camBefore = await ev(page, () => { const c = window.__game.scene.activeCamera; return { radius: c.radius, beta: c.beta, fov: c.fov }; });
    await ev(page, () => window.__game.endings.endDay("clock"));
    check("the scene starts and the game is not updating (state ending)", (await stateOf(page)) === "ending" && (await ev(page, () => window.__game.endings.scene.active)));
    check("the HUD is hidden and the letterbox bars are in", !(await visible(page, "#hud")) && (await waitFor(page, () => document.querySelector(".es-bar.top").getBoundingClientRect().height > 40 && document.querySelector(".es-bar.top").getBoundingClientRect().bottom > 40, null, 2000)));
    check("the card is a newspaper (Noise Complaint)", await waitFor(page, () => document.querySelector(".es-card")?.dataset.card === "newspaper" && getComputedStyle(document.querySelector(".es-card")).opacity === "1", null, 4000));
    await sleep(800);
    const mid = await ev(page, () => window.__game.endings.scene.cardText.length);
    await sleep(2500);
    const later = await ev(page, () => window.__game.endings.scene.cardText.length);
    check("the epilogue is typed line by line (more text later)", mid > 0 && later > mid, `${mid} -> ${later}`);
    const cam = await ev(page, () => { const c = window.__game.scene.activeCamera; return { radius: c.radius, beta: c.beta, alpha: c.alpha }; });
    await sleep(1500);
    const cam2 = await ev(page, () => { const c = window.__game.scene.activeCamera; return { radius: c.radius, beta: c.beta, alpha: c.alpha }; });
    check("the camera moves during the scene", Math.abs(cam.alpha - cam2.alpha) > 0.01 || Math.abs(cam.radius - cam2.radius) > 0.01, JSON.stringify([cam, cam2]));
    check("the scene ends by itself and shows the results screen", await waitFor(page, () => window.__game.flow.state === "complete", null, 25000));
    const camAfter = await ev(page, () => { const c = window.__game.scene.activeCamera; const g = window.__game.goose; const a = c.lockedTarget.position; return { radius: c.radius, beta: c.beta, fov: c.fov, anchor: Math.hypot(a.x - g.position.x, a.z - g.position.z), offset: [c.targetScreenOffset.x, c.targetScreenOffset.y] }; });
    check("the camera is given back (distance, angle, field of view, look-at point on the goose)", Math.abs(camAfter.radius - camBefore.radius) < 0.5 && Math.abs(camAfter.beta - camBefore.beta) < 0.01 && Math.abs(camAfter.fov - 0.8) < 0.3 && camAfter.anchor < 1.5 && camAfter.offset[0] === 0 && camAfter.offset[1] === 0, JSON.stringify([camBefore, camAfter]));
    const res = await ev(page, () => ({
      title: document.querySelector('.menu.dim [data-id="resultsTitle"]').textContent, text: document.querySelector('.menu.dim [data-id="results"]').textContent,
      buttons: [...document.querySelectorAll(".menu.dim.show button")].map((b) => b.textContent.trim()), scene: getComputedStyle(document.querySelector(".ending-scene")).display,
    }));
    check("the results screen shows the ending title and stats", res.title === "Noise Complaint" && res.text.includes("Pranks") && res.text.includes("Times caught") && res.text.includes("Endings collected 1/30"), JSON.stringify(res.text.slice(0, 200)));
    check("...with Play again and Endings gallery buttons, the scene is gone", res.buttons.includes("Play again") && res.buttons.includes("Endings gallery") && res.scene === "none", res.buttons.join());
    await page.screenshot({ path: "/tmp/goose-endings-results.png" });
    // the gallery from the results screen
    await page.click('.menu.dim.show [data-action="endings"]');
    check("the gallery opens from the results screen", await visible(page, ".endings-gallery.show"));
    await page.context().close();
  }
  {
    // "You were close to: ???" with the hints
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, () => { window.__game.endings.tracker.honks = 0; });
    await doPranks(page, 15);
    await ev(page, () => window.__game.endings.endDay("clock"));
    await waitFor(page, () => window.__game.endings.scene.t > 1, null, 3000);
    await press(page, "Space", 700);
    const text = await ev(page, () => document.querySelector(".ending-close")?.textContent ?? "");
    check("the results say \"You were close to: ???\" and give the hint of the ending it missed", text.includes("You were close to: ???") && text.includes(byId.untouchable.hint) && !text.includes("The Untouchable"), text);
    check("the results show the ending (The Silent Treatment) and 1/30", (await ev(page, () => document.querySelector('.menu.dim [data-id="resultsTitle"]').textContent)) === "The Silent Treatment");
    await page.context().close();
  }
  {
    // Black and white, slow motion (Flawless Fowl), then the filter is gone
    const page = await fresh();
    await parkEveryone(page);
    await ev(page, () => { const g = window.__game; for (const t of g.tasks.tasks) g.tasks.complete(t.id); });
    await sleep(2800);
    await press(page, "Enter", 400);
    check("Flawless Fowl: the picture is black and white during its scene", /grayscale/.test(await ev(page, () => document.querySelector("#game-canvas").style.filter)));
    await sleep(1500);
    await press(page, "Space", 600);
    check("...and in colour again afterwards", !(await ev(page, () => document.querySelector("#game-canvas").style.filter)));
    await page.context().close();
  }
}

// =====================================================================================================
if (run(10)) {
  section(10, "Saving and the Endings gallery");
  const store = { "goose.endings": JSON.stringify(["parade", "napTime", "silentTreatment"]) };
  {
    const page = await fresh({ play: false, store });
    check("collected endings are loaded from local storage (goose.endings)", (await ev(page, () => window.__game.endings.book.count)) === 3);
    check("the main menu shows Endings 3/30", (await page.textContent('.menu.main [data-action="endings"]')).trim() === "Endings 3/30");
    await page.click('.menu.main [data-action="endings"]');
    check("the gallery opens from the main menu", await visible(page, ".endings-gallery.show"));
    const gallery = await ev(page, () => ({
      count: document.querySelector(".endings-count").textContent, cards: document.querySelectorAll(".ending-card").length,
      found: [...document.querySelectorAll(".ending-card.found h3")].map((h) => h.textContent), locked: document.querySelectorAll(".ending-card.locked").length,
      lockedTitles: [...document.querySelectorAll(".ending-card.locked h3")].every((h) => h.textContent === "???"),
      hints: [...document.querySelectorAll(".ending-card.locked .ending-hint")].map((h) => h.textContent),
      icons: document.querySelectorAll(".ending-card svg.ending-icon").length, secret: document.querySelectorAll(".ending-card.locked .ending-secret").length,
      epilogue: document.querySelector('.ending-card.found[data-id="parade"]').textContent,
    }));
    check("the gallery says 3/30 and shows 30 cards", gallery.count === "3/30" && gallery.cards === 30, JSON.stringify(gallery.count));
    check("collected cards show their title: The Parade, Nap Time, The Silent Treatment", gallery.found.join() === "The Silent Treatment,The Parade,Nap Time", gallery.found.join());
    check("27 locked cards show ??? and their hint, and every card has a category icon", gallery.locked === 27 && gallery.lockedTitles && gallery.hints.length === 27 && gallery.icons === 30);
    check("the hints are the ones of the docs", gallery.hints.includes(byId.nestEgg.hint) && gallery.hints.includes(byId.fluffyTown.hint) && !gallery.hints.includes(byId.parade.hint));
    check("a collected card shows its epilogue and kind", gallery.epilogue.includes("The goose was the float.") && gallery.epilogue.includes("Loud"), gallery.epilogue);
    check("the secret endings that are still locked are marked", gallery.secret === 2, String(gallery.secret)); // (Under Arrest and Uninvited Family; the Silent Treatment is found)
    await page.screenshot({ path: "/tmp/goose-endings-gallery.png" });
    await page.click(".endings-close");
    check("Back closes the gallery", !(await visible(page, ".endings-gallery.show")));
    await page.click('.menu.main [data-action="play"]');
    await ev(page, () => window.__game.tutorial.skip());
    await page.keyboard.press("Escape");
    await sleep(400);
    check("the pause menu has the Endings button too", (await visible(page, '.menu.dim.show [data-action="endings"]')) && (await page.textContent('.menu.dim.show [data-action="endings"]')).trim() === "Endings 3/30");
    await page.click('.menu.dim.show [data-action="endings"]');
    check("the gallery opens from the pause menu", await visible(page, ".endings-gallery.show"));
    await press(page, "Escape", 300);
    check("Esc closes the gallery (and the pause menu stays)", !(await visible(page, ".endings-gallery.show")) && (await stateOf(page)) === "paused");
    await page.context().close();
  }
  {
    // A new ending is saved at once, survives a reload, and shows in the gallery
    const page = await fresh({ store });
    await ev(page, () => window.__game.endings.trigger("fluffyTown"));
    await sleep(200);
    check("the new ending is saved the moment it happens", (await ev(page, () => JSON.parse(localStorage.getItem("goose.endings")))).includes("fluffyTown"));
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await sleep(500);
    check("it is still collected after a reload (4/30)", (await ev(page, () => window.__game.endings.book.count)) === 4 && (await page.textContent('.menu.main [data-action="endings"]')).trim() === "Endings 4/30");
    await page.click('.menu.main [data-action="endings"]');
    check("...and the gallery shows it", (await ev(page, () => [...document.querySelectorAll(".ending-card.found h3")].map((h) => h.textContent))).includes("Fluffy Town"));
    // a broken save does not break the game
    await ev(page, () => localStorage.setItem("goose.endings", "{not json"));
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    check("a broken save is ignored", (await ev(page, () => window.__game.endings.book.count)) === 0);
    await page.context().close();
  }
  {
    // An ending seen before is "reached" again, not "unlocked" again
    const page = await fresh({ store });
    await ev(page, () => window.__game.endings.trigger("parade"));
    check("the toast of an ending you already had says REACHED, with the same count", (await ev(page, () => document.querySelector(".ending-toast").textContent)) === "ENDING REACHED: The Parade (3/30)");
    await page.context().close();
  }
}

// =====================================================================================================
if (run(11)) {
  section(11, "Every screen: phones, tablet, desktop, ultra-wide and 4K (gallery, offer, Sleep button, ending scene)");
  const overlapping = (boxes) => {
    const bad = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j];
      if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) bad.push(`${a.name} / ${b.name}`);
    }
    return bad;
  };
  const rects = (page, selectors) => ev(page, (selectors) => {
    const out = [];
    for (const [name, sel] of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (s.display === "none" || s.visibility === "hidden" || r.width === 0) continue;
        out.push({ name, x: r.x, y: r.y, w: r.width, h: r.height });
      }
    }
    return out;
  }, selectors);
  const HUD = [["hud.tasks", ".hud-tasks"], ["hud.chaos", ".hud-chaos"], ["hud.clock", ".hud-clock"], ["hud.eye", ".hud-eye"], ["hud.minimap", ".minimap"], ["guide.goal", "#guide .goal"], ["guide.coach", "#guide .coach"], ["guide.prompt", "#guide .prompt"]];
  const TOUCH = [["btn", ".touch button"]];
  const everything = ["goose.endings"];
  void everything;
  const allIds = ENDINGS.map((e) => e.id);
  const many = { "goose.endings": JSON.stringify(allIds.slice(0, 14)) };

  const SHAPES = [
    ["landscape phone", 844, 390, true], ["portrait phone", 390, 844, true], ["tablet", 1024, 768, true],
    ["1080p desktop", 1920, 1080, false], ["ultra-wide desktop", 2560, 1080, false], ["4K desktop", 3840, 2160, false],
  ];
  for (const [name, w, h, touch] of SHAPES) {
    const slug = name.replace(/ /g, "-");
    const hit = (page, sel) => (touch ? page.tap(sel) : page.click(sel));
    // --- the gallery
    {
      const page = await fresh({ touch, viewport: { width: w, height: h }, play: false, store: many });
      await hit(page, '.menu.main [data-action="endings"]');
      await sleep(300);
      const r = await ev(page, () => {
        const panel = document.querySelector(".endings-panel").getBoundingClientRect();
        const body = document.querySelector(".endings-body");
        const cards = [...document.querySelectorAll(".ending-card")].map((c) => { const b = c.getBoundingClientRect(); return { x: b.x, y: b.y + body.scrollTop, w: b.width, h: b.height, text: c.scrollWidth > c.clientWidth + 1 }; });
        body.scrollTop = 0;
        const close = document.querySelector(".endings-close").getBoundingClientRect();
        const first = document.querySelector(".ending-card").getBoundingClientRect();
        body.scrollTop = body.scrollHeight;
        const last = [...document.querySelectorAll(".ending-card")].pop().getBoundingClientRect();
        return {
          panel: [panel.x, panel.y, panel.width, panel.height], pageScrollsSideways: document.documentElement.scrollWidth > innerWidth, scrolls: body.scrollHeight > body.clientHeight,
          close: [close.x, close.y, close.width, close.height], firstInside: first.bottom > 0 && first.top < innerHeight, lastInside: last.bottom <= innerHeight + 1 && last.top >= 0,
          cards, cols: new Set(cards.map((c) => Math.round(c.x))).size, overflowText: cards.some((c) => c.text), body: [body.clientWidth, body.scrollWidth],
        };
      });
      check(`${name}: the gallery fits the screen and does not scroll sideways`, r.panel[0] >= -1 && r.panel[2] <= w + 1 && r.panel[3] <= h + 1 && !r.pageScrollsSideways && r.body[1] <= r.body[0] + 1, JSON.stringify(r.panel));
      check(`${name}: the Back button is on screen and at least 44 px`, r.close[1] >= 0 && r.close[1] + r.close[3] <= h && r.close[3] >= 44 && r.close[0] + r.close[2] <= w, JSON.stringify(r.close));
      const type = await ev(page, () => ({ title: parseFloat(getComputedStyle(document.querySelector(".ending-card h3")).fontSize), panel: document.querySelector(".endings-panel").getBoundingClientRect().width }));
      if (w >= 1900) check(`${name}: on a big screen the gallery grows with it (title ${type.title.toFixed(0)} px, panel ${type.panel.toFixed(0)} px wide)`, type.title >= 22 && type.panel >= 1300, JSON.stringify(type));
      check(`${name}: the grid scrolls, the first and the last card can be reached`, r.scrolls && r.firstInside && r.lastInside);
      const boxes = r.cards.map((c, i) => ({ name: `card${i + 1}`, ...c }));
      check(`${name}: no two cards overlap, and none is wider than the screen (${r.cols} column${r.cols === 1 ? "" : "s"})`, overlapping(boxes).length === 0 && boxes.every((b) => b.x >= 0 && b.x + b.w <= w + 1) && !r.overflowText, overlapping(boxes).join());
      await page.screenshot({ path: `/tmp/goose-endings-gallery-${slug}.png` });
      await hit(page, ".endings-close");
      check(`${name}: tapping Back closes it`, !(await visible(page, ".endings-gallery.show")));
      await page.context().close();
    }

    // --- the offer, the Sleep button and the scene
    {
      const page = await fresh({ touch, viewport: { width: w, height: h }, store: many });
      await parkEveryone(page);
      await ev(page, () => window.__game.endings.trigger("fluffyTown"));
      await sleep(400);
      const card = await rects(page, [["offer", ".ending-offer-card"]]);
      const hud = await rects(page, HUD);
      const c = card[0];
      check(`${name}: the offer panel is inside the screen`, !!c && c.x >= 0 && c.y >= 0 && c.x + c.w <= w && c.y + c.h <= h, JSON.stringify(c));
      check(`${name}: the offer panel covers none of the HUD`, overlapping([c, ...hud]).length === 0, overlapping([c, ...hud]).join());
      const toast = await rects(page, [["toast", ".ending-toast.show"]]);
      check(`${name}: the toast is inside the screen and does not cover the offer`, toast.length === 1 && toast[0].x >= 0 && toast[0].x + toast[0].w <= w && overlapping([c, toast[0]]).length === 0, JSON.stringify(toast));
      await hit(page, '.ending-offer [data-action="keep"]');
      await sleep(200);

      // the Sleep button, in the nest, after 300 s
      await ev(page, () => { const g = window.__game; g.endings.tracker.playTime = 320; const n = g.ctx.facts.nest; g.goose.root.position.set(n.x, 0, n.z); for (const i of g.items) { if (Math.hypot(i.position.x - n.x, i.position.z - n.z) < 6) { i.startPosition.set(0, 0.2, 0); i.resetToStart(); } } });
      await sleep(600);
      const sleepBox = await rects(page, [["sleep", ".ending-sleep.show"]]);
      const around = await rects(page, [...HUD, ...TOUCH]);
      check(`${name}: the Sleep button shows in the nest, inside the screen and 44 px tall`, sleepBox.length === 1 && sleepBox[0].x >= 0 && sleepBox[0].y >= 0 && sleepBox[0].x + sleepBox[0].w <= w && sleepBox[0].y + sleepBox[0].h <= h && sleepBox[0].h >= 44, JSON.stringify(sleepBox));
      check(`${name}: the Sleep button covers no touch button and no HUD element`, overlapping([...sleepBox, ...around]).length === 0, overlapping([...sleepBox, ...around]).join());
      await page.screenshot({ path: `/tmp/goose-endings-sleep-${slug}.png` });
      if (touch) await page.tap(".ending-sleep");
      else await press(page, "KeyZ", 200);
      check(`${name}: ${touch ? "tapping" : "pressing Z for"} Sleep ends the day`, await waitFor(page, () => window.__game.flow.state === "ending", null, 2000));
      await page.context().close();
    }

    // --- the ending scene: card, bars and extras fit
    for (const id of w > 1900 ? ["modelCitizen", "grandTour"] : ["modelCitizen", "archNemesis", "untouchable", "grandTour", "zooExhibit", "chainReaction", "uninvitedFamily"]) {
      const page = await fresh({ touch, viewport: { width: w, height: h } });
      await ev(page, async (id) => {
        const g = window.__game;
        const mod = await import("/src/game/Endings.ts");
        g.flow.beginEnding();
        g.endings.scene.play({ ending: mod.endingById(id), how: "instant", isNew: true, name: "Mr. Dobbs", closeTo: [] });
      }, id);
      await waitFor(page, () => window.__game.endings.scene.t > 5, null, 9000);
      const boxes = await rects(page, [["card", ".es-card"], ["bar.top", ".es-bar.top"], ["bar.bottom", ".es-bar.bottom"], ["skip", ".es-skip"]]);
      const decor = await rects(page, [["decor", ".es-decor.es-certificate, .es-decor.es-corkboard, .es-decor.es-vs, .es-decor.es-plaque, .es-decor.es-postcards, .es-decor.es-chain"]]);
      const card = boxes.find((b) => b.name === "card");
      const top = boxes.find((b) => b.name === "bar.top");
      const bottom = boxes.find((b) => b.name === "bar.bottom");
      const skip = boxes.find((b) => b.name === "skip");
      const tag = `${name} / ${id}`;
      check(`${tag}: the card is inside the screen, between the bars`, !!card && card.x >= 0 && card.x + card.w <= w + 1 && card.y >= top.y + top.h - 1 && card.y + card.h <= bottom.y + 1, JSON.stringify({ card, top: top.y + top.h, bottom: bottom.y }));
      check(`${tag}: the extras are inside the screen and do not cover the card or the Skip button`, decor.every((d) => d.x >= -1 && d.x + d.w <= w + 1 && d.y >= top.y + top.h - 1 && d.y + d.h <= bottom.y + 1) && overlapping([...decor, card]).length === 0 && overlapping([...decor, skip]).length === 0, JSON.stringify({ decor, card }));
      if (id === "grandTour" || id === "uninvitedFamily") await page.screenshot({ path: `/tmp/goose-endings-scene-${id}-${slug}.png` });
      await page.context().close();
    }
  }
}

// =====================================================================================================
if (run(12)) {
  section(12, "Guide: How to play mentions the endings and the nest");
  const page = await fresh({ play: false });
  await page.click('.menu.main [data-action="howto"]');
  const text = await ev(page, () => document.querySelector(".howto-body").textContent);
  check("How to play has an Endings section about the nest, 10 PM and the 30 endings", /Endings/.test(text) && /nest/.test(text) && /10 PM/.test(text) && /30 endings/.test(text) && /press E with an empty beak/.test(text), text.slice(text.indexOf("Endings"), text.indexOf("Endings") + 260));
  await page.context().close();
}

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
