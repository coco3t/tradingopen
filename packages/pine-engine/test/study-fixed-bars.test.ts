import { describe, expect, it } from 'vitest';
import { PineEngine } from '../src/engine';
import { SeriesBuffer } from '../src/series';
import { TechnicalAnalysis, type CallSiteContext } from '../src/stdlib/ta';

// Hand-derived Wilder and SMA-seeded EMA values, including warm-up bars.
const closes = [10, 12, 11, 13, 12, 10, 13];
const rsi = [NaN, NaN, NaN, 80, 800 / 13, 400 / 11, 11300 / 169];
const atr = [NaN, NaN, 7 / 3, 23 / 9, 64 / 27, 209 / 81, 742 / 243];
const macd = [NaN, NaN, 0, 1 / 3, 1 / 9, -8 / 27, 19 / 81];
const signal = [NaN, NaN, NaN, 1 / 6, 7 / 54, -25 / 162, 17 / 162];
const hist = [NaN, NaN, NaN, 1 / 6, -1 / 54, -23 / 162, 7 / 54];

function expectSeries(actual: (number | null)[], expected: number[]) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, index) => {
    if (Number.isNaN(value)) expect(actual[index] == null || Number.isNaN(actual[index])).toBe(true);
    else expect(actual[index]).toBeCloseTo(value, 8);
  });
}

function context(id: string): CallSiteContext {
  return { id, state: new Map(), buffers: new Map() };
}

describe('fixed-bar indicator calculations', () => {
  it('seeds legacy RSI from the first three changes and computes ATR and MACD', () => {
    const source = new SeriesBuffer<number>();
    const high = new SeriesBuffer<number>();
    const low = new SeriesBuffer<number>();
    const rsiCtx = context('rsi'), atrCtx = context('atr'), macdCtx = context('macd');
    const rows = closes.map(close => {
      source.push(close); high.push(close + 1); low.push(close - 1);
      return [TechnicalAnalysis.rsi(source, 3, rsiCtx), TechnicalAnalysis.atr(high, low, source, 3, atrCtx),
        ...TechnicalAnalysis.macd(source, 2, 3, 2, macdCtx)];
    });
    [rsi, atr, macd, signal, hist].forEach((expected, column) => expectSeries(rows.map(row => row[column]), expected));
  });

  it('does not count an unavailable price change as zero', () => {
    const source = new SeriesBuffer<number>();
    const ctx = context('missing');
    const result = [10, 12, NaN, 11, 13, 12, 10].map(value => {
      source.push(value);
      return TechnicalAnalysis.rsi(source, 3, ctx);
    });
    expectSeries(result, [NaN, NaN, NaN, NaN, NaN, 80, 50]);
  });

  it('matches the same calculations through the PineTS execution path', async () => {
    const bars = closes.map((close, index) => ({ time: 1700000000000 + index * 60000,
      open: close, high: close + 1, low: close - 1, close, volume: 100 }));
    const result = await PineEngine.execute(`//@version=5
indicator("Fixed bars")
[m, s, h] = ta.macd(close, 2, 3, 2)
plot(ta.rsi(close, 3), "RSI")
plot(ta.atr(3), "ATR")
plot(m, "MACD")
plot(s, "Signal")
plot(h, "Histogram")`, bars);
    [rsi, atr, macd, signal, hist].forEach((expected, index) => expectSeries(result.plotsData[`plot_${index + 1}`], expected));
  });
});
