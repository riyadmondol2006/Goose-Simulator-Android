import { launch, openGame } from "./browser.mjs";

// We cannot listen, so we measure: an analyser on the master output tells us whether there is sound,
// and how loud it is. Sound effects and music must produce signal, mute must silence everything.
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  ok ? passed++ : failed++;
};

const errors = [];
const page = await openGame(browser, { play: false });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__game);

// Starts the audio context (needs a click, like in a real browser) and attaches the analyser.
await page.click('.menu.main [data-action="sound"]'); // first click unlocks audio
await page.click('.menu.main [data-action="sound"]'); // and back to "on"
await page.evaluate(() => {
  const audio = window.__game.audio;
  const ctx = audio.getContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  audio.master.connect(analyser);
  window.__peak = () => {
    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    const end = performance.now() + (window.__window ?? 400);
    return new Promise((resolve) => {
      const sample = () => {
        analyser.getFloatTimeDomainData(data);
        for (const v of data) peak = Math.max(peak, Math.abs(v));
        performance.now() < end ? setTimeout(sample, 20) : resolve(peak);
      };
      sample();
    });
  };
});
const peak = () => page.evaluate(() => window.__peak());
const longPeak = async () => {
  await page.evaluate(() => { window.__window = 2100; });
  const value = await peak();
  await page.evaluate(() => { window.__window = 400; });
  return value;
};

check("audio context is running", (await page.evaluate(() => window.__game.audio.ctx.state)) === "running");
check("main menu is silent before Play (no music yet)", (await peak()) < 0.001);

// ---------- Sound effects ----------
const effect = async (name, call) => {
  await page.evaluate(call);
  const p = await page.evaluate(() => window.__peak());
  check(`${name} makes sound`, p > 0.005, `peak ${p.toFixed(3)}`);
  await sleep(500);
};
await effect("honk", () => window.__game.audio.playHonk());
await effect("pickup", () => window.__game.audio.playPickup());
await effect("drop", () => window.__game.audio.playDrop());
await effect("flap", () => window.__game.audio.playFlap());
await effect("grass footstep", () => window.__game.audio.playStep(false, false));
await effect("paved running footstep", () => window.__game.audio.playStep(true, true));
await effect("landing thud", () => window.__game.audio.playLand(1));
for (const voice of ["classic", "squeaky", "deep", "kazoo"]) {
  await effect(`${voice} honk`, new Function(`window.__game.audio.playHonk("${voice}")`));
  await effect(`long ${voice} honk`, new Function(`window.__game.audio.playHonk("${voice}", true)`));
}
await effect("splash", () => window.__game.audio.playSplash());
await effect("crash", () => window.__game.audio.playCrash());
await effect("gasp", () => window.__game.audio.playGasp());
await effect("paper rip", () => window.__game.audio.playPaperRip());
await effect("car horn", () => window.__game.audio.playCarHorn());
await effect("unlock jingle", () => window.__game.audio.playUnlock());
await effect("prank complete jingle", () => window.__game.audio.playPrankComplete());
await effect("fire alarm bell", () => window.__game.audio.playAlarmBell(1));
await page.evaluate(() => window.__game.audio.playAlarmBell(30));
await sleep(300);
await page.evaluate(() => window.__game.audio.stopAlarmBell());
await sleep(400);
check("the alarm bell can be stopped", (await peak()) < 0.005);
{
  // Sneaking footsteps are much quieter than normal ones.
  const loud = await (async () => { await page.evaluate(() => window.__game.audio.playStep(false, true, false)); return page.evaluate(() => window.__peak()); })();
  await sleep(300);
  const quiet = await (async () => { await page.evaluate(() => window.__game.audio.playStep(false, true, true)); return page.evaluate(() => window.__peak()); })();
  check("sneaking footsteps are quieter", quiet < loud * 0.5, `${loud.toFixed(3)} -> ${quiet.toFixed(3)}`);
}

// ---------- Music ----------
await page.click('.menu.main [data-action="play"]');
await sleep(1500);
const musicPeak = await peak();
check("music plays after Play", musicPeak > 0.005, `peak ${musicPeak.toFixed(3)}`);
check("music is quieter than the honk", musicPeak < 0.3, `music peak ${musicPeak.toFixed(3)}`);
check("music keeps playing (one scheduler only)", (await page.evaluate(() => window.__game.audio.musicTimer)) !== 0);

