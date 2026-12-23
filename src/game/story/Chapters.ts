import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Item } from "../../entities/Item";
import { CLEARING } from "../../world/Forest";
import { NEST } from "../../world/Nest";
import { DT } from "../../world/districts/Downtown";
import { PICNIC, PLINTH } from "../../world/districts/Park";
import { SIDEWALK } from "../../world/districts/Suburbs";
import { PADDOCK, PEN } from "../../world/districts/Zoo";
import { type Controls, sentence } from "../Controls";
import { atItem, atPerson, point, type Spot } from "../PrankGuide";
import { type PaperId, PUMP, PUMP_STAND, type StoryWorld } from "./StoryWorld";

// "The Pond Papers": the story, as data. Six chapters, one for each part of town (docs/STORY.md tells it from start to end).
//
// Mayor Plumley wants to drain the pond and build a car park. The goose does not know that, and cannot read. It only knows that
// paper makes a lovely nest, and so it steals, one sheet at a time, every piece of evidence against him.
//
// A chapter has an opening scene, steps to play, and the next day's newspaper. A step is either one of the town's pranks
// (`prank`) or something only the story has (`steps`, `spot`, `done`). StoryDirector.ts runs them, ui/StoryScene.ts plays
// the scenes.

export const NARRATOR = "";

// Somebody says something ("" is the narrator, who has no name tag).
export type Line = [who: string, text: string];

// One picture of a scene: where the camera looks, and what is said meanwhile.
export interface Shot {
  at: { x: number; z: number; y?: number };
  radius: number;
  alpha: number; // the camera stands in this direction from the point (radians: 0 = east, PI/2 = north)
  beta?: number; // PI/2 = level with the ground, less = from higher up
  turn?: number; // radians per second the camera glides around the point
  goose?: { x: number; z: number; yaw: number }; // puts the goose there
  hour?: number;
  enter?: (w: StoryWorld) => void; // puts the people in place
  honk?: boolean; // the goose honks when the shot starts
  lines: Line[];
}

export interface StoryStep {
  title: string;
  prank?: string; // the id of one of the town's pranks: its steps, marker and "done" come from the prank itself
  steps?: (c: Controls, w: StoryWorld) => string[];
  stage?: (w: StoryWorld) => number;
  spot?: (w: StoryWorld) => Spot | null;
  count?: (w: StoryWorld) => string; // "2/5"
  start?: (w: StoryWorld) => void;
  update?: (w: StoryWorld, dt: number, say: (...line: Line) => void) => void;
  honk?: (w: StoryWorld, at: Vector3, long: boolean, say: (...line: Line) => void) => void;
  done?: (w: StoryWorld) => boolean;
  finish?: (w: StoryWorld) => void;
  restore?: (w: StoryWorld) => void; // continuing a saved game after this step: puts the town the way the step left it
  before?: Line[]; // said when the step starts
  after?: Line[]; // said when it is done
  fromHour?: number; // the hours fly by until it is this late
  holdHour?: number; // it gets no later than this during the step
}

export interface PaperText {
  id: PaperId;
  title: string;
  text: string[]; // what it says (the goose cannot read it; the player can)
}

export interface News {
  day: string;
  headline: string;
  body: string[];
  small: string[]; // the little notices at the bottom
}

export interface Chapter {
  number: string; // "One"
  title: string;
  day: string;
  place: string; // for the chapter list
  start: { x: number; z: number; yaw: number; hour: number };
  setUp?: (w: StoryWorld) => void;
  opening: Shot[];
  steps: StoryStep[];
  paper: PaperText | null; // what the goose brought home
  news: News;
}

const PLUMLEY = "Mayor Plumley";
const EVENING = 19.4; // the story never gets later than this, so nobody goes to bed in the middle of a chapter
export const LATEST_HOUR = EVENING;

// ---------- Helpers ----------

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const goose = (w: StoryWorld) => w.ctx.goose.position;
const nestSpot = (label = "your nest"): Spot => point(NEST.x, NEST.z, label, 2);
const itemNamed = (w: StoryWorld, name: string): Item | null => w.ctx.items.find((i) => i.name === name) ?? null;
const personNamed = (w: StoryWorld, name: string) => w.ctx.humans.find((h) => h.name === name) ?? null;

const inPen = (p: { x: number; z: number }) => p.x > PEN.minX && p.x < PEN.maxX && p.z > PEN.minZ && p.z < PEN.maxZ;

const NEST_REACH = 2.5; // a paper this close to the middle of the nest is home

// "Bring it home": carry a paper to the nest and drop it there. Every chapter ends like this.
function bringHome(id: PaperId, title: string, label: string, extra: Partial<StoryStep> & { also?: (w: StoryWorld) => boolean; itemName?: string } = {}): StoryStep {
  const { also, itemName, update, ...rest } = extra;
  const find = (w: StoryWorld) => w.papers.get(id) ?? (itemName ? itemNamed(w, itemName) : null);
  const home = (item: Item) => !item.held && !item.attachedTo && item.position.y < 1 && flat(item.position, NEST) < NEST_REACH;
  return {
    title,
    steps: (c) => [`Pick up ${label}`, "Carry it home to your nest by the pond", `Stand in the nest and ${c.press("drop")} to drop it`],
    stage: (w) => (find(w)?.held ? (flat(goose(w), NEST) < NEST_REACH ? 2 : 1) : 0),
    spot: (w) => {
      const item = find(w);
      if (!item) return null;
      return item.held ? nestSpot() : home(item) ? nestSpot() : atItem(item, label);
    },
    start: (w) => {
      // (Continuing a saved game: the paper is still where it was at the start of the chapter, maybe in somebody's hand.)
      const item = find(w);
      if (item && item.attachedTo) {
        const holder = w.ctx.humans.find((h) => h.heldItem("hand") === item);
        if (holder) holder.releaseItem("hand");
        else item.detach();
      }
      if (item) w.setLoose(item);
    },
    update: (w, dt, say) => {
      // Dropped in the zoo's goose pen, which only opens now and then: it blows back to where it came from.
      const item = find(w);
      if (item && !item.held && inPen(item.position) && !inPen(goose(w))) item.resetToStart();
      update?.(w, dt, say);
    },
    done: (w) => {
      const item = find(w);
      return !!item && home(item) && (also?.(w) ?? true);
    },
    finish: (w) => {
      const item = find(w);
      if (item) w.tuckIntoNest(id, item);
      w.ctx.audio.playPaperRip();
    },
    restore: (w) => {
      const item = find(w);
      if (item) w.tuckIntoNest(id, item);
    },
    ...rest,
  };
}

