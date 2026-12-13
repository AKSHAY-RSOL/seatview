// Seat classes (BookMyShow areas such as EXECUTIVE, GOLD, RECLINERS) and their leather
// colours. The class and its price come from the page (provenance `bms`); the colour is a
// display choice: cheapest class first in the palette, so the same tier always looks the
// same. Pure TS.

import type { CanonicalLayout } from '../core/schema.ts';

export interface ClassColour {
  /** Leather base colour used in the 3D scene (multiplied by the lighting). */
  leather: string;
  /** Lighter rendition of the same hue for flat UI swatches. */
  swatch: string;
}

/** Cheapest → most expensive. Avoids gold (Bestseller) and green (your selection). */
export const CLASS_PALETTE: readonly ClassColour[] = [
  { leather: '#7a1d26', swatch: '#b0414c' }, // oxblood
  { leather: '#1f3a66', swatch: '#4a72b0' }, // navy
  { leather: '#4b2550', swatch: '#8a5a92' }, // aubergine
  { leather: '#174a48', swatch: '#3c8a85' }, // deep teal
  { leather: '#33363d', swatch: '#7b808a' }, // charcoal
];

export interface SeatClass {
  name: string;
  /** INR from the area header, if it could be read. */
  price?: number;
  /** 0 = cheapest (or nearest the screen when prices are unknown). */
  tier: number;
  colour: ClassColour;
}

/** Classes in tier order. Known prices sort ascending; unknown prices follow, front to back. */
export function seatClasses(layout: Pick<CanonicalLayout, 'areas' | 'seats'>): SeatClass[] {
  const names = layout.areas.length ? layout.areas.map((a) => a.name) : [...new Set(layout.seats.map((s) => s.areaName))];
  const priceOf = (name: string): number | undefined => {
    const a = layout.areas.find((x) => x.name === name);
    return a?.price ?? layout.seats.find((s) => s.areaName === name && s.price !== undefined)?.price;
  };
  const frontRow = (name: string): number => {
    const rows = layout.areas.find((a) => a.name === name)?.gridRows ?? layout.seats.filter((s) => s.areaName === name).map((s) => s.gridRow);
    return rows.length ? Math.min(...rows) : Number.POSITIVE_INFINITY;
  };
  const unique = [...new Set(names)];
  const sorted = unique
    .map((name) => ({ name, price: priceOf(name), front: frontRow(name) }))
    .sort((a, b) => {
      if (a.price !== undefined && b.price !== undefined && a.price !== b.price) return a.price - b.price;
      if ((a.price === undefined) !== (b.price === undefined)) return a.price === undefined ? 1 : -1;
      return a.front - b.front;
    });
  return sorted.map((c, tier) => ({
    name: c.name,
    ...(c.price !== undefined ? { price: c.price } : {}),
    tier,
    colour: CLASS_PALETTE[tier % CLASS_PALETTE.length]!,
  }));
}

/** "EXECUTIVE" → "Executive", "4K RECLINER" stays readable; "" → "Unnamed area". */
export function className(name: string): string {
  if (!name.trim()) return 'Unnamed area';
  return name
    .toLowerCase()
    .split(/(\s+)/)
    .map((w) => (/^\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('');
}

/** ₹ with Indian digit grouping, no decimals for whole rupees. */
export function formatPrice(inr: number): string {
  return `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** True if the class name was read in full (no "?" and not empty). */
export const nameReadable = (name: string): boolean => !!name.trim() && !name.includes('?');

/** Name to show for a class. If any letter of it couldn't be read, it is not shown half-read:
 *  the class is called by its price instead ("₹350 class"), or "Unlabelled seats". */
export function classLabel(c: { name: string; price?: number }): string {
  if (nameReadable(c.name)) return className(c.name);
  return c.price !== undefined ? `${formatPrice(c.price)} class` : 'Unlabelled seats';
}

/** "Executive · ₹295", "₹350 class", "Unlabelled seats · price not read". */
export function classLine(c: { name: string; price?: number }): string {
  const label = classLabel(c);
  if (!nameReadable(c.name) && c.price !== undefined) return label;
  return `${label} · ${c.price !== undefined ? formatPrice(c.price) : 'price not read'}`;
}
