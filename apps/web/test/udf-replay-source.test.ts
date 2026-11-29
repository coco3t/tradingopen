import { describe, expect, it, vi } from 'vitest';
import type { DatafeedConfiguration, LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import { UdfDatafeed } from '../src/chart/udf-datafeed';
import { UdfReplaySource } from '../src/chart/udf-replay-source';
vi.mock('../src/services/api', () => ({ api: { getHistoryWithSource: vi.fn() } }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import { ReplayDatafeed } from '../src/chart/replay-datafeed';

const start = Date.UTC(2025, 0, 1);
const info = (exchange: string, ticker = 'A') => ({ name: ticker, ticker, exchange } as LibrarySymbolInfo);
const res = '1' as ResolutionString;
const bar = (minute: number, close = 1) => ({ time: start + minute * 60000, open: close, high: close, low: close, close, volume: 1 });
const period = { from: start / 1000, to: start / 1000 + 300, countBack: 10, firstDataRequest: true };
const feedMock = () => ({ getBars: vi.fn(), subscribeBars: vi.fn(), unsubscribeBars: vi.fn(), destroy: vi.fn(), fetchPrivateHistory: vi.fn() });

describe('UDF replay source', () => {
  it('retains missing and zero volumes in cache and private replay history', async () => {
    const feed = feedMock(); const source = new UdfReplaySource(feed as unknown as UdfDatafeed); const a = info('X');
    const missing = { ...bar(0), volume: undefined }; const zero = { ...bar(1), volume: 0 };
    source.getBars(a, res, period, vi.fn(), vi.fn());
    feed.getBars.mock.calls[0][3]([missing, zero], {});
    expect(source.readCache(a, res).map(value => value.volume)).toEqual([NaN, 0]);
    feed.fetchPrivateHistory.mockResolvedValue({ bars: [missing, zero], meta: {} });
    expect((await source.fetchHistory(a, res, period)).bars.map(value => value.volume)).toEqual([NaN, 0]);
    source.destroy();
  });
  it('isolates feed instances, exchanges, tickers and resolutions and sorts merged history', () => {
    const f1 = feedMock(); const f2 = feedMock();
    const one = new UdfReplaySource(f1 as unknown as UdfDatafeed); const two = new UdfReplaySource(f2 as unknown as UdfDatafeed);
    const a = info('X'); const b = info('Y'); const c = info('X', 'B');
    one.getBars(a, res, period, vi.fn(), vi.fn()); f1.getBars.mock.calls[0][3]([bar(2), bar(0)], {});
    one.getBars(b, res, period, vi.fn(), vi.fn()); f1.getBars.mock.calls[1][3]([bar(1, 2)], {});
    one.getBars(c, res, period, vi.fn(), vi.fn()); f1.getBars.mock.calls[2][3]([bar(1, 3)], {});
    one.getBars(a, '5' as ResolutionString, period, vi.fn(), vi.fn()); f1.getBars.mock.calls[3][3]([bar(1, 5)], {});
    expect(one.readCache(a, res)).toEqual([bar(0), bar(2)]);
    expect(one.readCache(b, res)).toEqual([bar(1, 2)]); expect(one.readCache(c, res)).toEqual([bar(1, 3)]);
    expect(one.readCache(a, '5' as ResolutionString)).toEqual([bar(1, 5)]); expect(two.readCache(a, res)).toEqual([]);
    const copy = one.readCache(a, res); copy[0].close = 99; expect(one.readCache(a, res)[0].close).toBe(1);
    one.destroy(); two.destroy();
  });

  it('keeps newer live data when history arrives late and ignores stale subscription callbacks', () => {
    const feed = feedMock(); const source = new UdfReplaySource(feed as unknown as UdfDatafeed); const a = info('X');
    source.getBars(a, res, period, vi.fn(), vi.fn());
    const tick = vi.fn(); source.subscribeBars(a, res, tick, 'id', vi.fn());
    const first = feed.subscribeBars.mock.calls[0][2]; first(bar(0, 5));
    feed.getBars.mock.calls[0][3]([bar(0, 1), bar(1, 2)], {});
    expect(source.readCache(a, res)).toEqual([bar(0, 5), bar(1, 2)]);
    source.subscribeBars(a, res, tick, 'id', vi.fn()); first(bar(2));
    source.unsubscribeBars('id'); feed.subscribeBars.mock.calls[1][2](bar(3));
    expect(tick).toHaveBeenCalledTimes(1); expect(source.readCache(a, res)).toHaveLength(2);
    source.destroy();
  });

  it('keeps private replay results out of cache, handles no_data and ignores results after destroy', async () => {
    const feed = feedMock(); const source = new UdfReplaySource(feed as unknown as UdfDatafeed); const a = info('X');
    feed.fetchPrivateHistory.mockResolvedValueOnce({ bars: [bar(2)], meta: { noData: false } }).mockResolvedValueOnce({ bars: [], meta: { noData: true, nextTime: 123 } });
    expect((await source.fetchHistory(a, res, period)).bars).toEqual([bar(2)]); expect(source.readCache(a, res)).toEqual([]);
    expect((await source.fetchHistory(a, res, period)).meta).toEqual({ noData: true, nextTime: 123 });
    let finish!: (value: any) => void; feed.fetchPrivateHistory.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const late = source.fetchHistory(a, res, period); source.destroy(); finish({ bars: [bar(0)], meta: {} });
    await expect(late).rejects.toThrow('disposed'); expect(source.readCache(a, res)).toEqual([]);
  });

  it('uses private HTTP history for replay cutoff and never writes future prefetched bars', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ s: 'ok', t: [start / 1000, start / 1000 + 60, start / 1000 + 120], c: [1, 2, 3] })));
    const source = new UdfReplaySource(new UdfDatafeed({ url: 'https://example.test', fetcher }));
    const replay = new ReplayDatafeed(source, undefined, undefined, undefined, source); const a = info('X');
    expect(source.feed.historyNextTimeUnit).toBe('milliseconds');
    expect(source.historyNextTimeUnit).toBe('milliseconds');
    expect(replay.historyNextTimeUnit).toBe('milliseconds');
    replay.startReplay(start + 60000);
    expect(replay.historyNextTimeUnit).toBe('milliseconds');
    const result = await new Promise<any>((resolve, reject) => replay.getBars(a, res, period, resolve, reject));
    expect(result.map((b: any) => b.time)).toEqual([start]); expect(source.readCache(a, res)).toEqual([]);
    replay.stopReplay(); source.destroy();
  });

  it('passes supported server time through both replay wrappers', async () => {
    const serverTime = vi.fn();
    const feed = {
      ...feedMock(),
      onReady: (callback: (config: DatafeedConfiguration) => void) => callback({ supports_time: true, supports_marks: true, supports_timescale_marks: true } as DatafeedConfiguration),
      getServerTime: vi.fn((callback: (time: number) => void) => callback(1_700_000_123)),
    };
    const source = new UdfReplaySource(feed as unknown as UdfDatafeed);
    const sourceReady = await new Promise<DatafeedConfiguration>((resolve) => source.onReady(resolve));
    expect(sourceReady).toMatchObject({ supports_marks: false, supports_timescale_marks: false });
    const replay = new ReplayDatafeed(source, undefined, undefined, undefined, source);
    const ready = await new Promise<DatafeedConfiguration>((resolve) => replay.onReady(resolve));
    expect(ready.supports_time).toBe(true);
    expect(ready.supports_marks).toBe(false);
    expect(ready.supports_timescale_marks).toBe(false);
    replay.getServerTime(serverTime);
    expect(feed.getServerTime).toHaveBeenCalledTimes(1);
    expect(serverTime).toHaveBeenCalledWith(1_700_000_123);
    replay.destroy(); source.destroy();
  });

  it('does not advertise marks through a replay wrapper without mark methods', async () => {
    const base = { onReady: (callback: (config: DatafeedConfiguration) => void) => callback({ supports_marks: true, supports_timescale_marks: true } as DatafeedConfiguration) };
    const replay = new ReplayDatafeed(base as any);
    const config = await new Promise<DatafeedConfiguration>(resolve => replay.onReady(resolve));
    expect(config).toMatchObject({ supports_marks: false, supports_timescale_marks: false });
    replay.destroy();
  });

  it('clears server-time capability if a layer lacks the callback and ignores late callbacks after destroy', () => {
    const noTimeFeed = {
      ...feedMock(),
      onReady: (callback: (config: DatafeedConfiguration) => void) => callback({ supports_time: true } as DatafeedConfiguration),
    };
    const noTimeSource = new UdfReplaySource(noTimeFeed as unknown as UdfDatafeed);
    const unsupportedConfig = vi.fn();
    noTimeSource.onReady(unsupportedConfig);
    expect(unsupportedConfig).toHaveBeenCalledWith(expect.objectContaining({ supports_time: false }));
    noTimeSource.destroy();

    let releaseTime!: (time: number) => void;
    const lateFeed = {
      ...feedMock(),
      getServerTime: vi.fn((callback: (time: number) => void) => { releaseTime = callback; }),
    };
    const source = new UdfReplaySource(lateFeed as unknown as UdfDatafeed);
    const replay = new ReplayDatafeed(source, undefined, undefined, undefined, source);
    const afterReplayDestroy = vi.fn();
    replay.getServerTime(afterReplayDestroy);
    replay.destroy(); releaseTime(1_700_000_123);
    expect(afterReplayDestroy).not.toHaveBeenCalled();

    const afterSourceDestroy = vi.fn();
    const sourceOnly = new UdfReplaySource(lateFeed as unknown as UdfDatafeed);
    sourceOnly.getServerTime(afterSourceDestroy);
    sourceOnly.destroy(); releaseTime(1_700_000_456);
    expect(afterSourceDestroy).not.toHaveBeenCalled();
  });

  it('keeps server time disabled for unsupported UDF config and the default Crypto feed', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ supports_search: true, supports_time: false })));
    const source = new UdfReplaySource(new UdfDatafeed({ url: 'https://udf.test', fetcher }));
    const replay = new ReplayDatafeed(source, undefined, undefined, undefined, source);
    const ready = await new Promise<DatafeedConfiguration>((resolve) => replay.onReady(resolve));
    const timeCallback = vi.fn();
    replay.getServerTime(timeCallback);
    await Promise.resolve();
    expect(ready.supports_time).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(timeCallback).not.toHaveBeenCalled();
    replay.destroy(); source.destroy();

    const cryptoReplay = new ReplayDatafeed();
    const cryptoReady = await new Promise<DatafeedConfiguration>((resolve) => cryptoReplay.onReady(resolve));
    const cryptoTime = vi.fn();
    cryptoReplay.getServerTime(cryptoTime);
    expect(cryptoReady.supports_time).toBe(false);
    expect(cryptoTime).not.toHaveBeenCalled();
    cryptoReplay.destroy();
  });
});