// "Listen in": sneak close to two people who are talking. Their lines come one by one while the goose listens.
function listenIn(title: string, where: { x: number; z: number }, seconds: number, lines: Line[], extra: Partial<StoryStep> = {}): StoryStep {
  const RANGE = 7;
  let heard = 0;
  let next = 0;
  const listening = (w: StoryWorld) => w.ctx.goose.stealth && flat(goose(w), where) < RANGE;
  return {
    title,
    steps: (c) => ["Get close to the two people talking", `${sentence(c.press("sneak"))} to sneak, and stay close to listen`],
    stage: (w) => (flat(goose(w), where) < RANGE + 4 ? 1 : 0),
    count: () => `${Math.min(100, Math.floor((heard / seconds) * 100))}%`,
    spot: () => point(where.x, where.z, "listen in", 3.1),
    start: () => {
      heard = 0;
      next = 0;
    },
    update: (w, dt, say) => {
      if (!listening(w)) return;
      heard += dt;
      if (next < lines.length && heard >= (next / lines.length) * seconds) say(...lines[next++]);
    },
    honk: (w, _at, _long, say) => {
      if (flat(goose(w), where) < RANGE + 4 && heard > 0 && heard < seconds) say(NARRATOR, "They stop talking and look around. Then they go on.");
    },
    done: () => heard >= seconds,
    ...extra,
  };
}

// ---------- Chapter One: the Village ----------

const NOTICE_POST = { x: -12.2, z: -6.3 };
const MAYOR_VIEW = { x: -11.6, z: -1.2 }; // where he stands to look at "his" pond
let nerve = 0; // how often he was honked at (chapters one and six)
let nerveTimer = 0; // seconds until the next honk counts
const NERVE_ONE = 3;

const chapterOne: Chapter = {
  number: "One",
  title: "Something to Line the Nest",
  day: "Monday",
  place: "The Village",
  start: { x: NEST.x, z: NEST.z + 0.2, yaw: 1.9, hour: 5.6 },
  setUp: (w) => {
    w.postPaper("notice", NOTICE_POST.x, NOTICE_POST.z, -0.6);
  },
  opening: [
    {
      at: { x: NEST.x, z: NEST.z, y: 0.6 }, radius: 5.2, alpha: -1.35, beta: 1.25, turn: -0.03,
      lines: [
        [NARRATOR, "This is a goose. It lives beside the village pond."],
        [NARRATOR, "The goose considers the pond its own. Nobody has ever been brave enough to ask for the paperwork."],
      ],
    },
    {
      // (Beside his notice, looking towards the pond: his face and the paper are both in the picture.)
      at: { x: NOTICE_POST.x + 0.4, z: NOTICE_POST.z - 0.1, y: 1.15 }, radius: 4.6, alpha: 1.5, beta: 1.36, turn: 0.03, hour: 6.8,
      enter: (w) => w.mayorStands(NOTICE_POST.x + 1.1, NOTICE_POST.z - 0.3, NOTICE_POST.x - 1, NOTICE_POST.z + 4.3),
      lines: [
        [NARRATOR, "On Monday, before anyone was awake, Mayor Plumley put up a notice."],
        [PLUMLEY, "There. A public notice, in public. And if nobody reads it, that is hardly my fault."],
      ],
    },
    {
      at: { x: NOTICE_POST.x - 0.4, z: NOTICE_POST.z + 0.1, y: 0.85 }, radius: 3.4, alpha: 1.7, beta: 1.36, turn: 0.015, hour: 6.8,
      goose: { x: NOTICE_POST.x - 1.15, z: NOTICE_POST.z + 0.45, yaw: 1.95 }, // looking at it
      enter: (w) => w.mayorLeaves(),
      lines: [
        [NARRATOR, "The goose could not read it. The goose cannot read anything."],
        [NARRATOR, "It had only one thought: what lovely, dry paper. That would look very good in the nest."],
      ],
    },
  ],
  steps: [
    {
      title: "Take the mayor's notice",
      steps: (c) => ["Walk to the notice board next to your nest", `${sentence(c.press("grab"))} to pull the notice off`],
      spot: (w) => {
        const item = w.papers.get("notice");
        return item && !item.held ? atItem(item, "the notice") : null;
      },
      done: (w) => !!w.papers.get("notice")?.held,
      after: [[NARRATOR, "It came off with a very satisfying rip."]],
    },
    bringHome("notice", "Put it in your nest", "the notice", {
      after: [[NARRATOR, "Perfect. A bit thin, though. A proper nest needs more paper."]],
    }),
    {
      title: "Steal Old Ned's newspaper",
      prank: "newspaper",
      before: [[NARRATOR, "Every morning, Old Ned left the plaza's best paper lying on the ground."]],
      after: [["Old Ned", "Oi! I haven't done the crossword yet!"]],
    },
    bringHome("newspaper", "Get the newspaper home", "the newspaper", {
      itemName: "newspaper",
      after: [[NARRATOR, "Much better. And then somebody stepped on the goose's grass."]],
    }),
    {
      title: "Show the mayor whose pond this is",
      steps: (c) => ["Walk up to Mayor Plumley", `${sentence(c.press("honk"))} at him until he leaves`],
      stage: (w) => (flat(goose(w), w.mayor.position) < 7 ? 1 : 0),
      count: () => `${Math.min(nerve, NERVE_ONE)}/${NERVE_ONE}`,
      spot: (w) => atPerson(w.mayor),
      before: [[PLUMLEY, "Where is my notice?! It was RIGHT here. I hammered it in myself!"]],
      start: (w) => {
        nerve = 0;
        nerveTimer = 0;
        w.mayorStands(-3, 3, MAYOR_VIEW.x, MAYOR_VIEW.z);
        w.mayorDoes((h, dt) => {
          if (h.moveTo(MAYOR_VIEW.x, MAYOR_VIEW.z, dt) < 0.6) h.stop();
        });
      },
      update: (_w, dt) => {
        nerveTimer -= dt;
      },
      honk: (w, at, _long, say) => {
        const m = w.mayor;
        if (nerveTimer > 0 || flat(at, m.position) > 7) return;
        nerveTimer = 1.6;
        nerve++;
        if (nerve === 1) say(PLUMLEY, "Shoo! Shoo! This is municipal grass!");
        else if (nerve === 2) say(PLUMLEY, "Do you know who I AM? I cut ribbons!");
        if (nerve < NERVE_ONE) {
          // He steps back, and then he tries to look important again.
          const away = Math.atan2(m.position.x - at.x, m.position.z - at.z);
          const x = m.position.x + Math.sin(away) * 2;
          const z = m.position.z + Math.cos(away) * 2;
          w.mayorDoes((h, dt) => {
            if (h.moveTo(x, z, dt, 3) < 0.6) {
              h.stop();
              h.face(goose(w).x, goose(w).z, dt);
            }
          });
        } else {
          m.scare(at.x, at.z, 6);
          w.mayorDoes(() => w.mayorLeaves());
        }
      },
      done: () => nerve >= NERVE_ONE,
      after: [
        [PLUMLEY, "Fine! FINE! Enjoy your puddle. You have until Sunday!"],
        [NARRATOR, "The goose did not know what a Sunday was. It sounded like something you could bite."],
      ],
    },
  ],
  paper: {
    id: "notice",
    title: "The notice",
    text: ["PUBLIC NOTICE", "The pond will be drained on Sunday to make room for PLUMLEY PARKING.", "Objections must be made before you read this.", "P. Plumley, Mayor"],
  },
  news: {
    day: "Monday",
    headline: "NOTICE STOLEN, NOBODY NOTICED",
    body: [
      "A public notice has vanished from the village pond. Nobody can say what was on it.",
      "\"It was extremely boring,\" said Mayor Plumley, \"and it was not about car parks.\"",
    ],
    small: ["LOST: one newspaper. Crossword unfinished. Contact Old Ned.", "WEATHER: dry, with honking in the afternoon."],
  },
};

