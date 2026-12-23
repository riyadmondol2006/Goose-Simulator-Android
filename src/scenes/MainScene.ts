import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Sky } from "../world/Sky";
import { Atmosphere } from "../world/Atmosphere";
import { applyLightLevels, placeShadowCamera } from "../world/Lighting";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import HavokPhysics from "@babylonjs/havok";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Input } from "../core/Input";
import { AudioManager } from "../core/AudioManager";
import { FollowCamera } from "../core/FollowCamera";
import { Dust } from "../entities/Dust";
import { Goose } from "../entities/Goose";
import { createItems } from "../entities/ItemFactory";
import { createHumans } from "../entities/HumanFactory";
import { Human } from "../entities/Human";
import { buildVillage, isPaved } from "../world/Village";
import { WORLD_SIZE } from "../world/WorldConfig";
import { ChaosSystem } from "../game/ChaosSystem";
import { TaskManager } from "../game/TaskManager";
import { GameClock } from "../game/GameClock";
import { NpcMemory } from "../game/NpcMemory";
import { createContext, registerHuman } from "../game/GameContext";
import { installPranks } from "../game/pranks";
import { districtAt } from "../world/Layout";
import { WorldLabels } from "../ui/WorldLabels";
import { Hud } from "../ui/Hud";
import { Menus, ResultsEnding } from "../ui/Menus";
import { NpcMeters } from "../ui/NpcMeters";
import { Minimap } from "../ui/Minimap";
import { Wardrobe } from "../ui/Wardrobe";
import { PrankBook } from "../ui/PrankBook";
import { GuideLayer } from "../ui/GuideLayer";
import { Coach } from "../ui/Coach";
import { GoalPanel } from "../ui/GoalPanel";
import { HowToPlay } from "../ui/HowToPlay";
import { EndingOffer } from "../ui/EndingOffer";
import { EndingScene } from "../ui/EndingScene";
import { StoryScene, chapterTitle } from "../ui/StoryScene";
import { StoryNote } from "../ui/StoryNote";
import { ChapterList } from "../ui/ChapterList";
import { SettingsPanel } from "../ui/SettingsPanel";
import { AFTER, CHAPTERS, FINALE, LAST_SHOT, NEST_VIEW, NEWS_AFTER, TREATY } from "../game/story/Chapters";
import { StoryDirector } from "../game/story/StoryDirector";
import { type Treaty, reloadIntoChapter, takeStoryStart } from "../game/story/StorySave";
import { EndingsGallery } from "../ui/EndingsGallery";
import { Progression } from "../game/Progression";
import { Cosmetics } from "../game/Cosmetics";
import { TouchControls } from "../ui/TouchControls";
import { GameFlow } from "../game/GameFlow";
import { controlsFor } from "../game/Controls";
import { Tutorial } from "../game/Tutorial";
import { ObjectiveTracker } from "../game/ObjectiveTracker";
import { ContextPrompts } from "../game/ContextPrompts";
import { EndingBook, TOTAL_ENDINGS } from "../game/Endings";
import { EndingTracker } from "../game/EndingTracker";
import { EndingDirector, EndingResult } from "../game/EndingDirector";
import { installAndroid } from "../native/Android";
import { AboutPanel } from "../ui/AboutPanel";
import { flatMaterial } from "../utils/materials";
import type { Spot } from "../game/PrankGuide";

const CULL_DISTANCE = 70; // people further than this from the goose are not drawn or updated
const PERSON_RADIUS = 0.75; // the goose can't get closer than this to a person's middle (goose + person)
const STEP_SOUND_GAP = 150; // ms: at most this often a footstep sound...
const STEP_DUST_GAP = 120; // ...and a puff of dust from running feet
const SHADOW_RANGE = 34; // only things this close to the goose cast shadows (the shadow box is 40 m wide)
const SHADOW_REFRESH = 0.25; // seconds between updates of that list
const STORY_MUSIC = 0.5; // how loud the music is during the story scenes
const SPOT_REFRESH = 0.1; // seconds between looks at where the goal marker should point
const SHOWCASE_NORMAL_RADIUS = 12; // the distance of the menu camera (see FollowCamera)
const WARDROBE_CAMERA_RADIUS = 5; // how close the menu camera comes to the goose while the wardrobe is open
const WARDROBE_CAMERA_SHIFT = -2; // the goose moves this far (world units) to the left, away from the panel on the right

