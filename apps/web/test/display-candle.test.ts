import { describe, expect, it } from 'vitest';
import { decodeDisplayCandle } from '../src/chart/display-candle';

describe('display candle ABI', () => {
  it('preserves distinct brick indices even when timestamps coincide', () => {
    const a = decodeDisplayCandle(new Float64Array([0, 120, 100, 101, 100, 101, NaN]));
    const b = decodeDisplayCandle(new Float64Array([1, 120, 101, 102, 101, 102, NaN]));
    expect(a).toEqual({ index: 0, time: 120000, open: 100, high: 101, low: 100, close: 101, volume: null });
    expect(b?.index).toBe(1);
    expect(b?.time).toBe(a?.time);
  });
  it('retains real zero volume and rejects blank or malformed results', () => {
    expect(decodeDisplayCandle([3, 0, 1, 2, 1, 2, 0])?.volume).toBe(0);
    expect(decodeDisplayCandle([])).toBeNull();
    expect(decodeDisplayCandle([NaN, 1, 1, 1, 1, 1, 0])).toBeNull();
    expect(decodeDisplayCandle([1, 1, 1, 1, 1, 1, Infinity])).toBeNull();
  });
});