// ---------- Chapter Two: Maple Street ----------

const GOSSIP = { x: -16.6, z: SIDEWALK.southZ };
const PETITION = { x: 37.1, z: 68.2 };

const chapterTwo: Chapter = {
  number: "Two",
  title: "The Quietest Street in Town",
  day: "Tuesday",
  place: "Maple Street",
  start: { x: 0, z: 65, yaw: 0, hour: 4.75 }, // (on the pavement: from further back a house stands between the goose and the doors)
  setUp: (w) => {
    w.fillNest(["notice", "newspaper"]);
    w.paper("petition", PETITION.x, PETITION.z);
  },
  opening: [
    {
      // (The street sign, the goose under it, and the whole street behind.)
      at: { x: 2, z: 65.6, y: 1.1 }, radius: 9.5, alpha: -2.3, beta: 1.32, turn: -0.03,
      goose: { x: 0.7, z: 63.6, yaw: 0.5 },
      lines: [
        [NARRATOR, "Maple Street is the quietest street in town. It has a sign that says so, and people whisper when they read it."],
        [NARRATOR, "Everybody here had signed a petition for a nice, quiet car park. Or so the mayor said."],
      ],
    },
    {
      at: { x: 0, z: 58, y: 0.7 }, radius: 4.4, alpha: 1.2, beta: 1.3, turn: 0.04,
      goose: { x: 0, z: 58, yaw: 0 },
      lines: [
        [NARRATOR, "The goose knew nothing about that. The goose had simply woken up early,"],
        [NARRATOR, "and felt that other people should, too."],
      ],
    },
  ],
  steps: [
    {
      title: "Wake up Maple Street",
      prank: "suburbs_alarm",
      holdHour: 6.2,
      after: [["Mrs. Higgins", "It is FIVE in the MORNING!"], [NARRATOR, "The whole street was up. And people who are up like to talk."]],
    },
    listenIn(
      "Listen in on the neighbours", GOSSIP, 16,
      [
        ["Mrs. Higgins", "Did you sign that petition? For the car park?"],
        ["Mr. Okafor", "Me? I don't even have a car."],
        ["Mrs. Higgins", "That's odd. Your name is on it. Mine is on it three times."],
        ["Mr. Okafor", "Carl has it. It's lying by his van, ready for the town hall."],
      ],
      {
        fromHour: 7.4,
        start: (w) => w.chatting({ name: "suburbs_higgins", x: GOSSIP.x - 0.7, z: GOSSIP.z }, { name: "suburbs_okafor", x: GOSSIP.x + 0.7, z: GOSSIP.z }),
        finish: (w) => w.giveBack(),
        after: [[NARRATOR, "The goose had understood one word of this. The word was \"paper\", and nobody had even said it."]],
      },
    ),
    {
      title: "Steal the petition",
      steps: (c) => ["Go to Courier Carl's van, further down the street", `${sentence(c.press("grab"))} to take the petition, and run!`],
      stage: (w) => (flat(goose(w), PETITION) < 9 ? 1 : 0),
      spot: (w) => {
        const item = w.papers.get("petition");
        return item && !item.held ? atItem(item, "the petition") : null;
      },
      done: (w) => !!w.papers.get("petition")?.held,
      finish: (w) => {
        const carl = personNamed(w, "suburbs_courier");
        if (carl && !carl.hidden && carl.gooseDistance < 25) carl.startChase();
      },
      after: [["Courier Carl", "HEY! That's official mail! It has a STAMP on it!"]],
    },
    bringHome("petition", "Bring the petition home", "the petition", {
      after: [[NARRATOR, "It had five hundred signatures, all in the same green ink. It was wonderfully soft."]],
    }),
  ],
  paper: {
    id: "petition",
    title: "The petition",
    text: ["WE, THE PEOPLE, WANT A CAR PARK", "Signed: Mrs. Higgins. Mr. Okafor. Mrs. Higgins. Mrs. Higgins's cat. Mr. Okafor's car. Mrs. Higgins.", "(The other 494 names are in the same green ink. So is the mayor's shopping list, on the back.)"],
  },
  news: {
    day: "Tuesday",
    headline: "QUIET STREET WIDE AWAKE",
    body: [
      "Residents of Maple Street were woken before dawn by what one of them called \"a goose with a grudge against sleep\".",
      "In other news, the mayor's petition has gone missing. \"I'll just write another one,\" he said. Then he coughed, and said \"collect\".",
    ],
    small: ["FOR SALE: \"Quietest Street\" sign. As new.", "WANTED: green ink. Large amounts. Ask for P. at the town hall."],
  },
};

// ---------- Chapter Three: Fountain Park ----------

const REHEARSAL = { x: PLINTH.x + 0.4, z: PLINTH.z + 4.2 };
const POSE_SECONDS = 18;
const SPEECH_LINES: Line[] = [
  [PLUMLEY, "Ahem. Dear voters! What is a pond, really? A pond is a car park with a leak."],
  [PLUMLEY, "Nobody will miss the geese. I had them sent away last spring. ...No. Cross that out."],
  [PLUMLEY, "And next year, this park! ...No. Cross that out as well."],
  [PLUMLEY, "What a handsome statue. It listens so much better than people do."],
];
let posed = 0;
let posedLine = 0;

const holdsSpeech = (w: StoryWorld) => w.papers.get("speech")?.attachedTo === w.mayor;

