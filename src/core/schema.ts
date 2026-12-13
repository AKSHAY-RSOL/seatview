// Canonical layout schema. FROZEN at the end of Phase 0 (see docs/PHASE0_FINDINGS.md,
// "Schema changes"). Pure TS: no DOM, no chrome.

import { z } from 'zod';

export const ProvenanceSchema = z.enum(['bms', 'standard', 'assumption', 'user']);
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** A value plus where it came from. `standard` values must carry a citation. */
export const sourced = <T extends z.ZodType>(value: T) =>
  z
    .object({ value, source: ProvenanceSchema, citation: z.string().optional() })
    .refine((s) => s.source !== 'standard' || !!s.citation, {
      message: 'standard values need a citation',
    });

/**
 * `selected`: the user's own current pick in BookMyShow (legend "Selected"). Ranking treats
 * it as available. `blocked` has not been seen on BookMyShow yet; kept for other sources.
 */
export const SeatStatusSchema = z.enum(['available', 'sold', 'selected', 'blocked', 'unknown']);
export type SeatStatus = z.infer<typeof SeatStatusSchema>;

/** Axis-aligned box in CSS px, relative to the top-left of the seat-map canvas. */
export const MapBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type MapBox = z.infer<typeof MapBoxSchema>;

export const CanonicalSeatSchema = z.object({
  /** Stable within a layout: "<rowLabel>-<seatNumber>", e.g. "K-12". */
  id: z.string().min(1),
  /** As printed in the row-letter strip; "" if it could not be read. */
  rowLabel: z.string(),
  /** As printed on the seat; "" if it could not be read. */
  seatNumber: z.string(),
  /** Lowest glyph-match score behind rowLabel and seatNumber (0..1). Absent in shared
   *  snapshots (Phase 5), which carry only the seat layout. */
  readConfidence: z.number().min(0).max(1).optional(),
  /** Integer column on the map's seat lattice; empty columns (aisles) are preserved. */
  gridCol: z.number().int().nonnegative(),
  /** Row ordinal, 0 = row nearest the screen. No gaps: see `rows[].gapInFront`. */
  gridRow: z.number().int().nonnegative(),
  status: SeatStatusSchema,
  /** BookMyShow marks some bookable seats "Bestseller" (yellow ring). Status stays available. */
  bestseller: z.boolean().optional(),
  /** Area header the row sits under, e.g. "RECLINERS", "GOLD", "EXECUTIVE". */
  areaName: z.string(),
  /** INR, from the area header, if it could be read. */
  price: z.number().nonnegative().optional(),
  /** Where the seat is drawn; used to outline it over the canvas (replaces domRef).
   *  Absent in shared snapshots: there is no BookMyShow page to outline on. */
  mapBox: MapBoxSchema.optional(),
});
export type CanonicalSeat = z.infer<typeof CanonicalSeatSchema>;

/** What separates a row from the next row towards the screen. */
export const RowGapSchema = z.object({
  /** cross-aisle: whole empty lattice rows inside an area. area-break: a new area header. */
  kind: z.enum(['none', 'cross-aisle', 'area-break']),
  /** Empty lattice rows in the 2D map (fractional across area breaks). Not to scale. */
  emptyRows: z.number().nonnegative(),
});
export type RowGap = z.infer<typeof RowGapSchema>;

export const CanonicalRowSchema = z.object({
  gridRow: z.number().int().nonnegative(),
  label: z.string(),
  areaName: z.string(),
  /** Gap between this row and the row in front of it (nearer the screen). */
  gapInFront: RowGapSchema,
});
export type CanonicalRow = z.infer<typeof CanonicalRowSchema>;

export const CanonicalLayoutSchema = z.object({
  source: z.enum(['bms', 'district']),
  capturedAt: z.iso.datetime(),
  venueName: z.string().optional(),
  /** Not shown on BookMyShow's seat page so far; kept for other sources. */
  screenName: z.string().optional(),
  /** Exactly as shown, e.g. ["4K ATMOS"] or ["HDR By Barco"]. */
  formatTags: z.array(z.string()),
  /** Where the screen is drawn in the 2D map. */
  screenSide: sourced(z.enum(['top', 'bottom'])),
  areas: z.array(
    z.object({
      name: z.string(),
      price: z.number().nonnegative().optional(),
      gridRows: z.array(z.number().int().nonnegative()),
    }),
  ),
  rows: z.array(CanonicalRowSchema),
  seats: z.array(CanonicalSeatSchema),
  /** Lattice columns, including empty aisle columns. */
  gridCols: z.number().int().positive(),
  /** Number of seat rows (no gap rows). */
  gridRows: z.number().int().positive(),
  /** How the map was drawn; needed to place the highlight outline. */
  /** Absent in shared snapshots (only needed for outlining on the live page). */
  map: z.object({
    /** Size of the seat-map canvas in CSS px. */
    cssW: z.number().positive(),
    cssH: z.number().positive(),
    /** Canvas backing pixels per CSS px. */
    scale: z.number().positive(),
  }).optional(),
  /** Poster image on the page, used as the screen texture. Not present on BMS so far. */
  posterUrl: z.string().optional(),
});
export type CanonicalLayout = z.infer<typeof CanonicalLayoutSchema>;
