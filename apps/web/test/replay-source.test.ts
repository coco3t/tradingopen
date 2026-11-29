import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import type { ReplayBaseFeed, ReplaySource } from '../src/chart/replay-datafeed';
vi.mock('../src/services/api', () => ({ api: { getHistoryWithSource: vi.fn() } }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import { api } from '../src/services/api';
import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { ReplayDatafeed } from '../src/chart/replay-datafeed';

const start = Date.UTC(2025, 0, 1);
const bar = (n: number): Bar => ({ time: start + n * 60000, open: n, high: n, low: n, close: n, volume: 1 });
const symbol = { name: 'A', ticker: 'A', exchange: 'X' } as any;
const resolution = '1' as any;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('source-isolated replay', () => {
  it('maps missing volume to the datafeed contract for private history and stepped cache bars', async () => {
    const missing = { ...bar(0), volume: NaN }; const zero = { ...bar(1), volume: 0 };
    const base = { subscribeBars: vi.fn(), unsubscribeBars: vi.fn() } as unknown as ReplayBaseFeed;
    const source: ReplaySource = { readCache: () => [missing, zero], fetchHistory: vi.fn().mockResolvedValue({ bars: [missing, zero] }) };
    const feed = new ReplayDatafeed(base, undefined, undefined, undefined, source); const tick = vi.fn(); const result = vi.fn();
    feed.subscribeBars(symbol, resolution, tick, 'id', vi.fn()); feed.startReplay(start);
    feed.getBars(symbol, resolution, { from: 0, to: start / 1000, countBack: 10, firstDataRequest: false }, result, vi.fn());
    await vi.waitFor(() => expect(result).toHaveBeenCalled());
    feed.startReplay(start + 60000);
    feed.getBars(symbol, resolution, { from: 0, to: start / 1000, countBack: 10, firstDataRequest: false }, result, vi.fn());
    await vi.waitFor(() => expect(result).toHaveBeenCalledTimes(2));
    expect(result.mock.calls[1][0][0]).not.toHaveProperty('volume');
    expect(feed.stepForward()).toBe(true);
    expect(tick.mock.calls[0][0].volume).toBe(0);
    feed.startReplay(start);
    expect(feed.stepForward()).toBe(true);
    expect(tick.mock.calls[1][0]).not.toHaveProperty('volume');
    feed.destroy();
  });
  it('uses private source for bounded history and prefetch, excludes future and restores live ticks', async () => {
    const cacheSpy = vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([bar(50)]);
    let live!: (bar: any) => void;
    const base = { getBars: vi.fn(), subscribeBars: vi.fn((_i, _r, cb) => { live = cb; }), unsubscribeBars: vi.fn() } as unknown as ReplayBaseFeed;
    const source: ReplaySource = { readCache: vi.fn(() => []), fetchHistory: vi.fn().mockResolvedValueOnce({ bars: [bar(0), bar(1), bar(2)] }).mockResolvedValueOnce({ bars: [bar(1), bar(2)] }) };
    const changed = vi.fn(); const tick = vi.fn();
    const feed = new ReplayDatafeed(base, changed, () => ({ bars: [bar(50)], resolution: '1', symbol: 'A' }), undefined, source);
    expect(feed.supportsExchangeComparisons).toBe(false);
    feed.subscribeBars(symbol, resolution, tick, 'id', vi.fn()); feed.startReplay(start + 60000);
    const visible = vi.fn();
    feed.getBars(symbol, resolution, { from: start / 1000, to: start / 1000 + 200, countBack: 10, firstDataRequest: true }, visible, vi.fn());
    await vi.waitFor(() => expect(visible).toHaveBeenCalled());
    expect(visible.mock.calls[0][0]).toEqual([bar(0)]);
    expect(base.getBars).not.toHaveBeenCalled();
    live(bar(10)); expect(tick).not.toHaveBeenCalled();
    expect(feed.stepForward()).toBe(false);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(start + 120000));
    expect(tick).toHaveBeenCalledWith(bar(1));
    expect(cacheSpy).not.toHaveBeenCalled(); expect(api.getHistoryWithSource).not.toHaveBeenCalled();
    feed.stopReplay(); live(bar(10)); expect(tick).toHaveBeenLastCalledWith(bar(10));
  });

  it('discards pending private results after a replay generation changes', async () => {
    let finish!: (value: { bars: Bar[] }) => void;
    const source: ReplaySource = { readCache: () => [], fetchHistory: () => new Promise((resolve) => { finish = resolve; }) };
    const base = { subscribeBars: vi.fn(), unsubscribeBars: vi.fn() } as unknown as ReplayBaseFeed;
    const feed = new ReplayDatafeed(base, undefined, undefined, undefined, source);
    const callback = vi.fn(); feed.startReplay(start + 60000);
    feed.getBars(symbol, resolution, { from: 0, to: start / 1000, countBack: 10, firstDataRequest: false }, callback, vi.fn());
    feed.stopReplay(); finish({ bars: [bar(0)] }); await Promise.resolve();
    expect(callback).not.toHaveBeenCalled();
  });
});
