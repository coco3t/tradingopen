import { describe, it, expect } from 'vitest';
import { TechnicalAnalysis, CallSiteContext } from '../src/stdlib/ta';
import { SeriesBuffer } from '../src/series';

describe('Standard Library: ta.* Indicators Numerical Precision', () => {
  function makeContext(id: string = 'test'): CallSiteContext {
    return { id, buffers: new Map(), state: new Map() };
  }

  it('calculates SMA accurately', () => {
    const s = new SeriesBuffer<number>();
    // push 1, 2, 3, 4, 5
    for (let i = 1; i <= 5; i++) s.push(i);
    // Average of [1, 2, 3, 4, 5] = 3.0
    expect(TechnicalAnalysis.sma(s, 5)).toBe(3.0);
    // Average of last 3: [3, 4, 5] = 4.0
    expect(TechnicalAnalysis.sma(s, 3)).toBe(4.0);
  });

  it('calculates EMA accurately', () => {
    const s = new SeriesBuffer<number>();
    const ctx = makeContext('ema');
    // Feed 5 values
    [10, 11, 12, 13, 14].forEach((v) => s.push(v));
    const val = TechnicalAnalysis.ema(s, 5, ctx);
    expect(val).toBe(12); // Initialized with SMA on length bars

    // Push next value 15
    s.push(15);
    const nextEma = TechnicalAnalysis.ema(s, 5, ctx);
    // alpha = 2 / (5 + 1) = 1/3
    // nextEma = (1/3)*15 + (2/3)*12 = 5 + 8 = 13.0
    expect(nextEma).toBeCloseTo(13.0, 5);
  });

  it('calculates Bollinger Bands accurately', () => {
    const s = new SeriesBuffer<number>();
    [10, 10, 10, 10, 10].forEach((v) => s.push(v));
    const [basis, upper, lower] = TechnicalAnalysis.bb(s, 5, 2);
    expect(basis).toBe(10);
    expect(upper).toBe(10);
    expect(lower).toBe(10);
  });

  it('calculates True Range accurately', () => {
    const high = new SeriesBuffer<number>();
    const low = new SeriesBuffer<number>();
    const close = new SeriesBuffer<number>();

    // Bar 0
    high.push(105);
    low.push(95);
    close.push(100);
    expect(TechnicalAnalysis.tr(high, low, close)).toBe(10); // 105 - 95 = 10

    // Bar 1 (gap up)
    high.push(120);
    low.push(110);
    close.push(115);
    // Max of (120 - 110 = 10), |120 - 100| = 20, |110 - 100| = 10 -> 20
    expect(TechnicalAnalysis.tr(high, low, close)).toBe(20);
  });

  it('detects crossover and crossunder correctly', () => {
    const s1 = new SeriesBuffer<number>();
    const s2 = new SeriesBuffer<number>();

    // bar 0
    s1.push(9);
    s2.push(10);
    expect(TechnicalAnalysis.crossover(s1, s2)).toBe(false);

    // bar 1: s1 crosses above s2
    s1.push(12);
    s2.push(10);
    expect(TechnicalAnalysis.crossover(s1, s2)).toBe(true);
    expect(TechnicalAnalysis.crossunder(s1, s2)).toBe(false);

    // bar 2: s1 crosses below s2
    s1.push(8);
    s2.push(10);
    expect(TechnicalAnalysis.crossunder(s1, s2)).toBe(true);
    expect(TechnicalAnalysis.crossover(s1, s2)).toBe(false);
  });

  it('calculates highest, lowest, and change', () => {
    const s = new SeriesBuffer<number>();
    [10, 25, 15, 30, 20].forEach((v) => s.push(v));
    expect(TechnicalAnalysis.highest(s, 5)).toBe(30);
    expect(TechnicalAnalysis.lowest(s, 5)).toBe(10);
    expect(TechnicalAnalysis.change(s, 1)).toBe(20 - 30);
  });
});
