// Messages between the side panel and the ranking worker.
import { type RankOptions, type RankResult, rankSeats } from '../../core/ranking.ts';
import { type CanonicalLayout, CanonicalLayoutSchema } from '../../core/schema.ts';

export interface RankRequest {
  id: number;
  layout: CanonicalLayout;
  options: RankOptions;
}

export type RankResponse = { id: number; ok: true; result: RankResult; elapsedMs: number } | { id: number; ok: false; error: string };

/** Pure request handler (unit-tested; the worker just wires it to postMessage). */
export function handleRankRequest(req: RankRequest, now: () => number = () => performance.now()): RankResponse {
  try {
    const layout = CanonicalLayoutSchema.parse(req.layout);
    const t0 = now();
    const result = rankSeats(layout, req.options);
    return { id: req.id, ok: true, result, elapsedMs: now() - t0 };
  } catch (err) {
    return { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
