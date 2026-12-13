// Messages between the content script (BookMyShow tab), the side panel and the service
// worker. Only our own extension parts talk over these channels.
import type { CanonicalLayout } from '../core/schema.ts';

export const PORT_NAME = 'seatview';

/** Content script → side panel. */
export type ToPanel =
  | { type: 'seat-map'; present: boolean }
  | { type: 'layout'; layout: CanonicalLayout; warnings: string[]; tickets: number | null }
  | { type: 'highlight-status'; shown: number; total: number }
  | { type: 'need-screen-side' }
  | { type: 'no-seats' }
  | { type: 'snapshot-saved'; name: string }
  | { type: 'error'; message: string };

/** Side panel → content script. Highlight only: the content script never clicks. */
export type ToContent =
  | { type: 'highlight'; seatIds: string[] }
  | { type: 'clear-highlight' }
  | { type: 'screen-side'; side: 'top' | 'bottom' }
  | { type: 'save-snapshot' };

/** Content script → service worker (the user clicked "View in 3D"). */
export type ToBackground = { type: 'open-panel' };

const TO_CONTENT = new Set(['highlight', 'clear-highlight', 'screen-side', 'save-snapshot']);
const TO_PANEL = new Set(['seat-map', 'layout', 'highlight-status', 'need-screen-side', 'no-seats', 'snapshot-saved', 'error']);

export function isToContent(m: unknown): m is ToContent {
  if (!m || typeof m !== 'object' || !TO_CONTENT.has((m as { type?: string }).type ?? '')) return false;
  const x = m as Record<string, unknown>;
  if (x.type === 'highlight') return Array.isArray(x.seatIds) && x.seatIds.every((id) => typeof id === 'string');
  if (x.type === 'screen-side') return x.side === 'top' || x.side === 'bottom';
  return true;
}

export function isToPanel(m: unknown): m is ToPanel {
  return !!m && typeof m === 'object' && TO_PANEL.has((m as { type?: string }).type ?? '');
}

export const isOpenPanel = (m: unknown): m is ToBackground => !!m && typeof m === 'object' && (m as { type?: string }).type === 'open-panel';
