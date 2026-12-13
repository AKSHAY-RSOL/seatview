// User settings (preset, weights, group size, view toggles), kept in chrome.storage.local
// by the extension and in localStorage by the demo. Anything unreadable falls back to the
// default, field by field.
import { z } from 'zod';
import { FEATURE_KEYS, PRESETS, type PresetName, type Weights } from '../core/scoring.ts';

export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];
export const MAX_GROUP = 10;
export const WEIGHT_MAX = 6;

export const PRESET_LABELS: Record<PresetName, string> = {
  balanced: 'Balanced',
  immersion: 'Immersive',
  audio: 'Sound',
  comfort: 'Comfort',
  budget: 'Value',
};

export const WEIGHT_LABELS: Record<keyof Weights, { label: string; hint: string }> = {
  immersion: { label: 'Screen size', hint: 'How much of your view the screen fills' },
  distortion: { label: 'Viewing angle', hint: 'Not too far to the side' },
  neck: { label: 'Neck comfort', hint: 'Not looking up too steeply' },
  sightline: { label: 'Clear view', hint: 'Heads in front block less' },
  audio: { label: 'Sound', hint: 'Near the spot the sound is mixed for' },
  aisle: { label: 'Near an aisle', hint: 'Easy to get in and out' },
  privacy: { label: 'Free neighbours', hint: 'Empty seats around you' },
  price: { label: 'Lower price', hint: 'Cheaper classes first' },
};

const WeightsSchema = z.object(Object.fromEntries(FEATURE_KEYS.map((k) => [k, z.number().min(0).max(WEIGHT_MAX)])) as Record<keyof Weights, z.ZodNumber>);

export const SettingsSchema = z.object({
  preset: z.enum(['balanced', 'immersion', 'audio', 'comfort', 'budget', 'custom'] satisfies (PresetName | 'custom')[]),
  weights: WeightsSchema,
  groupSize: z.number().int().min(1).max(MAX_GROUP),
  heat: z.boolean(),
  blockMode: z.enum(['min', 'mean']),
  /** Use the ticket count shown on BookMyShow as "seats together" when it can be read. */
  groupFromPage: z.boolean(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  preset: 'balanced',
  weights: { ...PRESETS.balanced },
  groupSize: 1,
  heat: false,
  blockMode: 'min',
  groupFromPage: true,
};

/** Keep every valid field of `raw`, default the rest. A named preset always uses its weights. */
export function sanitizeSettings(raw: unknown): Settings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights } };
  for (const key of Object.keys(SettingsSchema.shape) as (keyof Settings)[]) {
    const r = SettingsSchema.shape[key].safeParse(obj[key]);
    if (r.success) (out as Record<string, unknown>)[key] = r.data;
  }
  if (out.preset !== 'custom') out.weights = { ...PRESETS[out.preset] };
  return out;
}

export interface SettingsStore {
  load(): Promise<unknown>;
  save(settings: Settings): Promise<void>;
}
