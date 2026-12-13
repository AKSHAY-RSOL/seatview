import { describe, expect, it } from 'vitest';
import { handleRankRequest } from '../src/extension/worker/protocol.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

describe('ranking worker protocol', () => {
  it('answers with the result and the elapsed time', () => {
    let t = 0;
    const res = handleRankRequest({ id: 7, layout: syntheticLayout({ rows: 4, cols: 6 }), options: { samples: 16, groupSize: 2 } }, () => (t += 5));
    expect(res).toMatchObject({ id: 7, ok: true, elapsedMs: 5 });
    if (res.ok) expect(res.result.seats).toHaveLength(24);
  });

  it('rejects an invalid layout instead of ranking it', () => {
    const res = handleRankRequest({ id: 1, layout: { nope: true } as never, options: {} });
    expect(res).toMatchObject({ id: 1, ok: false });
  });
});