// Sky and light colors for the day/night cycle (see GameClock.daylight and updateDaylight below).
const DAY_ZENITH = new Color3(0.2, 0.46, 0.86);
const DAY_HORIZON = new Color3(0.66, 0.83, 0.95);
const WARM_ZENITH = new Color3(0.3, 0.32, 0.6); // sunrise and sunset
const WARM_HORIZON = new Color3(0.98, 0.6, 0.4);
const NIGHT_ZENITH = new Color3(0.02, 0.03, 0.1);
const NIGHT_HORIZON = new Color3(0.08, 0.11, 0.24);
const DAY_SUN = new Color3(1, 0.95, 0.85);
const WARM_SUN = new Color3(1, 0.62, 0.38);
const MOON = new Color3(0.55, 0.65, 1);
const BOUNCE = new Color3(0.46, 0.5, 0.36); // light bouncing up from the grass (the levels over the day: world/Lighting.ts)
const SUN_DISTANCE = 45; // the shadow camera sits this far from the goose, toward the sun

// Needed so shadows and physics work when importing from individual files (tree-shaking).
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import "@babylonjs/core/Physics/v2/physicsEngineComponent";

// Builds the whole game scene: sky, lights, ground, the village, items, goose and humans.
export async function createMainScene(
  engine: Engine,
  input: Input,
  audio: AudioManager,
  onProgress: (fraction: number, label: string) => void = () => {},
): Promise<Scene> {
  const flow = new GameFlow();
  const scene = new Scene(engine);
  // The game never clicks on 3D objects, so don't test the mouse against ~1000 meshes on every move.
  scene.skipPointerMovePicking = true;

  // Physics: load the Havok engine (a small WASM file), then switch it on.
  onProgress(0.05, "Loading physics...");
  const havok = await HavokPhysics();
  scene.enablePhysics(new Vector3(0, -14, 0), new HavokPlugin(true, havok));

  // Sky: a gradient dome with the sun, stars and clouds (see Sky.ts), plus fog in the horizon color
  // so the far edge of the town fades into the sky.
  scene.clearColor = new Color4(DAY_HORIZON.r, DAY_HORIZON.g, DAY_HORIZON.b, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = DAY_HORIZON.clone();
  const sky = new Sky(scene);

  // Color grading, done inside the normal shaders (no extra render pass): a gentle tone curve so bright
  // sunlight doesn't wash colors out to white, a bit more contrast, and a soft vignette.
  const grading = scene.imageProcessingConfiguration;
  grading.toneMappingEnabled = true;
  grading.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  grading.exposure = 1.08;
  grading.contrast = 1.12;
  grading.vignetteEnabled = true;
  grading.vignetteWeight = 0.75; // (exposure, contrast and vignette follow the time of day: applyLightLevels)
  grading.vignetteColor = new Color4(0.05, 0.05, 0.12, 0);
  scene.fogStart = 50;
  scene.fogEnd = 130;

  // Lights: soft sky light plus a sun that casts shadows.
  const ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.7;
  ambient.groundColor = BOUNCE.clone(); // light bouncing up from the ground, so walls facing away from the sun are not black

  const sun = new DirectionalLight("sun", new Vector3(-1, -2, -1), scene);
  sun.intensity = 0.8;
  // Only cast shadows in a 40x40 box around the goose, so they stay sharp.
  sun.autoUpdateExtends = false;
  sun.orthoLeft = -20;
  sun.orthoRight = 20;
  sun.orthoBottom = -20;
  sun.orthoTop = 20;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 120;

  // 1024 is plenty for a 40 m shadow box and costs far less than 2048 on an average laptop.
  // Phones get 512: the screen is small, and the GPU time is better spent on a steady frame rate.
  const shadows = new ShadowGenerator(input.touchMode ? 512 : 1024, sun);
  // Percentage-closer filtering: soft, clean shadow edges without the extra blur passes.
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = input.touchMode ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0015;
  shadows.normalBias = 0.02;

  // Ground
  const ground = MeshBuilder.CreateGround("ground", { width: WORLD_SIZE, height: WORLD_SIZE }, scene);
  ground.material = grassMaterial(scene);
  ground.receiveShadows = true;

  // The ground is a thick invisible slab below y = 0, so fast items cannot fall through it.
  const groundBody = new PhysicsBody(ground, PhysicsMotionType.STATIC, false, scene);
  const groundShape = new PhysicsShapeBox(new Vector3(0, -0.5, 0), Quaternion.Identity(), new Vector3(WORLD_SIZE, 1, WORLD_SIZE), scene);
  groundShape.material = { friction: 0.7, restitution: 0.2 };
  groundBody.shape = groundShape;

  onProgress(0.4, "Building the village...");
  await nextFrame(); // let the browser repaint the bar before the heavy work

  // The village: buildings, market stall, garden, pond, trees and rocks (see src/world/).
  const village = buildVillage(scene, shadows);
  const pond = village.pond;

  onProgress(0.7, "Placing the goose and the humans...");
  await nextFrame();

  // Items the goose can grab
  const items = createItems(scene);
  for (const item of items) {
    for (const mesh of item.meshes) shadows.addShadowCaster(mesh);
  }

  // The goose and its camera
  const goose = new Goose(scene);
  goose.colliders = village.colliders;
  for (const mesh of goose.meshes) shadows.addShadowCaster(mesh);

  // The humans react to the goose (honks, stolen items) by themselves.
  const memory = new NpcMemory();
  const humans = createHumans(scene, goose, items);
  for (const human of humans) human.grudge = memory.grudgeFromEarlierRuns(human.name);

  // What the player has done over all runs, and what that unlocked. Applies the saved skin and hat right away.
  const progression = new Progression();

  // Play a sound whenever the goose does something. (The honk voice is chosen below, once Cosmetics exists.)
  goose.onFlap.add(() => audio.playFlap());
  goose.onGrab.add(() => audio.playPickup());
  goose.onDrop.add(() => audio.playDrop());
  goose.onCaught.add(() => audio.playCaught());
  // The goose's little feet patter about 11 steps a second (18 running), so only some of them get a sound and a puff.
  let stepSoundAt = 0;
  let stepDustAt = 0;
  goose.onStep.add((running) => {
    const now = performance.now();
    if (now - stepSoundAt < STEP_SOUND_GAP) return;
    stepSoundAt = now;
    audio.playStep(running, isPaved(goose.position.x, goose.position.z), goose.stealth);
  });
  goose.onLand.add((impact) => audio.playLand(impact));

  // Dust puffs from running feet and hard landings, and a little camera shake to sell the impact.
  const dust = new Dust(scene);
  goose.onStep.add((running) => {
    if (!running || goose.stealth || performance.now() - stepDustAt < STEP_DUST_GAP) return;
    stepDustAt = performance.now();
    const f = goose.forward;
    dust.spawn(goose.position.x - f.x * 0.35, goose.position.z - f.z * 0.35, 0.28, -f.x * 0.8, -f.z * 0.8);
  });
  goose.onLand.add((impact) => {
    dust.burst(goose.position.x, goose.position.z, impact);
    if (impact > 0.45) followCamera.shake(0.12 * impact);
  });
  goose.onCaught.add(() => followCamera.shake(0.3));

  onProgress(0.9, "Almost ready...");

  // Chaos score, the prank list, the clock and the on-screen display.
  const chaos = new ChaosSystem();
  const tasks = new TaskManager(chaos, memory);
  const clock = new GameClock();
  new Atmosphere({ scene, shadows, colliders: village.colliders, daylight: () => clock.daylight }); // ground detail, water, night lamps, wind
  const hud = new Hud();
  const labels = new WorldLabels(scene);

  // Everything the prank modules need. They add their own people, items and pranks (src/game/pranks/).
  const ctx = createContext({
    scene, shadows, colliders: village.colliders, pond, goose, humans, items, chaos, tasks, clock, memory, audio, flow, labels, hud,
  });
  for (const item of items) ctx.items.includes(item) || ctx.items.push(item);
  for (const human of humans) registerHuman(ctx, human);
  installPranks(ctx);

  // Shadows only for things near the goose. The sun only casts shadows in a 40 m box around the goose
  // anyway, but every shadow caster in the whole town was still drawn into the shadow map every frame.
  const shadowMap = shadows.getShadowMap();
  const allCasters = new Set<AbstractMesh>(shadowMap?.renderList ?? []);
  let shadowRefresh = 0;
  function refreshShadowCasters(): void {
    if (!shadowMap?.renderList) return;
    for (const mesh of shadowMap.renderList) allCasters.add(mesh); // anything added since the last refresh
    const g = goose.position;
    const near: AbstractMesh[] = [];
    for (const mesh of allCasters) {
      if (mesh.isDisposed()) {
        allCasters.delete(mesh);
        continue;
      }
      const sphere = mesh.getBoundingInfo().boundingSphere;
      const c = sphere.centerWorld;
      if (Math.hypot(c.x - g.x, c.z - g.z) - sphere.radiusWorld < SHADOW_RANGE) near.push(mesh);
    }
    shadowMap.renderList = near;
  }
  refreshShadowCasters();

  // Skins, hats and honk voices. It needs the final number of pranks for the "do all pranks" unlock.
  const cosmetics = new Cosmetics(goose, progression, tasks.tasks.length);
  goose.onHonk.add(() => audio.playHonk(cosmetics.voice, goose.honkKind === "long"));
  cosmetics.onUnlock.add(({ label }) => {
    hud.popup(`Unlocked: ${label}!`, true);
    audio.playUnlock();
  });
  progression.onChange.add(() => cosmetics.checkUnlocks());

  // Meters above people's heads, the minimap, the wardrobe and the prank book.
  const meters = new NpcMeters(labels, humans, goose);
  const minimap = new Minimap(hud.minimapSlot, goose, humans);
  const wardrobe = new Wardrobe(cosmetics, audio);
  const prankBook = new PrankBook(tasks, memory, humans);

  hud.setTasks(tasks.tasks);
  tasks.onChange.add(() => hud.setTasks(tasks.tasks));
  chaos.onGain.add((gain) => {
    const bonus = gain.multiplier > 1 ? ` (x${gain.multiplier})` : "";
    hud.popup(`+${gain.points} ${gain.label}${bonus}`, gain.big);
  });
  chaos.onComboBreak.add((lost) => {
    if (lost >= 3) hud.popup(`Combo lost! (${lost} in a row)`);
  });
  chaos.onGain.add(() => progression.noteScore(chaos.score));

  // Finishing a prank: sound, prank chain, and it counts for the unlocks.
  tasks.onTaskComplete.add((task) => {
    audio.playPrankComplete();
    chaos.registerPrank(task.points);
    progression.noteScore(chaos.score);
    progression.addPrank();
  });
  chaos.onChain.add(({ chain, bonus }) => hud.popup(`Prank chain x${chain}! +${bonus}`, true));
  goose.onCaught.add(() => flow.stats.timesCaught++);

  // The menus (main menu, pause, results). They react to flow.state by themselves.
  const menus = new Menus(flow, input, audio);
  menus.onWardrobe = () => wardrobe.show();
  menus.onPrankBook = () => prankBook.show();
  wardrobe.onToggle.add((open) => menus.setMainAway(open));
  if (input.touchMode) new TouchControls(input, flow);

  // Player guidance (created after the touch controls so it sits above them in the page): the first-run tutorial, the
  // current goal with its marker, hint bubbles and the "How to play" panel. See src/game/PrankGuide.ts for what it knows.
  const controls = controlsFor(input.touchMode);
  const guideLayer = new GuideLayer();
  guideLayer.setVisible(false); // the game starts on the main menu
  const tutorial = new Tutorial(ctx, input, controls);
  const guide = new ObjectiveTracker(ctx, controls);
  const prompts = new ContextPrompts(ctx, controls, tutorial);
  const coach = new Coach(guideLayer, tutorial, prompts, controls);
  const goalPanel = new GoalPanel(guideLayer, guide, tasks, scene, controls);
  const howTo = new HowToPlay(tasks, controls);
  tutorial.onFirstPrank.add((id) => guide.track(id));
  prankBook.trackedId = () => guide.trackedId;
  prankBook.onTrack = (id) => {
    if (guide.track(id)) hud.popup(`Goal: ${tasks.get(id)?.title ?? id}`);
  };
  menus.onHowTo = () => howTo.show();
  howTo.onReplay = () => {
    tutorial.restart();
    howTo.close();
    // The tutorial only runs while the game is played: from a menu, go straight back in (inside this click, so the mouse can be captured).
    if (flow.state === "paused") flow.resume();
    else if (flow.state === "menu") flow.start();
    else return;
    input.capture();
  };
  let activeSpot: Spot | null = null; // where the marker and the minimap point: the tutorial's target while it runs, else the goal's
  let spotTimer = 0;

  // The endings (see docs/ENDINGS.md): the counters, the director that decides when one happens, the collection, the
  // offer / sleep button / toast, the ending scene and the gallery. When the last prank is done, a banner shows for a
  // moment and the director offers the completion ending (Flawless Fowl or Goose of the Year).
  tasks.onAllComplete.add(() => hud.showBanner("ALL PRANKS DONE!", `Final chaos score: ${chaos.score}`));
  const endingBook = new EndingBook();
  const tracker = new EndingTracker(ctx, input);
  // The tutorial's practice steps (all but its last, the real first prank) don't count toward the endings.
  tracker.practice = () => tutorial.active && tutorial.index < tutorial.stepCount - 1;
  ctx.onUpdate.add((dt) => tracker.update(dt)); // (before the director's own update, which is added next)
  const endings = new EndingDirector(ctx, tracker, endingBook, input, {
    skin: () => cosmetics.selected.skin,
    hatWorn: () => cosmetics.selected.hat !== "none" || goose.wornItem !== null,
    grabTarget: () => prompts.grabTarget(),
  });
  const endingOffer = new EndingOffer(ctx, endings, flow, input, controls);
  const endingsGallery = new EndingsGallery(endingBook);
  menus.onEndings = () => endingsGallery.show();
  const refreshEndingsCount = () => menus.setEndingsCount(endingBook.count, TOTAL_ENDINGS);
  endingBook.onChange.add(refreshEndingsCount);
  refreshEndingsCount();

  // The ending scene is over: the results screen, with the ending, the collection and teasers of what the day was close to.
  const showResults = (result: EndingResult) => {
    const newBest = Menus.saveBest(chaos.score);
    if (tasks.doneCount === tasks.tasks.length) progression.finishRun(chaos.score); // (a run counts as finished when every prank was done)
    flow.finish({
      score: chaos.score,
      bestCombo: chaos.bestCombo,
      pranksDone: tasks.doneCount,
      pranksTotal: tasks.tasks.length,
      bestChain: chaos.bestChain,
      prankPoints: chaos.prankPoints,
    });
    const ending: ResultsEnding = {
      number: result.ending.number,
      title: result.ending.title,
      category: result.ending.category,
      isNew: result.isNew,
      collected: endingBook.count,
      total: TOTAL_ENDINGS,
      closeTo: result.closeTo.map((e) => e.hint),
    };
    menus.setResults(flow.stats, newBest, ending);
  };
  endings.onUnlock.add(() => audio.playUnlock());

  // Physics only runs while the game is not paused.
  flow.onChange.add((state) => {
    scene.physicsEnabled = state !== "paused" && state !== "offer" && state !== "ending" && state !== "story";
    hud.setVisible(state !== "menu" && state !== "ending" && state !== "story"); // the ending scene has the whole screen
    guideLayer.setVisible(state !== "menu" && state !== "ending" && state !== "story");
    labels.setVisible(state === "playing" || state === "ending" || state === "story"); // (speech bubbles and "Zzz" in the ending scene)
    if (state === "playing") audio.startMusic();
    audio.setMusicLevel(state === "playing" ? 1 : state === "story" ? STORY_MUSIC : 0.35); // quieter behind the menus
    if (state === "complete") hud.hideBanner(); // the results screen replaces the banner
    if (state !== "playing") {
      minimap.setLarge(false);
      meters.clear();
    }
    if (state !== "menu") {
      wardrobe.close();
      wardrobeZoom = 0;
      followCamera.camera.targetScreenOffset.set(0, 0);
    }
    if (state === "playing") lastDistrict = districtAt(goose.position.x, goose.position.z).id;
  });
  hud.setVisible(false); // the game starts on the main menu

  let lastDistrict = districtAt(goose.position.x, goose.position.z).id;
  let wardrobeZoom = 0; // 0..1, how close the menu camera is to the goose (see the wardrobe)

  const followCamera = new FollowCamera(scene, goose.root);
  scene.activeCamera = followCamera.camera;

  // The ending scene borrows the camera, the goose and a few people (see ui/EndingScene.ts).
  const endingScene = new EndingScene({ ctx, camera: followCamera, tracker, voice: () => cosmetics.voice, onDone: showResults });
  endings.onFinale.add((result) => endingScene.play(result));

  // ---------- The story (see game/story/) ----------
  // A chapter: its opening scene, its steps (played in the normal town), and the next day's newspaper.
  const story = new StoryDirector(ctx, guide, tutorial, controls);
  const storyNote = new StoryNote(guideLayer);
  const storyScene = new StoryScene(ctx, followCamera, input, () => cosmetics.voice);
  const chapterList = new ChapterList(story);
  const settingsPanel = new SettingsPanel(audio, input.touchMode);
  menus.onSettings = () => settingsPanel.show();
  menus.onChapters = () => chapterList.show();
  story.onLine.add(({ who, text }) => storyNote.say(who, text));
  story.talking = () => storyNote.busy;
  const refreshStoryMenu = () => {
    const next = CHAPTERS[story.nextChapter];
    const label = !story.hasProgress ? "Play the story" : story.save.chapter >= CHAPTERS.length ? "Play the story again" : "Continue the story";
    menus.setStory(label, `Chapter ${next.number}: ${next.title}`, story.save.unlocked > 0 || story.save.finished);
  };
  refreshStoryMenu();

  const refreshStoryList = () => {
    const chapter = story.chapter;
    if (!chapter) return;
    hud.setStory({
      heading: `Chapter ${chapter.number}`,
      title: chapter.title,
      steps: chapter.steps.map((step, i) => ({ title: step.title, done: i < story.index })),
    });
  };
  story.onChange.add(refreshStoryList);
  story.onStepDone.add((step) => {
    if (!step.prank) audio.playPrankComplete(); // (a prank plays its own fanfare)
    goalPanel.celebrate(step.title);
  });

  // Closes the scene and goes (back) into the game. Called from a click or a key press, so the mouse can be captured.
  const playOn = () => {
    storyScene.close();
    flow.endStory();
    input.capture();
  };

  // Starts a chapter in this (fresh) town. Continuing halfway skips the opening scene.
  const startChapter = (number: number, step: number, replay = false) => {
    endings.enabled = false;
    prompts.freeRoam = false;
    document.documentElement.classList.add("story-mode"); // (the goal panel has no "Next goal" in the story)
    menus.setStoryMode(true);
    const chapter = story.begin(number, step, replay);
    flow.beginStory();
    audio.startMusic();
    audio.setMusicLevel(STORY_MUSIC);
    const shots = step > 0 ? [chapter.opening[chapter.opening.length - 1]] : chapter.opening;
    if (!story.world) return;
    storyScene.play(story.world, shots, () => {
      // The opening scene moved the goose and the clock around: the chapter starts where it should.
      story.placeGoose();
      if (step > 0) story.world?.giveBack(); // (the opening borrowed people for steps that are long done)
      playOn();
    }, chapterTitle(chapter));
  };
  menus.onStory = () => {
    story.refresh();
    startChapter(story.nextChapter, story.save.chapter < CHAPTERS.length ? story.save.step : 0);
  };
  // Another tab of the game played on: the menu shows where the story is now.
  window.addEventListener("storage", () => {
    story.refresh();
    refreshStoryMenu();
  });
  chapterList.onPlay = startChapter;
  menus.onRestart = () => (story.active ? reloadIntoChapter({ chapter: story.number, step: 0, replay: story.replay }) : window.location.reload());

  const papersInNest = (upTo: number) => CHAPTERS.slice(0, upTo + 1).filter((c) => c.paper).length;
  const totalPapers = CHAPTERS.filter((c) => c.paper).length;
  story.onChapterDone.add((chapter) => {
    storyNote.clear();
    flow.beginStory();
    audio.playUnlock();
    const world = story.world;
    if (!world) return;
    storyScene.backdrop(world, NEST_VIEW);
    if (story.number < CHAPTERS.length - 1) {
      const next = story.chapterRead();
      storyScene.showNews({
        news: chapter.news,
        small: chapter.news.small,
        paper: chapter.paper,
        papers: `Paper ${papersInNest(story.number)} of ${totalPapers} in the nest`,
        extra: "",
        buttons: [
          { label: `Next: ${CHAPTERS[next.chapter].day}`, action: () => reloadIntoChapter(next) },
          { label: "Main menu", secondary: true, action: () => window.location.reload() },
        ],
      });
      return;
    }

    // The last chapter: the town gathers, the treaty, and what the goose does with it.
    const choose = (treaty: Treaty) => {
      if (treaty === "eaten") audio.playPaperRip();
      const isNew = !story.save.finished;
      storyScene.play(world, [...AFTER[treaty], LAST_SHOT], () => {
        story.finishStory(treaty);
        audio.playUnlock();
        storyScene.showNews({
          news: chapter.news,
          small: NEWS_AFTER[treaty],
          paper: null,
          papers: "",
          extra: isNew ? "The End. Unlocked: the mayor's hat (in the wardrobe)" : "The End",
          buttons: [{ label: "Main menu", action: () => window.location.reload() }],
        });
      });
    };
    storyScene.play(world, FINALE, () => {
      storyScene.showChoice(TREATY.text, [
        { label: TREATY.signed.button, note: TREATY.signed.note, action: () => choose("signed") },
        { label: TREATY.eaten.button, note: TREATY.eaten.note, action: () => choose("eaten") },
      ]);
    });
  });

  // Dev-only hook so automated tests can read the game state. Removed from production builds.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__game = {
      scene, flow, menus, audio, goose, humans, items, tasks, chaos, pond, clock, memory, labels, ctx, hud,
      progression, cosmetics, meters, minimap, wardrobe, prankBook,
      tutorial, guide, prompts, coach, goalPanel, howTo, guideLayer,
      // The endings: the counters, the director (trigger(id), endDay(how), preview()), the collection, the scene and the UI.
      story: { director: story, scene: storyScene, note: storyNote, list: chapterList, settings: settingsPanel, start: startChapter, chapters: CHAPTERS },
      endings: { tracker, director: endings, book: endingBook, scene: endingScene, offer: endingOffer, gallery: endingsGallery, collected: () => [...endingBook.list], trigger: (id: string) => endings.trigger(id), endDay: (how: "clock" | "nest" = "clock") => endings.endDay(how) },
    };
  }

  scene.onBeforeRenderObservable.add(() => {
    // Clamp dt so a lag spike (or switching tabs) doesn't make the goose teleport.
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);

    shadowRefresh -= dt;
    if (shadowRefresh <= 0) {
      shadowRefresh = SHADOW_REFRESH;
      refreshShadowCasters();
    }

    if (flow.playing) {
      flow.stats.time += dt;
      clock.update(dt);
      goose.update(dt, input, followCamera.getForwardFlat(), followCamera.getRightFlat(), items);
      for (const item of items) item.update();
      for (const human of humans) {
        // People far away are not drawn or updated (but hidden people still run their behavior, e.g. waking up).
        const far = Math.hypot(human.position.x - goose.position.x, human.position.z - goose.position.z) > CULL_DISTANCE;
        human.setCulled(far);
        if (!far || human.hidden) human.update(dt);
        if (!far && !human.hidden) keepGooseOutOf(human.position.x, human.position.z);
      }
      Human.separateCrowd(humans, dt); // people standing on top of each other drift apart (after the blocking rules ran)
      ctx.onUpdate.notifyObservers(dt);
      tutorial.update(dt);
      story.update(dt);
      storyNote.update(dt);
      guide.update(dt);
      prompts.update(dt);
      chaos.update(dt);
      followCamera.update(dt, input, goose);
      dust.update(dt);
      const district = districtAt(goose.position.x, goose.position.z);
      hud.setDistrict(district.id);
      if (district.id !== lastDistrict) {
        lastDistrict = district.id;
        hud.showDistrict(district.name);
      }

      // Q switches the honk voice, M shows the big map.
      if (input.wasPressed("KeyQ")) {
        const voices = cosmetics.cycleVoice();
        hud.popup(`Honk voice: ${voices.name}`);
        audio.playHonk(voices.id);
      }
      if (input.wasPressed("KeyM")) minimap.toggle();
      // G asks for a hint, T picks the next goal; while the tutorial runs, N is "next step" and K is "skip" (the mouse is captured, so no clicks).
      if (input.wasPressed("KeyG")) guide.hint();
      if (input.wasPressed("KeyT")) guide.cycle();
      if (tutorial.active && input.wasPressed("KeyN")) tutorial.next();
      if (tutorial.active && input.wasPressed("KeyK")) tutorial.skip();
      spotTimer -= dt;
      if (spotTimer <= 0) {
        spotTimer = SPOT_REFRESH;
        activeSpot = tutorial.active ? tutorial.spot : guide.spot; // (the tutorial points at its own things only)
        minimap.marker = activeSpot ? { x: activeSpot.x, z: activeSpot.z } : null;
      }
      goalPanel.update(dt, activeSpot);
      if (flow.playing) meters.update(); // (a chapter or an ending may have started in this very frame)
      minimap.update(dt);
      hud.setEye(meters.noticed);
      endingOffer.update();
    } else if (flow.state === "ending") {
      endingScene.update(dt);
    } else if (flow.state === "story") {
      storyScene.update(dt);
    } else if (flow.state === "menu") {
      followCamera.showcase(dt); // the village turns slowly behind the main menu
      applyWardrobeCamera(dt);
    }
    hud.setSneaking(goose.stealth);
    hud.update(chaos, clock);
    labels.update();
    updateDaylight(dt);

    // Keep the shadow box centered on the goose (moved in whole shadow-map texels, so shadow edges don't shimmer).
    placeShadowCamera(sun, goose.position, towardSun, SUN_DISTANCE, shadows);
  });

  // While the wardrobe is open the menu camera comes close and the goose slides to the side of the panel.
  // (The showcase camera eases its distance back to normal by itself, so only the close-up is forced here.)
  function applyWardrobeCamera(dt: number): void {
    const camera = followCamera.camera;
    const target = wardrobe.open ? 1 : 0;
    wardrobeZoom += (target - wardrobeZoom) * Math.min(1, 6 * dt);
    if (wardrobeZoom < 0.001 && target === 0) {
      wardrobeZoom = 0;
      camera.targetScreenOffset.set(0, 0);
      return;
    }
    camera.radius = Math.min(camera.radius, SHOWCASE_NORMAL_RADIUS - (SHOWCASE_NORMAL_RADIUS - WARDROBE_CAMERA_RADIUS) * wardrobeZoom);
    // Wide screens have the panel on the right (goose to the left); tall screens have it at the bottom (goose up).
    const wide = window.innerWidth > window.innerHeight;
    camera.targetScreenOffset.set(wide ? WARDROBE_CAMERA_SHIFT * wardrobeZoom : 0, wide ? 0 : -WARDROBE_CAMERA_SHIFT * 0.6 * wardrobeZoom);
  }

  // Sky, fog, sun and sky light all follow the time of day. The sun travels from east to west, so shadows
  // are long in the morning and evening; at night a dim blue moon lights the town (still playable).
  const skyColors = { zenith: new Color3(), horizon: new Color3(), sun: new Color3(), sunDir: new Vector3(0, 1, 0), stars: 0, daylight: 1 };
  const towardSun = new Vector3();
  const warmTmp = new Color3();
  function updateDaylight(dt: number): void {
    const daylight = clock.daylight;
    // How much it looks like sunrise or sunset: strongest halfway between night and day.
    const warmth = Math.pow(Math.max(0, 1 - Math.abs(daylight - 0.45) / 0.45), 1.4) * 0.8;

    Color3.LerpToRef(NIGHT_ZENITH, DAY_ZENITH, daylight, skyColors.zenith);
    Color3.LerpToRef(skyColors.zenith, WARM_ZENITH, warmth, skyColors.zenith);
    Color3.LerpToRef(NIGHT_HORIZON, DAY_HORIZON, daylight, skyColors.horizon);
    Color3.LerpToRef(skyColors.horizon, WARM_HORIZON, warmth, skyColors.horizon);
    scene.clearColor.set(skyColors.horizon.r, skyColors.horizon.g, skyColors.horizon.b, 1);
    scene.fogColor.copyFrom(skyColors.horizon);

    // The sun's path: rises in the east (+x) at 6 AM, high in the south at noon, sets in the west at 6 PM.
    // It never gets very low, so shadows stay a sensible length. At night the "sun" light is the moon.
    const angle = ((clock.hour - 6) / 12) * Math.PI;
    if (daylight > 0.12) towardSun.set(Math.cos(angle), Math.max(Math.sin(angle), 0.45) + 0.35, -0.55);
    else towardSun.set(-0.4, 1.1, 0.35);
    towardSun.normalize();
    sun.direction.copyFrom(towardSun).scaleInPlace(-1);
    skyColors.sunDir.copyFrom(towardSun);

    Color3.LerpToRef(MOON, DAY_SUN, daylight, sun.diffuse);
    Color3.LerpToRef(sun.diffuse, WARM_SUN, warmth, sun.diffuse);
    applyLightLevels(daylight, sun, ambient, grading); // sun and sky light strength, bounce light, exposure (world/Lighting.ts)

    warmTmp.copyFrom(sun.diffuse).scaleInPlace(daylight > 0.12 ? 1 : 0.35);
    skyColors.sun.copyFrom(warmTmp);
    skyColors.stars = Math.max(0, 1 - daylight * 3);
    skyColors.daylight = daylight;
    sky.update(skyColors, dt);
  }
  updateDaylight(0);

  // People are solid: a goose that walks into someone slides around them instead of passing through.
  // (Jumping over someone still works: high enough up there is nothing to bump into.)
  function keepGooseOutOf(x: number, z: number): void {
    const g = goose.position;
    if (g.y > 1.4) return;
    const dx = g.x - x;
    const dz = g.z - z;
    const dist = Math.hypot(dx, dz);
    if (dist >= PERSON_RADIUS) return;
    if (dist < 0.001) {
      g.x += PERSON_RADIUS;
      return;
    }
    g.x = x + (dx / dist) * PERSON_RADIUS;
    g.z = z + (dz / dist) * PERSON_RADIUS;
  }

  const about = new AboutPanel();
  menus.onAbout = () => about.show();
  installAndroid(flow, goose, tasks, (update) => about.offer(update));

  // The page was reloaded to start a chapter ("Next: Tuesday", "Restart chapter"): straight into it.
  const storyStart = takeStoryStart();
  if (storyStart) startChapter(storyStart.chapter, storyStart.step, storyStart.replay);

  onProgress(1, "Ready!");
  return scene;
}

