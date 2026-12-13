// Share viewer: a static page (GitHub Pages target, or bundled in the extension) that
// shows a hall from a share link. Everything is in the URL hash, which browsers never send
// to the server; the page makes no network requests and loads nothing from elsewhere.
import { PRESETS } from '../core/scoring.ts';
import { decodeHash } from '../share/codec.ts';
import { dateTimeText } from '../ui/format.ts';
import { PanelApp } from '../ui/panel.ts';

const KEY = 'seatview-viewer-settings';
const panel = new PanelApp(document.querySelector<HTMLElement>('#app')!, {
  store: {
    load: async () => JSON.parse(localStorage.getItem(KEY) ?? '{}'),
    save: async (s) => localStorage.setItem(KEY, JSON.stringify({ heat: s.heat })),
  },
  highlight: () => {}, // no BookMyShow page here
  answerScreenSide: () => {},
  mode: 'snapshot',
  title: 'Shared seat view',
});

let pendingSelection: string[] = [];
document.addEventListener('svp-ranked', () => {
  if (pendingSelection.length) panel.select(pendingSelection);
  pendingSelection = [];
  document.body.dataset.ready = '1';
});

async function show(): Promise<void> {
  if (!location.hash || location.hash === '#') {
    panel.setState({ kind: 'message', title: 'Open a SeatView link', text: 'This page shows a cinema hall shared from the SeatView 3D extension. The link you opened has no hall in it.' });
    document.body.dataset.ready = '1';
    return;
  }
  try {
    const view = await decodeHash(location.hash);
    const sel = view.selection;
    panel.applySettings({ preset: sel.preset, weights: sel.weights ?? { ...PRESETS[sel.preset === 'custom' ? 'balanced' : sel.preset] }, groupSize: sel.groupSize, groupFromPage: false });
    pendingSelection = sel.seatIds;
    panel.setLayout(view.layout);
    panel.setBanner(`Captured at ${dateTimeText(view.layout.capturedAt)}. Seats may have changed since; check BookMyShow before booking.`);
  } catch (err) {
    panel.setBanner(null);
    panel.setState({ kind: 'message', title: "This link can't be opened", text: err instanceof Error ? err.message : String(err) });
    document.body.dataset.ready = '1';
  }
}

window.addEventListener('hashchange', () => void show());
void panel.init().then(show);
