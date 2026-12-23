<div align="center">

<img src="public/icon.svg" width="128" alt="Goose Simulator logo: a white goose on yellow" />

# Goose Simulator for Android

**A free, offline 3D goose game for Android phones and tablets. Honk, steal, cause chaos, and save your pond.**

[![Release](https://img.shields.io/github/v/release/riyadmondol2006/Goose-Simulator-Android?label=version&color=ffd93b)](https://github.com/riyadmondol2006/Goose-Simulator-Android/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/riyadmondol2006/Goose-Simulator-Android/release.yml?branch=main)](https://github.com/riyadmondol2006/Goose-Simulator-Android/actions)
![Android 7+](https://img.shields.io/badge/Android-7%2B-3ddc84)

### [⬇ Download the APK](https://github.com/riyadmondol2006/Goose-Simulator-Android/releases/latest/download/Goose-Simulator.apk)

</div>

![A goose steals a sandwich in Goose Simulator and the shopkeeper runs after it](docs/images/chase.jpg)

Goose Simulator is a funny open-world animal game. You are a goose in a small town full of people who only want a quiet day. Take their lunch, wake them at five in the morning, crash a wedding, lead a gang of geese, and find out what the mayor is hiding.

## Screenshots

| | |
|---|---|
| ![Main menu of the goose game with story mode and free roam](docs/images/menu.jpg) | ![Story scene: Mayor Plumley puts up a notice beside the goose's nest](docs/images/story.jpg) |
| ![The whole town gathers around the goose's nest](docs/images/finale.jpg) | ![The Daily Crumb newspaper: Notice stolen, nobody noticed](docs/images/newspaper.jpg) |

## Features

- **Story mode, "The Pond Papers":** six chapters. The mayor wants to turn your pond into a car park. You cannot read, but you do love paper for your nest.
- **Free roam:** an open town with 6 neighborhoods, 37 pranks and 30 endings.
- **People who remember you:** they get suspicious, angry, and run after you.
- **Skins, hats and honk voices** to unlock.
- **Made for touch:** a floating stick, big buttons, vibration, fullscreen.
- **Offline:** no ads, no accounts, no tracking. It only goes online to look for updates, and you can switch that off.
- **Updates itself:** the app finds new versions and installs them from inside the game.
- **Small:** about 5 MB.

## Install

1. On your phone, [download the APK](https://github.com/riyadmondol2006/Goose-Simulator-Android/releases/latest/download/Goose-Simulator.apk).
2. Open it, and allow installing from your browser when Android asks.
3. Honk.

You need Android 7 or newer and an up to date "Android System WebView".

## Controls

| Action | Touch |
|---|---|
| Walk, run | Left thumb: drag. Push all the way to run |
| Look around | Right thumb: drag |
| Honk | HONK (hold it for a long one) |
| Grab, drop | GRAB |
| Jump, flap, sneak | JUMP, FLAP, SNEAK |
| Big map | Tap the little map |

## Questions

**Is Goose Simulator free?** Yes, and it has no ads or purchases.

**Does it work without internet?** Yes. Only the update check needs a connection.

**Do I lose my progress when I update?** No. It stays on your phone. Removing the app can delete it.

**Is it on the Play Store?** Not now. Use the APK above.

## Build it yourself

The game is written in TypeScript with Babylon.js and Havok physics, and packed into an app with Capacitor. You need Node.js 22, Java 21 and the Android SDK (platform 36).

```bash
npm install
npm run apk        # android/app/build/outputs/apk/debug/app-debug.apk
npm run dev        # the game alone, in a desktop browser
```

| What | Where |
|---|---|
| The game | `src/` |
| What only the app has (saves, back button, updates) | `src/native/`, `android/app/src/main/java/` |
| How the story works | [docs/STORY.md](docs/STORY.md) |
| The 30 endings | [docs/ENDINGS.md](docs/ENDINGS.md) |

### Releases

Every push to `main` builds a signed APK and publishes it as a new release ([release.yml](.github/workflows/release.yml)). The version goes up by itself: `1.0.<run number>`, where `1.0` comes from `package.json`. Put `[skip ci]` in a commit message to skip a push. It needs four repository secrets:

| Secret | Value |
|---|---|
| `KEYSTORE_BASE64` | The keystore file as base64 text (`base64 -w0 release.keystore`) |
| `KEYSTORE_PASSWORD` | The password of the keystore |
| `KEY_ALIAS` | The name of the key in it |
| `KEY_PASSWORD` | The password of the key |

Always sign with the same key: Android refuses an update that was signed with another one.

## Credits

- **[tanjim-m](https://github.com/tanjim-m)**: the original idea and the first version of the game.
- **[riyadmondol2006](https://github.com/riyadmondol2006)**: the Android app and the story.
- [Babylon.js](https://www.babylonjs.com) (Apache 2.0), [Havok Physics](https://www.npmjs.com/package/@babylonjs/havok) (MIT) and [Capacitor](https://capacitorjs.com) (MIT).

All models, sounds and music are original and made in code.
