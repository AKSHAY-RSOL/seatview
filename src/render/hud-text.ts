// HUD wording. Every geometry number is shown as a median with its 10th–90th percentile
// band (docs/RULES.md rule 4), and labelled as estimated. Pure TS.

import { PRIORS, STANDARDS } from '../core/priors.ts';
import type { Band, SeatStats } from '../core/ranking.ts';

const r0 = (v: number): string => String(Math.round(v));

export function screenFillText(b: Band): string {
  return `Screen fills about ${r0(b.p50)}° of your view (${r0(b.p10)}–${r0(b.p90)}°)`;
}

export function distanceText(b: Band): string {
  return `About ${r0(b.p50)} m from the screen (${r0(b.p10)}–${r0(b.p90)} m)`;
}

export function upwardText(b: Band): string {
  return `Upward angle to the screen top: ${r0(b.p50)}° (${r0(b.p10)}–${r0(b.p90)}°)`;
}

export function confidenceChip(s: Pick<SeatStats, 'robust' | 'pTop5'>): { text: string; robust: boolean; title: string } {
  const pct = Math.round(s.pTop5 * 100);
  return s.robust
    ? { text: 'Robust pick', robust: true, title: `In the top 5 in ${pct}% of the plausible hall sizes` }
    : { text: 'Depends on hall size', robust: false, title: `In the top 5 in only ${pct}% of the plausible hall sizes` };
}

export interface MetricRow {
  label: string;
  value: string;
  range: string;
  title: string;
}

/** The POV card's three measurements: median, then the 10th–90th percentile range. */
export function metricRows(s: Pick<SeatStats, 'thetaDeg' | 'distance' | 'upwardDeg'>): MetricRow[] {
  const band = (b: Band, unit: string) => `${r0(b.p10)}–${r0(b.p90)}${unit}`;
  return [
    { label: 'Screen fills', value: `${r0(s.thetaDeg.p50)}°`, range: band(s.thetaDeg, '°'), title: 'Horizontal angle the screen takes up in your view' },
    { label: 'Distance', value: `${r0(s.distance.p50)} m`, range: band(s.distance, ' m'), title: 'From your eyes to the centre of the screen' },
    { label: 'Look-up angle', value: `${r0(s.upwardDeg.p50)}°`, range: band(s.upwardDeg, '°'), title: 'From your eyes to the top of the screen' },
  ];
}

export interface InfoSection {
  title: string;
  items: string[];
}

/** The "i" panel: which values come from BookMyShow, which from standards, which are estimates. */
export function provenanceInfo(): InfoSection[] {
  const priors = Object.values(PRIORS);
  return [
    {
      title: 'From BookMyShow (this page)',
      items: [
        'Which seats exist, their rows, columns, aisles and areas',
        'Which seats are available, sold, selected or Bestseller',
        'Seat numbers, row letters, area names and prices',
        'Which side the screen is drawn on',
      ],
    },
    {
      title: 'From cinema design standards',
      items: [
        ...priors.filter((p) => p.source === 'standard').map((p) => `${p.label}: ${p.citation}`),
        ...Object.values(STANDARDS).map((s) => s.citation),
      ],
    },
    {
      title: 'Estimated (no source; shown as ranges)',
      items: priors.filter((p) => p.source === 'assumption').map((p) => `${p.label}: ${p.min}–${p.max} ${p.unit}`),
    },
    {
      title: 'Why ranges',
      items: [
        'The BookMyShow map is not to scale, so the hall’s real size is unknown. SeatView tries 512 plausible halls and shows the middle value and the 10th–90th percentile.',
        'Sightline effects apply only if the seat in front of you is taken.',
      ],
    },
  ];
}
