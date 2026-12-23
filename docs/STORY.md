# The Pond Papers

The story mode. The script is `src/game/story/Chapters.ts`. If this page and that file disagree, the file is right.

## Premise

Mayor Plumley wants to drain the village pond and build a car park. The goose lives beside that pond and considers it its own.

**The running joke:** the goose cannot read. It does not know about the car park. It only knows that paper makes a lovely nest. So it steals one sheet after another, and by accident it collects all the evidence against the mayor. In the end the town reads the nest.

## Cast

| Who | What they do in the story |
|---|---|
| The goose | Wants paper. Honks. |
| The narrator | Tells what the goose thinks. Has no name tag. |
| Mayor Plumley | Wants a car park. Only exists in the story, with a purple coat and a tall hat. |
| Old Ned | Owns the newspaper with the unfinished crossword. Reads the nest aloud at the end. |
| Mrs. Higgins and Mr. Okafor | Neighbours on Maple Street whose names are on a petition they never signed. |
| Courier Carl | Has the petition at his van. |
| Bo and Lou | The campers in the woods, who saw what happened to the other geese. |
| Zookeeper Gus | Took the geese from the mayor. |
| The other geese | Five geese at the zoo, who used to live at the pond. |

## The chapters

Every chapter has an opening scene, steps to play and a newspaper (The Daily Crumb). Chapter six has the finale before its newspaper. The goal panel names the current step and points at it.

### Chapter One: Something to Line the Nest

- **Day and place:** Monday, the Village.
- **Opening:** before anyone is awake, the mayor puts up a public notice next to the nest.
- **Steps:**
  1. Take the mayor's notice.
  2. Put it in your nest.
  3. Steal Old Ned's newspaper (a town prank).
  4. Get the newspaper home.
  5. Show the mayor whose pond this is: honk at him three times.
- **The paper:** the notice. The pond will be drained on Sunday.
- **Headline:** NOTICE STOLEN, NOBODY NOTICED

### Chapter Two: The Quietest Street in Town

- **Day and place:** Tuesday, Maple Street.
- **Opening:** the mayor says the whole street signed a petition for a car park, and the goose has woken up early.
- **Steps:**
  1. Wake up Maple Street (a town prank, before 7 AM).
  2. Listen in on the neighbours: sneak close and stay while they talk.
  3. Steal the petition from beside Courier Carl's van.
  4. Bring the petition home.
- **The paper:** the petition. Five hundred signatures, all in the same green ink.
- **Headline:** QUIET STREET WIDE AWAKE

### Chapter Three: A Few Words from the Mayor

- **Day and place:** Wednesday, Fountain Park.
- **Opening:** the mayor pays for a free picnic and practises a speech on thick, creamy paper.
- **Steps:**
  1. Spoil the mayor's free picnic (a town prank).
  2. Pose as a statue while he practises: stand still on the empty statue stand. A honk sets you back.
  3. Snatch the speech from his hand.
  4. Bring the speech home.
- **The paper:** the speech. The crossed-out lines say he had the geese sent away last spring.
- **Headline:** MAYOR SPEECHLESS

A goose that cannot wait can take the speech early. Then there is nothing to pose for, and step 2 finishes by itself.

### Chapter Four: Paperwork

- **Day and place:** Thursday, Downtown.
- **Opening:** the real plans are on the fourth floor of the office tower, and the goose knows that noise brings everything outside.
- **Steps:**
  1. See what the mayor threw away (the bin prank).
  2. Get everybody out of the tower (the fire alarm prank).
  3. Get the plans from the mayor: wear the police hat, honk at him, take the plans.
  4. Bring the plans home.
- **The paper:** the plans. The pond first, then the park, then Maple Street, then the rest.
- **Headline:** NEW OFFICER MAKES FIRST ARREST

### Chapter Five: The Other Geese

- **Day and place:** Friday, the Woods and the Zoo.
- **Opening:** there used to be more geese, and nobody has honked back since spring.
- **Steps:**
  1. Listen in at the campfire.
  2. Follow the feathers: eight of them, in order, from the pond to the zoo.
  3. Honk to the other geese until three come along.
  4. Take the zoo's receipt.
  5. Lead everybody home, with the receipt.

If Zookeeper Gus catches the goose, it lands in the goose pen. The goal panel then shows the way out (honk at the loose board three times) until the goose is free.

- **The paper:** the receipt. Five geese, from P. Plumley, paid with one parking space.
- **Headline:** ZOO MISPLACES ALL OF ITS GEESE

### Chapter Six: Sunday

- **Day and place:** Sunday, the pond.
- **Opening:** the mayor comes to the pond with a pump, a ribbon and a very large pair of scissors.
- **Steps:**
  1. Steal the wheel off the pump.
  2. Drop the wheel in the pond.
  3. Defend the pond: he has a spare wheel. Honk at him while he cranks, or stand in his way and honk, until he has been scared five times. On his way back to the pump he does not listen. If the pump fills up first, it chokes on a frog and he gets one point of nerve back.
  4. Call the whole town: stand in the nest and hold the honk.
- **The paper:** none. Everything is in the nest already.
- **Headline:** THE POND STAYS

## The finale

The whole town comes running and stands around the nest. Old Ned finds his newspaper in it, then reads the notice. Mrs. Higgins finds her signature, Mr. Okafor finds Maple Street on the plans, and Zookeeper Gus learns that the geese did not want a holiday. Everybody turns to look at Mayor Plumley. He says he can explain. He cannot.

The town thinks the goose was trying to warn them. It was lining its nest. They offer it the Pond Treaty: the pond belongs to the geese for ever, and in return the goose will behave. The player chooses:

- **Sign it** (with a foot). The peace lasts until somebody puts down a sandwich.
- **Eat it** (it is paper, after all). The town keeps its half of the deal anyway.

