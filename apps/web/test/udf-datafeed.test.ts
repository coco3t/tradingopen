import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import { UdfDatafeed } from '../src/chart/udf-datafeed';

const info = { name: 'A', ticker: 'A' } as LibrarySymbolInfo;
const resolution = '1' as ResolutionString;
const json = (value: unknown) => new Response(JSON.stringify(value));
const config = { supports_search: true, supports_marks: true, supports_time: true, supports_timescale_marks: true };
afterEach(() => vi.useRealTimers());

describe('UDF chart adapter', () => {
  it('converts UDF nextTime seconds to milliseconds for public and private history', async () => {
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher: vi.fn(async () => json({ s: 'no_data', nextTime: -42 })) });
    const period = { from: 10, to: 50, countBack: 2, firstDataRequest: true };
    const meta = await new Promise<any>((resolve, reject) => feed.getBars(info, resolution, period, (_bars, metadata) => resolve(metadata), reject));
    expect(meta).toEqual({ noData: true, nextTime: -42_000 });
    expect((await feed.fetchPrivateHistory(info, resolution, period)).meta).toEqual(meta);
    expect(feed.historyNextTimeUnit).toBe('milliseconds');
    feed.destroy();
  });
  it('advertises only supported capabilities and adapts search, resolution, history and errors', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.includes('/config')) return json(config);
      if (path.includes('/search')) return json([{ symbol: 'A' }]);
      if (path.includes('/symbols')) return json({ name: 'A', ticker: 'A', 'exchange-listed': 'X', 'exchange-traded': 'X' });
      if (path.includes('symbol=ERR')) return json({ s: 'error', errmsg: 'bad history' });
      return json({ s: 'ok', t: [42], c: [3] });
    });
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher });
    const ready = await new Promise<any>((resolve) => feed.onReady(resolve));
    expect(ready).toMatchObject({ supports_search: true, supports_marks: true, supports_time: true, supports_timescale_marks: true, supports_group_request: false });
    expect(feed.getQuotes).toBeTypeOf('function');
    expect(await new Promise((resolve) => feed.searchSymbols('a', '', '', resolve))).toEqual([{ symbol: 'A' }]);
    expect(await new Promise((resolve, reject) => feed.resolveSymbol('A', resolve, reject))).toMatchObject({ ticker: 'A' });
    const period = { from: 10, to: 50, countBack: 2, firstDataRequest: true };
    const bars = await new Promise<any>((resolve, reject) => feed.getBars(info, resolution, period, (data, meta) => resolve({ data, meta }), reject));
    expect(bars.data[0].time).toBe(42000);
    await expect(new Promise((resolve, reject) => feed.getBars({ ...info, ticker: 'ERR' }, resolution, period, resolve, reject))).rejects.toBe('bad history');
    feed.destroy();
  });

  it('surfaces malformed history through onError without blocking another history request', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const symbol = new URL(String(input)).searchParams.get('symbol');
      return symbol === 'BAD'
        ? json({ s: 'ok', t: [2, 1], c: [20, 10] })
        : json({ s: 'ok', t: [1, 2], c: [10, 20] });
    });
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher });
    const onResult = vi.fn();
    const onError = vi.fn();
    feed.getBars({ ...info, ticker: 'BAD' }, resolution, { from: 0, to: 3, countBack: 2, firstDataRequest: true }, onResult, onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('UDF history: bars must be strictly ascending by time'));
    expect(onResult).not.toHaveBeenCalled();

    const goodBars = await new Promise<any>((resolve, reject) => {
      feed.getBars({ ...info, ticker: 'GOOD' }, resolution, { from: 0, to: 3, countBack: 2, firstDataRequest: true }, resolve, reject);
    });
    expect(goodBars.map((bar: { time: number }) => bar.time)).toEqual([1000, 2000]);
    feed.destroy();
  });

  it('replaces duplicate ids, shares polling and resets when a previous bar is missing', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(json({ s: 'ok', t: [1, 2], c: [1, 2] })).mockResolvedValueOnce(json({ s: 'ok', t: [4, 5], c: [4, 5] }));
    const report = vi.fn(); const old = vi.fn(); const current = vi.fn(); const other = vi.fn(); const reset = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, pollingIntervalMs: 1000, onError: report });
    feed.subscribeBars(info, resolution, old, 'same', reset);
    feed.subscribeBars(info, resolution, current, 'same', reset);
    feed.subscribeBars(info, resolution, other, 'other', reset);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(1); expect(old).not.toHaveBeenCalled(); expect(current).toHaveBeenCalledTimes(1); expect(other).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reset).toHaveBeenCalledTimes(2); expect(report).toHaveBeenCalledTimes(2);
    feed.unsubscribeBars('other'); feed.destroy(); expect(vi.getTimerCount()).toBe(0);
  });

  it('times out even if fetch ignores abort, reports failure, and clears timers on destroy', async () => {
    vi.useFakeTimers();
    const report = vi.fn(); const onError = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher: vi.fn(() => new Promise(() => {})), requestTimeoutMs: 100, onError: report });
    feed.getBars(info, resolution, { from: 0, to: 10, countBack: 1, firstDataRequest: true }, vi.fn(), onError);
    await vi.advanceTimersByTimeAsync(100);
    expect(onError).toHaveBeenCalledWith('UDF request timed out');
    feed.onReady(vi.fn()); await vi.advanceTimersByTimeAsync(0); feed.destroy(); await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fetches the fixed UDF /time response only when enabled and returns Unix seconds', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/config')) return json({ supports_search: true, supports_time: true });
      if (path.endsWith('/time')) return json(1_700_000_123);
      throw new Error(`Unexpected UDF endpoint: ${path}`);
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const ready = await new Promise<any>((resolve) => feed.onReady(resolve));
    expect(ready.supports_time).toBe(true);
    const serverTime = vi.fn();
    feed.getServerTime(serverTime);
    await vi.waitFor(() => expect(serverTime).toHaveBeenCalledWith(1_700_000_123));
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(['/config', '/time']);
    feed.destroy();
  });

  it('does not request /time when unsupported and reports invalid time responses', async () => {
    const unsupportedFetcher = vi.fn(async () => json({ supports_search: true, supports_time: false }));
    const unsupported = new UdfDatafeed({ url: 'https://udf.test', fetcher: unsupportedFetcher });
    const noTimeCallback = vi.fn();
    unsupported.getServerTime(noTimeCallback);
    await vi.waitFor(() => expect(unsupportedFetcher).toHaveBeenCalledTimes(1));
    expect(noTimeCallback).not.toHaveBeenCalled();
    unsupported.destroy();

    const report = vi.fn();
    const invalidFetcher = vi.fn(async (url: RequestInfo | URL) => new URL(String(url)).pathname.endsWith('/config')
      ? json({ supports_search: true, supports_time: true })
      : json('1700000000seconds'));
    const invalid = new UdfDatafeed({ url: 'https://udf.test', fetcher: invalidFetcher, onError: report });
    invalid.getServerTime(vi.fn());
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'UDF time: invalid response' })));
    invalid.destroy();
  });

  it('does not invoke the server-time callback after destruction', async () => {
    let releaseTime!: (response: Response) => void;
    const fetcher = vi.fn((url: RequestInfo | URL) => new URL(String(url)).pathname.endsWith('/config')
      ? Promise.resolve(json({ supports_search: true, supports_time: true }))
      : new Promise<Response>((resolve) => { releaseTime = resolve; }));
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const callback = vi.fn();
    feed.getServerTime(callback);
    await vi.waitFor(() => expect(releaseTime).toBeTypeOf('function'));
    feed.destroy();
    releaseTime(json(1_700_000_123));
    await Promise.resolve();
    expect(callback).not.toHaveBeenCalled();
  });

});

