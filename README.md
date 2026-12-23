# Goose Simulator for Android

The Android app of Goose Simulator: be a goose, cause chaos, and play the story "The Pond Papers". It is a project of its own, made from version 1.0.0 of the web game. Changes in one do not reach the other.

The game (TypeScript, Babylon.js, Havok physics) runs in Android's web view, packed into an app with [Capacitor](https://capacitorjs.com). It works completely offline and has no internet permission.

## What the app adds

- Fullscreen in landscape, and the screen stays on.
- The back button closes panels, skips scenes, pauses and resumes. On the main menu it leaves the game.
- Leaving the app pauses the game and stops the sound.
- Vibration on honks, when caught and when a prank is done (Settings > Vibration).
- A copy of the saves in the app's own storage (`src/native/Saves.ts`), put back when the web view was cleared.
- Strong phones start with sharper graphics. Auto steps down when the game gets slow.

It needs Android 7 or newer, OpenGL ES 3, and an up to date "Android System WebView" (version 100 or newer).

## Build

You need Node.js 22, Java 21 and the Android SDK (platform 36). Set `JAVA_HOME` to Java 21 and put `sdk.dir=/path/to/Android/Sdk` in `android/local.properties`.

```bash
npm install
npm run apk        # test version: android/app/build/outputs/apk/debug/app-debug.apk
npm run release    # signed: outputs/apk/release/app-release.apk and outputs/bundle/release/app-release.aab
npm run dev        # the game alone, in a desktop browser
```

Share the `.apk`; upload the `.aab` to the Play Store. Raise `versionCode` (and `versionName`) in `android/app/build.gradle` for every new version.

## The release key

`android/goose-release.keystore` and `android/keystore.properties` (its password) sign the app. They are not in git. **Keep a copy of both somewhere safe:** without them you cannot publish an update that phones accept over the installed app.

## Where things are

| What | Where |
|---|---|
| The app only parts of the game | `src/native/`, `src/boot.ts` |
| Window, manifest, icon, splash screen | `android/app/src/main/` |
| App id and name | `capacitor.config.ts`, `android/app/build.gradle` |
| Story and endings | [docs/STORY.md](docs/STORY.md), [docs/ENDINGS.md](docs/ENDINGS.md) |
| Browser tests of the game | `tests/e2e/` (against `npm run dev`) |