// Waits for the browser to draw one frame, so the loading bar can update between heavy steps.
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

// Grass: a soft, blotchy green texture repeated over the ground, so it is not one flat color.
function grassMaterial(scene: Scene) {
  const size = 256;
  const texture = new DynamicTexture("grassTexture", { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#5da64d";
  ctx.fillRect(0, 0, size, size);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const shades = ["#4f9a42", "#69b357", "#58a148", "#73ba5e", "#4a8f3e"];
  // Big soft patches, drawn three times shifted so the texture tiles without visible seams.
  for (let i = 0; i < 60; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = 10 + random() * 30;
    ctx.globalAlpha = 0.25 + random() * 0.25;
    ctx.fillStyle = shades[i % shades.length];
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + dx, y + dy, r, r * (0.6 + random() * 0.4), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Little blades of grass.
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = random() < 0.5 ? "#7cc566" : "#468a3b";
    ctx.fillRect(random() * size, random() * size, 1, 2 + random() * 2);
  }
  ctx.globalAlpha = 1;
  texture.update();
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = 48; // one tile every 5 m
  texture.vScale = 48;
  texture.anisotropicFilteringLevel = 4;

  const mat = flatMaterial(scene, "groundMat", "#ffffff");
  mat.diffuseTexture = texture;
  return mat;
}
