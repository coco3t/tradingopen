import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/services/api', () => ({ api: {} }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import type { Bar } from '@tradingopen/shared';
import { alignComparisonSeries, comparisonSourceValue, ComparisonSeriesManager, unsupportedComparisonSource, type ComparisonDataSource, type ComparisonPriceSource } from '../src/chart/comparison-series';
import { comparisonValueAt } from '../src/chart/comparison-data-window';

const bar = (time: number, close: number): Bar => ({ time, open: close, high: close, low: close, close, volume: 1 });
const range = { resolution: '1' as const, from: 0, to: 999999, countBack: 10 };
const market = { exchange: 'OKX' as const, symbol: 'BTC-USDT' };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('comparison series', () => {
  it('uses each selected comparison source consistently for adoption and the data window', () => {
    const sample = { ...bar(1000, 8), open: 2, high: 12, low: 4 };
    const expected: Record<ComparisonPriceSource, number> = { open: 2, high: 12, low: 4, close: 8, hl2: 8, hlc3: 8, ohlc4: 6.5 };
    for (const [source, value] of Object.entries(expected) as [ComparisonPriceSource, number][]) {
      const series = { id: 'x', market, color: 'red', status: 'ready' as const, priceSource: source, bars: [sample] };
      expect(comparisonSourceValue(sample, source)).toBe(value);
      expect(comparisonValueAt(series, 1500)).toBe(value);
      expect(alignComparisonSeries([bar(1000, 100), bar(2000, 110)], [series])[0].legend.price).toBe(value);
      expect(comparisonValueAt(series, 999)).toBeNull();
    }
  });
  it('normalizes selected source rather than close', () => {
    const series = { id: 'x', market, color: 'red', status: 'ready' as const, priceSource: 'open' as const,
      bars: [{ ...bar(1000, 10), open: 2 }, { ...bar(2000, 10), open: 4 }] };
    expect(alignComparisonSeries([bar(1000, 100), bar(2000, 100)], [series])[0].points.map(point => point.price)).toEqual([100, 200]);
  });
  it('applies the selected source to the existing synthetic spread OHLC bars', async () => {
    const source: ComparisonDataSource = {
      history: async (leg) => ({ bars: [leg.symbol === 'AAA'
        ? { ...bar(1000, 10), open: 8, high: 12, low: 6 }
        : { ...bar(1000, 4), open: 3, high: 5, low: 2 }], source: 'exchange' }),
      subscribe: () => () => {},
    };
    const manager = new ComparisonSeriesManager(() => {}, source);
    manager.add({ exchange: 'OKX', symbol: 'AAA-BBB' }, range, 'red', 'hl2');
    await flush(); await flush();
    const [series] = manager.getSeries();
    expect(series.status).toBe('ready');
    expect(series.bars[0]).toMatchObject({ open: 5, high: 7, low: 4, close: 6 });
    expect(comparisonValueAt(series, 1000)).toBe(5.5);
    manager.dispose();
  });
  it('uses the line price source for the primary normalization base', () => {
    const primary = [{ ...bar(1000, 100), high: 120 }, { ...bar(2000, 110), high: 130 }];
    const series = [{ id: 'x', market, color: 'red', status: 'ready' as const, bars: [bar(1000, 10), bar(2000, 11)] }];
    expect(alignComparisonSeries(primary, series, undefined, 'high')[0].points.map(point => point.price)).toEqual([120, 132]);
  });
  it('fails closed for a saved comparison on an unsupported feed', async () => {
    const manager = new ComparisonSeriesManager(() => {}, unsupportedComparisonSource);
    manager.add(market, range);
    await flush();
    expect(manager.getSeries()[0]).toMatchObject({ status: 'error', bars: [], error: 'Comparison symbols are unavailable for this data source' });
    manager.dispose();
  });
  it('adopts the latest preceding comparison value and normalizes to the first visible prices', () => {
    const [aligned] = alignComparisonSeries([bar(1000000000000, 100), bar(1000000060000, 110), bar(1000000120000, 120)], [{ id: 'x', market, color: 'red', status: 'ready', bars: [bar(1000000000000, 20), bar(1000000120000, 30)] }]);
    expect(aligned.points.map(p => p.price)).toEqual([100, 100, 150]);
    expect(aligned.legend.changePercent).toBe(50);
    expect(aligned.legend.price).toBe(30);
  });
  it('reanchors each series to its first visible value as the viewport moves', () => {
    const primary = [bar(1000, 100), bar(2000, 110), bar(3000, 120), bar(4000, 130)];
    const comparison = [{ id: 'x', market, color: 'red', status: 'ready' as const,
      bars: [bar(1000, 20), bar(3000, 30), bar(4000, 60)] }];
    const [first] = alignComparisonSeries(primary, comparison, { from: 1, to: 4 });
    const [scrolled] = alignComparisonSeries(primary, comparison, { from: 2, to: 4 });
    expect(first.points.map(point => point.price)).toEqual([100, 100, 150, 300]);
    expect(scrolled.points.map(point => point.price)).toEqual([110, 110, 165, 330]);
    expect(scrolled.legend.changePercent).toBe(200);
    const [empty] = alignComparisonSeries(primary, comparison, { from: 5, to: 6 });
    expect(empty.points.map(point => point.price)).toEqual([null, null, null, null]);
  });
  it('uses a comparison bar between primary bars without borrowing future data', () => {
    const primary = [bar(1000, 100), bar(2000, 110), bar(3000, 120)];
    const comparison = [{ id: 'x', market, color: 'red', status: 'ready' as const,
      bars: [bar(1500, 20), bar(2500, 30), bar(3500, 999)] }];
    const [aligned] = alignComparisonSeries(primary, comparison, { from: 1, to: 3 });
    expect(aligned.points.map(point => point.price)).toEqual([null, 100, 150]);
    expect(aligned.legend.price).toBe(30);
  });
  it('carries the last comparison value across a long closure without taking a later replay value', () => {
    const start = 1_700_000_000_000;
    const primary = [bar(start, 100), bar(start + 86_400_000, 105), bar(start + 2 * 86_400_000, 110)];
    const comparison = [{ id: 'x', market: { ...market, source: 'udf' as const, sourceId: 'feed' }, color: 'red', status: 'ready' as const,
      bars: [bar(start - 86_400_000, 20), bar(start + 3 * 86_400_000, 999)] }];
    const [aligned] = alignComparisonSeries(primary, comparison, { from: start / 1000, to: (start + 2 * 86_400_000) / 1000 });
    expect(aligned.points.map(point => point.price)).toEqual([100, 100, 100]);
    expect(aligned.legend).toMatchObject({ price: 20, changePercent: 0 });
  });
  it('never exposes comparison bars after the primary replay cutoff', () => {
    const [aligned] = alignComparisonSeries([bar(1000, 100), bar(1060, 110)], [{ id: 'x', market, color: '#ff9800', status: 'ready', bars: [bar(1000, 10), bar(1060, 11), bar(1120, 99)] }]);
    expect(aligned.points).toHaveLength(2);
    expect(aligned.points.map(point => point.time)).toEqual([1, 1.06]);
    expect(aligned.legend.price).toBe(11);
  });
  it('retains zero and negative comparison prices using TradingView percentage conversion', async () => {
    let live!: (value: Bar) => void;
    const source: ComparisonDataSource = {
      history: async () => ({ bars: [bar(1000, 0), bar(2000, -10), bar(3000, 0)], source: 'udf' }),
      subscribe: (_market, _resolution, callback) => { live = callback; return () => {}; },
    };
    const manager = new ComparisonSeriesManager(() => {}, source);
    manager.add({ ...market, source: 'udf', sourceId: 'feed' }, range);
    await flush();
    live(bar(4000, -20));
    const [item] = manager.getSeries();
    expect(item.bars.map(value => value.close)).toEqual([0, -10, 0, -20]);
    const [aligned] = alignComparisonSeries([bar(1000, 100), bar(2000, 110), bar(3000, 120), bar(4000, 130)], [item]);
    expect(aligned.points.map(point => point.price)).toEqual([100, -900, 100, -1900]);
    expect(aligned.points.map(point => point.changePercent)).toEqual([0, -1000, 0, -2000]);
    expect(aligned.legend.price).toBe(-20);
    manager.dispose();
  });
  it('keeps zero-valued comparison series at the primary baseline', () => {
    const [aligned] = alignComparisonSeries([bar(1000, 100), bar(2000, 110)], [
      { id: 'zero', market, color: 'red', status: 'ready', bars: [bar(1000, 0), bar(2000, 0)] },
    ]);
    expect(aligned.points.map(point => point.price)).toEqual([100, 100]);
    expect(aligned.legend).toMatchObject({ price: 0, changePercent: 0 });
  });
  it('uses the absolute negative baseline for percentage change', () => {
    const [aligned] = alignComparisonSeries([bar(1000, -100), bar(2000, -80)], [
      { id: 'negative', market, color: 'red', status: 'ready', bars: [bar(1000, -10), bar(2000, -5)] },
    ]);
    expect(aligned.points.map(point => point.price)).toEqual([-100, -50]);
    expect(aligned.points.map(point => point.changePercent)).toEqual([0, 50]);
  });
  it('keeps live updates received before history, and isolates markets and managers', async () => {
    let resolve!: (value: { bars: Bar[]; source: string | null }) => void;
    const callbacks: Array<(bar: Bar) => void> = [];
    const unsub = vi.fn();
    const source: ComparisonDataSource = { history: () => new Promise(r => { resolve = r; }), subscribe: (_m, _r, cb) => { callbacks.push(cb); return unsub; } };
    const change = vi.fn();
    const manager = new ComparisonSeriesManager(change, source);
    const id = manager.add(market, range);
    callbacks[0](bar(10, 12));
    resolve({ bars: [bar(10, 10), bar(5, 5)], source: 'exchange' });
    await flush();
    expect(manager.getSeries()[0].bars.map(b => b.close)).toEqual([5, 12]);
    expect(manager.getSeries()[0].status).toBe('ready');
    manager.remove(id);
    callbacks[0](bar(15, 15));
    expect(manager.getSeries()).toEqual([]);
    expect(unsub).toHaveBeenCalledOnce();
  });
  it('loads history even when live subscription setup throws synchronously', async () => {
    const source: ComparisonDataSource = {
      history: vi.fn(async () => ({ bars: [bar(10, 12)], source: 'exchange' })),
      subscribe: () => { throw new Error('socket unavailable'); },
    };
    const manager = new ComparisonSeriesManager(() => {}, source);

    manager.add(market, range);
    await flush();

    expect(source.history).toHaveBeenCalledOnce();
    expect(manager.getSeries()[0]).toMatchObject({ status: 'error', error: 'socket unavailable' });
    expect(manager.getSeries()[0].bars.map(item => item.close)).toEqual([12]);
    manager.dispose();
  });
  it('keeps a failed spread leg visible when another leg streams successfully', async () => {
    const source: ComparisonDataSource = {
      history: async (requested) => ({ bars: [bar(10, requested.symbol === 'BTCUSDT' ? 20 : 10)], source: 'exchange' }),
      subscribe: (requested, _resolution, onBar) => {
        if (requested.symbol === 'BTCUSDT') throw new Error('BTC socket unavailable');
        onBar(bar(20, 12));
        return () => {};
      },
    };
    const manager = new ComparisonSeriesManager(() => {}, source);

    manager.add({ exchange: 'OKX', symbol: 'BTCUSDT/ETHUSDT' }, range);
    await flush();

    expect(manager.getSeries()[0]).toMatchObject({
      status: 'error',
      subscriptionStatus: 'error',
      subscriptionError: 'BTC socket unavailable',
      historyStatus: 'ready',
    });
    manager.dispose();
  });
  it('ignores late completion after removal and reports history errors', async () => {
    let reject!: (reason: Error) => void;
    const unsubscribe = vi.fn();
    const source: ComparisonDataSource = { history: () => new Promise((_r, j) => { reject = j; }), subscribe: () => unsubscribe };
    const manager = new ComparisonSeriesManager(() => {}, source);
    const id = manager.add(market, range);
    reject(new Error('venue unavailable'));
    await flush();
    expect(manager.getSeries()[0]).toMatchObject({ status: 'error', error: 'venue unavailable' });
    manager.remove(id);
    manager.add(market, range);
    manager.dispose();
    reject(new Error('late'));
    await flush();
    expect(manager.getSeries()).toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });
});

