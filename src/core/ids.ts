// Seat ids, shared by the BookMyShow parser and the share-link decoder so both give the
// same id to the same seat. Pure TS.

/** "<row>-<number>", e.g. "K-12"; unread parts fall back to the lattice position. A clash
 *  (two seats reading the same) gets "~<column>" appended. `used` is updated. */
export function seatId(rowLabel: string, seatNumber: string, gridRow: number, gridCol: number, used: Set<string>): string {
  let id = `${rowLabel || `row${gridRow}`}-${seatNumber || `col${gridCol}`}`;
  if (used.has(id)) id = `${id}~${gridCol}`;
  used.add(id);
  return id;
}