const chapterThree: Chapter = {
  number: "Three",
  title: "A Few Words from the Mayor",
  day: "Wednesday",
  place: "Fountain Park",
  start: { x: 0, z: -20, yaw: Math.PI, hour: 11 },
  setUp: (w) => {
    w.fillNest(["notice", "newspaper", "petition"]);
    const speech = w.paper("speech", REHEARSAL.x, REHEARSAL.z);
    w.mayor.holdItem(speech, "hand");
    w.mayorStands(REHEARSAL.x, REHEARSAL.z, PLINTH.x, PLINTH.z);
  },
  opening: [
    {
      at: { x: PICNIC.x, z: PICNIC.z, y: 0.9 }, radius: 9, alpha: -0.75, beta: 1.2, turn: 0.015,
      goose: { x: PICNIC.x - 2, z: PICNIC.z + 3.2, yaw: 2.6 },
      lines: [
        [NARRATOR, "On Wednesday, the mayor paid for a picnic in the park. Free sandwiches for everyone."],
        [NARRATOR, "That is how people knew that something was wrong."],
      ],
    },
    {
      at: { x: REHEARSAL.x, z: REHEARSAL.z, y: 1.3 }, radius: 4.8, alpha: -0.7, beta: 1.36, turn: -0.03,
      enter: (w) => w.mayorStands(REHEARSAL.x, REHEARSAL.z, PLINTH.x, PLINTH.z),
      lines: [
        [PLUMLEY, "First they eat. Then I talk. Nobody argues with their mouth full."],
        [NARRATOR, "He had written his speech on four sheets of thick, creamy, expensive paper."],
      ],
    },
    {
      at: { x: REHEARSAL.x + 1.9, z: REHEARSAL.z + 0.8, y: 0.75 }, radius: 4.8, alpha: 0.05, beta: 1.34, turn: 0.01,
      goose: { x: REHEARSAL.x + 3.4, z: REHEARSAL.z + 1.4, yaw: -1.95 }, // behind him, looking at the paper in his hand
      lines: [[NARRATOR, "The goose had come for the sandwiches. But it noticed the paper."]],
    },
  ],
  steps: [
    {
      title: "Spoil the mayor's free picnic",
      prank: "park_picnic",
      after: [[NARRATOR, "The voters left. They were hungry, and they had jam on their shoes."]],
    },
    {
      title: "Pose as a statue while he practises",
      steps: () => ["Find the empty statue stand in the park, in front of the mayor", "Stand on it and do not move a feather"],
      stage: (w) => (onPlinth(w) ? 1 : 0),
      count: () => `${Math.min(100, Math.floor((posed / POSE_SECONDS) * 100))}%`,
      spot: () => point(PLINTH.x, PLINTH.z, "the statue stand", 2.4),
      start: (w) => {
        posed = 0;
        posedLine = 0;
        if (holdsSpeech(w)) w.mayorStands(REHEARSAL.x, REHEARSAL.z, PLINTH.x, PLINTH.z);
      },
      update: (w, dt, say) => {
        if (!onPlinth(w) || w.ctx.goose.speed > 0.3) return;
        posed += dt;
        if (posedLine < SPEECH_LINES.length && posed >= (posedLine / SPEECH_LINES.length) * POSE_SECONDS) say(...SPEECH_LINES[posedLine++]);
      },
      honk: (w, _at, _long, say) => {
        if (!onPlinth(w) || posed <= 0 || posed >= POSE_SECONDS) return;
        posed = Math.max(0, posed - 3);
        say(PLUMLEY, "Did that statue just...? No. No, I'm only nervous.");
      },
      done: (w) => posed >= POSE_SECONDS || !holdsSpeech(w), // (or the goose could not wait and took it already)
      after: [[NARRATOR, "He turned the page. It really was very good paper."]],
    },
    {
      title: "Snatch the speech from his hand",
      steps: (c) => ["Get close to Mayor Plumley", `${sentence(c.press("grab"))} to snatch the speech, and run!`],
      stage: (w) => (w.mayor.gooseDistance < 5 ? 1 : 0),
      spot: (w) => {
        const speech = w.papers.get("speech");
        if (!speech || speech.held) return null;
        return holdsSpeech(w) ? atPerson(w.mayor, "the speech") : atItem(speech, "the speech");
      },
      done: (w) => !holdsSpeech(w),
      after: [[PLUMLEY, "My speech! STOP THAT STATUE!"]],
    },
    bringHome("speech", "Bring the speech home", "the speech", {
      after: [[NARRATOR, "Four sheets. The nest was starting to look rather grand."]],
    }),
  ],
  paper: {
    id: "speech",
    title: "The speech",
    text: ["Dear voters! A pond is only a car park with a leak.", "~~Nobody will miss the geese. I had them sent away last spring.~~", "~~Next year: the park!~~", "Thank you. Please do not ask questions. (Smile here.)"],
  },
  news: {
    day: "Wednesday",
    headline: "MAYOR SPEECHLESS",
    body: [
      "Mayor Plumley's big speech in Fountain Park lasted four seconds. \"Dear voters,\" he said, and then he ran after a goose.",
      "The picnic was cancelled after an accident with the jam. The jam is said to be comfortable.",
    ],
    small: ["ART: visitors praise the park's new goose statue. \"So lifelike.\" The park says it does not own one.", "FOUND: one jam sandwich. Slightly stepped on."],
  },
};

function onPlinth(w: StoryWorld): boolean {
  const g = goose(w);
  return g.y < 0.4 && Math.abs(g.x - PLINTH.x) < PLINTH.half && Math.abs(g.z - PLINTH.z) < PLINTH.half;
}

// ---------- Chapter Four: Downtown ----------

const OUTSIDE = { x: 74.6, z: 32.6 }; // where the mayor waits after the alarm
const HAT_RANGE = 7;

const wearsHat = (w: StoryWorld) => !!w.ctx.goose.wornItem?.hasTag("policeHat");
const holdsPlans = (w: StoryWorld) => w.papers.get("plans")?.attachedTo === w.mayor;

function mayorOutside(w: StoryWorld): void {
  const plans = w.papers.get("plans");
  if (plans && !plans.held && !holdsPlans(w)) {
    if (plans.attachedTo) plans.detach();
    w.mayor.holdItem(plans, "hand");
  }
  w.mayorStands(OUTSIDE.x, OUTSIDE.z, DT.towerDoor.x, DT.towerDoor.z);
}

