import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/services/api', () => ({ api: {} }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import type { LibrarySymbolInfo, Bar } from 'datafeed-api';
import { ComparisonSeriesManager, alignComparisonSeries } from '../src/chart/comparison-series';
import { formatSymbolPrice } from '../src/chart/symbol-price-format';
import { createUdfComparisonSource, createChartComparisonSource } from '../src/chart/udf-comparison-source';
import { udfSourceId } from '../src/chart/udf-source-id';
import { parseRustPaneState } from '../src/chart/workspace-layout';
import { createHash } from 'node:crypto';
import { UdfDatafeed } from '../src/chart/udf-datafeed';

const symbol = { name: 'MixedCase', ticker: 'MixedCase' } as LibrarySymbolInfo;
const market = { exchange: 'MOCK' as const, symbol: 'MixedCase' };
const start = Date.UTC(2025, 0, 1);
const range = { resolution: '1', from: start / 1000, to: start / 1000 + 10, countBack: 5 };
const bar = (time: number): Bar => ({ time: start + time * 1000, open: 1, high: 1, low: 1, close: 1 });
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

describe('UDF comparison source', () => {
  it('uses the same feed for resolve, private history and isolated subscriptions', async () => {
    const callbacks: Array<(bar: Bar) => void> = [];
    const feed = {
      resolveSymbol: vi.fn((_name, ok) => ok(symbol)),
      fetchPrivateHistory: vi.fn(async () => ({ bars: [bar(3)], meta: {} })),
      subscribeBars: vi.fn((_symbol, _resolution, cb) => callbacks.push(cb)),
      unsubscribeBars: vi.fn(),
    } satisfies Parameters<typeof createUdfComparisonSource>[0];
    const a = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(feed));
    const b = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(feed));
    a.add(market, range); b.add(market, range);
    await flush();
    expect(feed.resolveSymbol).toHaveBeenCalledWith('MixedCase', expect.any(Function), expect.any(Function));
    expect(feed.fetchPrivateHistory).toHaveBeenCalledTimes(2);
    expect(feed.subscribeBars.mock.calls[0][3]).not.toBe(feed.subscribeBars.mock.calls[1][3]);
    a.dispose(); callbacks[0](bar(4)); callbacks[1](bar(5));
    expect(a.getSeries()).toEqual([]);
    expect(b.getSeries()[0].bars.map(x => x.time)).toEqual([start + 3000, start + 5000]);
    expect(feed.unsubscribeBars).toHaveBeenCalledTimes(1);
    b.dispose();
  });

  it('carries each comparison symbol¡¯s own price metadata to its legend', async () => {
    const info = { ...symbol, minmov: 1, pricescale: 32, fractional: true } as LibrarySymbolInfo;
    const feed = {
      resolveSymbol: vi.fn((_name, ok) => ok(info)),
      fetchPrivateHistory: vi.fn(async () => ({ bars: [{ ...bar(3), close: 1.5 }], meta: {} })),
      subscribeBars: vi.fn(), unsubscribeBars: vi.fn(),
    } satisfies Parameters<typeof createUdfComparisonSource>[0];
    const manager = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(feed));
    manager.add(market, range); await flush();
    const legend = alignComparisonSeries([{ ...bar(3), volume: 1 }], manager.getSeries())[0].legend;
    expect(formatSymbolPrice(legend.price!, legend.metadata, 'en-US')).toBe("1'16");
    expect(formatSymbolPrice(107.15285863052351, null, 'en-US')).toBe('107.15285863052351');
    manager.dispose();
  });

  it('bounds history and suppresses live ticks during replay', async () => {
    let tick!: (bar: Bar) => void;
    let cutoff: number | undefined = start / 1000 + 120;
    const feed = {
      resolveSymbol: vi.fn((_name, ok) => ok(symbol)),
      fetchPrivateHistory: vi.fn(async () => ({ bars: [bar(60), bar(120)], meta: {} })),
      subscribeBars: vi.fn((_symbol, _resolution, cb) => { tick = cb; }),
      unsubscribeBars: vi.fn(),
    } satisfies Parameters<typeof createUdfComparisonSource>[0];
    const manager = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(feed, { replayCutoff: () => cutoff }));
    manager.add(market, { ...range, to: start / 1000 + 180 }); await flush(); tick(bar(120));
    expect(feed.fetchPrivateHistory.mock.calls[0][2].to).toBe(start / 1000 + 120);
    expect(manager.getSeries()[0].bars.map(x => x.time)).toEqual([start + 60000]);
    cutoff = undefined; tick(bar(180));
    expect(manager.getSeries()[0].bars.map(x => x.time)).toEqual([start + 60000, start + 180000]);
    manager.dispose();
  });

  it('ignores a late resolve after removal and reports resolve errors', async () => {
    let resolve!: (value: LibrarySymbolInfo) => void;
    const feed = {
      resolveSymbol: vi.fn((_name, ok) => { resolve = ok; }),
      fetchPrivateHistory: vi.fn(async () => ({ bars: [], meta: {} })),
      subscribeBars: vi.fn(), unsubscribeBars: vi.fn(),
    } satisfies Parameters<typeof createUdfComparisonSource>[0];
    const manager = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(feed));
    const id = manager.add(market, range); manager.remove(id); resolve(symbol); await flush();
    expect(feed.subscribeBars).not.toHaveBeenCalled();
    manager.dispose();
    const failing = { ...feed, resolveSymbol: vi.fn((_name, _ok, error) => error('unknown symbol')) } satisfies Parameters<typeof createUdfComparisonSource>[0];
    const other = new ComparisonSeriesManager(() => {}, createUdfComparisonSource(failing));
    other.add(market, range); await flush();
    expect(other.getSeries()[0]).toMatchObject({ status: 'error', error: 'unknown symbol' });
    other.dispose();
  });

  it('persists opaque source identity and refuses comparisons from a different feed', async () => {
    const url = 'https://example.test/feed?token=secret';
    const id = udfSourceId(url);
    expect(id).toBe(`udf-${createHash('sha256').update(url).digest('hex')}`);
    const longUrl = `https://example.test/${'æ•°æ®x'.repeat(50)}`;
    expect(udfSourceId(longUrl)).toBe(`udf-${createHash('sha256').update(longUrl).digest('hex')}`);
    expect(id).not.toContain('secret');
    const saved = parseRustPaneState({ comparisons: [
      { exchange: 'OKX', symbol: ' btc ', color: '#ff0000' },
      { ...market, source: 'udf', sourceId: id, color: '#00ff00' },
    ] }).comparisons!;
    expect(saved[0].symbol).toBe('BTC');
    expect(saved[1].symbol).toBe('MixedCase');
    const feed = { comparisonSourceId: udfSourceId(url + '2'), resolveSymbol: vi.fn(), fetchPrivateHistory: vi.fn(), subscribeBars: vi.fn(), unsubscribeBars: vi.fn() } as unknown as UdfDatafeed;
    const manager = new ComparisonSeriesManager(() => {}, createChartComparisonSource(feed, false));
    manager.add(saved[0], range); manager.add(saved[1], range); await flush();
    expect(manager.getSeries().map(item => item.status)).toEqual(['error', 'error']);
    expect(feed.resolveSymbol).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('searches, resolves and loads comparison history through the selected UDF feed', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/config') return new Response(JSON.stringify({ supports_search: true }));
      if (url.pathname === '/search') return new Response(JSON.stringify([{ symbol: 'MixedCase', ticker: 'MixedCase', description: 'Example' }]));
      if (url.pathname === '/symbols') return new Response(JSON.stringify({ name: 'MixedCase', ticker: 'MixedCase', 'exchange-traded': 'X' }));
      if (url.pathname === '/history') return new Response(JSON.stringify({ s: 'ok', t: [start / 1000, start / 1000 + 60], c: [1, 2] }));
      throw new Error(`Unexpected path ${url.pathname}`);
    });
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher });
    expect((await feed.searchPrivateSymbols('Mixed'))[0].ticker).toBe('MixedCase');
    const manager = new ComparisonSeriesManager(() => {}, createChartComparisonSource(feed, false, { replayCutoff: () => start / 1000 + 60 }));
    manager.add({ ...market, source: 'udf', sourceId: feed.comparisonSourceId }, { ...range, to: start / 1000 + 120 });
    await vi.waitFor(() => expect(manager.getSeries()[0].status).toBe('ready'));
    expect(manager.getSeries()[0].bars.map(item => item.time)).toEqual([start]);
    const historyUrl = new URL(String(fetcher.mock.calls.find(([url]) => new URL(String(url)).pathname === '/history')![0]));
    expect(historyUrl.searchParams.get('symbol')).toBe('MixedCase');
    expect(historyUrl.searchParams.get('to')).toBe(String(start / 1000 + 60));
    manager.dispose(); feed.destroy();
  });
});
