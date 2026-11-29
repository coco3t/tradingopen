import { describe, expect, it } from 'vitest';
import { PineEngine } from '../src/engine';
import { aggregatePineMarketBars, toKlines } from '../src/market-data';
import { aggregateBars } from '../src/stdlib/security';
import type { Bar } from '../src/types';

const start = Date.UTC(2024, 0, 1);
const bars = (volumes: number[]): Bar[] => volumes.map((volume, i) => ({ time: start + i * 60_000, closeTime: start + (i + 1) * 60_000, open: i + 1, high: i + 1, low: i + 1, close: i + 1, volume, isClosed: true }));
const values = async (code: string, data: Bar[], options: any = { timeframe: '1' }) => Object.values((await PineEngine.execute(`//@version=6\nindicator("volume")\n${code}`, data, options)).plotsData);

describe('missing volume', () => {
  it('preserves missing and zero at input and replay boundary', async () => {
    const data = bars([NaN, 0, 4]);
    expect(toKlines(data, '1').map(x => x.volume)).toEqual([NaN, 0, 4]);
    expect(toKlines(data, '1', start + 2 * 60_000).map(x => x.volume)).toEqual([NaN, 0]);
    expect(await values('plot(na(volume) ? 1 : 0)\nplot(volume)', data)).toEqual([[1, 0, 0], [null, 0, 4]]);
    expect(await values('plot(na(volume) ? 1 : 0)', data, { timeframe: '1', endTime: start + 2 * 60_000 })).toEqual([[1, 0]]);
  });
  it('preserves missing and zero in secondary data', async () => {
    const secondary = bars([NaN, 0, 4]);
    const opts = { timeframe: '1', symbol: 'NYSE:ABC', externalMarket: true, externalLoadBars: async () => secondary };
    expect(await values('plot(request.security("NYSE:XYZ", "1", na(volume) ? 1 : 0))', bars([1, 1, 1]), opts)).toEqual([[1, 0, 0]]);
  });
  it('propagates missing volume through both aggregators and preserves zero', () => {
    for (const aggregate of [(b: Bar[]) => aggregateBars(b, 2), (b: Bar[]) => aggregatePineMarketBars(b, '2', '1')]) {
      expect(aggregate(bars([NaN, 1, 0, 0])).map(x => x.volume)).toEqual([NaN, 0]);
    }
  });
  it('uses Pine reference current-volume and previous-volume nz semantics', async () => {
    const data = bars([100, NaN, 50, 0, 80, NaN, 0, 20]).map((b, i) => {
      const price = 2 ** i;
      return { ...b, open: price, high: price, low: price, close: price };
    });
    expect(await values('plot(ta.nvi)\nplot(ta.pvi)', data)).toEqual([
      [1, 1, 1, 2, 2, 2, 2, 2],
      [1, 1, 2, 2, 4, 4, 4, 8],
    ]);
  });
  it('does not turn all-missing volume into indicator values', async () => {
    const code = 'plot(ta.vwap(hlc3))\nplot(ta.vwma(close, 2))\nplot(ta.obv)';
    const missing = await values(code, bars([NaN, NaN, NaN]));
    expect(missing).toEqual([[null, null, null], [null, null, null], [null, null, null]]);
    const zero = await values(code, bars([0, 0, 0]));
    expect(zero[2]).toEqual([null, 0, 0]);
    const flat = bars([1, NaN, 0]).map(b => ({ ...b, open: 1, high: 1, low: 1, close: 1 }));
    expect((await values('plot(ta.obv)', flat))[0]).toEqual([null, null, 0]);
  });
});
