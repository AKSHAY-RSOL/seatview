# SeatView 3D: algorithms

One step per line, so each can be explained on its own. Sections are added phase by phase.

## 1. Reading the BookMyShow seat map (Phase 1, `src/adapters/bms/`)

BookMyShow draws the map with Konva on a `<canvas>` (docs/PHASE0_FINDINGS.md). The content
script copies the on-screen canvas layers onto its own canvas with `drawImage` and reads
the pixels. Nothing on BookMyShow is clicked, hooked or modified.

### 1.1 Image
1. Find the largest on-screen group of canvases sharing one box (the seat-map stage; the 250 × 250 minimap is smaller).
2. Draw its layers, in DOM order, onto one detached canvas; read the RGBA pixels.
3. Composite onto white: `c = (c·α + 255·(255 − α)) / 255` per channel.
4. `scale` = backing pixels per CSS pixel = canvas width / CSS width (1.349 in every fixture).

### 1.2 Seats
5. Mark a pixel as seat ink if `765 − (r + g + b) > 30` (not white) and not all channels < 140 (not dark text).
6. Label 4-connected components of the ink mask (two-pass union-find).
7. Keep components between 14 and 72 px with aspect ratio 0.75–1.33.
8. Seat side `s` = median of `min(w, h)` over those; keep components with `0.8 s ≤ min side` and `max side ≤ 1.45 s` (the Bestseller glow makes boxes larger).
9. Seat box = `s × s` square centred on the component centre.

