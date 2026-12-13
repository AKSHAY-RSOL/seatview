// Content script on BookMyShow pages.
//  - Shows a "View in 3D" button while a seat map is on screen; it opens the side panel.
//  - While a side panel is connected, watches the seat map this tab already shows
//    (adapters/bms/live.ts) and sends each new layout to the panel.
//  - Outlines seats the user picks in SeatView. It never clicks, selects or books anything.
// No network requests: the only channels are our own extension ports and messages.

import { findSeatMapCanvases, watchLiveLayout } from '../../adapters/bms/live.ts';
import type { ParseOptions } from '../../adapters/bms/parse.ts';
import type { CanonicalLayout } from '../../core/schema.ts';
import { PORT_NAME, type ToBackground, type ToPanel, isToContent } from '../messages.ts';
import { readTicketCount } from '../../adapters/bms/tickets.ts';
import { HIGHLIGHT_CSS, Highlighter, visibleClip } from './highlight.ts';
import { saveSnapshot } from './snapshot-download.ts';

/** How often to check whether a seat map is on screen (cheap: canvas rects only). */
const PRESENCE_MS = 1500;
const HOST_ID = 'seatview-root';
/** After the map is zoomed, dragged or resized, wait this long before re-reading it. */
const MAP_SETTLE_MS = 450;

const CSS = `
:host { all: initial; }
.sv-open { position:fixed; right:20px; bottom:20px; z-index:2147483647; display:inline-flex; align-items:center; gap:8px;
  height:40px; padding:0 16px 0 14px; border:1px solid #2a2d34; border-radius:8px; background:#15171b; color:#ecebe8;
  font:600 13px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing:.01em; cursor:pointer;
  box-shadow:0 6px 20px rgba(0,0,0,.28), 0 1px 3px rgba(0,0,0,.2); transition:transform .12s, background .12s; }
.sv-open:hover { background:#1f2228; transform:translateY(-1px); }
.sv-open:focus-visible { outline:2px solid #86a8ff; outline-offset:2px; }
.sv-open svg { color:#e5b454; }
.sv-open[hidden] { display:none; }
.sv-layer { position:absolute; left:0; top:0; width:0; height:0; }
${HIGHLIGHT_CSS}
`;

const CUBE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 14 5v6l-6 3.2L2 11V5z"/><path d="M2 5l6 3.2L14 5M8 8.2v6"/></svg>';

