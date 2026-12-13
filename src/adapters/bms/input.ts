// What the BookMyShow parser reads: the composited seat-map canvas image plus a few DOM
// facts (legend swatches, short page texts). Built from a probe snapshot (tests) or from
// the live page (live.ts). Pure TS.

import type { Raster } from './raster.ts';

export interface LegendEntry {
  /** "Available", "Sold", "Bestseller", "Selected" as shown. */
  text: string;
  /** Swatch computed styles, if a swatch element was found. */
  background?: string;
  border?: string;
  borderStyle?: string;
}

export interface BmsPageInput {
  capturedAt: string;
  canvas: {
    /** Seat-map stage size in CSS px. */
    cssW: number;
    cssH: number;
    /** Backing pixels per CSS px. */
    scale: number;
    image: Raster;
  };
  legend: LegendEntry[];
  /** Short visible page texts in DOM order, with their parent tag. */
  pageTexts: { text: string; tag: string }[];
}

/** Minimal shape of a probe v3 snapshot that this module needs. */
export interface ProbeSnapshotLike {
  schema: string;
  capturedAt: string;
  canvasStacks: {
    box: { w: number; h: number };
    pixels: { status: string; scaleX: number; pngDataUrl: string } | null;
  }[];
  legend: { text: string; swatch: { style: { backgroundColor: string; borderColor: string; borderStyle: string } } | null }[];
  pageTexts: { text: string; parentTag: string }[];
}

/** The largest stack with readable pixels is the seat map (the minimap is 250 × 250). */
export function seatMapStack<T extends ProbeSnapshotLike['canvasStacks'][number]>(stacks: T[]): T | null {
  const ok = stacks.filter((k) => k.pixels?.status === 'ok');
  return ok.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0] ?? null;
}

export function inputFromSnapshot(snap: ProbeSnapshotLike, decodePng: (dataUrl: string) => Raster): BmsPageInput {
  const stack = seatMapStack(snap.canvasStacks);
  if (!stack || !stack.pixels) throw new Error('snapshot has no readable seat-map canvas');
  return {
    capturedAt: snap.capturedAt,
    canvas: {
      cssW: stack.box.w,
      cssH: stack.box.h,
      scale: stack.pixels.scaleX,
      image: decodePng(stack.pixels.pngDataUrl),
    },
    legend: snap.legend.map((l) => ({
      text: l.text,
      ...(l.swatch
        ? {
            background: l.swatch.style.backgroundColor,
            border: l.swatch.style.borderColor,
            borderStyle: l.swatch.style.borderStyle,
          }
        : {}),
    })),
    pageTexts: snap.pageTexts.map((t) => ({ text: t.text, tag: t.parentTag })),
  };
}
