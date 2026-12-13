# SeatView 3D

[![CI](https://github.com/AKSHAY-RSOL/seatview/actions/workflows/ci.yml/badge.svg)](https://github.com/AKSHAY-RSOL/seatview/actions/workflows/ci.yml)

A Chrome extension that turns the BookMyShow seat-selection page into a 3D view of the
cinema hall. See which seats are free, look at the screen from any seat before you book,
and get the best seats ranked, with honest ranges instead of fake precision.

<p>
  <img src="docs/images/overview.png" width="300" alt="The hall in 3D with suggested seats highlighted">
  <img src="docs/images/seatview.png" width="300" alt="The view of the screen from the best seat">
  <img src="docs/images/close.png" width="300" alt="Seat numbers and a hover card with class and price">
</p>

## What it does

- **3D hall from the page you're on.** SeatView reads the seat map BookMyShow has already
  drawn in your tab (rows, seat numbers, aisles, classes, prices, free and sold seats) and
  builds the hall in 3D. It stays in sync as seats sell.
- **See the screen from any seat.** Click a seat to sit in it: how much of your view the
  screen fills, how far away it is, and how steeply you look up, each with a range.
- **Best seats, robustly.** BookMyShow's map isn't to scale, so SeatView tries 512
  plausible hall sizes (screen size, row spacing, floor slope from cinema design
  standards) and ranks seats by how often they come out on top. Pick a priority:
  Balanced, Immersive, Sound, Comfort or Value.
- **Seats together.** Follows the number of tickets you chose on BookMyShow and finds the
  best adjacent groups, warning when a group would strand a single seat.
- **Highlight, never book.** Picking a seat outlines it on the BookMyShow page and scrolls
  to it. You always click and pay in BookMyShow's own flow.
- **Share.** Copy a link with the hall, your picked seats and your priority. The whole
  snapshot lives in the link's `#` part, which browsers never send to a server.

<p>
  <img src="docs/images/nerds.png" width="300" alt="Ranked seats and groups under Stats for nerds">
  <img src="docs/images/shared.png" width="380" alt="A shared hall in the viewer">
</p>

## Privacy and rules

- Reads only what BookMyShow already shows you. It never calls BookMyShow's APIs, never
  replays requests and never decodes their data.
- Makes no network requests at all: no analytics, no remote code, no fonts or images from
  elsewhere. A test fails the build if any network call appears in the source.
- Permissions: `in.bookmyshow.com` only, plus `sidePanel` and `storage` (for your settings).
- Every number is either read from the page, taken from a published cinema-design
  standard (with its citation), or an assumption shown as a range. See
  [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md).
- Share links carry the seat layout, cinema name, format tags and your selection. Nothing
  about you. Full details: [Privacy policy](docs/PRIVACY.md).

## Install (unpacked)

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick
the `dist/` folder. Open a show's seat selection on BookMyShow and click **View in 3D**.

After updating the extension, reload the BookMyShow tab.

## Development

```bash
npm run typecheck
npm run test          # unit tests; parser tests need local captures in fixtures/bms
npm run demo          # the side panel with sample halls, no BookMyShow needed
npm run build:viewer  # static share viewer in dist-viewer/ (e.g. for GitHub Pages)
```

Share links point at the viewer bundled in the extension by default. To share with others,
host `dist-viewer/` and build with `SEATVIEW_VIEWER_URL=https://<you>.github.io/seatview/ npm run build`
(see [docs/VIEWER.md](docs/VIEWER.md)).

How it works, step by step: [docs/ALGORITHM.md](docs/ALGORITHM.md).

## Project layout

| Path | What |
|---|---|
| `src/core/` | Pure TypeScript: schema, priors with citations, geometry, scoring, Monte Carlo ranking |
| `src/adapters/bms/` | BookMyShow: reads the canvas seat map (glyph templates, colours, rows, aisles) |
| `src/render/` | three.js scene: seats, floor, screen, labels, seat view, suggestions |
| `src/ui/` | Side panel UI |
| `src/share/`, `src/viewer/` | Share links and the static viewer |
| `src/extension/` | Content script, service worker, side panel wiring |

## Cinema not read correctly?

Open **Stats for nerds → Save debug snapshot** in the panel and
[report the cinema](https://github.com/AKSHAY-RSOL/seatview/issues/new?template=cinema-not-supported.yml)
with the file attached. Each report teaches SeatView a new seat-map style.

Not affiliated with BookMyShow.
