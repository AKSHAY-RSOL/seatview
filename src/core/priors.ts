// Every theatre-geometry number SeatView uses, with its range and where it comes from.
// The BookMyShow map gives only topology (docs/PHASE0_FINDINGS.md §6-7), so all metric
// values are priors: `standard` (a published design standard or guideline, cited) or
// `assumption` (no source; always a range; the UI says "estimated").
// Mirrored in docs/ASSUMPTIONS.md. Pure TS.

export type PriorSource = 'standard' | 'assumption';

export interface Prior {
  key: string;
  label: string;
  min: number;
  max: number;
  unit: 'm' | 'deg' | '×W' | 'seats';
  source: PriorSource;
  citation: string;
  /** Anything a reader should know: which end of the range is sourced, what we changed. */
  note?: string;
}

const INCH = 0.0254;

const EG18 = 'SMPTE EG 18-1994, Design of Effective Cine Theaters (withdrawn 2003)';
const UNIC = 'R. Gjestland, How to design a cinema auditorium, 2nd ed., UNIC';
const THX = 'THX, "What is THX certified screen placement?" (thx.com)';
const DOLBY = 'Dolby Atmos Specifications (professional.dolby.com)';

export const PRIORS = {
  eyeHeight: {
    key: 'eyeHeight',
    label: 'Seated eye height above the row floor',
    min: 44 * INCH,
    max: 1.2,
    unit: 'm',
    source: 'standard',
    citation: `${EG18} §5: "K = 3 ft 8 in typically"; ${UNIC} §4.7: "1200 mm as reference height from floor to eye"`,
  },
  sightlineClearance: {
    key: 'sightlineClearance',
    label: 'Design sightline clearance c (over the eye of the person in front)',
    min: 0.12,
    max: 10 * INCH,
    unit: 'm',
    source: 'standard',
    citation: `${EG18} §5: "c = 9 in to 10 in … not less than 7 in"; ${UNIC} §4.7: good ≥ 200 mm, acceptable 150–200, poor 120–150, unacceptable < 120`,
    note: 'Range runs from UNIC "poor" (120 mm) to EG 18 recommended (10 in): we do not know how well a given hall was built.',
  },
  backRowAngle: {
    key: 'backRowAngle',
    label: 'Horizontal angle the screen fills from the back row',
    min: 30,
    max: 36,
    unit: 'deg',
    source: 'standard',
    citation: `${EG18} summary 1: "approximately 30° of his horizontal field of vision"; ${THX}: 36° from the farthest seat`,
    note: 'The often-quoted "40° ideal" appears only in secondary sources, so it is not used as a bound.',
  },
  rowPitchStandard: {
    key: 'rowPitchStandard',
    label: 'Row pitch, standard seats (back to back)',
    min: 36 * INCH,
    max: 1.2,
    unit: 'm',
    source: 'standard',
    citation: `${EG18} §5: "not less than 30 in back-to-back with 36 in to 40 in providing greater comfort"; ${UNIC} §5.1: "1200 mm or more for good leg room"`,
  },
  rowPitchRecliner: {
    key: 'rowPitchRecliner',
    label: 'Row pitch, recliner areas',
    min: 1.4,
    max: 2.0,
    unit: 'm',
    source: 'assumption',
    citation: `${UNIC} §5.1.1–5.2.1: recliner depth 900–1400 mm at rest, escape width 400–450 mm; drawing of a recliner row at 1800 mm`,
    note: 'Derived from seat depth + escape width, not stated as a row pitch, so kept as an assumption.',
  },
  seatWidthStandard: {
    key: 'seatWidthStandard',
    label: 'Seat width centre to centre, standard seats',
    min: 0.5,
    max: 0.6,
    unit: 'm',
    source: 'assumption',
    citation: `${EG18} §5: "not less than 19 in with 20 in to 21 in providing greater comfort"; ${UNIC} §5.2.2: 500–750 mm (shared armrests)`,
    note: 'Narrowed from the sourced 0.48–0.75 m to what multiplex seats typically are; the narrowing is our assumption.',
  },
  seatWidthRecliner: {
    key: 'seatWidthRecliner',
    label: 'Seat width centre to centre, recliners',
    min: 0.65,
    max: 0.9,
    unit: 'm',
    source: 'standard',
    citation: `${UNIC} §5.2.2: "Recliners … Seat width 650–900 mm (or more)"`,
  },
  aisleWidth: {
    key: 'aisleWidth',
    label: 'Aisle width (one run of empty map columns)',
    min: 1.0,
    max: 1.4,
    unit: 'm',
    source: 'assumption',
    citation: `${UNIC} §5.6 gives 1200 mm only as an example escape-aisle minimum`,
  },
  crossAisleDepth: {
    key: 'crossAisleDepth',
    label: 'Extra depth of a crossing aisle (one empty map row)',
    min: 1.0,
    max: 1.5,
    unit: 'm',
    source: 'assumption',
    citation: `${UNIC} §5.6.1 describes crossing aisles but gives no depth`,
  },
  areaBreakDepth: {
    key: 'areaBreakDepth',
    label: 'Extra depth between two seating areas (e.g. RECLINERS behind GOLD)',
    min: 0,
    max: 1.5,
    unit: 'm',
    source: 'assumption',
    citation: 'none: the map shows only a header; it could be a rail, a step or a walkway',
  },
  firstRowFactor: {
    key: 'firstRowFactor',
    label: 'First-row eye distance from the screen, in screen widths',
    min: 0.5,
    max: 0.8,
    unit: '×W',
    source: 'assumption',
    citation: `${UNIC} §4.1: "D1 ≥ 0.6 x W" (comfortable), "D1 ≥ 0.5 x W" (90° field-of-view limit)`,
    note: 'Lower bound = UNIC 90° limit (real front rows may be closer still). Upper bound is ours: the prompt\'s 1.2 W, combined with a 36° back-row angle, implies screens over 30 m wide (W = t·S/(1 − t·f)), so it was lowered to 0.8 W. The prompt\'s absolute 4.5 m floor could not be verified and is not used.',
  },
  screenBottom: {
    key: 'screenBottom',
    label: 'Screen bottom edge above the first-row floor',
    min: 4 * 12 * INCH,
    max: 6 * 12 * INCH,
    unit: 'm',
    source: 'standard',
    citation: `${EG18} §5: "4 ft to 6 ft above the first row of seats is satisfactory"`,
    note: 'Replaces the prompt\'s unsourced 0.6–1.2 m.',
  },
  screenOffset: {
    key: 'screenOffset',
    label: 'Screen centre offset from the map\'s centre column',
    min: -1,
    max: 1,
    unit: 'seats',
    source: 'assumption',
    citation: 'none: the map is centred on the canvas, not necessarily on the screen',
  },
  reclinerEyeDrop: {
    key: 'reclinerEyeDrop',
    label: 'Eye-height drop in a reclined recliner',
    min: 0.05,
    max: 0.15,
    unit: 'm',
    source: 'standard',
    citation: `${UNIC} §5.8: "the eye height will be reduced by 50–150 mm when the back is reclined"`,
  },
} as const satisfies Record<string, Prior>;