const chapterFour: Chapter = {
  number: "Four",
  title: "Paperwork",
  day: "Thursday",
  place: "Downtown",
  start: { x: 50, z: 5, yaw: Math.PI / 2, hour: 13.5 },
  setUp: (w) => {
    w.fillNest(["notice", "newspaper", "petition", "speech"]);
    const plans = w.paper("plans", OUTSIDE.x, OUTSIDE.z, false); // he only lets go of them for a hat
    w.mayor.holdItem(plans, "hand");
  },
  opening: [
    {
      at: { x: 84, z: 33, y: 4.4 }, radius: 25, alpha: -2.5, beta: 1.32, turn: 0.02,
      goose: { x: 78, z: 32, yaw: 1.3 },
      lines: [
        [NARRATOR, "The real plans were kept downtown, on the fourth floor of the office tower."],
        [NARRATOR, "Geese are not allowed on the fourth floor. The goose respected that rule, because the door was heavy."],
      ],
    },
    {
      at: { x: 77, z: 32, y: 1.1 }, radius: 4.6, alpha: -2.6, beta: 1.42, turn: -0.03,
      goose: { x: 77, z: 32, yaw: 2.2 },
      lines: [
        [NARRATOR, "But the goose had learned something about buildings."],
        [NARRATOR, "If you make enough noise, everything inside comes out by itself."],
      ],
    },
  ],
  steps: [
    {
      title: "See what the mayor threw away",
      prank: "downtown_garbageExplosion",
      before: [[NARRATOR, "First, the bins. People throw away the most interesting paper."]],
      after: [[NARRATOR, "Banana peels. A torn drawing of a pond, with little cars parked all over it. More banana peels."]],
    },
    {
      title: "Get everybody out of the tower",
      prank: "downtown_fireAlarm",
      after: [[PLUMLEY, "Fire! Fire! Save the plans! I mean, the people! Save the people, and the plans!"]],
    },
    {
      title: "Get the plans from the mayor",
      steps: (c) => ["Grab the police hat from the desk outside the police station", `Wear the hat and ${c.press("honk")} at Mayor Plumley`, `${sentence(c.press("grab"))} to take the plans`],
      stage: (w) => (!holdsPlans(w) ? 2 : wearsHat(w) ? 1 : 0),
      spot: (w) => {
        const plans = w.papers.get("plans");
        if (!plans || plans.held) return null;
        if (!holdsPlans(w)) return atItem(plans, "the plans");
        if (wearsHat(w)) return atPerson(w.mayor);
        const hat = itemNamed(w, "downtown_policeHat");
        return hat ? atItem(hat, "the police hat") : atPerson(w.mayor);
      },
      before: [[NARRATOR, "He held the plans very tightly. This was a job for somebody with authority. Or at least with a hat."]],
      start: (w) => mayorOutside(w),
      honk: (w, at, _long, say) => {
        if (!holdsPlans(w) || flat(at, w.mayor.position) > HAT_RANGE) return;
        if (!wearsHat(w)) {
          say(PLUMLEY, "Shoo! I only take orders from people in uniform.");
          return;
        }
        w.mayorStands(w.mayor.position.x, w.mayor.position.z, at.x, at.z, "handsUp");
        const plans = w.mayor.releaseItem("hand");
        if (plans) w.setLoose(plans);
        say(PLUMLEY, "Officer! I can explain EVERYTHING!");
      },
      done: (w) => !holdsPlans(w), // (they lie on the ground, or the goose has them: the next step is about bringing them home)
      restore: (w) => mayorOutside(w),
      after: [[NARRATOR, "Nobody argues with a hat."]],
    },
    bringHome("plans", "Bring the plans home", "the plans", {
      after: [[NARRATOR, "It was the biggest, bluest paper the goose had ever seen. It took the whole left side of the nest."]],
    }),
  ],
  paper: {
    id: "plans",
    title: "The plans",
    text: ["PLUMLEY PARKING", "Phase 1: the pond. Phase 2: the park. Phase 3: Maple Street. Phase 4: the rest.", "Levels: 9. Parking spaces: 2,000. Ponds: 0. Cars in this town: 11."],
  },
  news: {
    day: "Thursday",
    headline: "NEW OFFICER MAKES FIRST ARREST",
    body: [
      "The office tower was emptied by a false alarm. A short officer in white took charge, and left again without giving a name.",
      "Mayor Plumley was found with his hands in the air. He stayed like that until lunch, to be on the safe side.",
    ],
    small: ["POLICE: we have no geese on the payroll. We are looking into it.", "JOBS: the town hall seeks a guard for paper. Must not be afraid of birds."],
  },
};

// ---------- Chapter Five: the Woods and the Zoo ----------

const CAMPFIRE = { x: CLEARING.x, z: CLEARING.z };
const FEATHERS: [number, number][] = [[-6, -9], [0, -22], [0, -32], [13, -50], [26, -50], [40, -50], [60, -50], [84.5, -53.5]];
const FEATHER_REACH = 1.7;
const RECEIPT_POST = { x: PADDOCK.gapMinX - 1.6, z: PADDOCK.maxZ + 1.1 };
const FLOCK = 3; // this many geese must come along
const POND_RANGE = 17; // the geese are home this close to the nest

