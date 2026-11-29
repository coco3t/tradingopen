import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import { toHeikinAshiBars } from '../src/chart/heikin-ashi';

const bar = (time: number, open: number, high: number, low: number, close: number, volume: number): Bar => ({
  time, open, high, low, close, volume,
});

describe('Heikin Ashi conversion', () => {
  it('matches the Rust recurrence and preserves source order, exact timestamps, and volume', () => {
    const source = [
      bar(1_700_000_000_123, 10, 15, 9, 14, 5),
      bar(1_700_000_060_123, 14, 16, 12, 13, 6),
    ];

    expect(toHeikinAshiBars(source)).toEqual([
      bar(1_700_000_000_123, 12, 15, 9, 12, 5),
      bar(1_700_000_060_123, 12, 16, 12, 13.75, 6),
    ]);
    expect(source).toEqual([
      bar(1_700_000_000_123, 10, 15, 9, 14, 5),
      bar(1_700_000_060_123, 14, 16, 12, 13, 6),
    ]);
  });

  it('returns an empty series for empty input', () => {
    expect(toHeikinAshiBars([])).toEqual([]);
  });
});
