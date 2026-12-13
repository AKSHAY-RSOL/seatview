# Phase 0: load the probe extension and capture snapshots

The Phase 0 build is a probe. It adds one floating **Capture snapshot** button to
`in.bookmyshow.com` pages. Clicking it reads the seat map that BookMyShow has already drawn
in your tab and downloads a JSON file. It never clicks anything on BookMyShow, makes no
network requests and asks for no extension permissions.

BookMyShow draws the seat map on a `<canvas>`, so the probe (v3) copies the pixels of
the on-screen seat-map canvas into the snapshot as a PNG. That happens on your machine
only; the file goes to your Downloads folder and nowhere else. Off-screen canvases are
never read.

## 1. Build

```bash
cd ~/seatview
npm install          # first time only
npm run build        # writes dist/
```

`npm run watch` rebuilds on every change; you still have to press the reload icon on the
extension card afterwards. (The Vite dev server is not used, because its live-reload
client opens a localhost socket.)

## 2. Load the unpacked extension

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select `~/seatview/dist`.
4. The card "SeatView 3D 0.0.1" appears. Its only site access is `in.bookmyshow.com`.
5. After every rebuild, click the circular reload arrow on that card, then reload the
   BookMyShow tab.

## 3. Capture a snapshot

1. On BookMyShow, pick a movie, a cinema and a show time, and go through to the seat map.
2. If BookMyShow asks "How many seats?", answer it so the full seat map is showing.
3. Scroll so the seat map is on screen. Don't zoom the browser (keep 100 %).
4. Make sure the **whole** seat map is visible, from the back row down to the screen,
   without anything (popups, the ticket-count dialog, a tooltip) on top of it. Move the
   mouse off the map so no seat shows a hover effect.
5. Click **Capture snapshot** (bottom right). A JSON file downloads to `~/Downloads` as
   `bms-snapshot-<time>.json`, and a box summarises what was found. Look for:
   - `Seat map: canvas` and `Canvas pixels: ok, <w>×<h> px`: good.
   - `Canvas pixels: blank`, `tainted` or `error`: tell me the exact line.
   - `Legend: Available, Sold, ...`: the legend colours were found in the page.
   - If the map is bigger than the window and BookMyShow makes you scroll or pan inside
     it, capture once per position and name the files `...-part1`, `...-part2`.
6. Rename the file so we can tell them apart, for example
   `pvr-phoenix-audi3-imax.json`, and move it to `~/seatview/fixtures/bms/`.

## 4. Which snapshots to capture (5–8 total)

Different cinemas and screens, so the parser sees the variety:

- [ ] a single-screen cinema
- [ ] a regular multiplex screen
- [ ] an IMAX (or other premium large format) screen
- [ ] a recliner-heavy screen (e.g. INSIGNIA, LUXE, Gold)
- [ ] one with a balcony, if you can find one
- [ ] a show that is fairly full (lots of sold seats)
- [ ] a large hall where the map is wide or tall
- [ ] **the same show twice**: once as is, and once after *you* click one seat yourself
      (so we learn how a "selected" seat looks). Don't pay; just go back afterwards.
- [ ] one with a "Bestseller" (yellow) seat if you see any

## 5. Privacy check before you commit a file

The snapshot keeps the seat-map canvas image, the seat-map container (if any) and short
visible labels (headings, format tags, times, prices, the legend). It removes scripts, iframes, form fields, URL query strings,
long opaque tokens (this also covers any encrypted seat-layout payload attached to the
DOM), emails and phone numbers, and skips text under account/profile/payment areas. It
never reads cookies or storage.

Still, open each file and search it for your name, email and phone number before you put
it in `fixtures/bms/`. The `privacy` block at the end of the file says how much was
redacted. The snapshot also contains BookMyShow's own markup, so keep the repo private
while fixtures are in it.