const chapterFive: Chapter = {
  number: "Five",
  title: "The Other Geese",
  day: "Friday",
  place: "The Woods and the Zoo",
  start: { x: -52, z: 10, yaw: -Math.PI / 2, hour: 16.5 },
  setUp: (w) => {
    w.fillNest(["notice", "newspaper", "petition", "speech", "plans"]);
    w.postPaper("receipt", RECEIPT_POST.x, RECEIPT_POST.z, 0);
  },
  opening: [
    {
      at: { x: NEST.x, z: NEST.z, y: 0.8 }, radius: 7.5, alpha: -0.7, beta: 1.28, turn: 0.03,
      hour: 20.2,
      goose: { x: NEST.x, z: NEST.z + 0.1, yaw: 0.1 },
      honk: true,
      lines: [
        [NARRATOR, "There used to be more of them."],
        [NARRATOR, "Every evening the goose honked once across the pond. Then it waited a moment, in case somebody honked back."],
        [NARRATOR, "Nobody had, since spring."],
      ],
    },
    {
      at: { x: CAMPFIRE.x, z: CAMPFIRE.z + 0.4, y: 0.9 }, radius: 8, alpha: -1.45, beta: 1.25, turn: 0.03,
      hour: 16.5,
      goose: { x: CAMPFIRE.x + 0.4, z: CAMPFIRE.z + 4.2, yaw: 3.1 }, // behind the far log, all ears
      enter: (w) => campers(w),
      lines: [[NARRATOR, "On Friday, somebody in the woods was talking about geese."]],
    },
  ],
  steps: [
    listenIn(
      "Listen in at the campfire", CAMPFIRE, 16,
      [
        ["Bo", "Remember that van last spring? The one that honked?"],
        ["Lou", "It wasn't the van that honked. It was full of geese. The mayor was driving."],
        ["Bo", "He told us they were going on holiday."],
        ["Lou", "Some holiday. They're in the zoo, behind a fence. I saw feathers all the way there."],
      ],
      {
        start: (w) => campers(w),
        finish: (w) => w.giveBack(),
        after: [[NARRATOR, "The goose did not know the word \"zoo\". But it knew the word \"geese\"."]],
      },
    ),
    {
      title: "Follow the feathers",
      steps: () => ["Follow the trail of grey feathers from the pond, through the park and to the zoo"],
      count: (w) => `${w.feathers.filter((f) => f.found).length}/${w.feathers.length}`,
      spot: (w) => {
        const next = w.feathers.find((f) => !f.found);
        return next ? point(next.x, next.z, "a feather", 1.9) : null;
      },
      start: (w) => w.dropFeathers(FEATHERS),
      update: (w, _dt, say) => {
        // One after the other, so nobody ends up looking for a feather they ran past.
        const index = w.feathers.findIndex((f) => !f.found);
        const next = w.feathers[index];
        if (!next || flat(goose(w), next) > FEATHER_REACH) return;
        next.found = true;
        next.node.setEnabled(false);
        w.ctx.audio.playPickup();
        if (index === 0) say(NARRATOR, "A grey feather. The goose had known a feather like that.");
        if (index === 4) say(NARRATOR, "The feathers got smaller and closer together, as if somebody had been leaning out to look back.");
        if (index === w.feathers.length - 1) say(NARRATOR, "And then it heard them.");
      },
      done: (w) => w.feathers.length > 0 && w.feathers.every((f) => f.found),
    },
    {
      title: "Honk to the other geese",
      steps: (c) => ["Go to the geese in their paddock (hop over the fence, or use the opening)", `Stand next to them and ${c.press("honk")}`],
      stage: (w) => (w.geese.some((g) => flat(g.position, goose(w)) < 6) ? 1 : 0),
      count: (w) => `${Math.min(FLOCK, w.flock.length)}/${FLOCK}`,
      spot: (w) => {
        const left = w.geese.filter((g) => !g.recruited).sort((a, b) => flat(a.position, goose(w)) - flat(b.position, goose(w)))[0];
        return left ? point(left.position.x, left.position.z, "a goose", 1.9) : null;
      },
      honk: (w, _at, _long, say) => {
        if (w.flock.length > 0 && !w.flags.has("answered")) {
          w.flags.add("answered");
          say(NARRATOR, "For a moment, nobody moved.");
          say(NARRATOR, "Then somebody honked back.");
        }
      },
      update: (w) => w.flock.forEach((g) => (g.loyal = true)),
      done: (w) => w.flock.length >= FLOCK,
      restore: (w) => callFlock(w),
    },
    {
      title: "Take the zoo's receipt",
      steps: (c) => ["Go to the board by the opening of the paddock", `${sentence(c.press("grab"))} to pull the paper off`],
      spot: (w) => {
        const item = w.papers.get("receipt");
        return item && !item.held ? atItem(item, "the receipt") : null;
      },
      before: [[NARRATOR, "There was paper on the way out. It would have been rude not to."]],
      done: (w) => !!w.papers.get("receipt")?.held,
      finish: (w) => {
        const gus = personNamed(w, "zoo_keeper");
        if (gus && !gus.hidden && gus.gooseDistance < 25) gus.startChase();
      },
      after: [["Zookeeper Gus", "My receipt! And my... are those MY GEESE?!"]],
    },
    bringHome("receipt", "Lead everybody home", "the receipt", {
      steps: (c) => ["Pick up the receipt", `Lead at least ${FLOCK} geese home to the pond (${c.press("honk")} next to a goose to call it)`, `Stand in the nest and ${c.press("drop")} to drop the receipt`],
      count: (w) => `${Math.min(FLOCK, w.flock.length)}/${FLOCK}`,
      update: (w) => {
        callFlock(w);
      },
      also: (w) => w.flockNear(NEST.x, NEST.z, POND_RANGE) >= FLOCK,
      after: [[NARRATOR, "That evening the goose honked once across the pond."], [NARRATOR, "It did not have to wait."]],
    }),
  ],
  paper: {
    id: "receipt",
    title: "The receipt",
    text: ["CITY ZOO: RECEIVED", "Geese, grey and brown: 5. From: P. Plumley (\"They wanted a holiday\").", "Paid: one parking space, near the entrance, for ever."],
  },
  news: {
    day: "Friday",
    headline: "ZOO MISPLACES ALL OF ITS GEESE",
    body: [
      "The geese of the City Zoo walked out in single file on Friday. \"They looked both ways before crossing,\" said a visitor.",
      "Zookeeper Gus says he feels cheated. \"The mayor told me nobody would come for them.\"",
    ],
    small: ["NO NEWS ON SATURDAY: the geese are sleeping in.", "SUNDAY: Mayor Plumley invites nobody at all to a small ceremony at the pond."],
  },
};

// At least three geese follow, and they never get lost.
function callFlock(w: StoryWorld): void {
  if (w.flock.length < FLOCK) w.geese.slice(0, FLOCK).forEach((g) => !g.recruited && g.recruit());
  w.flock.forEach((g) => (g.loyal = true));
}

function campers(w: StoryWorld): void {
  w.standing("forest_camperLou", CAMPFIRE.x + 2.3, CAMPFIRE.z + 1.4, CAMPFIRE.x, CAMPFIRE.z);
  w.standing("forest_camperBo", CAMPFIRE.x - 2.6, CAMPFIRE.z, CAMPFIRE.x, CAMPFIRE.z, "sit"); // (his log)
}

// ---------- Chapter Six: the pond, on Sunday ----------

const Y_AXIS = Vector3.Up();
const NERVE_SIX = 5;
const CRANK_SECONDS = 18; // cranking this long without being disturbed fills the pump
const SCARE_RANGE = 7;
let pumpTime = 0;

// The stolen wheel stays at the bottom of the pond: nobody can pick it up again.
function loseWheel(w: StoryWorld): void {
  const wheel = w.pump?.wheel;
  if (!wheel) return;
  if (wheel.attachedTo) wheel.root.setEnabled(false); // (a saved game: it never left the pump in this town)
  const index = w.ctx.items.indexOf(wheel);
  if (index >= 0) w.ctx.items.splice(index, 1);
}

const CRANKY: Line[] = [
  [PLUMLEY, "Shoo! This pump is RENTED!"],
  [PLUMLEY, "There are more of you?! I PAID to have less of you!"],
  [PLUMLEY, "That's it! Come HERE, you overgrown pillow!"],
  [PLUMLEY, "Two thousand parking spaces! Think of the CARS!"],
];

