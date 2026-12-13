# Phase 0 findings

Status: **complete.** Schema frozen in `src/core/schema.ts` (changes listed at the end).

Evidence: 5 pixel fixtures + 1 early DOM-only fixture in `fixtures/bms/`, hand-labelled
ground truth in `fixtures/bms/truth/`, and a reproducible check in
`tools/phase0/analyse_fixtures.py` (Python, throwaway; the TypeScript parser in Phase 1
must reproduce its numbers).

| Fixture | Venue | Seats | Notes |
|---|---|---|---|
| `art-vanasthalipuram-avengers-4k-atmos` | ART Cinemas, Vanasthalipuram | 232 | 2 areas (RECLINERS ₹350, GOLD ₹295), mostly sold |
| `art-vanasthalipuram-dune-4k-atmos` | same screen | 232 | mostly available |
| `prasads-avengers-minimap` | Prasads Multiplex | 364 | 1 area (EXECUTIVE ₹295), minimap canvas on screen |
| `prasads-dune-barco` | Prasads Multiplex (other screen) | 390 | almost sold out |
| `prasads-dune-barco-2-selected` | same show | 390 | after the user selected 2 seats |
| `art-vanasthalipuram-avengers-probe-v1-nopixels` | ART | – | probe v1, DOM only |
| `aparna-nallagandla-dune-4k-dolby-atmos-bestseller` | Aparna Cinemas, Nallagandla | 246 | added in Phase 1: Bestseller seats, zero-padded numbers ("01"), 1-column aisle |

## 1. How the page is built

- URL: `/movies/<city>/seat-layout/<eventCode>/<venueCode>/<sessionId>/<yyyymmdd>`,
  e.g. `/movies/hyd/seat-layout/ET00526390/PRHN/259268/20261217`.
- The page has only 129–139 DOM elements. The seat map is a **Konva** stage
  (`div.konvajs-content`) of 1208 × 737 CSS px, with a 1630 × 994 backing store
  (scale 1.349 backing px per CSS px at `devicePixelRatio` 1), identical in every fixture.
- Two stacked canvases (layers); a **third layer appears when the user selects seats**
  (it holds the green selected seats). The probe composites all layers in DOM order.
- A second Konva stage (250 × 250 CSS px) is a **minimap** with a red viewport frame. It is
  usually parked off-screen (y = −499) and sometimes on screen. The parser must use the
  large stage only.
- In every fixture the whole map fitted inside the stage. Whether big halls make the
  stage zoom out or pan is **unknown** (no such fixture yet).
- Class names are styled-components hashes (`sc-qnax51-2 dunqpj`): not stable, not used.

## 2. Which CanonicalLayout fields are available, and how reliably

| Field | Where | Reliability in fixtures |
|---|---|---|
| seats (position, count) | canvas pixels | 1608/1608 seats found, per-row counts exact |
| status | canvas pixel colours vs DOM legend swatches | 1608/1608 correct |
| seatNumber | canvas glyphs inside each seat | 2631/2631 digits correct with templates from the *other* venue |
| rowLabel | canvas glyphs in the left strip | 62/64 correct (G read as C twice); R and I had no template from the other venue |
| gridCol / aisles | seat x lattice | exact (pitch 37.7 backing px) |
| gridRow / cross-aisles | seat y lattice | exact (pitch 36.5 backing px) |
| areaName, price | canvas text above each area ("₹295 GOLD") | text found; reading needs letter templates (not yet done) |
| screenSide | canvas screen drawing (light-blue trapezoid + "All eyes this way please") | found below the seats in all 5 |
| venueName | DOM line under the title, e.g. "ART CINEMAS: Vanasthalipuram" | 5/5 |
| formatTags | DOM show-time chip ("4K ATMOS") or title suffix ("(HDR By Barco)") | ART: chip; Prasads: only in the title |
| screenName (audi) | not shown anywhere | 0/5 |
| posterUrl | no images on the page at all | 0/5 |
| price total | DOM "Pay ₹ 590" after selecting 2 seats | matches 2 × ₹295 |

## 3. How seat status is encoded

The DOM legend under the map gives the colours (provenance `bms`):

