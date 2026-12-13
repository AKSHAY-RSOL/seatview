# Assets

SeatView ships **no external assets**: no images, models, fonts or textures from outside
the repo, and nothing is downloaded at run time (docs/RULES.md rule 5).

| What | How it is made | Where |
|---|---|---|
| Leather normal map | Generated in code from hashed value noise (pebbles + grain) | `src/render/leather.ts` |
| Seat models (standard, recliner) | Boxes merged with three.js `mergeGeometries` | `src/render/seat-models.ts` |
| Seat-number glyphs | Drawn at run time with the user's own system font onto a canvas (decision 2026-12-13: troika-three-text was dropped because its default font loads from Google's CDN and no CC0 font was available) | `src/render/atlas.ts`, `src/render/labels.ts` |
| Extension icons | Drawn in code (dark tile, amber screen arc, seats) by `node tools/make-icons.ts` | `public/icons/` |
| UI icons | Small inline SVG paths written by hand | `src/ui/panel.ts`, `src/render/hud.ts`, `src/extension/content/index.ts` |
| Screen glow | Radial falloff texture generated in code | `src/render/scene.ts` |
| Reflections | three.js `RoomEnvironment` (procedural scene, part of the three package, MIT) via `PMREMGenerator` | `src/render/renderer.ts` |
| Poster on the screen | Only an image already in memory may be passed in; nothing is fetched. BookMyShow's seat page shows no poster, so the screen is a neutral grey frame. | `src/render/scene.ts` |

Libraries: `three` 0.187.0 (MIT), `zod` 4.6.7 (MIT).