/** False once the extension that injected this script was reloaded, updated or removed. */
function extensionAlive(): boolean {
  try {
    return typeof chrome !== 'undefined' && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

function main(): void {
  if (document.getElementById(HOST_ID)) return;
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial; position:absolute; left:0; top:0; width:0; height:0; z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sv-open';
  button.hidden = true;
  button.title = 'SeatView 3D: see this hall in 3D and find the best seats';
  button.innerHTML = CUBE;
  button.append('View in 3D');
  const layer = document.createElement('div');
  layer.className = 'sv-layer';
  root.append(style, layer, button);
  document.documentElement.append(host);

  button.addEventListener('click', () => {
    if (!extensionAlive()) return teardown();
    const msg: ToBackground = { type: 'open-panel' };
    try {
      void chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {
      teardown();
    }
  });

  let layout: CanonicalLayout | null = null;
  let parseOptions: ParseOptions = {};
  let live: ReturnType<typeof watchLiveLayout> | null = null;
  const ports = new Set<chrome.runtime.Port>();
  const send = (m: ToPanel) =>
    ports.forEach((p) => {
      try {
        p.postMessage(m);
      } catch {
        ports.delete(p); // the panel went away
      }
    });

  const highlighter = new Highlighter(
    layer,
    (ids) => {
      const stack = findSeatMapCanvases(document);
      const canvasEl = stack?.canvases[stack.canvases.length - 1];
      if (!stack || !canvasEl || !layout?.map) return null;
      const bookable = layout.seats.filter((s) => ids.includes(s.id) && (s.status === 'available' || s.status === 'selected'));
      const b = stack.box;
      return {
        boxes: bookable.flatMap((s) => (s.mapBox ? [s.mapBox] : [])),
        canvas: { left: b.left, top: b.top, width: b.width, height: b.height },
        map: { cssW: layout.map.cssW, cssH: layout.map.cssH },
        clip: visibleClip(canvasEl),
        canvasEl,
      };
    },
    (shown, total) => send({ type: 'highlight-status', shown, total }),
  );
  let raf = 0;
  const redraw = () => {
    if (raf || !highlighter.seatIds.length) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      highlighter.draw();
    });
  };
  window.addEventListener('scroll', redraw, { capture: true, passive: true });
  // Zooming, dragging or resizing the map (or any click that might) moves the seats: hide
  // outlines and re-read, so an outline is never left where the seat used to be.
  const moved = () => {
    if (!highlighter.seatIds.length || !live) return;
    highlighter.hideUntilFresh();
    live.forceRefresh(MAP_SETTLE_MS);
  };
  window.addEventListener('resize', moved, { passive: true });
  window.addEventListener('wheel', moved, { capture: true, passive: true });
  window.addEventListener('pointerdown', moved, { capture: true, passive: true });

  const startWatching = () => {
    if (live) return;
    live = watchLiveLayout(document, {
      excludeRoot: host,
      parseOptions,
      onResult: (r) => {
        if (r.ok) {
          layout = r.layout;
          send({ type: 'layout', layout: r.layout, warnings: r.warnings, tickets: readTicketCount(document, host) });
          highlighter.draw(true);
        } else send({ type: r.reason === 'screen-side-unknown' ? 'need-screen-side' : 'no-seats' });
      },
    });
  };
  const stopWatching = () => {
    live?.stop();
    live = null;
    highlighter.clear();
  };

  // After the extension is updated or reloaded, this old copy of the script stays in the
  // page but can no longer reach the extension ("Extension context invalidated"). Then it
  // removes itself; reloading the tab brings in the new copy.
  let presenceTimer = 0;
  function teardown(): void {
    window.clearInterval(presenceTimer);
    live?.stop();
    live = null;
    ports.clear();
    window.removeEventListener('scroll', redraw, { capture: true });
    window.removeEventListener('resize', moved);
    window.removeEventListener('wheel', moved, { capture: true });
    window.removeEventListener('pointerdown', moved, { capture: true });
    host.remove();
  }

  let present = false;
  const checkPresence = () => {
    if (!extensionAlive()) return teardown();
    const now = findSeatMapCanvases(document) !== null;
    if (now === present) return;
    present = now;
    button.hidden = !now;
    send({ type: 'seat-map', present: now });
    if (now) live?.setParseOptions(parseOptions); // re-send even if the map looks the same as before
    else highlighter.clear();
  };
  checkPresence();
  presenceTimer = window.setInterval(checkPresence, PRESENCE_MS);

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PORT_NAME) return;
    ports.add(port);
    port.postMessage({ type: 'seat-map', present } satisfies ToPanel);
    if (live && layout) port.postMessage({ type: 'layout', layout, warnings: [], tickets: readTicketCount(document, host) } satisfies ToPanel);
    startWatching();
    port.onMessage.addListener((msg: unknown) => {
      if (!isToContent(msg)) return;
      switch (msg.type) {
        case 'highlight':
          highlighter.show(msg.seatIds);
          break;
        case 'clear-highlight':
          highlighter.clear();
          break;
        case 'screen-side':
          parseOptions = { screenSide: msg.side };
          live?.setParseOptions(parseOptions);
          break;
        case 'save-snapshot':
          try {
            port.postMessage({ type: 'snapshot-saved', name: saveSnapshot(host, root) } satisfies ToPanel);
          } catch (err) {
            port.postMessage({ type: 'error', message: `Snapshot failed: ${err instanceof Error ? err.message : String(err)}` } satisfies ToPanel);
          }
          break;
      }
    });
    port.onDisconnect.addListener(() => {
      ports.delete(port);
      if (ports.size === 0) stopWatching();
    });
  });
}

main();
