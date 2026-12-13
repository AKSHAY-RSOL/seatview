// Heat-map colours for P(top 5). Pure TS.
// Sequential ramp in sRGB: neutral slate (low odds) through teal and green to amber (high).
// Most seats have low odds, so they stay quiet and the few strong seats stand out; lightness
// rises monotonically, so it still reads in greyscale and for colour-blind users.
const STOPS: [number, number, number][] = [
  [0.227, 0.247, 0.294],
  [0.208, 0.376, 0.431],
  [0.247, 0.561, 0.525],
  [0.561, 0.749, 0.416],
  [0.941, 0.812, 0.353],
];

/** sRGB in 0..1 for p in 0..1 (clamped). */
export function heatColour(p: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, p)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(t));
  const f = t - i;
  const a = STOPS[i]!;
  const b = STOPS[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
