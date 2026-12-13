// Structural helpers over a CanonicalLayout. Pure TS.

import type { CanonicalLayout } from './schema.ts';

/**
 * A lattice column is an aisle column if, among the rows whose seats extend past it on both
 * sides, more than half leave it empty. Columns outside a row's extent (a narrower front
 * row, the edge of the hall) don't count, and one back row with seats across the aisle
 * (Prasads row A) doesn't hide the aisle.
 */
export function aisleColumns(layout: Pick<CanonicalLayout, 'seats' | 'gridCols' | 'gridRows'>): boolean[] {
  const byRow = new Map<number, Set<number>>();
  for (const s of layout.seats) {
    let cols = byRow.get(s.gridRow);
    if (!cols) byRow.set(s.gridRow, (cols = new Set()));
    cols.add(s.gridCol);
  }
  const spans = [...byRow.values()].map((cols) => ({ cols, min: Math.min(...cols), max: Math.max(...cols) }));
  return Array.from({ length: layout.gridCols }, (_, c) => {
    const spanning = spans.filter((r) => r.min < c && c < r.max);
    const empty = spanning.filter((r) => !r.cols.has(c)).length;
    return spanning.length > 0 && empty > spanning.length / 2;
  });
}

/** Runs of consecutive aisle columns, as [first, last] column pairs. */
export function aisleRuns(layout: Pick<CanonicalLayout, 'seats' | 'gridCols' | 'gridRows'>): [number, number][] {
  const cols = aisleColumns(layout);
  const runs: [number, number][] = [];
  cols.forEach((isAisle, c) => {
    if (!isAisle) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === c - 1) last[1] = c;
    else runs.push([c, c]);
  });
  return runs;
}
