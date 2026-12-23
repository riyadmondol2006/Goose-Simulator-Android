import "./endings.css";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { FollowCamera } from "../core/FollowCamera";
import type { Input } from "../core/Input";
import type { HonkVoice } from "../core/AudioManager";
import type { Human } from "../entities/Human";
import type { EndingResult } from "../game/EndingDirector";
import { SOUTH_DOORS, SOUTH_RESIDENTS, STAGES, StageSpec, Place, placeOf } from "../game/EndingStages";
import type { EndingTracker } from "../game/EndingTracker";
import type { GameContext } from "../game/GameContext";
import { wilds } from "../game/pranks/wilds";
import { buildCard, buildDecor, CardParts } from "./EndingDecor";

// The finale: a short staged scene after an ending (letterbox bars, a camera shot, a few people in position, the epilogue
// typed on a newspaper, postcard, poster or plain card) and then the results screen. The game is stopped (flow state
// "ending"): this class borrows the follow camera, the goose and a handful of people, and keeps everything else frozen.
// What happens in each ending is in game/EndingStages.ts; the eight camera shots are in moveCamera() below.

const CARD_AT = 1.8; // seconds until the card appears
const TYPE_SPEED = 34; // characters per second
const LINE_PAUSE = 0.6; // seconds between two lines
const HOLD = 2.4; // seconds the finished card stays
const SKIP_GRACE = 0.6; // a key pressed in the first moments is the one that started the scene (Enter on "Watch ending")
const FREEZE_TIME = 1.6; // black-and-white endings freeze the picture this long before the end

const HURRY_SPEED = 3.2; // people leaving (Downtown Shutdown)
const TIPTOE_SPEED = 0.9;
const FLINCH_SECONDS = 1.7;

// How tall the sunrise/sunset scenes look: the sun is on the east-west line at this height of the sky (see MainScene.updateDaylight).
const SUN_Z = -0.55;
const FRAME_SHIFT = 0.14; // the subject sits this much of the camera distance above the middle of the screen (the card is below)
const MIN_ACROSS = 1.05; // radians: the ending shots show at least this much left to right (the same as FollowCamera's MIN_HFOV)

type ActorScript = (human: Human, dt: number, t: number) => void;

interface Actor {
  human: Human;
  script: ActorScript;
  maxGap?: number; // a chaser never falls further behind the goose than this (the goose runs faster than a person)
}

// A stand-in for the keyboard, so the goose can walk and run by itself during the scene (the goose's own code does the walking).
class ScriptInput {
  readonly stickX = 0;
  readonly stickY = 0;
  readonly stickActive = false;
  readonly keys = new Set<string>();
  isDown(code: string): boolean {
    return this.keys.has(code);
  }
  wasPressed(): boolean {
    return false;
  }
  isMouseDown(): boolean {
    return false;
  }
  wasMousePressed(): boolean {
    return false;
  }
}

export interface EndingSceneDeps {
  ctx: GameContext;
  camera: FollowCamera;
  tracker: EndingTracker;
  voice: () => HonkVoice;
  onDone: (result: EndingResult) => void; // the scene is over: show the results
}

export class EndingScene {
  active = false;
  t = 0; // seconds since the scene started
  endAt = 0; // when it ends by itself

  private root: HTMLElement;
  private cardHost: HTMLElement;
  private decorHost: HTMLElement;
  private card: CardParts | null = null;
  private shown: number[] = [];
  private starts: number[] = [];
  private result: EndingResult | null = null;
  private spec: StageSpec | null = null;
  private done = false;

  private input = new ScriptInput();
  private actors: Actor[] = [];
  private slow = 1;
  private st = 0; // scene time (slowed down in slow motion)
  private place: Place = { x: 0, z: 0, yaw: 0 };
  private gooseFixed = true; // the goose stays where it was put (it only animates)
  private flinchUntil = -1;
  private muted = false;
  private nextHonk = 0;
  private nextZzz = 0;
  private nextTalk = 0;
  private said = -1; // the last person who said their line
  private honked = false; // the one honk of a scene (Silent Treatment, Town Meeting) was made
  private sneezed = false;
  private saved: { alpha: number; beta: number; radius: number; fov: number } | null = null;
  private forward = new Vector3();
  private right = new Vector3();
  private savedFilter = "";

