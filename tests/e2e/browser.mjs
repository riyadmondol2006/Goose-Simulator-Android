import { chromium } from "playwright-core";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";

// Finds a Chrome/Chromium to drive. Set CHROME_PATH to use a specific one.
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const root = `${homedir()}/.cache/ms-playwright`;
  if (existsSync(root)) {
    for (const folder of readdirSync(root).filter((d) => d.startsWith("chromium-"))) {
      const sub = readdirSync(`${root}/${folder}`).find((d) => d.startsWith("chrome-linux"));
      if (sub) return `${root}/${folder}/${sub}/chrome`;
    }
  }
  throw new Error("No Chromium found. Run `npx playwright-core install chromium` or set CHROME_PATH.");
}

export const URL = process.env.GAME_URL ?? "http://localhost:5173/";

// Full (new headless) Chromium using the real GPU. The old headless shell falls back to a ~2 fps software renderer.
export async function launch() {
  return chromium.launch({
    executablePath: findChrome(),
    args: ["--no-sandbox", "--headless=new", "--use-angle=gl", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
  });
}

// Opens the page, waits for the game, and presses the Play button on the main menu.
export async function openGame(browser, { play = true, viewport = { width: 1000, height: 600 } } = {}) {
  const page = await browser.newPage({ viewport });
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  if (play) {
    await page.click('.menu.main [data-action="play"]');
    await page.waitForFunction(() => window.__game.flow.state === "playing", null, { timeout: 5000 });
  }
  return page;
}
