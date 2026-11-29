import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/services/api', () => ({ api: {} }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import { ComparisonSeriesManager, type ComparisonDataSource } from '../src/chart/comparison-series';
import { getComparisonCsvSnapshot, registerComparisonCsvOwner } from '../src/chart/comparison-csv';
import { rawChartDataToCsv } from '../src/chart/raw-chart-csv';
import type { RustExportedData } from '../src/chart/rust-chart-adapter';

const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1 });

describe('comparison CSV snapshots', () => {
  it('exports the selected source rather than close', async () => {
    const manager = new ComparisonSeriesManager(() => {}, { history: async () => ({ bars: [{ ...bar(60_000, 8), high: 12, low: 4 }], source: null }), subscribe: () => () => {} });
    const widget = {};
    const config = '[{}]';
    const release = registerComparisonCsvOwner('source', { widget, symbol: 'ETH', interval: '1', config, manager });
    manager.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 120 }, 'red', 'high');
    await Promise.resolve();
    expect(getComparisonCsvSnapshot('source', widget, 'ETH', '1', config).columns[0]).toMatchObject({ title: 'Comparison OKX:BTC high', values: [12], alignment: 'continuous' });
    release(); manager.dispose();
  });
  it('isolates chart owners, adopts raw closes continuously and detects updates', async () => {
    let live!: (bar: ReturnType<typeof bar>) => void;
    const source: ComparisonDataSource = { history: async () => ({ bars: [bar(60000, 3), bar(180000, 7)], source: null }), subscribe: (_m, _r, cb) => { live = cb; return () => {}; } };
    const manager = new ComparisonSeriesManager(() => {}, source, bars => bars.filter(b => b.time <= 120000));
    const config = JSON.stringify([{ exchange: 'OKX', symbol: 'BTC' }]);
    const widget = {};
    const release = registerComparisonCsvOwner('a', { widget, symbol: 'ETH', interval: '1', config, manager });
    manager.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 200 });
    expect(() => getComparisonCsvSnapshot('a', widget, 'ETH', '1', config)).toThrow('not ready');
    await Promise.resolve();
    const snapshot = getComparisonCsvSnapshot('a', widget, 'ETH', '1', config);
    expect(snapshot.columns[0].values).toEqual([3]);
    const result = { metadata: { values: 'raw', timeUnit: 'seconds' }, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close' }], data: [Float64Array.from([30, 9]), Float64Array.from([60, 10]), Float64Array.from([120, 11])] } as RustExportedData;
    expect(rawChartDataToCsv(result, snapshot.columns)).toContain('30,9,\r\n60,10,3\r\n120,11,3\r\n');
    expect(() => getComparisonCsvSnapshot('a', {}, 'ETH', '1', config)).toThrow('session');
    expect(() => getComparisonCsvSnapshot('b', widget, 'ETH', '1', config)).toThrow('session');
    expect(() => getComparisonCsvSnapshot('a', widget, 'ETH', '1', '[]')).toThrow('session');
    live(bar(60000, 4));
    expect(getComparisonCsvSnapshot('a', widget, 'ETH', '1', config).revision).not.toBe(snapshot.revision);
    release();
    expect(() => getComparisonCsvSnapshot('a', widget, 'ETH', '1', config)).toThrow('session');
    manager.dispose();
  });

  it('rejects failed sources and preserves a replacement owner after stale cleanup', async () => {
    const source: ComparisonDataSource = { history: async () => { throw new Error('offline'); }, subscribe: () => () => {} };
    const failed = new ComparisonSeriesManager(() => {}, source);
    const empty = new ComparisonSeriesManager(() => {}, { history: async () => ({ bars: [], source: null }), subscribe: () => () => {} });
    const config = JSON.stringify([{ exchange: 'OKX', symbol: 'BTC' }]);
    const widget = {};
    const releaseOld = registerComparisonCsvOwner('same', { widget, symbol: 'ETH', interval: '1', config, manager: failed });
    failed.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 200 });
    await Promise.resolve(); await Promise.resolve();
    expect(() => getComparisonCsvSnapshot('same', widget, 'ETH', '1', config)).toThrow('not ready');
    empty.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 200 });
    await Promise.resolve();
    const releaseNew = registerComparisonCsvOwner('same', { widget, symbol: 'ETH', interval: '1', config, manager: empty });
    releaseOld();
    expect(getComparisonCsvSnapshot('same', widget, 'ETH', '1', config).columns[0].values).toEqual([]);
    releaseNew(); failed.dispose(); empty.dispose();
  });

  it('exports Pine and comparison columns together with independent timestamp alignment', async () => {
    const manager = new ComparisonSeriesManager(() => {}, { history: async () => ({ bars: [bar(60000, 3)], source: null }), subscribe: () => () => {} });
    const config = JSON.stringify([{ exchange: 'OKX', symbol: 'BTC' }]);
    const widget = {};
    const release = registerComparisonCsvOwner('pine', { widget, symbol: 'ETH', interval: '1', config, manager });
    manager.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 200 });
    await Promise.resolve();
    const comparison = getComparisonCsvSnapshot('pine', widget, 'ETH', '1', config);
    const result = { metadata: { values: 'raw', timeUnit: 'seconds' }, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close' }], data: [Float64Array.from([60, 10]), Float64Array.from([120, 11])] } as RustExportedData;
    expect(rawChartDataToCsv(result, [{ title: 'Pine', times: [120], values: [42] }, ...comparison.columns])).toBe('time_utc_seconds,close,Pine,Comparison OKX:BTC close\r\n60,10,,3\r\n120,11,42,3\r\n');
    release(); manager.dispose();
  });

  it('adopts an earlier source bar into a selected export range without using future bars', async () => {
    const manager = new ComparisonSeriesManager(() => {}, { history: async () => ({ bars: [bar(60_000, 3), bar(210_000, 99)], source: null }), subscribe: () => () => {} });
    const config = JSON.stringify([{ exchange: 'OKX', symbol: 'BTC' }]);
    const widget = {};
    const release = registerComparisonCsvOwner('range', { widget, symbol: 'ETH', interval: '1', config, manager });
    manager.add({ exchange: 'OKX', symbol: 'BTC' }, { resolution: '1', from: 0, to: 300 });
    await Promise.resolve();
    const comparison = getComparisonCsvSnapshot('range', widget, 'ETH', '1', config);
    const result = { metadata: { values: 'raw', timeUnit: 'seconds' }, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close' }], data: [Float64Array.from([120, 11]), Float64Array.from([180, 12])] } as RustExportedData;
    expect(rawChartDataToCsv(result, comparison.columns)).toContain('120,11,3\r\n180,12,3\r\n');
    release(); manager.dispose();
  });
});