  constructor(private d: EndingSceneDeps) {
    this.root = document.createElement("div");
    this.root.className = "ending-scene";
    this.root.innerHTML = `
      <div class="es-bar top"></div>
      <div class="es-bar bottom"></div>
      <div class="es-decor-host" data-id="decor"></div>
      <div class="es-card-host" data-id="card"></div>
      <button type="button" class="es-skip" data-action="skip">Skip</button>
    `;
    document.body.appendChild(this.root);
    this.cardHost = this.root.querySelector('[data-id="card"]') as HTMLElement;
    this.decorHost = this.root.querySelector('[data-id="decor"]') as HTMLElement;

    this.root.querySelector('[data-action="skip"]')?.addEventListener("click", () => this.skip());
    this.cardHost.addEventListener("click", () => this.skip());
    window.addEventListener("keydown", (event) => {
      if (!this.active || event.repeat) return;
      if (["Enter", "NumpadEnter", "Space", "Escape"].includes(event.code)) {
        event.preventDefault();
        this.skip();
      }
    });
  }

  // For the tests and the dev hook.
  get phase(): "off" | "intro" | "card" | "typed" {
    if (!this.active) return "off";
    if (!this.card || this.t < CARD_AT) return "intro";
    return this.shown.every((n, i) => n >= (this.card?.texts[i].length ?? 0)) ? "typed" : "card";
  }

  // What has been typed so far.
  get cardText(): string {
    return this.card?.lines.map((l) => l.firstElementChild?.textContent ?? "").join(" ") ?? "";
  }

  // ---------- Start and end ----------

  play(result: EndingResult): void {
    if (this.active) return;
    const { ctx, camera } = this.d;
    const spec = STAGES[result.ending.id];
    this.result = result;
    this.spec = spec;
    this.active = true;
    this.done = false;
    this.t = 0;
    this.st = 0;
    this.slow = spec.slowmo ?? 1;
    this.muted = false;
    this.flinchUntil = -1;
    this.nextHonk = 2.6;
    this.nextZzz = 2.4;
    this.nextTalk = 0.8;
    this.sneezed = false;
    this.honked = false;
    this.said = -1;

    // The card and the extras.
    const e = result.ending;
    this.card = buildCard(e, result.name);
    this.cardHost.replaceChildren(this.card.root);
    this.decorHost.replaceChildren(...buildDecor(spec.decor ?? [], { nemesis: result.name, chain: this.chainTitles() }));
    this.shown = this.card.texts.map(() => 0);
    this.card.lines.forEach((line, i) => ((line.lastElementChild as HTMLElement).textContent = (this.card as CardParts).texts[i]));
    let at = CARD_AT + 0.5;
    this.starts = this.card.texts.map((text) => {
      const start = at;
      at += text.length / TYPE_SPEED + LINE_PAUSE;
      return start;
    });
    this.endAt = at - LINE_PAUSE + HOLD;
    this.root.dataset.card = e.card;
    this.root.classList.remove("on", "card", "decor");
    this.root.classList.add("show");
    void this.root.offsetWidth;
    this.root.classList.add("on");

    // The camera is borrowed: remember how it was.
    const cam = camera.camera;
    this.saved = { alpha: cam.alpha, beta: cam.beta, radius: cam.radius, fov: cam.fov };

    this.stage(spec);
    if (spec.mono) {
      const canvas = ctx.scene.getEngine().getRenderingCanvas();
      if (canvas) {
        this.savedFilter = canvas.style.filter;
        canvas.style.filter = "grayscale(1) contrast(1.18)";
      }
    }
    this.moveCamera();
  }

  skip(): void {
    if (!this.active || this.done || this.t < SKIP_GRACE) return;
    this.finish();
  }

  private finish(): void {
    if (this.done || !this.result) return;
    this.done = true;
    this.active = false;
    const { ctx, camera } = this.d;
    this.root.classList.remove("show", "on", "card", "decor");
    const canvas = ctx.scene.getEngine().getRenderingCanvas();
    if (canvas) canvas.style.filter = this.savedFilter;

    // Give the camera back (a normal third-person view of the goose, wherever the scene put it).
    const cam = camera.camera;
    if (this.saved) {
      cam.alpha = this.saved.alpha;
      cam.beta = this.saved.beta;
      cam.radius = this.saved.radius;
      cam.fov = this.saved.fov;
    }
    camera.snap();
    ctx.goose.sleeping = false;
    ctx.goose.setStealth(false);
    this.d.onDone(this.result);
  }

