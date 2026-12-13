// Side panel: connects to the content script in the active BookMyShow tab and feeds the
// panel UI. Settings live in chrome.storage.local. No network requests.
import { CanonicalLayoutSchema } from '../../core/schema.ts';
import { configuredViewerUrl } from '../../share/config.ts';
import { PanelApp } from '../../ui/panel.ts';
import { PORT_NAME, type ToContent, isToPanel } from '../messages.ts';

const BMS_URL = /^https:\/\/in\.bookmyshow\.com\//;
/** After the page reloads, try to reconnect this often (content script restarting). */
const RECONNECT_MS = 800;
const RECONNECT_TRIES = 5;
const SETTINGS_KEY = 'settings';

let port: chrome.runtime.Port | null = null;
let tabId: number | null = null;
let hasLayout = false;

const send = (m: ToContent) => port?.postMessage(m);

const app = new PanelApp(document.querySelector<HTMLElement>('#app')!, {
  store: {
    load: async () => (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY],
    save: (s) => chrome.storage.local.set({ [SETTINGS_KEY]: s }),
  },
  highlight: (seatIds) => send({ type: 'highlight', seatIds }),
  answerScreenSide: (side) => send({ type: 'screen-side', side }),
  saveSnapshot: () => send({ type: 'save-snapshot' }),
  shareBase: configuredViewerUrl() || chrome.runtime.getURL('src/viewer/index.html'),
});

function disconnect(): void {
  if (!port) return;
  const p = port;
  port = null;
  p.postMessage({ type: 'clear-highlight' } satisfies ToContent);
  p.disconnect();
}

async function connectActive(tries = 0): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  disconnect();
  hasLayout = false;
  tabId = tab?.id ?? null;
  // Without the "tabs" permission, url is only visible for BookMyShow tabs (our host permission).
  if (tabId === null || !tab?.url || !BMS_URL.test(tab.url)) {
    app.setState({ kind: 'not-bms' });
    return;
  }
  if (tries === 0) app.setState({ kind: 'connecting' });
  let heard = false;
  const p = chrome.tabs.connect(tabId, { name: PORT_NAME });
  port = p;
  p.onMessage.addListener((msg: unknown) => {
    heard = true;
    if (!isToPanel(msg)) return;
    switch (msg.type) {
      case 'seat-map':
        if (!msg.present) app.setState({ kind: 'waiting' });
        else if (!hasLayout) app.setState({ kind: 'connecting' });
        break;
      case 'layout': {
        const parsed = CanonicalLayoutSchema.safeParse(msg.layout);
        if (!parsed.success) {
          app.setState({ kind: 'error', message: 'The seat map could not be read correctly.' });
          break;
        }
        hasLayout = true;
        app.setLayout(parsed.data, { tickets: msg.tickets, warnings: msg.warnings });
        break;
      }
      case 'need-screen-side':
        app.setState({ kind: 'screen-side' });
        break;
      case 'no-seats':
        app.setState({ kind: 'no-seats' });
        break;
      case 'highlight-status':
        app.setHighlightStatus(msg.shown, msg.total);
        break;
      case 'snapshot-saved':
        break;
      case 'error':
        console.warn('[SeatView]', msg.message);
        break;
    }
  });
  p.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // "Receiving end does not exist" when no content script
    if (port !== p) return;
    port = null;
    if (!heard) {
      if (tries < RECONNECT_TRIES) window.setTimeout(() => void connectActive(tries + 1), RECONNECT_MS);
      else app.setState({ kind: 'reload' });
      return;
    }
    // The page reloaded or navigated: the content script will be back shortly.
    window.setTimeout(() => void connectActive(1), RECONNECT_MS);
  });
}

chrome.tabs.onActivated.addListener(() => void connectActive());
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === tabId && info.status === 'complete' && !port) void connectActive();
});

void app.init().then(() => connectActive());
