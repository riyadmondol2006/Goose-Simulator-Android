import "./story.css";
import "./about.css";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { putOff, REPO, type Update, updater } from "../native/Updates";
import { escapeHtml } from "../utils/html";
import { openModal } from "./modal";

const PROBLEMS: Record<string, string> = {
  check: "Could not look for updates. Is the phone online?",
  download: "The download did not work. Please try again.",
  busy: "The update is already being downloaded.",
  permission: "Android needs your permission to install the update. Tap Install and switch on \"Allow from this source\".",
};

// The About page of the main menu, with the update in it: the version, "Check for updates", the download and the installation.
// When the game finds a new version by itself, the same page opens with the update on top (see offer()).
export class AboutPanel {
  private root: HTMLElement;
  private status: HTMLElement;
  private release: (() => void) | null = null;
  private update: Update | null = null;
  private stage: "idle" | "checking" | "offer" | "loading" | "ready" = "idle";

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "chapters settings about";
    this.root.innerHTML = `
      <div class="chapters-panel" role="dialog" aria-label="About">
        <div class="chapters-head"><h2>About</h2><button type="button" class="chapters-close" data-action="close">Back</button></div>
        <div class="chapters-body">
          <div class="about-top">
            <img src="./icon.svg" alt="" width="72" height="72" />
            <div><b>Goose Simulator</b><span data-id="version">Version</span></div>
          </div>
          <div class="about-update" data-id="update" role="status"></div>
          <p>Be a goose. Honk, steal and cause chaos in a small town, and find out what the mayor is hiding in the story "The Pond Papers".</p>
          <h3>Made by</h3>
          <p><b>riyadmondol2006</b>: the Android app and the story.<br /><b>tanjim-m</b>: the original idea and the first version of the game.</p>
          <h3>Made with</h3>
          <p>Babylon.js (Apache 2.0), Havok Physics (MIT) and Capacitor (MIT). The models, sounds and music are original and made in code.</p>
          <h3>Privacy</h3>
          <p>No ads, no accounts, no tracking. The game only goes online to look for updates on GitHub, and you can switch that off in Settings.</p>
          <div class="settings-buttons">
            <a class="about-link" href="${REPO}">Project page</a>
            <a class="about-link" href="${REPO}/issues">Report a problem</a>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.status = this.root.querySelector('[data-id="update"]') as HTMLElement;
    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
      if (action === "close" || target === this.root) this.close();
      else if (action === "check") void this.check();
      else if (action === "download") void this.download();
      else if (action === "install") void this.install();
      else if (action === "later") this.later();
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.root.classList.contains("show")) this.close();
    });
    if (Capacitor.isNativePlatform()) {
      void App.getInfo().then((info) => ((this.root.querySelector('[data-id="version"]') as HTMLElement).textContent = `Version ${info.version}`));
      void updater.addListener("progress", ({ done }) => {
        const bar = this.status.querySelector<HTMLProgressElement>("progress");
        if (bar) bar.value = done;
      });
    }
    this.draw();
  }

  show(): void {
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".chapters-close"));
  }

  close(): void {
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  // A new version was found while the main menu was open.
  offer(update: Update): void {
    this.update = update;
    this.stage = "offer";
    this.draw();
    this.show();
  }

  private async check(): Promise<void> {
    this.stage = "checking";
    this.draw();
    try {
      this.update = await updater.check();
      this.stage = this.update.available ? "offer" : "idle";
      this.draw(this.update.available ? "" : "You have the newest version.");
    } catch {
      this.stage = "idle";
      this.draw(PROBLEMS.check);
    }
  }

  private async download(): Promise<void> {
    this.stage = "loading";
    this.draw();
    try {
      await updater.download();
    } catch (error) {
      this.stage = "offer";
      this.draw(PROBLEMS[(error as Error).message] ?? PROBLEMS.download);
      return;
    }
    this.stage = "ready";
    this.draw();
    await this.install();
  }

  private async install(): Promise<void> {
    try {
      await updater.install();
      this.draw();
    } catch (error) {
      const problem = (error as Error).message;
      if (problem !== "permission") this.stage = "offer"; // (Android may have cleaned the file up: download it again)
      this.draw(PROBLEMS[problem] ?? PROBLEMS.download);
    }
  }

  private later(): void {
    if (this.update) putOff(this.update);
    this.close();
  }

  private draw(message = ""): void {
    const u = this.update;
    const button = (action: string, label: string, kind = "") => `<button type="button" data-action="${action}" class="${kind}">${label}</button>`;
    const size = u ? `${(u.size / 1024 / 1024).toFixed(1)} MB` : "";
    let html = "";
    if (this.stage === "idle") html = button("check", "Check for updates", "secondary");
    else if (this.stage === "checking") html = "<p>Looking for updates...</p>";
    else if (u) {
      html = `<b>Version ${escapeHtml(u.versionName)} is here</b>`;
      if (this.stage === "offer") html += `${u.notes ? `<p class="about-notes">${escapeHtml(u.notes)}</p>` : ""}<div class="settings-buttons">${button("download", `Update now (${size})`)}${button("later", "Later", "secondary")}</div>`;
      else if (this.stage === "loading") html += '<p>Downloading...</p><progress max="1" value="0" aria-label="Download"></progress>';
      else html += `<p>Your progress stays when you update.</p><div class="settings-buttons">${button("install", "Install")}</div>`;
    }
    this.status.classList.toggle("news", this.stage !== "idle" && this.stage !== "checking");
    this.status.innerHTML = html + (message ? `<p>${escapeHtml(message)}</p>` : "");
  }
}
