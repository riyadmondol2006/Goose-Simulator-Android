import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { settings } from "../core/Settings";
import type { Goose } from "../entities/Goose";
import type { GameFlow } from "../game/GameFlow";
import type { TaskManager } from "../game/TaskManager";
import { copySaves, keepCopies } from "./Saves";
import { newVersion, type Update } from "./Updates";

// What only the Android app does: the back button, pausing in the background, vibration, updates and the copy of the saves.
// Fullscreen, landscape and keeping the screen on are in android/app/src/main (MainActivity and the manifest).

// The panels that Escape closes, from the top down.
const PANELS = ".chapters.show, .howto.show, .prankbook.show, .wardrobe.show, .endings-gallery.show";

export function installAndroid(flow: GameFlow, goose: Goose, tasks: TaskManager, offer: (update: Update) => void): void {
  if (!Capacitor.isNativePlatform()) return; // the dev server in a desktop browser
  keepCopies();

  void App.addListener("backButton", () => back(flow));
  void App.addListener("pause", () => {
    flow.pause();
    copySaves();
  });

  // A new version is only brought up on the main menu, never in the middle of the game.
  if (settings.data.updates) {
    void newVersion().then((update) => {
      if (update && flow.state === "menu" && !document.querySelector(PANELS)) offer(update);
    });
  }

  const buzz = (play: () => Promise<void>) => {
    if (settings.data.vibration) void play().catch(() => {}); // (a tablet without a motor)
  };
  goose.onHonk.add(() => buzz(() => Haptics.impact({ style: goose.honkKind === "long" ? ImpactStyle.Medium : ImpactStyle.Light })));
  goose.onCaught.add(() => buzz(() => Haptics.impact({ style: ImpactStyle.Heavy })));
  tasks.onTaskComplete.add(() => buzz(() => Haptics.notification({ type: NotificationType.Success })));
}

// One step back: close the panel or the map, skip the scene, pause, go on, and from the main menu leave the game.
function back(flow: GameFlow): void {
  const map = document.querySelector<HTMLElement>(".minimap-overlay.show");
  if (map) return map.click();
  if (document.querySelector(".ss-page.show")) return; // a newspaper or the treaty: one of its buttons decides
  if (document.querySelector(PANELS) || flow.state === "playing" || flow.state === "offer" || flow.state === "ending" || flow.state === "story") {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Escape", key: "Escape" }));
  } else if (flow.state === "paused") flow.resume();
  else if (flow.state === "complete") window.location.reload();
  else void App.minimizeApp();
}