### 1.3 Status (colours from the DOM legend, provenance `bms`)
10. Fill = most common colour (8-level bins) in the central `0.6 s × 0.6 s` square.
11. Fill within 30 (sum of channel differences) of the legend's Sold swatch → `sold`.
12. Fill within 60 of the legend's Selected swatch → `selected`.
13. Fill within 30 of the legend's Available background (white) → look at the ring:
14. Ring colour = mean of non-white pixels outside the central square.
15. Ring hue within 25° of the legend's Available border hue → `available`.
16. Ring hue in 25°–65° and the legend lists "Bestseller" → `available` with `bestseller: true` (hue range measured on the Aparna fixture; the legend's SVG swatch hides its colour).
17. Anything else → `unknown` (never guessed).

### 1.4 Rows, columns, aisles
18. Sort seats by centre y; a new row starts when the gap to the previous seat exceeds `0.35 s`.
19. Column pitch `p_x` = median distance between neighbouring seats in a row (only steps < `1.6 s`).
20. Row pitch `p_y` = median distance between neighbouring rows (only steps < `1.6 s`).
21. `gridCol = round((x_centre − min x_centre) / p_x)`; a residual above `0.25 p_x` is reported (staggered rows).
22. Aisle column: among rows whose seats extend past the column on both sides, more than half leave it empty (`src/core/layout.ts`). Runs of aisle columns are aisles.
23. Empty rows in front of a row = `Δy / p_y − 1`; at least 0.5 → `cross-aisle` (rounded); a header rule in between → `area-break` (kept fractional).

### 1.5 Screen and row order
24. Screen pixels: `b ≥ 200` and `b − r ≥ 25` (the light-blue trapezoid); at least 1500 of them.
25. Their mean y below the lowest seat → screen `bottom`; above the highest → `top`; provenance `bms`.
26. No screen found → ask the user ("Which side is the screen on?"), provenance `user`.
27. `gridRow` counts from the row nearest the screen (row letters run either way: ART has A at the front, Prasads at the back).

### 1.6 Glyphs (seat numbers, row letters, area headers)
28. Region and background: seat interior (`±0.32 s`) on the seat fill; row-letter band (`±0.45 p_y`) left of the first seat column on the strip colour; header band (up to `2.2 p_y`) above each horizontal rule on white.
29. Ink = `|luma(pixel) − luma(background)|` (Rec. 601), so coloured ring glows don't count as text.
30. Threshold at `max(6, 0.35 · max ink)`; components shorter than half the tallest are dropped; components overlapping in x are merged.
31. Seat numbers: a component wider than `0.95 ×` its height is two touching digits; split at the column with least ink in its middle third.
32. Reference height `H` = median glyph height of that kind in this image.
33. Sample each glyph in a window `1.15 H` tall centred on it (3 × 3 sub-samples per cell) into a 14 × 12 grid, ignoring ink outside the glyph's own box, subtracting half the threshold as background.
34. Zero-mean, unit-norm vector `v`.
35. Score against each template `t` of that kind: cosine `v · t`.
36. Templates: mean normalised vector per character from the hand-labelled fixtures (`tools/build-glyph-bank.ts`).
37. Seat digit accepted if score ≥ 0.55, else `?`.
38. Header character accepted if score ≥ 0.80 and at least 0.05 above the runner-up, else `?`; a price with `?` is dropped.
39. Row letters: dynamic programming over rows (top to bottom) chooses strictly increasing or strictly decreasing letters maximising the total score; letters with no template score 0.55 and come out empty; a chosen letter scoring below 0.6 comes out empty.
40. `readConfidence` = the lower of the row-letter and seat-number scores.

### 1.7 Live updates
41. A canvas redraw makes no DOM mutation, so: a MutationObserver (layers, legend), input events (seat clicks; wait 300 ms), and a 2 s poll while watching each schedule a re-read (debounced 250 ms).
42. Hash every 7th byte of the pixels (FNV-1a) plus the legend texts; parse only if the hash changed (one parse takes about 0.2 s on the fixtures in Node).

## 2. Grid → 3D theatre for one parameter sample (Phase 2, `src/core/geometry.ts`)

Coordinates: screen plane `z = 0`; `x` to the right as the audience sees it; `y` up from the first-row floor; `z` towards the back. Metres.
Priors and their sources: docs/ASSUMPTIONS.md. One sample `p` fixes every prior.

### 2.1 Row depth
1. Row `n` (0 = nearest the screen) has pitch `d_n` = `p.rowPitchRecliner` if its area is a recliner area, else `p.rowPitchStandard`.
2. Gap in front of row `n`: `g_n = p.crossAisleDepth · emptyRows` for a cross-aisle, `p.areaBreakDepth` for an area break, else 0.
3. Depth relative to row 0: `S_0 = 0`, `S_n = S_{n−1} + d_n + g_n`.
4. Eye distance of row `n` from the screen: `z_n = z_0 + S_n`.

### 2.2 Screen width and first-row distance (solved together)
5. Back-row condition: the back row on the centre line sees the screen at the sampled angle `θ_b`: `W = 2 · z_last · tan(θ_b / 2)`.
6. First-row condition: `z_0 = f · W` with `f = p.firstRowFactor`.
7. Substitute 6 into 4 for the last row: `z_last = f · W + S_last`.
8. Substitute 7 into 5: `W = 2 tan(θ_b/2) · (f · W + S_last)`.
9. Let `t = 2 tan(θ_b/2)`: `W = t·f·W + t·S_last`.
10. Fixed-point iteration `W_{k+1} = t·(f·W_k + S_last)`, from `W_0 = t·S_last`.
11. It is a contraction with factor `t·f`; with `θ_b ≤ 36°` and `f ≤ 0.8`, `t·f ≤ 0.52 < 1`, so it converges.
12. Its limit is the closed form `W = t·S_last / (1 − t·f)` (the test checks both agree).
13. Screen height `H = W / aspect`; bottom edge at `h_b = p.screenBottom` above the first-row floor.

### 2.3 Floor rake: the sightline recursion
14. Let `e_n` be the eye elevation of row `n` and `K_n` its seated eye height (`p.eyeHeight`, minus `p.reclinerEyeDrop` in recliner areas).
15. Row 0 stands on the reference floor: `e_0 = K_0`.
16. Requirement: the line from eye `n` to the aiming point (screen bottom, `(z = 0, y = h_b)`) passes at least `c` above eye `n−1`.
17. Height of that line at depth `z_{n−1}`: `y = h_b + (e_n − h_b) · z_{n−1} / z_n`.
18. Requirement: `h_b + (e_n − h_b) · z_{n−1} / z_n ≥ e_{n−1} + c`.
19. Subtract `h_b`: `(e_n − h_b) · z_{n−1} / z_n ≥ e_{n−1} + c − h_b`.
20. Multiply by `z_n / z_{n−1}` (> 0): `e_n − h_b ≥ (z_n / z_{n−1}) · (e_{n−1} + c − h_b)`.
21. Add `h_b`: `e_n ≥ h_b + (z_n / z_{n−1}) · (e_{n−1} + c − h_b)`.
22. Floors never step down: `e_n ≥ floor_{n−1} + K_n`.
23. Take the lowest eye meeting both: `e_n = max(floor_{n−1} + K_n, h_b + (z_n / z_{n−1}) · (e_{n−1} + c − h_b))`.
24. Floor of row `n`: `floor_n = e_n − K_n`.
25. (With constant `K`, 23 is the prompt's `e_n = max(e_{n−1}, …)`.)

### 2.4 Lateral position
26. Each lattice column has a width: seat columns `w = seat width` of the row's area; aisle columns share the aisle: `w = p.aisleWidth / (length of their aisle run)`.
27. Column centre along the row: `X_c = Σ_{k<c} w_k + w_c / 2`.
28. Each row is centred on the hall's axis: `x_c = X_c − (Σ_k w_k)/2 − p.screenOffset · p.seatWidthStandard`.
29. Seat eye position: `(x_{gridCol}, e_{gridRow}, z_{gridRow})`.
30. Room depth (for audio): `D = z_last + d_last / 2`.

## 3. Per-seat features (`src/core/scoring.ts`)

For a seat with eye `(x, y, z)` relative to the screen centre line, screen half-width `a = W/2`, screen centre height `y_c = h_b + H/2`, top `y_t = h_b + H`:

31. Immersion angle: `θ = atan((x + a)/z) − atan((x − a)/z)`.
32. `f_imm = exp(−((θ − 40°)/8°)²)` (tuning choice; overfilled front rows score lower, so a side seat can beat a centre seat in the very front rows).
33. Off-axis angle to the screen centre (UNIC §4.2): `ψ = atan(√(x² + (y_c − y)²) / z)`.
34. `f_dist = 1` for `ψ ≤ 35°`, linear to 0 at `ψ = 45°` (UNIC good / unacceptable; EG 18 Meister 45°).
35. Upward angle to the screen top: `α = atan((y_t − y)/z)`.
36. `f_neck = 1` for `α ≤ 35°` (EG 18 §6), linear to 0 at 45° (UNIC §4.3).
37. Sightline clearance over the eye in front (same column, row in front): `s = h_b + (y − h_b)·z_f/z − y_f`.
38. `f_sight = clamp(s / 7 in, 0, 1)` if the seat in front is taken (sold, blocked, unknown); 1 if it is free or there is none.
39. Distance to the RLP `(0, (2/3)·D)` (Dolby), relative: `d = √(x² + (z − 2D/3)²) / D`.
40. `f_audio = exp(−(d / 0.25)²)` (tuning choice).
41. `f_aisle = 1` if a neighbouring column is an aisle column, else 0.
42. `f_privacy` = share of the up to 8 neighbouring seats that are free.
43. `f_price = 1 − (price − min) / (max − min)` over the hall's prices; 1 if prices are unknown or equal.
44. Score `S = Σ wᵢ fᵢ / Σ wᵢ` (0..1) with the preset or user weights.
45. HUD metrics: `θ`, distance to the screen centre `√(x² + (y_c − y)² + z²)`, `α`.

## 4. Robust ranking (`src/core/sampling.ts`, `src/core/ranking.ts`)

46. Seeded PRNG: mulberry32 (default seed 20261213).
47. Latin hypercube over `d` = 14 priors + 1 aspect coordinate: per dimension, a random permutation `π` of `0..N−1`; `u_{ij} = (π_j(i) + U(0,1)) / N`.
48. Continuous prior `j`: `p_j = min_j + u_{ij} · (max_j − min_j)` (uniform: nothing favours a value inside a range).
49. Aspect: pick the option whose cumulative weight first exceeds `u_{i,d}` (IMAX → 1.90; unknown → flat/scope 50/50, an assumption).
50. For each of `N = 512` samples: build the geometry (§2), score every bookable seat (available or selected; optional area filter).
51. Sort the sample's scores (ties by seat index); count top-5 and top-10 membership.
52. Per seat: median score, IQR (25th–75th percentile), `P(top 5)`, `P(top 10)`, and 10th/50th/90th percentiles of `θ`, distance and `α`.
53. Best list: by `P(top 5)`, then `P(top 10)`, then median score.
54. A seat is flagged `robust` if `P(top 5) ≥ 0.3` (kept in the results; the UI shows the percentage itself, not a label).
55. Blocks of `k`: in each row, runs of bookable seats in consecutive lattice columns (a sold seat or an empty aisle column ends a run); every window of `k` inside a run.
56. Block score per sample: the minimum (default) or the mean of its seats' scores; `P(best block)` = share of samples where it scores highest.
57. Orphan flag: the window leaves exactly one free seat between it and the run's end.
58. Benchmark (400 seats × 512 samples, k = 3, i7-1185G7): 149 ms in Node, 162 ms in headless Chromium (target < 300 ms).

## 5. Rendering (Phase 3, `src/render/`)

59. The 3D view uses one geometry sample: every prior at the middle of its range (`medianParams`); aspect = first format option (flat if unknown).
60. Seats: one `InstancedMesh` per (seat model × look); looks are available, Bestseller, selected (leather), and sold/blocked or unknown (frosted, see-through).
61. Floors: per row, boxes from the back of the row in front to half a pitch behind this row, at the row's floor height from §2.3, across the hall width minus aisle columns.
62. Screen: width `W`, height `H`, bottom `h_b` from §2.2; flat unless a format tag says curved.
63. Labels: seat numbers of bookable seats, one instanced quad per character from a glyph atlas; opacity `1 − smoothstep(1.0·D, 1.9·D, d)` times `smoothstep(0.6, 1.5, d)`, with `d` the label's distance to the camera in metres.
62a. Seat numbers fade by on-screen size instead of distance: glyph height in CSS px `= size · (h_view/2) · P₁₁ / (−z_view)`; hidden below 10 px, full from 13 px (row letters: 5 → 7 px). Each glyph has a dark halo: the maximum atlas coverage at 8 offsets of 3 texels.
63a. Labels are billboards: each glyph corner is placed in view space around the label centre, `view = V·c + (dx + x·w, y)·size`, so text faces the camera and reads correctly from the front, back and sides.
63b. Row letters: the row label from BookMyShow ("?" if unread) at both ends of each row, 0.45 m outside the outer edge of the end seats, at seat-back height; faded with `1 − smoothstep(2.5·D, 4.0·D, d)`; kept visible in seat view (seat numbers are hidden there).
63c. Screen see-through from behind: with the camera at depth `z` (screen plane `z = 0`, seats at `z > 0`), screen opacity `= 1 − clamp(−z / 1 m, 0, 1)·(1 − 0.25)`; when below 1 it stops writing depth so seats and labels behind it stay visible.
64. Point of view: camera at the seat's eye `(x, e_n, z_n)`, looking at the screen centre `(0, h_b + H/2, 0)`, vertical FOV 55°.
65. Tween: 600 ms, `ease(t) = 4t³` for `t < ½`, else `1 − (−2t + 2)³/2`, applied to position, target and FOV.
66. Heads (capsules) appear on sold/blocked/unknown seats in the rows in front of the viewer, so possible blocking is visible.
67. Heat map: bookable seats coloured by `P(top 5)` on a sequential sRGB ramp (slate → teal → green → amber) whose lightness rises monotonically.
67a. Class colours: classes (BookMyShow areas) sorted by price ascending; classes with an unread price follow, ordered by their front row; the i-th class takes palette entry `i mod 5` (oxblood, navy, aubergine, teal, charcoal). Available seats use their class colour; Bestseller (gold) and your selection (green) keep their own.
67c. Orbit limits: polar angle 12°–78° (never from straight above or at/below the floor), distance 2 m to 1.6 × the framed overview distance, orbit centre kept within the hall's box plus 2 m.
67d. Hover: the seat under the pointer (raycast on all seat meshes, once per frame) gets an outline box and a tooltip with its row, number, class line (class name, or its price if the name wasn't fully read), status, and top-5 odds.
67b. Overview camera: from the hall centre `(0, h_b/2, 0.45·D)` along direction `(0, 0.8, 1)`, at the smallest distance (bisection, 40 steps) at which all 8 corners of the hall's bounding box project inside 90% of the view; recomputed when the view is resized.
68. Rendering is on demand (camera change, tween, data change), with pixel ratio ≤ 1.5. Measured in headless Chromium: 17–18 draw calls, 34–79 k triangles for the fixture halls.

## 6. Extension wiring (Phase 4, `src/extension/`, `src/ui/`)

69. Seat-map presence: every 1.5 s the content script looks for a large on-screen canvas stack (`findSeatMapCanvases`); the "View in 3D" button shows only while one exists.
70. The button sends `open-panel` to the service worker, which calls `chrome.sidePanel.open({tabId})` straight away (the user's click is the required gesture).
71. The side panel connects a port to the active tab's content script; only while at least one panel is connected does the content script watch the page (§1 live watcher: hash-gated re-parse on DOM change, pointer/key input after 300 ms, and a 2 s poll).
72. Each parse result goes to the panel: a layout, "screen side unknown" (the panel asks the user; the answer is passed back as a parse option with provenance `user`), or "no seats".
73. The panel validates the layout with the schema, rebuilds the 3D scene, and re-ranks in the Web Worker; control changes re-rank after 150 ms; only the newest request's answer is used.
74. Lists (under "Stats for nerds"; the main view shows Prioritise, Seats together, Classes and Suggested seats): top 10 seats by `P(top 5)`, shown as a percentage, and, when the group size `k ≥ 2`, the top 3 blocks by `P(best block)` listed first, with a warning when a block would strand one seat.
74a. Group size `k`: the ticket count BookMyShow shows (an element whose whole text is "<n> Ticket(s)", 1 ≤ n ≤ 10), unless the user turned "Match BookMyShow tickets" off or no count was found; then the user's own value.
74b. Class names with any unread letter are never shown half-read: the class is called "₹<price> class", or "Unlabelled seats" without a price.
75. Class filter: switching a class off ranks only the other classes (at least one stays on); it resets for a new show and is not saved.
76. Settings (preset, weights 0–6, `k` 1–10, heat map, block rating) are saved in `chrome.storage.local`; anything invalid falls back to its default, field by field; a named preset always uses its own weights.
77. Highlight: with the canvas box now `(L, T, W, H)` and the size it had when read `(W₀, H₀)`, a seat's outline is at `(L + x·W/W₀ − 3, T + y·H/H₀ − 3)`, size `(w·W/W₀ + 6, h·H/H₀ + 6)` (CSS px, plus page scroll), `pointer-events: none`.
77a. An outline is drawn only if the seat's centre lies inside the visible part of the canvas (its box intersected with every ancestor that clips overflow). If the first seat is outside it and an ancestor scrolls, that ancestor is scrolled to centre the seat; then the page scrolls the outline to the centre.
77b. Any pointer press, wheel or window resize on the page hides the outlines and forces a re-read after 450 ms; they come back only from the fresh layout. The panel is told how many of the chosen seats are outlined and says so when one isn't. Nothing on the page is clicked.

## 7. Share links and viewer (Phase 5, `src/share/`, `src/viewer/`)

78. Payload: capture time, venue name (user decision 2026-12-13), format tags, screen side (value, source), classes `[name, price]`, lattice width, and per row (nearest the screen first) `[label, class index, gap kind, empty rows, seats]`; plus the user's selection (seat positions in the written order, at most 10), preset (or the 8 weights) and group size.
79. Left out on purpose (docs/RULES.md rule 6): page texts, screen name, canvas positions (`mapBox`, `map`), read confidences, poster URL.
80. Plain form: each row's seats as `[column, number, code]`; code = status letter (`a` available, `x` selected, `s` sold, `b` blocked, `u` unknown), upper case when Bestseller.
81. Run-length form: each row as `"<first column>:<runs>|<numbers>"`; runs are `<count><code>` over consecutive lattice columns (`.` = empty column), numbers are comma-separated with runs of ≥ 3 consecutive integers as `a-b`.
82. Encoding: JSON → `CompressionStream('deflate-raw')` → base64url → URL hash `#1p.<data>` (plain) or `#1r.<data>`; the run-length form is used only when the plain URL would exceed 8 000 bytes. Measured plain URLs for the fixture halls: 529–676 bytes (run-length: 278–356 bytes of hash).
83. Decoding: version check; inflate with a 2 MB cap; schema-validate the payload; rebuild rows, classes (their rows) and seats; seat ids are derived with the parser's own rule (`src/core/ids.ts`), so they match the original; validate the rebuilt layout with the canonical schema.
84. Viewer: the side-panel UI in "snapshot" mode (no BookMyShow connection), opening the shared preset and group size, flying to the middle selected seat, with the banner "Captured at <time>. Seats may have changed since". The hash never leaves the browser (fragments are not sent to servers) and the page makes no requests.