  // ---------- Every frame (while the game state is "ending") ----------

  update(dt: number): void {
    if (!this.active || this.done) return;
    this.t += dt;
    if (this.spec?.mono && this.t > this.endAt - FREEZE_TIME) this.slow = Math.max(0, this.slow - dt * 0.8); // the freeze-frame
    const sdt = dt * this.slow;
    this.st += sdt;

    this.runGoose(sdt);
    const g = this.d.ctx.goose.position;
    for (const actor of this.actors) {
      const h = actor.human;
      h.update(sdt);
      if (actor.maxGap) {
        const dx = h.position.x - g.x;
        const dz = h.position.z - g.z;
        const d = Math.hypot(dx, dz);
        if (d > actor.maxGap) h.teleport(g.x + (dx / d) * actor.maxGap, g.z + (dz / d) * actor.maxGap);
      }
    }
    this.moveCamera();
    this.runOverlay();
    if (this.t >= this.endAt) this.finish();
  }

  // ---------- Setting the scene up ----------

  private stage(spec: StageSpec): void {
    const { ctx } = this.d;
    const { goose, clock } = ctx;

    // The sky.
    const hour = spec.hour ?? (clock.daylight > 0.6 ? clock.hour : 17.5);
    clock.setHour(hour);

    // Where it happens.
    if (spec.place === "here") this.place = { x: goose.position.x, z: goose.position.z, yaw: goose.root.rotation.y };
    else this.place = placeOf(spec.place);
    // Against the sun: the goose and the people face the sun, the camera is behind the goose.
    if (spec.place === "here" && this.result?.ending.staging === "silhouette") this.place.yaw = this.sunYaw(hour);
    const p = this.place;
    goose.root.position.set(p.x, 0, p.z);
    goose.root.rotation.y = p.yaw;
    goose.colliders = null; // the scene walks the goose through things
    goose.setStealth(spec.goose === "sit" || spec.goose === "sneakOut");
    goose.sleeping = false;
    this.gooseFixed = !["run", "circle", "sneakOut"].includes(spec.goose ?? "idle");
    this.input.keys.clear();

    // The people (the others stay where they were, frozen).
    const crowd = this.pick(spec);
    for (const h of crowd) {
      h.setHidden(false);
      h.setCulled(false);
      h.colliders = null;
      h.onCatch.clear(); // a person who reaches the goose in the scene must not catch it
      h.calmDown();
      h.root.setEnabled(true);
    }
    this.actors = [];
    this.arrange(spec, crowd);
    for (const actor of this.actors) {
      // Their own daily life (patrols, sleeping, walking routes) is replaced by the script of the scene.
      actor.human.behavior = { ignoresGoose: true, update: (h, dt) => actor.script(h, dt, this.st) };
    }

    if (spec.empty) {
      const keep = new Set(crowd);
      for (const h of ctx.humans) {
        if (keep.has(h)) continue;
        if (Math.hypot(h.position.x - p.x, h.position.z - p.z) < spec.empty) h.setHidden(true);
      }
    }

    // The recruited zoo geese stand in the front row of the wedding photo.
    if (spec.geese) {
      const geese = (wilds?.geese ?? []).filter((g) => g.recruited);
      const f = this.dir(p.yaw);
      const r = this.dir(p.yaw + Math.PI / 2);
      geese.forEach((g, i) => {
        const side = (i - (geese.length - 1) / 2) * 1.3;
        g.root.setEnabled(true);
        g.root.position.set(p.x + f.x * 1.7 + r.x * side, 0, p.z + f.z * 1.7 + r.z * side);
        g.root.rotation.y = p.yaw;
      });
    }
  }

  // The people of the scene: the named ones, the ones pranked most, the chasers, or the nearest.
  private pick(spec: StageSpec): Human[] {
    const { ctx, tracker } = this.d;
    const who = spec.who;
    if (!who) return [];
    const p = this.place;
    const away = (h: Human) => Math.hypot(h.position.x - p.x, h.position.z - p.z);
    const nearest = (n: number, skip: Human[]): Human[] =>
      ctx.humans.filter((h) => !h.hidden && !skip.includes(h) && !h.name.startsWith("downtown_worker")).sort((a, b) => away(a) - away(b)).slice(0, n);

    if ("names" in who) return ctx.humans.filter((h) => who.names.includes(h.name));
    if ("nemesis" in who) {
      const human = tracker.nemesis?.human;
      return human ? [human] : nearest(1, []);
    }
    if ("victims" in who) {
      const list = [...tracker.victims.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => ctx.humans.find((h) => h.name === name)).filter((h): h is Human => !!h);
      return [...list.slice(0, who.victims), ...nearest(who.victims, list)].slice(0, who.victims);
    }
    if ("chasers" in who) {
      const chasing = ctx.humans.filter((h) => h.state === "chase" && !h.hidden && h.name !== "downtown_officer");
      return [...chasing, ...nearest(who.chasers, chasing)].slice(0, who.chasers);
    }
    return nearest(who.near, []);
  }

