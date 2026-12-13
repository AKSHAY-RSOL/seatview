// Shape of the Phase 0 probe snapshot JSON. Raw evidence for writing the BMS adapter;
// not the CanonicalLayout. Bump PROBE_SCHEMA when the shape changes.

import type { Box, Redactions } from './heuristics';
import type { CanvasPixels } from './pixels';

export const PROBE_SCHEMA = 'seatview-probe/3';

export type SeatMapKind = 'dom' | 'svg' | 'canvas' | 'not-found';

export interface StyleInfo {
  backgroundColor: string;
  backgroundImage: string;
  color: string;
  opacity: string;
  borderColor: string;
  borderStyle: string;
  borderWidth: string;
  borderRadius: string;
  boxShadow: string;
  cursor: string;
  pointerEvents: string;
  visibility: string;
  filter: string;
  fill: string;
  stroke: string;
}

export interface ElementInfo {
  tag: string;
  ns: 'html' | 'svg' | 'other';
  id?: string;
  classes: string[];
  /** data-*, aria-*, role, tabindex, disabled, title, alt, type, href, src, name; scrubbed. */
  attrs: Record<string, string>;
  /** Own visible text, trimmed, max 40 chars. */
  text: string;
  box: Box;
  style: StyleInfo;
}

export interface SeatCandidate extends ElementInfo {
  /** Matches data-sv-idx on the element inside container.outerHTML. */
  idx: number;
  /** Child-index path from the container, e.g. [3, 0, 12]. Usable as a domRef later. */
  path: number[];
  /** True if it belongs to the dominant same-size grid group. */
  inMainGroup: boolean;
  /** visibility:hidden or opacity 0, but laid out: likely a gap/aisle placeholder cell. */
  hidden: boolean;
  /** First descendants in document order (max 4): inner spans, icons, SVG shapes. */
  layers: ElementInfo[];
  /** Distinct fill/stroke colours of SVG shapes inside the element (status is often here). */
  svgPaints: string[];
  parent: { tag: string; classes: string[]; attrs: Record<string, string> } | null;
  childElementCount: number;
}

export interface ShallowInfo {
  tag: string;
  id?: string;
  classes: string[];
  attrs: Record<string, string>;
}

export interface TextLabel {
  text: string;
  box: Box;
  parentTag: string;
  parentClasses: string[];
  fontSize: string;
  fontWeight: string;
  color: string;
  hints: {
    screenLabel: boolean;
    formatTags: string[];
    showTime: boolean;
    price: boolean;
    audi: boolean;
    date: boolean;
    legend: boolean;
  };
}

export interface BucketSummary {
  sizeKey: string;
  count: number;
  rows: number;
  cols: number;
  rowConsistency: number;
  score: number;
  tagCounts: Record<string, number>;
}

export interface ProbeSnapshot {
  schema: typeof PROBE_SCHEMA;
  capturedAt: string;
  extensionVersion: string;
  page: {
    origin: string;
    /** Path only. Query string and fragment are never stored. */
    pathname: string;
    title: string;
    viewport: { w: number; h: number };
    scroll: { x: number; y: number };
    devicePixelRatio: number;
    elementCount: number;
  };
  detection: {
    seatMapKind: SeatMapKind;
    mainGroup: BucketSummary | null;
    /** Top size buckets that were considered, best first. */
    buckets: BucketSummary[];
    screenLabelSide: 'above' | 'below' | 'unknown';
    notes: string[];
  };
  container: {
    tag: string;
    id?: string;
    classes: string[];
    box: Box;
    /** Child-index path from <body>. */
    pathFromBody: number[];
    transform: string;
    scroll: { scrollW: number; scrollH: number; clientW: number; clientH: number };
    /** Sanitised: no scripts, iframes, comments, form values or handlers; PII scrubbed. */
    outerHTML: string;
    outerHTMLBytes: number;
    truncated: boolean;
  } | null;
  candidates: SeatCandidate[];
  candidatesTruncated: boolean;
  /** Candidates grouped by computed style + classes: a first guess at status classes. */
  styleClusters: { signature: string; count: number; exampleIdx: number }[];
  /** Every text label inside the container. */
  textLabels: TextLabel[];
  /** Elements anywhere on the page whose own text or alt mentions the screen. */
  screenLabels: (TextLabel & { source: 'text' | 'img-alt' | 'img-src' })[];
  /** Short visible texts outside the container: headings, bold/large text, or metadata-like. */
  pageTexts: TextLabel[];
  images: { src: string; alt: string; box: Box; naturalW: number; naturalH: number }[];
  canvases: {
    box: Box;
    widthAttr: number;
    heightAttr: number;
    inContainer: boolean;
    large: boolean;
    self: ShallowInfo;
    fallbackChildren: number;
    fallbackText: string;
    /** Nearest first. Canvas libraries (Konva, Fabric, Pixi) leave telling class names. */
    ancestors: ShallowInfo[];
    /** Other canvases in the same parent: stacked layers. */
    siblingsAtSameBox: number;
  }[];
  /**
   * Canvases that share a parent and a box, drawn as one picture. Pixels are read only for
   * large stacks that are on screen (never off-screen canvases such as QR codes).
   */
  canvasStacks: { box: Box; canvasIdx: number[]; onScreen: boolean; pixels: CanvasPixels | null }[];
  /** DOM legend entries ("Available", "Sold", ...) with the swatch next to each. */
  legend: { text: string; box: Box; swatch: (ElementInfo & { svgPaints: string[] }) | null }[];
  /** Does the page expose seats to screen readers (roles, aria-labels, live regions)? */
  a11y: {
    roleCounts: Record<string, number>;
    ariaLabelled: number;
    liveRegions: number;
    samples: { tag: string; role: string; ariaLabel: string }[];
  };
  largeIframes: { origin: string; box: Box }[];
  openShadowRoots: number;
  privacy: {
    redactions: Redactions;
    skippedSensitiveTexts: number;
    notice: string;
  };
}