| Legend | Swatch (DOM) | Seat pixels in canvas |
|---|---|---|
| Available | white fill, 1 px border `rgb(31,173,62)` | white fill, green ring (antialiased), grey number |
| Sold | fill `rgb(229,229,229)`, no border | fill (229,229,229), white number |
| Selected | fill `rgb(31,173,62)` | fill ≈ (30,168,60), white number |
| Bestseller | an SVG icon; colour not readable from the DOM | white fill, thick yellow/orange ring with a glow (≈ #f8c838); bookable |

Rule for Phase 1: classify a seat by its interior fill and ring against the legend
colours; a yellow ring counts as Bestseller (bookable, `available` + `bestseller`) only
when the legend lists "Bestseller"; anything else is `unknown`. No hover effect was captured; captures were taken with the mouse off the map.

## 4. Aisles and gaps

- Seats sit on an exact lattice: 37.7 px column pitch, 36.5 px row pitch (backing px).
- **Aisles are missing lattice columns, not wider spacing.** Both venues use runs of
  2 empty columns. Row A at Prasads has seats 15–16 *in* the aisle columns.
- **Cross-aisles are missing lattice rows**: a step of 73 px = one empty row (ART between
  K and L, Prasads between F and G).
- **Area breaks** have a header text and a rule line; the step is not a whole number of
  rows (ART R → N: 123 px = 3.37 rows).
- Seat numbering is *not* derivable from position: ART rows F–A start at 4 (aligned with
  the columns), while Prasads row M's right block starts at 14 in the column where row L
  has 16. So seat numbers must be read from the glyphs.

## 5. Screen side and row order

- The screen drawing is **below** the seats in all fixtures.
- Row letters run in **opposite directions** in the two venues: ART has A nearest the
  screen; Prasads has A at the back. So `gridRow` must come from the screen position,
  never from the letter order.

## 6. Is the 2D map to scale?

No.
- Every row has the same pitch (36.5 px), including ART's RECLINERS row, and recliner
  seats are drawn the same size as standard seats.
- The screen drawing's width is unrelated to the room: 466 px wide at ART (seat block
  863 px) and 600 px at Prasads (seat block 1128 px). It is an icon.
- Aisle and cross-aisle widths are whole lattice cells, not measurements.

## 7. Assumptions we are forced to make

Everything metric must come from priors (Phase 2), because the map gives only topology:
which seat is next to which, row order, aisles, cross-aisles and areas.

- Row pitch per area: standard vs recliner (already planned). Recliner areas must be
  recognised from the area name (e.g. "RECLINERS"): a keyword list, itself an assumption.
- Aisle width: one aisle per run of empty columns, whatever the run length (the prompt
  assumed one gap column per aisle).
- **New prior: cross-aisle depth** (an empty map row = a walkway). Needs a range.
- **New prior: area-break depth** (between areas such as RECLINERS and GOLD). Unknown;
  could be a walkway, a step or a wall. Needs a range.
- Screen width, position and height: priors only; the screen drawing can't be used.
- Screen centre offset: the drawing is centred on the canvas, not on the seat block, so
  the ±1 seat-width prior stays.

## 8. What changes in the build prompt

- `domRef` / "outline the BookMyShow seat element": replaced by `mapBox`; the content
  script draws its own outline over the canvas (`pointer-events: none`).
- Live sync: no `MutationObserver`. Re-read the canvas (hash the pixels) on a timer while
  the side panel is open and after user input on the page.
- Phase 1 `parse.ts` input is the composited canvas image + the DOM legend, not DOM seats.
- Poster texture: no poster on this page. The screen uses the neutral frame.
- Glyph reading: digit templates from the fixtures are enough (100 % cross-venue). Row
  letters and area names need letters we have not seen yet (O–Q, S–Z for rows; most of
  the alphabet for area names). Proposed: build templates at runtime by drawing glyphs
  with the page's own font on our detached canvas, check them against the digits we can
  already read, and decode row letters with an alphabetical-order constraint (this also
  fixes the G/C confusion). An unreadable label is left empty, with low `readConfidence`.

## 9. Schema changes (frozen)

| Change | Why |
|---|---|
| `domRef` → `mapBox` (CSS px relative to the canvas) | there are no seat elements |
| status gains `selected` | BookMyShow shows the user's own picks; treat as available |
| seat gains `readConfidence` | labels come from glyph matching |
| `gridRow` is an ordinal with no gaps; new `rows[]` with `gapInFront` (`none` / `cross-aisle` / `area-break`, `emptyRows`) | cross-aisles and area breaks matter for depth but aren't whole lattice rows |
| new `map` (`cssW`, `cssH`, `scale`) | to place the outline over the canvas |
| `screenName`, `posterUrl` stay optional | never present on BookMyShow so far |
| seat gains optional `bestseller` (added in Phase 1) | Bestseller seats are bookable; status stays `available` |

## 10. Fixture gaps (not blocking Phase 1)

Only 2 venues and 3 layouts. Still wanted: an IMAX/large-format screen, a big hall
(does the stage zoom or pan?), a balcony, a recliner-heavy screen, a Bestseller seat,
and a row letter beyond N other than R. (A Bestseller fixture was added at the start of
Phase 1.)