export type PriorKey = keyof typeof PRIORS;
export const PRIOR_KEYS = Object.keys(PRIORS) as PriorKey[];

/** Screen aspect ratio, chosen from the format tags. */
export const ASPECT = {
  flat: { value: 1.85, source: 'standard' as const, citation: 'DCI flat container 1998 × 1080 (≈ 1.85:1)' },
  scope: { value: 2.39, source: 'standard' as const, citation: 'DCI scope container 2048 × 858 (≈ 2.39:1)' },
  imax: { value: 1.9, source: 'standard' as const, citation: 'IMAX digital / single-projector laser, 1.90:1 (Wikipedia, "IMAX")' },
  /** Unknown format: flat or scope with equal weight; the equal weight is an assumption. */
  unknownWeights: { flat: 0.5, scope: 0.5, source: 'assumption' as const },
};

/** Fixed limits from the standards (not sampled). */
export const STANDARDS = {
  offAxisGoodDeg: { value: 35, citation: `${UNIC} §4.2: angle to screen centre ≤ 35° good` },
  offAxisLimitDeg: { value: 45, citation: `${EG18} §4 (Meister): 45° limit of tolerable viewing-angle distortion; ${UNIC} §4.2: > 45° unacceptable` },
  neckComfortDeg: { value: 35, citation: `${EG18} §6: discomfort when the vertical angle to the top of the screen exceeds 35°` },
  neckLimitDeg: { value: 45, citation: `${UNIC} §4.3: "A maximum of 45° may be a better limitation for sightline to picture top"` },
  sightlineMinM: { value: 7 * INCH, citation: `${EG18} §5: c = 7 in minimum (80 % satisfactory 1-row vision)` },
  rlpDepthFraction: { value: 2 / 3, citation: `${DOLBY}: reference listening position two-thirds of the distance to the rear wall, on the centre line` },
};

/**
 * Which area names count as recliner areas (row pitch, seat width, eye drop).
 * An assumption: BookMyShow only shows the cinema's own area name.
 */
export const RECLINER_AREA_RE = /RECLIN|LOUNGER|INSIGNIA|LUXE|SOFA|BED/i;

export function aspectOptions(formatTags: string[]): { value: number; weight: number; source: 'standard' | 'assumption' }[] {
  const tags = formatTags.join(' ').toUpperCase();
  if (/\bIMAX\b/.test(tags)) return [{ value: ASPECT.imax.value, weight: 1, source: 'standard' }];
  if (/\bSCOPE\b|2\.39|2\.35/.test(tags)) return [{ value: ASPECT.scope.value, weight: 1, source: 'standard' }];
  if (/\bFLAT\b|1\.85/.test(tags)) return [{ value: ASPECT.flat.value, weight: 1, source: 'standard' }];
  return [
    { value: ASPECT.flat.value, weight: ASPECT.unknownWeights.flat, source: 'assumption' },
    { value: ASPECT.scope.value, weight: ASPECT.unknownWeights.scope, source: 'assumption' },
  ];
}

/** One parameter sample: a value for every prior plus the aspect ratio. */
export type Params = Record<PriorKey, number> & { aspect: number };

/** The median sample: every prior at its midpoint; aspect = the first option. */
export function medianParams(formatTags: string[]): Params {
  const p = {} as Record<PriorKey, number>;
  for (const k of PRIOR_KEYS) p[k] = (PRIORS[k].min + PRIORS[k].max) / 2;
  return { ...p, aspect: aspectOptions(formatTags)[0]!.value };
}

/**
 * Rendering-only values (they never affect scores). Assumptions, shown as such.
 * Only used when a format tag says the screen is curved; no BookMyShow fixture has one yet.
 */
export const RENDER_ASSUMPTIONS = {
  screenCurveRadius: { min: 1.5, max: 3, unit: '×W', source: 'assumption' as const, citation: 'none: curvature radius of a curved screen, in screen widths' },
};