const chapterSix: Chapter = {
  number: "Six",
  title: "Sunday",
  day: "Sunday",
  place: "The Pond",
  start: { x: NEST.x + 0.4, z: NEST.z + 0.4, yaw: 0.6, hour: 10 },
  setUp: (w) => {
    w.fillNest(["notice", "newspaper", "petition", "speech", "plans", "receipt"]);
    w.buildPump();
    w.bringFlockHome();
    w.mayorStands(PUMP_STAND.x, PUMP_STAND.z, PUMP.x, PUMP.z);
  },
  opening: [
    {
      at: { x: PUMP.x + 0.5, z: PUMP.z - 0.2, y: 1.1 }, radius: 5.4, alpha: -2.2, beta: 1.32, turn: 0.03,
      enter: (w) => w.mayorStands(PUMP_STAND.x, PUMP_STAND.z, PUMP.x - 6, PUMP.z - 4),
      lines: [
        [NARRATOR, "On Sunday the mayor came to the pond with a pump, a ribbon and a very large pair of scissors."],
        [PLUMLEY, "Citizens! In a few minutes, this pond will be a car park!"],
        [PLUMLEY, "...Good. Nobody here. Exactly as planned."],
      ],
    },
    {
      at: { x: NEST.x, z: NEST.z, y: 0.7 }, radius: 7.4, alpha: -0.35, beta: 1.22, turn: -0.04,
      lines: [
        [NARRATOR, "The goose looked at the man on its grass. Then it counted the other geese."],
        [NARRATOR, "It could only count to one. But this was more than one, and that was enough."],
      ],
    },
  ],
  steps: [
    {
      title: "Steal the wheel off the pump",
      steps: (c) => ["Go to the mayor's pump beside the pond", `${sentence(c.press("grab"))} to pull off the red wheel`],
      spot: (w) => (w.pump && !w.pump.wheel.held ? atItem(w.pump.wheel, "the wheel") : null),
      done: (w) => !!w.pump?.wheel.held,
      finish: (w) => w.startle(),
      after: [[PLUMLEY, "My wheel! Give that back! I signed for that!"]],
    },
    {
      title: "Drop the wheel in the pond",
      steps: (c) => ["Carry the wheel into the pond", `${sentence(c.press("drop"))} to drop it in the water`],
      stage: (w) => (w.pump?.wheel.held && w.ctx.pond.contains(goose(w).x, goose(w).z) ? 1 : 0),
      spot: (w) => {
        const wheel = w.pump?.wheel;
        if (!wheel) return null;
        return wheel.held ? point(w.ctx.pond.x, w.ctx.pond.z, "the pond", 2) : atItem(wheel, "the wheel");
      },
      start: (w) => {
        const wheel = w.pump?.wheel;
        if (wheel && wheel.attachedTo && !wheel.held) wheel.detach(); // (continuing a saved game)
      },
      done: (w) => {
        const wheel = w.pump?.wheel;
        return !!wheel && !wheel.held && !wheel.attachedTo && wheel.position.y < 0.6 && w.ctx.pond.contains(wheel.position.x, wheel.position.z);
      },
      finish: (w) => {
        w.ctx.audio.playSplash();
        loseWheel(w);
      },
      restore: (w) => loseWheel(w),
      after: [[PLUMLEY, "Ha! Do you think a man like me does not own a SPARE?"]],
    },
    {
      title: "Defend the pond!",
      steps: (c, w) => [`Honk at the mayor when he cranks the pump, or stand in his way and honk (${c.press("honk")} close to him)`, `The pump is ${Math.floor((w.pump?.level ?? 0) * 100)}% ready`],
      count: () => `${Math.min(nerve, NERVE_SIX)}/${NERVE_SIX}`,
      spot: (w) => atPerson(w.mayor),
      start: (w) => {
        nerve = 0;
        nerveTimer = 0;
        pumpTime = 0;
        w.pump?.spare.setEnabled(true);
        w.mayor.calmDown();
        w.mayorDoes((h, dt) => {
          if (h.moveTo(PUMP_STAND.x, PUMP_STAND.z, dt, 3) > 0.7) {
            w.flags.delete("cranking");
            return;
          }
          h.stop();
          h.face(PUMP.x, PUMP.z, dt);
          w.flags.add("cranking");
        });
      },
      update: (w, dt, say) => {
        nerveTimer -= dt;
        if (!w.mayor.isCalm) w.flags.delete("cranking"); // chased away, or chasing
        const pump = w.pump;
        if (!pump) return;
        const cranking = w.flags.has("cranking") && w.mayor.isCalm;
        if (cranking) {
          pumpTime += dt;
          pump.wheelNode.rotate(Y_AXIS, dt * 5);
        }
        pump.level = pumpTime / CRANK_SECONDS;
        if (pump.level < 1) return;
        // Too slow: the pump starts, chokes on a frog and has to be cranked again. That gives the mayor new courage.
        pumpTime = 0;
        pump.level = 0;
        nerve = Math.max(0, nerve - 1);
        w.ctx.audio.playCrash();
        say(NARRATOR, "The pump coughed, swallowed a frog, and stopped. The frog climbed out and gave the mayor a look.");
      },
      honk: (w, at, _long, say) => {
        const m = w.mayor;
        if (nerveTimer > 0 || flat(at, m.position) > SCARE_RANGE) return;
        // A mayor at his pump can be scared off it, and so can one who cannot get past the goose. Otherwise he is ready for it.
        if (!w.flags.has("cranking") && m.blockedTime < 0.3) {
          if (m.isCalm) {
            nerveTimer = 1;
            m.say("Not listening!", 1.6);
          }
          return;
        }
        nerveTimer = 2.6;
        nerve++;
        w.flags.delete("cranking");
        if (nerve >= NERVE_SIX) return;
        const line = CRANKY[nerve - 1];
        if (line) say(...line);
        if (nerve === 3) m.startChase(); // for once he runs the other way
        else m.scare(at.x, at.z, 2.6);
      },
      done: () => nerve >= NERVE_SIX,
      finish: (w) => {
        w.mayorStands(w.mayor.position.x, w.mayor.position.z, goose(w).x, goose(w).z, "handsUp");
      },
      restore: (w) => {
        w.pump?.spare.setEnabled(true);
        w.mayorStands(PUMP_STAND.x, PUMP_STAND.z, NEST.x, NEST.z, "handsUp");
      },
      after: [[PLUMLEY, "ENOUGH! Help! Somebody! ANYBODY! Come and look at what this goose is doing!"], [NARRATOR, "That was his mistake."]],
    },
    {
      title: "Call the whole town",
      steps: (c) => ["Stand in your nest", `Hold ${c.key("honk")} for the longest honk of your life`],
      stage: (w) => (flat(goose(w), NEST) < NEST_REACH ? 1 : 0),
      spot: () => nestSpot(),
      honk: (w, at, long, say) => {
        if (flat(at, NEST) > NEST_REACH) return;
        if (long) w.flags.add("called");
        else say(NARRATOR, "Louder. Hold it.");
      },
      done: (w) => w.flags.has("called"),
    },
  ],
  paper: null,
  news: {
    day: "Sunday special",
    headline: "THE POND STAYS",
    body: [
      "The car park has been cancelled after the whole town read a goose's nest.",
      "Former mayor P. Plumley now works at the zoo. He looks after an empty paddock, and reports that nobody argues with him.",
    ],
    small: [],
  },
};

export const CHAPTERS: Chapter[] = [chapterOne, chapterTwo, chapterThree, chapterFour, chapterFive, chapterSix];

// ---------- The finale ----------

// Where the townspeople stand, seen from the nest: [name, direction (0 = east), distance]. All of them on the grass and the
// edge of the plaza east of the nest: clear of the pond's stones in the north and of the lamp post at (-10, -3), and with the
// south left open for the camera.
const CROWD: [name: string, angle: number, distance: number][] = [
  ["oldMan", -0.5, 3.1],
  ["suburbs_higgins", 0.72, 3.3],
  ["suburbs_okafor", 0.5, 4.4],
  ["zoo_keeper", -0.74, 4],
  ["vendor", -0.26, 4.6],
  ["downtown_officer", 0.07, 5.1],
  ["suburbs_walt", -0.52, 4.9],
  ["gardener", -0.32, 5.7],
  ["suburbs_penny", -0.12, 6.2],
  ["forest_camperBo", 0.2, 6.4],
  ["park_lunchMia", 0.42, 6],
];
const ACCUSED = { x: NEST.x + 3.5, z: NEST.z + 0.35 };

