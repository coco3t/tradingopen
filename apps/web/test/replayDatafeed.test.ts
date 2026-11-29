import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
vi.mock('../src/services/api', () => ({ api: { getHistoryWithSource: vi.fn().mockResolvedValue({ bars: [] }) } }));
import { api } from '../src/services/api';
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { getReplayBars, ReplayDatafeed } from '../src/chart/replay-datafeed';

const start = Date.UTC(2025, 0, 1);
const bar = (minute: number, extra: Partial<Bar> = {}): Bar => ({
  time: start + minute * 60_000, open: 1, high: 2, low: 1, close: 2, volume: 1, ...extra,
});
const info = { name: 'BTCUSDT', ticker: 'BTCUSDT', exchange: 'BINANCE' } as any;
const period = { from: start / 1000 + 600, to: start / 1000 + 1200, countBack: 10, firstDataRequest: true } as any;

function setup(active?: () => { bars: Bar[]; resolution: string }) {
  const base = { getBars: vi.fn(), subscribeBars: vi.fn(), unsubscribeBars: vi.fn() };
  const cutoffChange = vi.fn();
  const playingChange = vi.fn();
  const feed = new ReplayDatafeed(base as unknown as CryptoDatafeed, cutoffChange, active, playingChange);
  return { base, feed, cutoffChange, playingChange };
}

