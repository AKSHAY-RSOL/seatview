// Synthetic layouts with known structure, for golden tests and benchmarks.
import type { CanonicalLayout, CanonicalSeat, SeatStatus } from '../../src/core/schema.ts';

export interface SynthOptions {
  rows: number;
  cols: number;
  /** Lattice columns left empty in every row (aisles). */
  aisleCols?: number[];
  /** Rows (gridRow) whose area is a recliner area. */
  reclinerRows?: number[];
  /** gridRow values that have a cross-aisle in front of them. */
  crossAisleRows?: number[];
  status?: (row: number, col: number) => SeatStatus;
  formatTags?: string[];
}

export function syntheticLayout(o: SynthOptions): CanonicalLayout {
  const aisles = new Set(o.aisleCols ?? []);
  const gridCols = o.cols + aisles.size;
  const seats: CanonicalSeat[] = [];
  const letter = (r: number): string => String.fromCharCode(65 + r);
  const area = (r: number): string => ((o.reclinerRows ?? []).includes(r) ? 'RECLINERS' : 'GOLD');
  for (let r = 0; r < o.rows; r++) {
    let n = 1;
    for (let c = 0; c < gridCols; c++) {
      if (aisles.has(c)) continue;
      seats.push({
        id: `${letter(r)}-${n}`,
        rowLabel: letter(r),
        seatNumber: String(n),
        readConfidence: 1,
        gridCol: c,
        gridRow: r,
        status: o.status ? o.status(r, c) : 'available',
        areaName: area(r),
        mapBox: { x: c * 28, y: (o.rows - r) * 27, w: 22, h: 22 },
      });
      n++;
    }
  }
  const areaNames = [...new Set(Array.from({ length: o.rows }, (_, r) => area(r)))];
  return {
    source: 'bms',
    capturedAt: '2026-12-13T00:00:00.000Z',
    formatTags: o.formatTags ?? [],
    screenSide: { value: 'bottom', source: 'bms' },
    areas: areaNames.map((name) => ({ name, gridRows: Array.from({ length: o.rows }, (_, r) => r).filter((r) => area(r) === name) })),
    rows: Array.from({ length: o.rows }, (_, r) => ({
      gridRow: r,
      label: letter(r),
      areaName: area(r),
      gapInFront: (o.crossAisleRows ?? []).includes(r) ? { kind: 'cross-aisle' as const, emptyRows: 1 } : r > 0 && area(r) !== area(r - 1) ? { kind: 'area-break' as const, emptyRows: 1 } : { kind: 'none' as const, emptyRows: 0 },
    })),
    seats,
    gridCols,
    gridRows: o.rows,
    map: { cssW: 1208, cssH: 737, scale: 1.349 },
  };
}
