// Service worker: opens the side panel from the toolbar icon or the page's "View in 3D"
// button. Holds no data and makes no network requests.
import { isOpenPanel } from './messages.ts';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((e: unknown) => console.error('[SeatView]', e));

chrome.runtime.onMessage.addListener((msg: unknown, sender) => {
  // open() needs the user's click, so call it straight away (no awaits before it).
  if (isOpenPanel(msg) && sender.tab?.id !== undefined) {
    chrome.sidePanel.open({ tabId: sender.tab.id }).catch((e: unknown) => console.error('[SeatView]', e));
  }
});
