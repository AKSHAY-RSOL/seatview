// Ticket count as BookMyShow shows it next to the show details ("2 Tickets"). Read from the
// page text only; it becomes the default "seats together". Never guessed: no match, no count.

/** "2 Tickets", "1 Ticket" (whole text of one element). */
export const TICKETS_RE = /^\s*(\d{1,2})\s+tickets?\s*$/i;
/** BookMyShow lets you book at most 10 seats at once; ignore anything outside 1..10. */
export const MAX_TICKETS = 10;

export function ticketCountFromText(text: string): number | null {
  const m = TICKETS_RE.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= MAX_TICKETS ? n : null;
}

/** First visible element on the page whose own text is a ticket count. */
export function readTicketCount(doc: Document, excludeRoot: Element | null): number | null {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || (excludeRoot && excludeRoot.contains(el))) continue;
    const n = ticketCountFromText(el.textContent ?? '');
    if (n === null) continue;
    if (el.getClientRects().length === 0) continue; // hidden
    return n;
  }
  return null;
}