// Starting the music twice must not double it.
const timerBefore = await page.evaluate(() => window.__game.audio.musicTimer);
await page.evaluate(() => window.__game.audio.startMusic());
check("startMusic twice does not start a second loop", (await page.evaluate(() => window.__game.audio.musicTimer)) === timerBefore);

// Over a full 4-bar loop (about 16.5 s) the music should never go silent for long.
const lengthSec = (4 * 8 * 60) / 116 / 2;
console.log(`   listening to one full loop (${lengthSec.toFixed(1)} s)...`);
let silentWindows = 0;
for (let i = 0; i < Math.ceil(lengthSec / 0.4); i++) if ((await peak()) < 0.002) silentWindows++;
check("music has no gaps over a whole loop", silentWindows === 0, `${silentWindows} silent windows`);

// ---------- Pause lowers the music, Resume brings it back ----------
const normal = await longPeak();
await page.keyboard.press("KeyP");
await sleep(600);
const paused = await longPeak();
check("music gets quieter while paused", paused < normal * 0.7, `${normal.toFixed(3)} -> ${paused.toFixed(3)}`);
await page.click('.menu.dim [data-action="resume"]');
await sleep(600);
const resumed = await longPeak();
check("music returns to normal after resume", resumed > paused * 1.3, `${paused.toFixed(3)} -> ${resumed.toFixed(3)}`);

// ---------- Mute ----------
await page.evaluate(() => window.__game.audio.setMuted(true));
await sleep(300);
await page.evaluate(() => window.__game.audio.playHonk());
check("mute silences music and effects", (await peak()) < 0.001);
await page.evaluate(() => window.__game.audio.setMuted(false));
await sleep(300);
check("unmute brings sound back", (await peak()) > 0.005);

// ---------- Footsteps follow the goose ----------
await page.evaluate(() => window.__game.goose.root.position.set(0, 0, 4));
await page.evaluate(() => { window.__stepCount = 0; window.__game.goose.onStep.add(() => window.__stepCount++); });
await page.keyboard.down("KeyW");
await sleep(2000);
await page.keyboard.up("KeyW");
const walked = await page.evaluate(() => window.__stepCount);
// One onStep per foot landing. The stride matches the short goose legs (0.72 m per left + right step), so a goose
// walking at 4 m/s lands about 11 steps a second (MainScene plays a sound for at most one every 150 ms).
check("walking for 2 s makes footsteps (about 11 feet landing per second)", walked >= 12 && walked <= 28, `${walked} steps`);

await sleep(600); // let the goose finish its last stride after the key was released
await page.evaluate(() => { window.__stepCount = 0; });
await sleep(1000);
check("standing still makes no footsteps", (await page.evaluate(() => window.__stepCount)) === 0);

// (From the same start: steps follow the real movement, so running into the low wall at z = 25 would end the steps.)
await page.evaluate(() => window.__game.goose.root.position.set(0, 0, 4));
await sleep(200);
await page.evaluate(() => { window.__stepCount = 0; });
await page.keyboard.down("ShiftLeft");
await page.keyboard.down("KeyW");
await sleep(1500);
await page.keyboard.up("KeyW");
await page.keyboard.up("ShiftLeft");
const ran = await page.evaluate(() => window.__stepCount);
check("running makes footsteps faster than walking", ran / 1.5 > walked / 2, `${(ran / 1.5).toFixed(1)} vs ${(walked / 2).toFixed(1)} per second`);

// Landing: jump and wait for the landing event
await page.evaluate(() => { window.__lands = 0; window.__game.goose.onLand.add(() => window.__lands++); });
await page.keyboard.press("Space");
await sleep(1500);
check("jumping and landing makes a landing sound", (await page.evaluate(() => window.__lands)) === 1);

const paved = await page.evaluate(async () => {
  const { isPaved } = await import("/src/world/Village.ts");
  return { plaza: isPaved(0, 5), grass: isPaved(30, 5), pond: isPaved(-16, 3) };
});
check("plaza counts as paved, grass and pond edge do not", paved.plaza && !paved.grass && !paved.pond, JSON.stringify(paved));

console.log(`\n${passed} passed, ${failed} failed`);
console.log(errors.length ? "Browser errors:\n" + [...new Set(errors)].join("\n") : "No browser errors.");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
