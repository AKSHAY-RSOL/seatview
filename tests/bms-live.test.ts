import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BmsPageInput } from '../src/adapters/bms/input.ts';
import { LIVE_DEBOUNCE_MS, createLiveWatcher } from '../src/adapters/bms/live.ts';
import type { ParseResult } from '../src/adapters/bms/parse.ts';

const input = (fill: number): BmsPageInput => ({
  capturedAt: '2026-12-13T00:00:00.000Z',
  canvas: { cssW: 10, cssH: 10, scale: 1, image: { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(fill) } },
  legend: [{ text: 'Available' }],
  pageTexts: [],
});

describe('live watcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    let current: BmsPageInput | null = input(1);
    const parse = vi.fn((_: BmsPageInput) => ({ ok: false, reason: 'no-seats' }) as unknown as ParseResult);
    const onResult = vi.fn();
    const w = createLiveWatcher({
      read: () => current,
      parse,
      onResult,
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    return { w, parse, onResult, set: (i: BmsPageInput | null) => (current = i) };
  }

  it('parses on the first read and only again when the pixels change', () => {
    const { w, parse, set } = setup();
    w.refreshNow();
    w.refreshNow();
    expect(parse).toHaveBeenCalledTimes(1);
    set(input(2));
    w.refreshNow();
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it('debounces bursts of changes', () => {
    const { w, parse, set } = setup();
    set(input(3));
    for (let i = 0; i < 10; i++) w.schedule();
    expect(parse).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_DEBOUNCE_MS);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('does nothing while there is no readable seat map, and re-parses after invalidate', () => {
    const { w, parse, set } = setup();
    set(null);
    w.refreshNow();
    expect(parse).not.toHaveBeenCalled();
    set(input(4));
    w.refreshNow();
    w.invalidate();
    w.refreshNow();
    expect(parse).toHaveBeenCalledTimes(2);
  });
});