  // Puts the people in their places and gives each one a little script.
  private arrange(spec: StageSpec, crowd: Human[]): void {
    const p = this.place;
    const n = crowd.length;
    const radius = spec.radius ?? 3.6;
    const f = this.dir(p.yaw);
    const r = this.dir(p.yaw + Math.PI / 2);
    const goose = this.d.ctx.goose.position;
    const at = (h: Human, x: number, z: number) => h.teleport(x, z);
    const faceGoose = (h: Human) => (h.root.rotation.y = Math.atan2(goose.x - h.position.x, goose.z - h.position.z));
    const pose = spec.pose ?? "stand";

    crowd.forEach((h, i) => {
      const kind = spec.crowd ?? "stand";
      const mid = (n - 1) / 2;

      // The wedding photo: the couple beside the goose, the officiant behind, all looking at the camera.
      if (spec.place === "altar") {
        const side = h.name === "park_bride" ? 1.2 : h.name === "park_groom" ? -1.2 : 0;
        const back = h.name === "park_officiant" ? -2.2 : -1;
        at(h, p.x + r.x * side + f.x * back, p.z + r.z * side + f.z * back);
        h.root.rotation.y = p.yaw;
        h.pose = pose;
        this.actors.push({ human: h, script: (human) => { human.stop(); human.pose = pose; } });
        return;
      }

      if (spec.goose === "run" && "chasers" in (spec.who ?? {})) {
        // Chasers run behind the goose, in a loose crowd.
        const back = 3.2 + (i % 3) * 1.5 + Math.floor(i / 3) * 1.1;
        const side = ((i % 2 ? 1 : -1) * (0.9 + (i % 3) * 0.7));
        at(h, p.x - f.x * back + r.x * side, p.z - f.z * back + r.z * side);
        h.root.rotation.y = p.yaw;
        h.startChase();
        this.actors.push({ human: h, script: () => {}, maxGap: back + 1.5 });
        return;
      }

      if (spec.place === "hedge") {
        // The searcher stands with his back to where the goose will come out.
        at(h, p.x + 3.6, p.z + 1.6);
        h.root.rotation.y = -Math.PI / 2;
        this.actors.push({ human: h, script: (human) => { human.stop(); } });
        return;
      }

      if (spec.place === "street") {
        const door = southDoor(h);
        if (door) at(h, door.x, door.z);
        h.root.rotation.y = 0;
        this.actors.push({ human: h, script: (human) => { human.stop(); human.pose = pose; } });
        return;
      }

      if (kind === "beside") {
        // Next to the goose, looking the same way (the officer who salutes his new recruit).
        at(h, p.x + r.x * 1.2, p.z + r.z * 1.2);
        h.root.rotation.y = p.yaw;
        this.actors.push({ human: h, script: (human) => { human.stop(); human.pose = pose; human.root.rotation.y = p.yaw; } });
        return;
      }

      if (kind === "tiptoe") {
        // A line of people sneaking past the sleeping goose.
        at(h, p.x - r.x * (6 + i * 1.7) + f.x * 3.2, p.z - r.z * (6 + i * 1.7) + f.z * 3.2);
        this.actors.push({
          human: h,
          script: (human, dt) => {
            human.face(human.position.x + r.x, human.position.z + r.z, dt);
            human.moveTo(human.position.x + r.x * 3, human.position.z + r.z * 3, dt, TIPTOE_SPEED);
          },
        });
        return;
      }

      if (kind === "walkAway") {
        // Everybody hurries off, away from the goose (Downtown Shutdown).
        const angle = p.yaw + (i - mid) * 0.5;
        const d = this.dir(angle);
        at(h, p.x + d.x * 2.4, p.z + d.z * 2.4);
        this.actors.push({
          human: h,
          script: (human, dt) => {
            human.pose = "stand";
            human.moveTo(human.position.x + d.x * 20, human.position.z + d.z * 20, dt, HURRY_SPEED);
          },
        });
        return;
      }

      // A half circle in front of the goose, everybody looking at it.
      const step = Math.min(0.62, 2.6 / Math.max(n, 1));
      const angle = p.yaw + (i - mid) * step;
      const d = this.dir(angle);
      const dist = radius + (i % 2) * 0.5;
      at(h, p.x + d.x * dist, p.z + d.z * dist);
      faceGoose(h);
      h.pose = pose;
      this.actors.push({
        human: h,
        script: (human, dt) => {
          human.stop();
          human.face(goose.x, goose.z, dt);
          human.pose = this.st < this.flinchUntil && spec.goose === "honk" ? "cower" : pose;
        },
      });
    });
  }

