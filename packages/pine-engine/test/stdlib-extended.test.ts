import { describe, it, expect } from 'vitest';
import { PineMath } from '../src/stdlib/math';
import { PineStr } from '../src/stdlib/str';
import { PineColor } from '../src/stdlib/color';
import { PineArray } from '../src/stdlib/array';
import { aggregateBars, SecurityManager } from '../src/stdlib/security';
import { Bar } from '../src/types';

describe('Standard Library Extended Tests', () => {
  it('PineMath operations', () => {
    expect(PineMath.abs(-42)).toBe(42);
    expect(PineMath.round(3.14159, 2)).toBe(3.14);
    expect(PineMath.ceil(4.2)).toBe(5);
    expect(PineMath.floor(4.9)).toBe(4);
    expect(PineMath.max(1, 5, 2, 9, 3)).toBe(9);
    expect(PineMath.min(1, 5, -2, 9, 3)).toBe(-2);
    expect(PineMath.pow(2, 8)).toBe(256);
    expect(PineMath.sqrt(144)).toBe(12);
    expect(PineMath.todegrees(Math.PI)).toBeCloseTo(180, 5);
    expect(PineMath.toradians(180)).toBeCloseTo(Math.PI, 5);
  });

  it('PineStr operations', () => {
    expect(PineStr.tostring(123.456, '#.##')).toBe('123.46');
    expect(PineStr.length('TradingOpen')).toBe(11);
    expect(PineStr.contains('hello world', 'world')).toBe(true);
    expect(PineStr.pos('hello world', 'world')).toBe(6);
    expect(PineStr.replace_all('foo bar foo', 'foo', 'baz')).toBe('baz bar baz');
    expect(PineStr.split('a,b,c', ',')).toEqual(['a', 'b', 'c']);
    expect(PineStr.format('Buy at {0} with SL {1}', 100, 95)).toBe('Buy at 100 with SL 95');
  });

  it('PineColor conversions and gradient', () => {
    const c = PineColor.rgb(255, 0, 0, 50);
    expect(c).toBe('rgba(255, 0, 0, 0.50)');

    const grad = PineColor.from_gradient(50, 0, 100, '#000000', '#FFFFFF');
    expect(grad).toBe('rgba(128, 128, 128, 1.00)');
  });

  it('PineArray statistical and mutating methods', () => {
    const arr = PineArray.new_float();
    PineArray.push(arr, 10);
    PineArray.push(arr, 20);
    PineArray.push(arr, 30);
    expect(PineArray.size(arr)).toBe(3);
    expect(PineArray.avg(arr)).toBe(20);
    expect(PineArray.min(arr)).toBe(10);
    expect(PineArray.max(arr)).toBe(30);
    expect(PineArray.median(arr)).toBe(20);
    expect(PineArray.range(arr)).toBe(20);

    PineArray.sort(arr, 'desc');
    expect(arr).toEqual([30, 20, 10]);
  });

  it('request.security bar aggregation and lookahead_off alignment', () => {
    // 12 bars of 5-minute data (1 hour total)
    const baseBars: Bar[] = Array.from({ length: 12 }, (_, i) => ({
      time: i * 5 * 60 * 1000,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 101 + i,
      volume: 100,
    }));

    // Aggregate to 30m
    const agg30 = aggregateBars(baseBars, 30);
    expect(agg30.length).toBe(2);

    // Test lookahead_off alignment
    const aligned = SecurityManager.alignMultiTimeframe(
      baseBars,
      '30',
      (hb) => hb.close,
      'lookahead_off'
    );
    expect(aligned.length).toBe(baseBars.length);
    // For the first 30m bucket (first 6 bars), no completed higher timeframe bar exists yet -> NaN
    expect(Number.isNaN(aligned[0])).toBe(true);
    // For the second 30m bucket (bars 6 to 11), the first 30m bar has closed, so its close is visible
    expect(aligned[6]).toBe(agg30[0].close);
  });
});
