// Text for the side panel lists. Pure TS.
import type { CanonicalLayout, CanonicalSeat } from '../core/schema.ts';

/** "J 11"; unread parts show as "?". */
export function seatLabel(s: Pick<CanonicalSeat, 'rowLabel' | 'seatNumber'>): string {
  return `${s.rowLabel || '?'} ${s.seatNumber || '?'}`;
}

/** "J 10–12" for seats in one row (in the order given); falls back to a list. */
export function blockLabel(seats: Pick<CanonicalSeat, 'rowLabel' | 'seatNumber'>[]): string {
  if (seats.length === 0) return '';
  if (seats.length === 1) return seatLabel(seats[0]!);
  const first = seats[0]!;
  const last = seats[seats.length - 1]!;
  const sameRow = seats.every((s) => s.rowLabel === first.rowLabel);
  if (sameRow) return `${first.rowLabel || '?'} ${first.seatNumber || '?'}–${last.seatNumber || '?'}`;
  return seats.map(seatLabel).join(', ');
}

export const percent = (p: number): string => `${Math.round(p * 100)}%`;

/** "164 of 312 seats free" (selected seats count as yours, not free). */
export function freeText(layout: Pick<CanonicalLayout, 'seats'>): string {
  const free = layout.seats.filter((s) => s.status === 'available').length;
  return `${free} of ${layout.seats.length} seats free`;
}

/** "21:04" in the user's locale. */
export function clockText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** "13 Dec 2026, 21:04" in the user's locale. */
export function dateTimeText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Share of unread seat numbers above which the panel asks for a report. */
export const UNREAD_NUMBER_SHARE = 0.05;

/** Which labels at this cinema weren't (fully) read: class names, row letters, seat numbers. */
export function readQuality(l: Pick<CanonicalLayout, 'areas' | 'rows' | 'seats'>): { ok: boolean; parts: string[] } {
  const parts: string[] = [];
  if (l.areas.some((a) => !a.name.trim() || a.name.includes('?')) || l.seats.some((s) => !s.areaName.trim())) parts.push('class name');
  if (l.rows.some((r) => !r.label || r.label.includes('?'))) parts.push('row letter');
  const unread = l.seats.filter((s) => !s.seatNumber || s.seatNumber.includes('?')).length;
  if (l.seats.length && unread / l.seats.length > UNREAD_NUMBER_SHARE) parts.push('seat number');
  return { ok: parts.length === 0, parts };
}