A last scene shows the goose honking across the pond in the evening, and the other geese answer. The newspaper has a different notice for each ending. Finishing the story unlocks the mayor's hat in the wardrobe.

## How it works

For developers.

### The files

| File | What it does |
|---|---|
| `src/game/story/Chapters.ts` | The script as data: chapters, shots, steps, papers, newspapers, finale and treaty. |
| `src/game/story/StoryDirector.ts` | Runs one chapter: the current step, when it is done, what is said, the save. |
| `src/game/story/StoryWorld.ts` | What only the story has: the mayor, papers, notice board, pump, feathers, people borrowed for a scene. |
| `src/game/story/StorySave.ts` | The saved progress, and reloading into a chapter. |
| `src/ui/StoryScene.ts` | Scenes (letterbox bars, moving camera, typed captions), newspapers, the treaty. |
| `src/ui/StoryNote.ts` | Lines said while the game is played. |
| `src/ui/ChapterList.ts` | The Chapters panel on the main menu. |

`src/scenes/MainScene.ts` connects them. Free roam never creates a `StoryWorld`, so it has no mayor, papers or pump. In the story the endings and the free roam tips about nights and the nest are off, and there is no "Next goal".

### Chapters and shots

A `Chapter` has a number, title, day, place, the goose's `start` (position, direction, hour), an optional `setUp` for the town, the `opening` shots, the `steps`, the `paper` brought home (or `null`) and the `news`.

A `Shot` is one picture of a scene: the point the camera looks `at`, its `radius`, `alpha`, `beta` and slow `turn`, and the `lines` said meanwhile. It can also move the goose, set the hour, honk, or call `enter` to put people in place. Skipping a scene still runs every `enter`.

### Steps

A `StoryStep` is one of two kinds.

- **A town prank** (`prank: "<id>"`). The goal panel takes the steps and the marker from `PrankGuide.ts`, and the step is done when the task manager says the prank is done. A prank done earlier in the chapter counts at once.
- **A story step.** It has its own `steps`, `stage`, `spot`, `count` and `done`.

Both kinds can have `before` and `after` lines, `start`, `update`, `honk` and `finish` hooks, and `fromHour` or `holdHour` for the clock. The clock never goes past 7.4 PM in the story, so nobody goes to bed in the middle of a chapter.

Two helpers build the common steps: `bringHome` (carry a paper to the nest and drop it) and `listenIn` (sneak close to two people and stay).

While a chapter runs, `ObjectiveTracker.story` gives the goal panel, the marker and the map the current step instead of a prank. The HUD list shows the steps of the chapter. The first time you play, the tutorial teaches the controls first (nine steps, without the first prank of free roam), and the story waits for it.

### Saving and checkpoints

The progress is in local storage, key `goose.story`:

| Field | Meaning |
|---|---|
| `chapter` | The chapter to continue with, counted from 0. The number of chapters when the story is finished. |
| `step` | The step within it, counted from 0. |
| `unlocked` | The furthest chapter reached, for replaying. |
| `finished` | The finale was seen at least once. |
| `treaty` | `"signed"`, `"eaten"` or `null`. |

It is written when a chapter starts, after every step, after a newspaper and after the finale. A step is the checkpoint: closing the tab loses at most the step in progress. Playing an earlier chapter again from the Chapters panel does not touch the checkpoint: "Continue" still goes to where the story was left. Before writing, the save is merged with what is in storage, so a second tab of the game cannot take back what the first one reached.

To continue in the middle of a chapter, the director runs `setUp`, then `restore` for every finished step, and only the last shot of the opening plays. A step that leaves something changed in the town needs a `restore` (or a later step that repairs it in `start` or `update`).

Broken or missing save data means the start of the story.

### Why each chapter reloads the page

A chapter moves people, uses up items, completes pranks and adds story objects. A reload puts the town back exactly as it was, with no cleanup code to get wrong. The game files are cached, so it is quick.

"Next: Tuesday" and "Restart chapter" write `goose.storyStart` to session storage and reload. The new page reads the note once and goes straight into that chapter. If the browser blocks storage, the note travels in the address (`#story=...`) instead, so the story can still be played to the end in one sitting.

### Adding a chapter

1. Write a `Chapter` in `Chapters.ts` and add it to `CHAPTERS`. The last entry of that array gets the finale and the treaty; every other one ends with its newspaper.
2. A new paper needs its id in `PaperId`, a place in `NEST_SPOTS` and its looks in `makePaper` (all in `StoryWorld.ts`). Add it to the `fillNest` call of every later chapter.
3. Give every story step a `spot`, so there is always something to point at, and a `restore` if it changes the town.
4. Saves store the chapter as a number. Inserting a chapter in the middle moves players who are past that point.
5. Update `tests/e2e/story.mjs`: add a part for the chapter, and fix the numbers in the finale part (the last chapter's index, six chapters, five papers).

### Testing

`tests/e2e/story.mjs` plays all six chapters and both endings with the real keys, continues a saved game at every step, and checks the menus, the settings, a phone screen, broken saves and blocked storage. It needs the dev server:

```bash
npm run dev -- --port 5173 --strictPort    # in one terminal
node tests/e2e/story.mjs                   # in another
```

- `STORY_ONLY=ch1,resume` runs only those parts (the names are the `add(...)` calls in the file).
- `STORY_SHOTS=<folder>` is where the screenshots go (default `/tmp/goose-story`).
- `PARALLEL=2` runs fewer parts at the same time, for a slower computer.
- `GAME_URL` and `CHROME_PATH` work as in the other tests.

In the dev server, `window.__game.story` has the director, the scene, the note, the chapter list, the settings panel, `start(chapter, step)` and the chapters. `director.skipStep()` finishes the current step.
