# SeatView 3D — project rules

Chrome extension (MV3) that adds a 3D view of a cinema auditorium to the BookMyShow
seat-selection page. District support comes later as a second adapter, so source-specific
code stays in `src/adapters/<source>/`.

## Non-negotiable rules

1. **Read only what BookMyShow has already shown the user.** The content script reads the
   seat map that BookMyShow's own page has rendered in the user's tab. Never call
   BookMyShow's APIs. Never fetch their endpoints, replay requests, or decrypt or
   reverse-engineer their encrypted seat-layout payload. Never send BookMyShow data to any
   server.

   *Decision 2026-12-13:* BookMyShow draws the seat map on a `<canvas>`. The user chose to
   read that canvas's pixels locally (copy it with `drawImage` onto our own detached canvas
   and analyse the image). This is allowed: it is exactly what the page shows. Not allowed:
   hooking or patching BookMyShow's drawing code or canvas prototypes, injecting scripts
   into the page's main world, or reading off-screen canvases.
2. **No automated booking.** Never click, select or reserve seats on BookMyShow
   programmatically. Version 1 may only *highlight* a seat: because seats are canvas pixels,
   that means drawing our own outline over the canvas (`pointer-events: none`) and
   scrolling it into view. The user always clicks and pays in BookMyShow's own flow.
3. **No invented data.** Every numeric or geometric value has a provenance tag:
   - `bms`: read from the BookMyShow page.
   - `standard`: a published cinema-design standard; the citation string is stored next to
     the value.
   - `assumption`: no source. It must be a range, and the UI must label it as an assumption.
   - `user`: entered by the user.

   A number with no source becomes an `assumption` range, is listed in
   `docs/ASSUMPTIONS.md`, and is shown to the user as an assumption. Never quietly hard-code a single number.
4. **Show uncertainty, never false precision.** Any metric that depends on `standard` or
   `assumption` values is shown as a range (median plus band), not as one number.
5. **Minimal permissions.** `host_permissions` for `https://in.bookmyshow.com/*` only, plus
   `sidePanel` and `storage` (added only in the phase that needs them). No analytics, no
   remote code, and no network requests at all from the extension.
6. **Privacy.** Snapshots and share links contain only the seat layout, the format tags and
   the user's selection. They never include names, phone numbers, emails, cookies or
   booking IDs.

   *Decision 2026-12-13:* the user approved including the venue (cinema) name in share
   links. Still never: personal data, page texts, canvas positions, cookies or booking IDs.

## Engineering rules

- TypeScript strict. `npm run typecheck`, `npm run test` and `npm run build` must pass
  before every commit.
- `src/core/` is pure TS: no DOM, no `chrome`, no `window`. Enforced by
  `tests/core-purity.test.ts`.
- No magic numbers outside `src/core/priors.ts` and named constants in
  `src/core/scoring.ts`. Adapter image-processing and probe heuristics keep their
  thresholds as named constants at the top of the file, with the fixture evidence in a
  comment (they are detection tuning, not theatre geometry).
- Glyph templates come only from hand-labelled fixtures (`fixtures/bms/truth/`). After
  adding or changing fixtures, rebuild with `node tools/build-glyph-bank.ts`. A glyph that
  doesn't match well enough is left unread (`?` or empty), never guessed.
- Prefer bounding-box geometry over class names when parsing BookMyShow (class names may be
  obfuscated or change).
- Seat status comes from evidence in the fixtures. If it can't be determined, it is
  `unknown`; never guess.
- Before adding a library, check its current version and API in its own docs/types. Pin
  exact versions.
- Use `npm run build` (or `npm run watch`). Do not use the Vite dev server for the
  extension: its HMR client opens a localhost socket, which breaks rule 5.
- Seat labels use the runtime glyph atlas (`src/render/atlas.ts`), not troika-three-text:
  troika's default font loads from a CDN and no CC0 font was available (decision 2026-12-13).
  `tests/no-network.test.ts` forbids network APIs and loaders anywhere in `src/`.
- Keep `docs/ALGORITHM.md` updated with the maths, one step per line.
- The side-panel UI lives in `src/ui/` and has no `chrome.*` calls; `npm run demo` shows it
  with fixture layouts (panel preview). `node tools/e2e-mock.mjs <fixture> <outDir>` loads the
  built extension in headless Chromium against a local mock of a seat page (never BookMyShow)
  and screenshots the page outline and the panel. Snap Chromium can only write under
  `~/snap/chromium/`.
- Share links (`src/share/codec.ts`) carry only the fields listed in docs/VIEWER.md; the
  viewer (`src/viewer/`) reuses `src/ui/` in snapshot mode. `npm run build:viewer` builds the
  static site into `dist-viewer/`; never deploy it from here.
- UI: one neutral dark palette and one accent (`src/ui/tokens.ts`); no emoji, gradients or
  decorative effects; every number with its range or odds.
- If an assumption turns out to be wrong for the real BookMyShow page, fix the assumption
  rather than working around it silently.