beforeEach(() => { vi.mocked(api.getHistoryWithSource).mockResolvedValue({ bars: [], source: null }); });
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('ReplayDatafeed', () => {
  it('normalizes missing volume in delegated history and live callbacks', () => {
    const { base, feed } = setup(); const result = vi.fn(); const tick = vi.fn();
    feed.getBars(info, '1' as any, period, result, vi.fn());
    base.getBars.mock.calls[0][3]([bar(0, { volume: NaN }), bar(1, { volume: 0 })], {});
    expect(result.mock.calls[0][0].map((value: Bar) => value.volume)).toEqual([undefined, 0]);
    feed.subscribeBars(info, '1' as any, tick, 'id', vi.fn());
    base.subscribeBars.mock.calls[0][2](bar(0, { volume: null as unknown as number }));
    base.subscribeBars.mock.calls[0][2](bar(1, { volume: 0 }));
    expect(tick.mock.calls[0][0]).not.toHaveProperty('volume');
    expect(tick.mock.calls[1][0].volume).toBe(0);
    feed.destroy();
  });
  it('anchors initial history to the cutoff and excludes unfinished and future candles', () => {
    const { base, feed } = setup();
    feed.startReplay(start + 3 * 60_000);
    const result = vi.fn();
    feed.getBars(info, '1' as any, period, result, vi.fn());
    expect(base.getBars.mock.calls[0][2]).toMatchObject({ from: start / 1000 - 420, to: start / 1000 + 180 });
    base.getBars.mock.calls[0][3]([bar(1), bar(2), bar(3), bar(0, { isClosed: false })], { source: 'test' });
    expect(result).toHaveBeenCalledWith([bar(1), bar(2)], { source: 'test', noData: false });
    expect(getReplayBars([bar(0), bar(1)], '1', start + 60_000)).toEqual([bar(0)]);
  });

  it('returns no future range and truncates a range crossing the cursor', () => {
    const { base, feed } = setup();
    feed.startReplay(start + 3 * 60_000);
    const result = vi.fn();
    feed.getBars(info, '1' as any, { ...period, firstDataRequest: false }, result, vi.fn());
    expect(result).toHaveBeenCalledWith([], { noData: true });
    expect(base.getBars).not.toHaveBeenCalled();
    feed.getBars(info, '1' as any, { ...period, from: start / 1000, firstDataRequest: false }, result, vi.fn());
    expect(base.getBars.mock.calls[0][2].to).toBe(start / 1000 + 180);
  });

  it('replaces duplicate subscriptions, blocks stale callbacks and restores live ticks', () => {
    const { base, feed } = setup();
    const first = vi.fn(), second = vi.fn(), reset = vi.fn();
    feed.subscribeBars(info, '1' as any, first, 'id', reset);
    const staleTick = base.subscribeBars.mock.calls[0][2];
    feed.subscribeBars(info, '5' as any, second, 'id', reset);
    expect(base.unsubscribeBars).toHaveBeenCalledWith('id');
    const tick = base.subscribeBars.mock.calls[1][2];
    staleTick(bar(0));
    feed.startReplay(start + 60_000);
    tick(bar(1));
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    feed.stopReplay();
    tick(bar(2));
    expect(second).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledTimes(2);
    feed.unsubscribeBars('id');
    tick(bar(3));
    expect(second).toHaveBeenCalledOnce();
  });

  it('steps to the earliest closed candle and emits each eligible bar in order per resolution', () => {
    const bars = [bar(4), bar(2), bar(1, { isClosed: false }), bar(0)];
    const { feed, cutoffChange } = setup(() => ({ bars, resolution: '1' }));
    const cache = vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([bar(2), bar(0), bar(2), bar(1)]);
    const tick = vi.fn();
    feed.subscribeBars(info, '1' as any, tick, 'id', vi.fn());
    feed.startReplay(start + 60_000);
    expect(feed.stepForward()).toBe(true);
    expect(cutoffChange).toHaveBeenCalledWith(start + 3 * 60_000);
    expect(tick.mock.calls.map(([value]) => value.time)).toEqual([bar(1).time, bar(2).time]);
    cache.mockReturnValue([]);
    expect(feed.stepForward()).toBe(true);
    expect(feed.stepForward()).toBe(false);
  });

  it('does not play outside replay or accept invalid speeds', () => {
    vi.useFakeTimers();
    const { feed, playingChange } = setup(() => ({ bars: [], resolution: '1' }));
    feed.play();
    expect(feed.getIsPlaying()).toBe(false);
    feed.setSpeed(NaN);
    feed.setSpeed(0);
    expect(feed.getPlaySpeed()).toBe(1);
    feed.startReplay(start);
    feed.play();
    vi.advanceTimersByTime(1000);
    expect(playingChange.mock.calls).toEqual([[true], [false]]);
  });
  it('fetches an uncached resolution privately and completes a manual step', async () => {
    const { feed, cutoffChange } = setup(() => ({ bars: [], resolution: '5' }));
    const tick = vi.fn();
    const future = bar(0, { closeTime: start + 5 * 60_000 });
    vi.mocked(api.getHistoryWithSource).mockResolvedValueOnce({ bars: [future], source: 'test' });
    const cache = vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([]);
    feed.subscribeBars(info, '5' as any, tick, 'id', vi.fn());
    feed.startReplay(start);
    expect(feed.stepForward()).toBe(false);
    await vi.waitFor(() => expect(cutoffChange).toHaveBeenCalledWith(start + 5 * 60_000));
    expect(tick).toHaveBeenCalledWith(future);
    expect(cache).toHaveBeenCalled();
    expect(api.getHistoryWithSource).toHaveBeenCalledOnce();
  });

  it('discards an old session fetch and old history callbacks after stop or restart', async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.getHistoryWithSource).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { base, feed, cutoffChange } = setup(() => ({ bars: [], resolution: '1' }));
    const tick = vi.fn(), result = vi.fn();
    feed.subscribeBars(info, '1' as any, tick, 'id', vi.fn());
    feed.startReplay(start);
    feed.getBars(info, '1' as any, period, result, vi.fn());
    feed.stepForward();
    feed.stopReplay();
    feed.startReplay(start + 60_000);
    resolve({ bars: [bar(0)], source: null });
    base.getBars.mock.calls[0][3]([bar(3)], {});
    await Promise.resolve();
    expect(tick).not.toHaveBeenCalled();
    expect(result).not.toHaveBeenCalled();
    expect(cutoffChange).not.toHaveBeenCalled();
  });

  it('waits during playback for a fetch and stops after an empty result', async () => {
    vi.useFakeTimers();
    let resolve!: (value: any) => void;
    vi.mocked(api.getHistoryWithSource).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { feed } = setup(() => ({ bars: [], resolution: '1' }));
    feed.subscribeBars(info, '1' as any, vi.fn(), 'id', vi.fn());
    feed.startReplay(start);
    feed.play();
    vi.advanceTimersByTime(1000);
    expect(feed.getIsPlaying()).toBe(true);
    resolve({ bars: [], source: null });
    await Promise.resolve();
    vi.advanceTimersByTime(1000);
    expect(feed.getIsPlaying()).toBe(false);
  });

  it('does not apply a pending step after the active resolution changes', async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.getHistoryWithSource).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    let resolution = '1';
    const { feed, cutoffChange } = setup(() => ({ bars: [], resolution }));
    feed.subscribeBars(info, '1' as any, vi.fn(), 'old', vi.fn());
    feed.startReplay(start);
    feed.stepForward();
    resolution = '5';
    feed.subscribeBars(info, '5' as any, vi.fn(), 'new', vi.fn());
    resolve({ bars: [bar(0)], source: null });
    await Promise.resolve();
    expect(cutoffChange).not.toHaveBeenCalled();
    expect(feed.getReplayCutoffTime()).toBe(start);
  });

  it('cancels a pending manual step when paused', async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.getHistoryWithSource).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { feed, cutoffChange } = setup(() => ({ bars: [], resolution: '1' }));
    feed.subscribeBars(info, '1' as any, vi.fn(), 'id', vi.fn());
    feed.startReplay(start);
    feed.stepForward();
    feed.pause();
    resolve({ bars: [bar(0)], source: null });
    await Promise.resolve();
    expect(cutoffChange).not.toHaveBeenCalled();
  });

});