  // ---------- The goose ----------

  private runGoose(dt: number): void {
    const { ctx } = this.d;
    const { goose } = ctx;
    const spec = this.spec as StageSpec;
    const st = this.st;
    const p = this.place;
    const keys = this.input.keys;
    keys.clear();
    let aim: { x: number; z: number } | null = null;
    let run = false;

    switch (spec.goose ?? "idle") {
      case "yawnSleep":
        if (st > 0.8 && st < 0.9) goose.beakGesture(true); // a yawn
        goose.sleeping = st > 2;
        break;
      case "turnThrice":
        if (st > 0.8 && st < 4) goose.root.rotation.y += ((Math.PI * 6) / 3.2) * dt;
        goose.sleeping = st > 4;
        break;
      case "spin":
        goose.root.rotation.y += 0.9 * dt;
        break;
      case "honk":
        if (st >= 2.6 && !this.honked) this.honk(true);
        break;
      case "honkLoud":
        if (st > 1.2 && st > this.nextHonk) {
          this.nextHonk = st + 1.15;
          this.honk(true);
        }
        break;
      case "swan":
        if (st > 0.8 && st > this.nextHonk && !this.sneezed) {
          this.nextHonk = st + 1.4;
          goose.beakGesture(false); // the neck arches, slowly
        }
        if (st > 5 && !this.sneezed) {
          this.sneezed = true;
          goose.beakGesture(true);
          ctx.labels.say(goose.root, "Achoo!", 2.4, 1.8);
        }
        break;
      case "run":
        if (st > 0.4) {
          aim = { x: goose.position.x + Math.sin(p.yaw) * 20, z: goose.position.z + Math.cos(p.yaw) * 20 };
          run = true;
        }
        break;
      case "circle": {
        const officer = this.actors[0]?.human;
        if (officer && st < 7) {
          const angle = st * 0.75 + Math.PI / 2;
          aim = { x: officer.position.x + Math.cos(angle) * 2.6, z: officer.position.z + Math.sin(angle) * 2.6 };
        } else if (officer) {
          aim = { x: officer.position.x + 14, z: officer.position.z - 10 }; // waddles off
        }
        break;
      }
      case "sneakOut":
        if (st > 2.2) aim = { x: p.x + 7, z: p.z - 0.8 };
        break;
      default:
        break;
    }

    // Walking or running by itself: steer toward the aim point with the goose's own movement code.
    this.forward.set(0, 0, 1);
    if (aim) {
      const dx = aim.x - goose.position.x;
      const dz = aim.z - goose.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.4) {
        this.forward.set(dx / dist, 0, dz / dist);
        keys.add("KeyW");
        if (run) keys.add("ShiftLeft");
      }
    }
    this.right.set(this.forward.z, 0, -this.forward.x);
    const y = goose.position.y;
    goose.update(dt, this.input as unknown as Input, this.forward, this.right, []);
    if (this.gooseFixed) goose.position.set(p.x, y, p.z); // it only animates, it does not drift

