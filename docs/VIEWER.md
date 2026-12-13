# Share viewer

"Share" in the side panel copies a link that holds the hall layout, your selected seats and
your preset in the URL hash (see docs/ALGORITHM.md §7). Nothing is uploaded anywhere: the
hash stays in the browser.

## Where links point

- **Default:** the copy of the viewer bundled in the extension
  (`chrome-extension://<id>/src/viewer/index.html#…`). It opens only in a browser that has
  this same extension installed (unpacked extensions get a different id on each machine), so
  it's mainly useful for yourself.
- **Hosted:** build the static viewer and host it (e.g. GitHub Pages), then build the
  extension pointing at it:

  ```sh
  npm run build:viewer            # → dist-viewer/ (plain static files, relative paths)
  # publish dist-viewer/ yourself, e.g. to https://<you>.github.io/seatview/
  SEATVIEW_VIEWER_URL=https://<you>.github.io/seatview/ npm run build
  ```

  Only `https://` addresses are accepted. The viewer is not deployed by this repo.

## Privacy

A link contains: capture time, the cinema's name, format tags, screen side, class names and prices, rows and
seats with their numbers and status (available / sold / …), your picked seats, preset and
group size. It does not contain anything else from the page, or anything about you.