// The town stands around the nest, the mayor in front of them, the geese behind the goose.
function gather(w: StoryWorld): void {
  for (const [name, angle, distance] of CROWD) w.standing(name, NEST.x + Math.cos(angle) * distance, NEST.z + Math.sin(angle) * distance, NEST.x, NEST.z);
  w.mayorStands(ACCUSED.x, ACCUSED.z, NEST.x, NEST.z);
  w.geese.forEach((g, i) => {
    g.recruit();
    g.loyal = true;
    g.root.setEnabled(true);
    g.root.position.set(NEST.x - 1.6 - (i % 2) * 0.9, 0, NEST.z - 1.8 + i * 0.9);
    g.root.rotation.y = Math.PI / 2;
  });
}

// He looks around for a way out, and everybody looks at him.
function accuse(w: StoryWorld): void {
  for (const [name, angle, distance] of CROWD) w.standing(name, NEST.x + Math.cos(angle) * distance, NEST.z + Math.sin(angle) * distance, ACCUSED.x, ACCUSED.z);
  w.mayorStands(ACCUSED.x, ACCUSED.z, NEST.x, NEST.z, "handsUp");
}

const GOOSE_AT = { x: NEST.x, z: NEST.z, yaw: Math.PI / 2 };

export const FINALE: Shot[] = [
  {
    at: { x: NEST.x + 1.9, z: NEST.z - 0.3, y: 0.8 }, radius: 8.8, alpha: -1.65, beta: 1.18, turn: 0.02, hour: 11.5,
    goose: GOOSE_AT, honk: true,
    enter: gather,
    lines: [
      [NARRATOR, "It was the longest honk the town had ever heard. People came running, from every street."],
      ["Old Ned", "What's going on? ...Wait a minute. That's my NEWSPAPER. In the nest!"],
    ],
  },
  {
    at: { x: NEST.x + 0.1, z: NEST.z + 0.35, y: 0.35 }, radius: 4.5, alpha: -1.65, beta: 0.78, turn: 0.02,
    goose: { x: NEST.x, z: NEST.z + 1.35, yaw: Math.PI }, // on the edge, so every paper can be seen
    lines: [
      ["Old Ned", "And what's this? \"The pond will be drained on Sunday.\" That's TODAY!"],
      ["Mrs. Higgins", "That is my signature. Three times. I never signed anything!"],
      ["Mr. Okafor", "\"Phase 3: Maple Street\"? That's where we LIVE!"],
      ["Zookeeper Gus", "You told me those geese wanted a holiday!"],
    ],
  },
  {
    at: { x: ACCUSED.x, z: ACCUSED.z, y: 1.35 }, radius: 4.8, alpha: -2.85, beta: 1.36, turn: -0.02,
    goose: { x: NEST.x - 0.2, z: NEST.z - 2.4, yaw: 1.2 }, // (out of the camera's way)
    enter: accuse,
    lines: [
      [NARRATOR, "Everybody turned around, very slowly, and looked at Mayor Plumley."],
      [PLUMLEY, "I can explain."],
      [NARRATOR, "He could not."],
    ],
  },
  {
    at: { x: NEST.x + 1.1, z: NEST.z - 0.2, y: 0.8 }, radius: 6.2, alpha: -1.72, beta: 1.28, turn: -0.012,
    goose: GOOSE_AT,
    enter: (w) => {
      gather(w);
      w.mayorLeaves();
    },
    lines: [
      ["Old Ned", "It collected the evidence! All week long, that clever bird was trying to WARN us!"],
      [NARRATOR, "All week long, the goose had been trying to line its nest."],
      [NARRATOR, "But people were clapping, so it stood up a little straighter."],
      ["Old Ned", "We wrote you a treaty. The pond is yours, for ever. And you promise to be good. Agreed?"],
    ],
  },
];

export const TREATY = {
  text: ["THE POND TREATY", "1. The pond belongs to the geese, for ever.", "2. In return, the goose will behave."],
  signed: { button: "Sign it", note: "With a foot" },
  eaten: { button: "Eat it", note: "It is paper, after all" },
};

// Behind the newspaper: the goose in its nest, with everything it brought home.
export const NEST_VIEW: Shot = { at: { x: NEST.x, z: NEST.z, y: 0.6 }, radius: 5, alpha: 0.1, beta: 1.15, turn: 0.04, goose: { x: NEST.x, z: NEST.z, yaw: 1.2 }, lines: [] };

const PARTY = { x: NEST.x + 1.6, z: NEST.z - 0.3, y: 0.8 };

export const AFTER: Record<"signed" | "eaten", Shot[]> = {
  signed: [
    {
      at: PARTY, radius: 8, alpha: -1.8, beta: 1.2, turn: 0.02, hour: 18.3, goose: GOOSE_AT,
      lines: [
        [NARRATOR, "The goose signed with one wet, orange foot. Everybody agreed that it was a beautiful signature."],
        [NARRATOR, "The peace lasted until ten past four, when somebody put down a sandwich."],
      ],
    },
  ],
  eaten: [
    {
      at: PARTY, radius: 8, alpha: -1.8, beta: 1.2, turn: 0.02, hour: 18.3, goose: GOOSE_AT,
      lines: [
        [NARRATOR, "The goose ate the treaty. First the promise, and then the rest."],
        [NARRATOR, "The town kept its half of the deal anyway. It had started to feel quiet without the honking."],
      ],
    },
  ],
};

export const LAST_SHOT: Shot = {
  at: { x: NEST.x + 0.3, z: NEST.z + 1, y: 0.8 }, radius: 9, alpha: -1.1, beta: 1.2, turn: -0.03, hour: 20.1,
  goose: { x: NEST.x, z: NEST.z, yaw: 0.2 },
  honk: true,
  enter: (w) => {
    w.giveBack();
    for (const [name] of CROWD) personNamed(w, name)?.setHidden(true);
    w.geese.forEach((g, i) => {
      const a = -0.4 + i * 0.75;
      g.root.position.set(NEST.x + Math.cos(a) * 2.7, 0, NEST.z + Math.sin(a) * 2.4);
    });
  },
  lines: [
    [NARRATOR, "And every evening, the goose still honks once across the pond."],
    [NARRATOR, "It is a very loud answer. The neighbours have complained."],
  ],
};

export const NEWS_AFTER: Record<"signed" | "eaten", string[]> = {
  signed: ["TREATY: signed on Sunday at noon. Broken on Sunday at ten past four.", "PARKING: still plenty of space for all eleven cars."],
  eaten: ["TREATY: eaten. Experts call it \"a clear position\".", "PARKING: still plenty of space for all eleven cars."],
};