    // Sleepers snore.
    if (goose.sleeping && st > this.nextZzz) {
      this.nextZzz = st + 2.3;
      ctx.labels.say(goose.root, "Zzz", 2.1, 1.7);
    }
    // The talkers talk.
    if (spec.crowd === "talk" && st > this.nextTalk && !this.muted) {
      this.nextTalk = st + 1.1;
      const lines = spec.say ?? [];
      const talker = this.actors[Math.floor(st / 1.1) % Math.max(1, this.actors.length)];
      if (talker && lines.length) talker.human.say(lines[Math.floor(st / 1.1) % lines.length], 1.6);
    } else if (spec.crowd !== "talk" && spec.say && st > this.nextTalk) {
      // Everybody else says their line once, one after the other.
      this.nextTalk = st + 0.2;
      const at = spec.sayAt ?? spec.say.map((_, i) => 0.8 + i * 0.9);
      const index = at.filter((time) => time <= st).length - 1;
      if (this.said === index) return;
      this.said = index;
      const a = this.actors[index];
      if (a && index >= 0 && index < this.actors.length) a.human.say(spec.say[index % spec.say.length], 3);
    }
  }

  // A honk: the beak opens, the crowd flinches (or goes quiet), and there is a sound (not for the Silent Treatment).
  private honk(long: boolean): void {
    const { ctx } = this.d;
    this.honked = true;
    ctx.goose.beakGesture(long);
    if (this.result?.ending.id !== "silentTreatment") ctx.audio.playHonk(this.d.voice(), long);
    this.flinchUntil = this.st + FLINCH_SECONDS;
    if (this.spec?.crowd === "talk") {
      this.muted = true; // Town Meeting: the goose honks once and they go silent
      for (const a of this.actors) a.human.say("...", 3);
    }
  }

  // ---------- The camera ----------

  private moveCamera(): void {
    const { camera, ctx } = this.d;
    const spec = this.spec as StageSpec;
    const cam = camera.camera;
    const anchor = camera.anchorNode.position;
    const g = ctx.goose.position;
    const t = this.t;
    const yaw = this.place.yaw;
    const staging = this.result?.ending.staging ?? "orbit";
    const hold = (a: number) => Math.min(t, a);
    const f = this.dir(yaw);

    // The shots were framed for a landscape screen with a 0.8 field of view. On other screen shapes the follow camera's
    // base view (wider on a phone held upright) is used instead, and the camera pulls back a little more where even that
    // shows less than about 1.05 radians left to right (as the follow camera does), so the goose is never cropped.
    const base = camera.baseFov;
    const widen = (shotFov: number) => Math.min(1.45, base + (shotFov - 0.8));
    const engine = cam.getScene().getEngine();
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const across = 2 * Math.atan(Math.tan(base / 2) * aspect);
    const pullBack = Math.min(1.45, Math.max(1, Math.tan(MIN_ACROSS / 2) / Math.tan(across / 2)));

    let alpha = 0;
    let beta = 1.2;
    let radius = 6;
    let fov = 0.8;
    let fx = g.x;
    let fy = g.y + 0.9;
    let fz = g.z;

    if (spec.place === "hedge") {
      // A fixed shot of the hedge from the street, then the goose creeps out behind the searcher.
      alpha = Math.PI / 2 + Math.sin(t * 0.2) * 0.06;
      beta = 1.3;
      radius = 9.5;
      fx = this.place.x + 2.4;
      fz = this.place.z;
    } else if (spec.place === "street") {
      // Sunrise: the camera pans along the street, from door to door, toward the rising sun.
      alpha = Math.PI / 2 - 0.1;
      beta = 1.4;
      radius = 7.5;
      fov = 0.9;
      fx = this.pan(t, [[0, SOUTH_DOORS[0].x], [1.8, SOUTH_DOORS[0].x], [4, SOUTH_DOORS[1].x], [5.4, SOUTH_DOORS[1].x], [7.8, SOUTH_DOORS[2].x]]);
      fy = 1.6;
      fz = 62.2;
    } else {
      switch (staging) {
        case "orbit":
          alpha = Math.atan2(f.z, f.x) + Math.PI + t * 0.3;
          beta = 1.2;
          radius = 5.6 - hold(5) * 0.12;
          break;
        case "sleep":
          alpha = Math.atan2(f.z, f.x) + 0.9 + t * 0.07;
          beta = 1.28;
          radius = 5.2 - hold(5) * 0.2;
          fy = g.y + 0.5;
          break;
        case "gather":
        case "dispersal": {
          const dist = spec.radius ?? 3.6;
          alpha = (spec.front ? this.frontAlpha(yaw) : spec.side ? this.sideAlpha(yaw) : this.behindAlpha(yaw)) + Math.sin(t * 0.35) * 0.12;
          beta = 1.12;
          radius = 5.6 + dist * 1.0 - hold(5) * 0.15;
          fx = g.x + f.x * dist * 0.4;
          fz = g.z + f.z * dist * 0.4;
          fy = g.y + 1.1;
          break;
        }
        case "photo":
          alpha = this.frontAlpha(yaw) + Math.sin(t * 0.25) * 0.05;
          beta = 1.38;
          radius = 6.4 - hold(4) * 0.1;
          fx = g.x - f.x * 0.8;
          fz = g.z - f.z * 0.8;
          fy = g.y + 1.1;
          break;
        case "high":
          alpha = Math.atan2(f.z, f.x) + t * 0.07;
          beta = 0.62 - hold(6) * 0.015;
          radius = (spec.empty ? 36 : 25) + t * 0.6;
          fy = 0.4;
          break;
        case "parade":
          alpha = this.sideAlpha(yaw) + t * 0.03;
          beta = 1.32;
          radius = 8.5;
          fov = 0.95;
          fx = g.x + f.x * 1.6;
          fz = g.z + f.z * 1.6;
          break;
        case "silhouette":
          // Low behind the goose, looking toward the sun: the goose is a dark shape against the sky.
          alpha = this.behindAlpha(yaw) + Math.sin(t * 0.2) * 0.05;
          radius = 4.6;
          fy = g.y + 1.1;
          beta = 1.5; // (the camera stays above the focus: the view goes wrong when it dips below)
          fov = 1.2;
          break;
      }
    }

    radius *= pullBack;
    anchor.set(fx, fy, fz);
    cam.targetScreenOffset.set(0, radius * FRAME_SHIFT);
    cam.alpha = alpha;
    cam.beta = beta;
    cam.radius = radius;
    cam.fov = widen(fov);
  }

  // ---------- The overlay ----------

  private runOverlay(): void {
    const card = this.card;
    if (!card) return;
    if (this.t >= 1) this.root.classList.add("decor");
    if (this.t >= CARD_AT) this.root.classList.add("card");
    card.lines.forEach((line, i) => {
      const text = card.texts[i];
      const count = Math.max(0, Math.min(text.length, Math.floor((this.t - this.starts[i]) * TYPE_SPEED)));
      if (count === this.shown[i]) return;
      this.shown[i] = count;
      (line.firstElementChild as HTMLElement).textContent = text.slice(0, count);
      (line.lastElementChild as HTMLElement).textContent = text.slice(count); // (invisible: it only keeps the room of the whole line)
      line.classList.toggle("typing", count < text.length && count > 0);
    });
  }

  // The prank chain on the Chain Reaction newspaper: the pranks finished last, in order.
  private chainTitles(): string[] {
    const { tasks } = this.d.ctx;
    const done = [...this.d.tracker.prankDoneAt.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => tasks.get(id)?.title).filter((s): s is string => !!s);
    return done.slice(-6);
  }

  // ---------- Small helpers ----------

  // A flat direction for an angle (0 = +z, the way a person with yaw 0 faces).
  private dir(yaw: number): { x: number; z: number } {
    return { x: Math.sin(yaw), z: Math.cos(yaw) };
  }

  // A pan between keyframes [time, x]: it holds on a person, then glides to the next one.
  private pan(t: number, keys: [number, number][]): number {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [t0, x0] = keys[i - 1];
      const [t1, x1] = keys[i];
      if (t <= t1) {
        const k = (t - t0) / (t1 - t0);
        return x0 + (x1 - x0) * k * k * (3 - 2 * k);
      }
    }
    return keys[keys.length - 1][1];
  }

  // The direction (as a yaw) toward the sun at an hour of the day (the same path as in MainScene.updateDaylight).
  private sunYaw(hour: number): number {
    const x = Math.cos(((hour - 6) / 12) * Math.PI);
    return Math.atan2(x, SUN_Z);
  }

  // The camera angle that puts the camera behind / in front of / beside something that faces `yaw`.
  private behindAlpha(yaw: number): number {
    return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  }
  private frontAlpha(yaw: number): number {
    return Math.atan2(Math.cos(yaw), Math.sin(yaw));
  }
  private sideAlpha(yaw: number): number {
    return Math.atan2(-Math.sin(yaw), Math.cos(yaw));
  }
}

// The doorway of a south-side Maple Street resident: they live in S1 to S4 in this order.
function southDoor(h: Human): { x: number; z: number } | null {
  const index = SOUTH_RESIDENTS.indexOf(h.name);
  return index >= 0 ? SOUTH_DOORS[index] ?? null : null;
}
