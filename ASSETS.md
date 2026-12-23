# Assets and licenses

Everything in the game is original or generated in code. No third-party art, models, sounds or music files are used.

| What | Where | Source | License |
|---|---|---|---|
| All 3D models (goose, humans, items, village) | `src/entities/`, `src/world/` | Built from simple shapes in code | Original |
| Sound effects (honk, flap, pickup, drop, caught, footsteps, landing) | `src/core/AudioManager.ts` | Generated with the Web Audio API | Original |
| Music loop | `src/core/AudioManager.ts` | Composed in code (C, Am, F, G) | Original |
| Favicon | `index.html` | Inline SVG with an emoji character | Original / system emoji font |
| Title "Goose Simulator" | menus | Own name | Original |
| Story "The Pond Papers": script, scenes, newspapers, props | `src/game/story/`, `src/ui/StoryScene.ts` | Written and built in code; no external assets | Original |

## Code libraries

| Library | Use | License |
|---|---|---|
| Babylon.js (`@babylonjs/core`) | 3D engine | Apache-2.0 |
| Havok (`@babylonjs/havok`) | Physics | MIT |
| Vite, TypeScript, playwright-core | Build tools and tests (not shipped to players) | MIT / Apache-2.0 |

If real audio or art files are added later, list each one here with its source URL and license (CC0 preferred).
