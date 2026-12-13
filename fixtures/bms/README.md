# BookMyShow fixtures

**Kept local, not in the repository.** These are captures of BookMyShow pages, and the
project never sends BookMyShow data to any server (GitHub included). Put your own captures
here to run the parser tests (`tests/bms-parse.test.ts` and friends) and to rebuild the
glyph bank and the demo halls.

Probe snapshots (`seatview-probe/2` JSON) captured with the Phase 0 button.
See `docs/CAPTURE.md` for how to capture them and the privacy check to do first.

Name files `<cinema>-<screen>-<feature>.json`, e.g. `inox-forum-audi2-recliner.json`.

Probe v3 snapshots hold the composited seat-map canvas as a PNG in
`canvasStacks[].pixels.pngDataUrl`. `truth/<name>.truth.json` holds hand-labelled ground
truth (row labels, seat numbers, status) read from those images, for parser tests.
