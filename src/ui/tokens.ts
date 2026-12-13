// Design tokens shared by the side panel, the 3D view's overlay and the share viewer.
// One neutral dark palette, one accent (amber, also used for row letters in 3D), status
// colours only where they carry meaning.

export const TOKENS = {
  bg: '#0e0f12',
  surface: '#15171b',
  raised: '#1c1f24',
  hover: '#22252b',
  border: '#2a2d34',
  borderStrong: '#3a3e47',
  text: '#ecebe8',
  muted: '#a3a6ae',
  faint: '#6f737c',
  accent: '#e5b454',
  good: '#6cc48a',
  goodBg: 'rgba(108,196,138,0.12)',
  warn: '#e0a84a',
  warnBg: 'rgba(224,168,74,0.12)',
  focus: '#86a8ff',
  overlay: 'rgba(14,15,18,0.88)',
  font: 'system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, "Helvetica Neue", sans-serif',
} as const;

/** CSS custom properties for `selector`, so component CSS can use var(--sv-*). */
export function tokenCss(selector: string): string {
  const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
  const vars = Object.entries(TOKENS)
    .map(([k, v]) => `--sv-${kebab(k)}:${v};`)
    .join('');
  return `${selector}{${vars}}`;
}
