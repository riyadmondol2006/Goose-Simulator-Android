import "./howto.css";
import { openModal } from "./modal";
import type { Controls } from "../game/Controls";
import { TOTAL_ENDINGS } from "../game/Endings";
import { NEIGHBORHOODS, endingsGuide } from "../game/PrankGuide";
import type { TaskManager } from "../game/TaskManager";

// The "How to play" panel (main menu and pause menu): the goal of the game, the controls of this device, what the
// meters mean, the neighborhoods, and a button to replay the tutorial. Scrolls on small screens.
export class HowToPlay {
  // Set by the scene: the "Replay tutorial" button.
  onReplay: () => void = () => {};

  private root: HTMLElement;
  private body: HTMLElement;
  private isOpen = false;
  private release: (() => void) | null = null; // gives the menu behind the panel back (see modal.ts)

  constructor(
    private tasks: TaskManager,
    private controls: Controls,
  ) {
    this.root = document.createElement("div");
    this.root.className = "howto";
    this.root.innerHTML = `
      <div class="howto-panel" role="dialog" aria-label="How to play">
        <div class="howto-head">
          <h2>How to play</h2>
          <button class="howto-close" data-action="close">Back</button>
        </div>
        <div class="howto-body" data-id="body"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('[data-id="body"]') as HTMLElement;

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-action="close"]') || target === this.root) this.close();
      else if (target.closest('[data-action="replay"]')) this.onReplay();
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" && this.isOpen) this.close();
    });
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(): void {
    this.isOpen = true;
    this.render(); // the prank counts may have changed
    this.body.scrollTop = 0;
    this.root.classList.add("show");
    this.release ??= openModal(this.root, this.root.querySelector<HTMLElement>(".howto-close"));
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.remove("show");
    this.release?.();
    this.release = null;
  }

  private render(): void {
    const c = this.controls;
    const k = (action: Parameters<Controls["key"]>[0]) => `<b>${c.key(action)}</b>`;
    const total = this.tasks.tasks.length;

    const rows: [string, string][] = c.touch
      ? [
          ["Move", "Drag with your left thumb: a stick appears"],
          ["Run", "Push the stick all the way"],
          ["Look around", "Drag with your right thumb"],
          ["Jump", k("jump")],
          ["Honk", `${k("honk")} (hold it for a long honk)`],
          ["Flap wings", `${k("flap")} (a burst of speed)`],
          ["Grab / drop", k("grab")],
          ["Sneak on / off", k("sneak")],
          ["Honk voice", k("voice")],
          ["Goal hint", `${k("hint")} in the goal panel`],
          ["Next goal", "<b>Next goal</b> in the goal panel (tap the goal line first)"],
          ["Big map", "Tap the little map"],
          ["Pause", k("pause")],
        ]
      : [
          ["Move", "<b>W</b><b>A</b><b>S</b><b>D</b>"],
          ["Run", "Hold <b>Shift</b>"],
          ["Look around", "Move the mouse"],
          ["Jump", k("jump")],
          ["Honk", `${k("honk")} or left click (hold it for a long honk)`],
          ["Flap wings", `${k("flap")} (a burst of speed)`],
          ["Grab / drop", k("grab")],
          ["Sneak on / off", k("sneak")],
          ["Honk voice", k("voice")],
          ["Goal hint", k("hint")],
          ["Next goal", k("track")],
          ["Big map", k("map")],
          ["Pause", "<b>Esc</b> or <b>P</b>"],
        ];

    const towns = NEIGHBORHOODS.map((n) => {
      const list = this.tasks.tasks.filter((t) => t.district === n.id);
      const done = list.filter((t) => t.done).length;
      return `<li><i style="background:${n.color}"></i><span><b>${n.name}</b> ${n.where}</span><em>${done}/${list.length}</em></li>`;
    }).join("");

    this.body.innerHTML = `
      <section>
        <h3>The story</h3>
        <p><b>The Pond Papers</b>: the mayor wants to drain the pond, and the goose wants paper for its nest. The goal panel leads the way through six chapters, and the story saves by itself.</p>
        <p><b>Free roam</b> has all ${total} pranks and ${TOTAL_ENDINGS} endings. <b>Settings</b> (main and pause menus) changes the volume and the ${c.touch ? "camera" : "mouse"} speed.</p>
      </section>
      <section>
        <h3>Your goal</h3>
        <p>You are a mischievous goose. Pull off all <b>${total} pranks</b> around town to earn <b>chaos points</b>, and try not to get caught.</p>
        <p>The <b>goal panel</b> ${c.touch ? "under the prank list" : "at the bottom left"} always shows what to do next, with a <span class="howto-diamond"></span> marker over the target (an arrow at the screen edge points to it when it is out of view, and the map shows it too).</p>
      </section>
      <section>
        <h3>Controls ${c.touch ? "(touch)" : "(keyboard and mouse)"}</h3>
        <table class="howto-keys">${rows.map(([name, how]) => `<tr><th>${name}</th><td>${how}</td></tr>`).join("")}</table>
      </section>
      <section>
        <h3>What the meters mean</h3>
        <dl>
          <dt><span class="howto-bar yellow"></span>Suspicion</dt>
          <dd>A yellow bar over a person. It fills when they notice something odd: a honk, a goose with loot, a goose too close. When it is full they <b>chase you</b>. ${c.touch ? "Sneak" : "Sneaking"} halves how far people notice you.</dd>
          <dt><span class="howto-bar red"></span>Anger</dt>
          <dd>A red bar. It grows every time someone is pranked and cools down slowly. Angry people notice you sooner and run faster.</dd>
          <dt><span class="howto-eye"></span>The eye</dt>
          <dd>Top right. <b>Unseen</b>: nobody sees you. <b>Noticed</b>: somebody is watching. <b>Spotted</b>: run!</dd>
          <dt><span class="howto-chip">COMBO</span>Combo</dt>
          <dd>Chaos actions in a row (honking near people, grabbing things) raise a multiplier. The bar runs down, so keep going.</dd>
          <dt><span class="howto-chip chain">CHAIN</span>Prank chain</dt>
          <dd>Finish pranks within 45 seconds of each other to chain them: every prank in the chain is worth more.</dd>
          <dt><span class="howto-chip caught">CAUGHT</span>Getting caught</dt>
          <dd>You drop what you carry and fly back. Nothing else is lost. A running goose cannot be caught, so run (${c.run}).</dd>
        </dl>
      </section>
      <section>
        <h3>The town</h3>
        <ul class="howto-towns">${towns}</ul>
        <p class="howto-note">Maple Street sleeps from 10 PM to 7 AM (a run starts at 4:40 AM). The pause menu has the prank book with a hint for every prank and a <b>Track</b> button to choose your goal.</p>
      </section>
      <section>
        <h3>Endings</h3>
        ${endingsGuide(c).map((text) => `<p>${text}</p>`).join("")}
      </section>
      <section>
        <h3>The tutorial</h3>
        <p>A short walk through the controls, ending with your first prank.</p>
        <button class="howto-replay" data-action="replay">Replay tutorial</button>
      </section>
    `;
  }
}
