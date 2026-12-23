import type { CardStyle, EndingDef } from "../game/Endings";
import { TOTAL_ENDINGS, epilogueLines } from "../game/Endings";
import type { DecorId } from "../game/EndingStages";
import { NEIGHBORHOODS } from "../game/PrankGuide";

// The pieces of the ending scene that are plain HTML: the card the epilogue is printed on, and the extras some
// endings have (hearts, a certificate, the corkboard, the "VS" card, postcards...). Styled in endings.css.

// A webbed footprint (the goose's signature and its postage stamp).
export const FOOTPRINT =
  '<svg class="es-foot" viewBox="0 0 40 48" aria-hidden="true"><path d="M20 46C12 38 4 25 3 11q8 7 17 7t17-7c-1 14-9 27-17 35z" fill="currentColor"/><path d="M13 21l7 18 7-18" fill="none" stroke="#fff8" stroke-width="1.6"/></svg>';

const KICKERS: Record<CardStyle, string> = {
  newspaper: "THE DAILY HONK",
  postcard: "Greetings from Goose Town",
  poster: "Official announcement",
  plain: "The end",
};

export interface CardParts {
  root: HTMLElement;
  lines: HTMLElement[];
  texts: string[];
}

// The card with the title and (empty, to be typed) lines of the epilogue.
export function buildCard(e: EndingDef, name: string | null): CardParts {
  const texts = epilogueLines(e, name);
  const root = document.createElement("div");
  root.className = "es-card";
  root.dataset.card = e.card;
  root.dataset.category = e.category;
  root.innerHTML = `
    ${e.card === "postcard" ? `<div class="es-stamp">${FOOTPRINT}</div>` : ""}
    <div class="es-kicker">${KICKERS[e.card]}</div>
    <div class="es-tag">Ending ${e.number} of ${TOTAL_ENDINGS}</div>
    <h2 class="es-title"></h2>
    <div class="es-lines">${texts.map(() => '<p><span class="es-typed"></span><span class="es-rest"></span></p>').join("")}</div>
  `;
  (root.querySelector(".es-title") as HTMLElement).textContent = e.title;
  const lines = [...root.querySelectorAll<HTMLElement>(".es-lines p")];
  return { root, lines, texts };
}

// The extras, one element per decor id (an empty list for an ending without any).
export function buildDecor(ids: DecorId[], context: { nemesis: string | null; chain: string[] }): HTMLElement[] {
  return ids.map((id) => decor(id, context)).filter((el): el is HTMLElement => !!el);
}

function decor(id: DecorId, context: { nemesis: string | null; chain: string[] }): HTMLElement | null {
  const el = document.createElement("div");
  el.className = `es-decor es-${id}`;
  switch (id) {
    case "hearts":
      el.innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="left:${6 + ((i * 37) % 88)}%;animation-delay:${(i * 0.43) % 3}s">&#9829;</i>`).join("");
      return el;
    case "certificate":
      el.innerHTML = `<b>CERTIFICATE</b><span>of Excellent Behaviour</span><em>awarded to</em><strong>A Very Good Goose</strong><span class="es-sign">${FOOTPRINT}</span>`;
      return el;
    case "corkboard":
      el.innerHTML = `
        <svg viewBox="0 0 200 120" aria-hidden="true"><path d="M30 24 L98 70 L168 30 M98 70 L60 100" fill="none" stroke="#d33" stroke-width="2.2"/></svg>
        <i style="left:6%;top:8%;transform:rotate(-6deg)"></i><i style="left:42%;top:42%;transform:rotate(4deg)"></i><i style="left:70%;top:6%;transform:rotate(-3deg)"></i><i style="left:20%;top:62%;transform:rotate(7deg)"></i>`;
      return el;
    case "vs":
      el.innerHTML = `<span>${esc(context.nemesis ?? "The neighbour")}</span><b>VS</b><span>The Goose</span>`;
      return el;
    case "plaque":
      el.innerHTML = `<b>COMMON GOOSE,</b><b>UNCOMMONLY RUDE</b>`;
      return el;
    case "postcards":
      el.innerHTML = NEIGHBORHOODS.map((n, i) => `<div style="animation-delay:${0.4 + i * 0.45}s;--tilt:${(i % 2 ? 1 : -1) * (2 + i)}deg;border-color:${n.color}"><span>${esc(n.name)}</span>${FOOTPRINT}</div>`).join("");
      return el;
    case "chain":
      el.innerHTML = `<b>PRANK CHAIN</b><ol>${(context.chain.length ? context.chain : ["One long scream"]).map((t) => `<li>${esc(t)}</li>`).join("")}</ol>`;
      return el;
    case "confetti":
      el.innerHTML = Array.from({ length: 46 }, (_, i) => `<i style="left:${(i * 53) % 100}%;background:hsl(${(i * 47) % 360} 90% 60%);animation-delay:${((i * 0.37) % 2.6).toFixed(2)}s;animation-duration:${(2.4 + ((i * 7) % 10) / 6).toFixed(2)}s"></i>`).join("");
      return el;
    case "photo":
      el.innerHTML = `<span class="es-flash"></span>`;
      return el;
    case "zzz":
      return null; // drawn in the 3D world, over the sleeping goose
  }
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}
