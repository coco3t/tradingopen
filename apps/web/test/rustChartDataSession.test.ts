import { describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import type { Bar as FeedBar, HistoryCallback, LibrarySymbolInfo, PeriodParams } from 'datafeed-api';
import { mergeChartBars, resolutionToSeconds, RustChartDataSession, type RustChartSessionFeed, type RustChartSessionUpdate } from '../src/chart/rust-chart-data-session';

const time = 1_735_689_600_000;
const bar = (index: number, close = 101): Bar => ({ time: time + index * 60_000, open: 100, high: 110, low: 90, close, volume: 1 });

function fixture() {
  const requests: { period: PeriodParams; callback: HistoryCallback; error: (error: string) => void }[] = [];
  let live: (bar: FeedBar) => void = () => {};
  let reset: () => void = () => {};
  let resolve: (info: LibrarySymbolInfo) => void = () => {};
  const updates: RustChartSessionUpdate[] = [];
  const errors: (string | null)[] = [];
  const feed: RustChartSessionFeed = {
    resolveSymbol: (_symbol, callback) => { resolve = callback; },
    getBars: (_info, _resolution, period, callback, error) => { requests.push({ period, callback, error }); },
    subscribeBars: (_info, _resolution, callback, _listener, onReset) => { live = callback; reset = onReset; },
    unsubscribeBars: vi.fn(),
  };
  const session = new RustChartDataSession({ id: 'test', symbol: 'BTC', resolution: '1', feed, onUpdate: (update) => updates.push({ ...update, bars: [...update.bars] }), onError: (error) => errors.push(error), now: () => time + 100 * 60_000 });
  session.start();
  return { session, requests, updates, errors, feed, resolve: () => resolve({} as LibrarySymbolInfo), live: (value: Bar) => live(value), reset: () => reset() };
}

describe('Rust chart market session', () => {
  it('publishes resolved metadata only for the live session', () => {
    let resolve!: (info: LibrarySymbolInfo) => void;
    const onSymbolResolved = vi.fn();
    const feed: RustChartSessionFeed = {
      resolveSymbol: (_symbol, callback) => { resolve = callback; },
      getBars: vi.fn(), subscribeBars: vi.fn(), unsubscribeBars: vi.fn(),
    };
    const session = new RustChartDataSession({ id: 'meta', symbol: 'X', resolution: '1', feed, onSymbolResolved, onUpdate: vi.fn(), onError: vi.fn() });
    session.start();
    const info = { minmov: 25, pricescale: 100 } as LibrarySymbolInfo;
    resolve(info);
    expect(onSymbolResolved).toHaveBeenCalledOnce();
    expect(onSymbolResolved).toHaveBeenCalledWith(info);
    session.dispose();
    resolve(info);
    expect(onSymbolResolved).toHaveBeenCalledOnce();
  });

  it('normalizes, sorts and deduplicates valid bars with latest source precedence', () => {
    const values = mergeChartBars([bar(2), bar(0), bar(1), { ...bar(4), high: 50 }], [bar(2, 105)]);
    expect(values.map((value) => value.time)).toEqual([bar(0).time, bar(1).time, bar(2).time]);
    expect(values[2].close).toBe(105);
    expect(resolutionToSeconds('3D')).toBe(259200);
    expect(resolutionToSeconds('5S')).toBe(5);
  });

  it('keeps live values and tail bars when delayed history completes', () => {
    const f = fixture();
    f.resolve();
    f.live(bar(2, 108));
    f.live(bar(3));
    f.requests[0].callback([bar(0), bar(1), bar(2)], { noData: false });
    expect(f.updates.at(-1)?.bars).toEqual([bar(0), bar(1), bar(2, 108), bar(3)]);
    expect(f.updates.at(-1)?.preserveViewport).toBe(false);
  });

  it('preserves missing and zero volumes across history, live updates and reset generations', () => {
    const f = fixture(); f.resolve();
    const missing = { ...bar(0), volume: undefined };
    f.live({ ...bar(1), volume: NaN });
    f.requests[0].callback([missing, { ...bar(1), volume: 0 }], { noData: false });
    expect(f.updates.at(-1)!.bars.map(value => value.volume)).toEqual([NaN, NaN]);
    f.reset();
    f.requests[1].callback([{ ...bar(0), volume: 0 }, missing], { noData: false });
    expect(f.updates.at(-1)!.bars[0].volume).toBeNaN();
    f.live({ ...bar(0), volume: 0 });
    expect(f.updates.at(-1)!.bars[0].volume).toBe(0);
  });

  it('discards old reset requests and replaces future history when replay resets', () => {
    const f = fixture();
    f.resolve();
    f.reset();
    f.requests[1].callback([bar(0)], { noData: false });
    f.requests[0].callback([bar(0), bar(1)], { noData: false });
    expect(f.updates).toHaveLength(1);
    expect(f.updates[0].bars).toEqual([bar(0)]);
    f.reset();
    f.requests[2].callback([], { noData: true });
    expect(f.updates.at(-1)?.bars).toEqual([]);
  });

  it('does not merge history requested before the replay boundary changed', () => {
    let replay = { epoch: 1, cutoff: 120_000 };
    const requests: HistoryCallback[] = [];
    let resolve!: (info: LibrarySymbolInfo) => void;
    let reset!: () => void;
    let live!: (value: FeedBar) => void;
    const updates: RustChartSessionUpdate[] = [];
    const feed: RustChartSessionFeed = {
      resolveSymbol: (_symbol, callback) => { resolve = callback; },
      getBars: (_info, _resolution, _period, callback) => { requests.push(callback); },
      subscribeBars: (_info, _resolution, callback, _listener, onReset) => { live = callback; reset = onReset; },
      unsubscribeBars: vi.fn(),
    };
    const session = new RustChartDataSession({ id: 'replay-generation', symbol: 'BTC', resolution: '1', feed,
      getReplayProvenance: () => replay, onUpdate: update => updates.push(update), onError: vi.fn() });
    session.start();
    resolve({} as LibrarySymbolInfo);
    replay = { epoch: 2, cutoff: 60_000 };
    requests[0]([bar(0), bar(1)], { noData: false });
    expect(updates).toEqual([]);
    requests[1]([bar(0)], { noData: false });
    reset();
    requests[2]([bar(0)], { noData: false });
    live(bar(1));
    expect(updates.at(-1)).toMatchObject({ bars: [bar(0), bar(1)], replayEpoch: 2, replayCutoff: 60_000 });
    session.dispose();
  });

  it('loads older history from an initial empty response when its unit is declared', () => {
    for (const unit of ['seconds', 'milliseconds'] as const) {
      const f = fixture(); f.feed.historyNextTimeUnit = unit; f.resolve();
      f.requests[0].callback([], { noData: true, nextTime: unit === 'seconds' ? 60 : 60_000 });
      expect(f.updates).toHaveLength(0);
      expect(f.requests[1].period).toMatchObject({ from: -59880, to: 120, firstDataRequest: false });
      f.requests[1].callback([{ ...bar(0), time: 60_000 }], { noData: false });
      expect(f.updates.at(-1)?.bars.map(value => value.time)).toEqual([60_000]);
      expect(f.updates.at(-1)?.historyLoaded).toBe(true);
    }
  });

  it('limits initial gap searches, preserves undeclared feed behavior and ignores stale results', () => {
    const noUnit = fixture(); noUnit.resolve();
    noUnit.requests[0].callback([], { noData: true, nextTime: 60 });
    expect(noUnit.requests).toHaveLength(1);
    expect(noUnit.updates.at(-1)?.bars).toEqual([]);
    const bounded = fixture(); bounded.feed.historyNextTimeUnit = 'seconds'; bounded.resolve();
    for (let i = 0; i < 8; i++) bounded.requests[i].callback([], { noData: true, nextTime: bounded.requests[i].period.from - 60 });
    expect(bounded.requests).toHaveLength(8);
    expect(bounded.updates.at(-1)?.bars).toEqual([]);
    const stale = fixture(); stale.feed.historyNextTimeUnit = 'seconds'; stale.resolve();
    stale.requests[0].callback([], { noData: true, nextTime: 60 });
    stale.reset(); stale.requests[2].callback([bar(1)], { noData: false });
    stale.requests[1].callback([{ ...bar(0), time: 60_000 }], { noData: false });
    expect(stale.updates.at(-1)?.bars).toEqual([bar(1)]);
    const disposed = fixture(); disposed.feed.historyNextTimeUnit = 'seconds'; disposed.resolve();
    disposed.requests[0].callback([], { noData: true, nextTime: 60 });
    disposed.session.dispose(); disposed.requests[1].callback([bar(0)], { noData: false });
    expect(disposed.updates).toHaveLength(0);
  });

  it('backfills once while preserving realtime and reports exhaustion', () => {
    const f = fixture();
    f.resolve();
    f.requests[0].callback([bar(2), bar(3)], { noData: false });
    f.session.requestEarlier(bar(2).time / 1000);
    f.session.requestEarlier(bar(2).time / 1000);
    expect(f.requests).toHaveLength(2);
    expect(f.requests[1].period.firstDataRequest).toBe(false);
    expect(f.requests[1].period.to).toBe(bar(2).time / 1000);
    f.live(bar(3, 107));
    f.requests[1].callback([bar(0), bar(1), bar(2)], { noData: false });
    expect(f.updates.at(-1)).toEqual({ bars: [bar(0), bar(1), bar(2), bar(3, 107)], preserveViewport: true });
    f.session.requestEarlier(bar(0).time / 1000);
    f.requests[2].callback([], { noData: true });
    f.session.requestEarlier(bar(0).time / 1000);
    expect(f.requests).toHaveLength(3);
  });

  it('follows declared second and millisecond hints across gaps, including early UTC bars', () => {
    for (const unit of ['seconds', 'milliseconds'] as const) {
      const f = fixture(); f.feed.historyNextTimeUnit = unit; f.resolve();
      f.requests[0].callback([{ ...bar(0), time: 120_000_000 }], { noData: false });
      f.session.requestEarlier(120_000);
      const hint = 60;
      f.requests[1].callback([], { noData: true, nextTime: unit === 'seconds' ? hint : hint * 1000 });
      expect(f.requests[2].period).toMatchObject({ from: -59880, to: 120 });
      f.requests[2].callback([{ ...bar(0), time: 60_000 }], { noData: false });
      expect(f.updates.at(-1)?.bars.map(value => value.time)).toEqual([60_000, 120_000_000]);
    }
  });

  it('does not follow undeclared, invalid, future or repeated hints', () => {
    for (const hint of [undefined, NaN, -1, 60_001, 200_000_000]) {
      const f = fixture(); f.feed.historyNextTimeUnit = 'milliseconds'; f.resolve();
      f.requests[0].callback([{ ...bar(0), time: 120_000_000 }], { noData: false });
      f.session.requestEarlier(120_000);
      f.requests[1].callback([], { noData: true, nextTime: hint });
      f.session.requestEarlier(120_000);
      expect(f.requests).toHaveLength(2);
    }
    const f = fixture(); f.resolve(); f.requests[0].callback([bar(0)], { noData: false });
    f.session.requestEarlier(bar(0).time / 1000);
    f.requests[1].callback([], { noData: true, nextTime: 60 });
    expect(f.requests).toHaveLength(2);
    const repeated = fixture(); repeated.feed.historyNextTimeUnit = 'seconds'; repeated.resolve();
    repeated.requests[0].callback([bar(0)], { noData: false });
    repeated.session.requestEarlier(bar(0).time / 1000);
    const hint = repeated.requests[1].period.from - 60;
    repeated.requests[1].callback([], { noData: true, nextTime: hint });
    repeated.requests[2].callback([], { noData: true, nextTime: hint });
    expect(repeated.requests).toHaveLength(3);
  });

  it('bounds gap requests and ignores late responses after disposal', () => {
    const f = fixture(); f.feed.historyNextTimeUnit = 'seconds'; f.resolve();
    f.requests[0].callback([bar(0)], { noData: false });
    f.session.requestEarlier(bar(0).time / 1000);
    for (let i = 1; i <= 8; i++) f.requests[i].callback([], { noData: true, nextTime: f.requests[i].period.from - 60 });
    expect(f.requests).toHaveLength(9);
    const g = fixture(); g.feed.historyNextTimeUnit = 'seconds'; g.resolve();
    g.requests[0].callback([bar(0)], { noData: false });
    g.session.requestEarlier(bar(0).time / 1000);
    g.requests[1].callback([], { noData: true, nextTime: g.requests[1].period.from - 60 });
    g.session.dispose();
    g.requests[2].callback([bar(-2000)], { noData: false });
    expect(g.updates).toHaveLength(1);
  });

  it('rejects a visible range when its hint points before the requested range', async () => {
    const f = fixture(); f.feed.historyNextTimeUnit = 'seconds'; f.resolve();
    f.requests[0].callback([bar(10)], { noData: false });
    const range = { from: bar(0).time / 1000, to: bar(2).time / 1000 };
    const result = f.session.ensureVisibleRange(range);
    f.requests[1].callback([], { noData: true, nextTime: range.from - 60 });
    await expect(result).rejects.toThrow('No data');
    expect(f.requests).toHaveLength(2);
  });

  it('drops a backfill response from before a reset', () => {
    const f = fixture();
    f.resolve();
    f.requests[0].callback([bar(2), bar(3)], { noData: false });
    f.session.requestEarlier(bar(2).time / 1000);
    f.reset();
    f.requests[2].callback([bar(1)], { noData: false });
    f.requests[1].callback([bar(0)], { noData: false });
    expect(f.updates.at(-1)?.bars).toEqual([bar(1)]);
  });

  it('honors millisecond timestamps and rejects invalid rows', () => {
    const { volume: _volume, ...withoutVolume } = bar(0);
    const early = { ...bar(0), time: 60_000 };
    expect(mergeChartBars([early, { ...bar(0), time: 0 }]).map(value => value.time)).toEqual([0, 60_000]);
    expect(mergeChartBars([withoutVolume])[0].volume).toBeNaN();
    expect(mergeChartBars([{ ...bar(0), volume: NaN }, { ...bar(1), volume: null as unknown as number }]).map(value => value.volume)).toEqual([NaN, NaN]);
    expect(mergeChartBars([
      { ...bar(0), volume: Infinity }, { ...bar(0), volume: -1 },
      { ...bar(0), open: NaN }, { ...bar(0), low: 111 },
      { ...bar(0), time: 60_000.5 }, { ...bar(0), time: 60_001 },
      { ...bar(0), time: Number.MAX_SAFE_INTEGER + 1 },
    ])).toEqual([]);
  });

  it('applies the same validation to history and live updates', () => {
    const f = fixture();
    f.resolve();
    const early = { ...bar(0), time: 60_000 };
    f.requests[0].callback([early, { ...early, time: 60_001 }], { noData: false });
    f.live({ ...early, time: 120_000 });
    f.live({ ...early, time: 120_001 });
    expect(f.updates.at(-1)?.bars.map(value => value.time)).toEqual([60_000, 120_000]);
  });

  it('uses full updates for older corrections and tail updates for append or replacement', () => {
    const f = fixture();
    f.resolve();
    f.requests[0].callback([bar(0), bar(1)], { noData: false });
    f.live(bar(0, 108));
    expect(f.updates.at(-1)?.tail).toBeUndefined();
    f.live(bar(2));
    expect(f.updates.at(-1)?.tail).toEqual(bar(2));
  });

  it('does not subscribe when a synchronous history callback disposes the session', () => {
    let session: RustChartDataSession;
    const subscribe = vi.fn();
    const feed: RustChartSessionFeed = {
      resolveSymbol: (_symbol, callback) => callback({} as LibrarySymbolInfo),
      getBars: (_info, _resolution, _period, callback) => callback([bar(0)], { noData: false }),
      subscribeBars: subscribe,
      unsubscribeBars: vi.fn(),
    };
    session = new RustChartDataSession({ id: 'sync', symbol: 'BTC', resolution: '1', feed,
      onUpdate: () => session.dispose(), onError: () => {} });
    session.start();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('ignores callbacks after disposal before or after symbol resolution', () => {
    const early = fixture();
    early.session.dispose();
    early.resolve();
    expect(early.requests).toHaveLength(0);
    const active = fixture();
    active.resolve();
    active.session.dispose();
    active.session.dispose();
    active.requests[0].callback([bar(0)], { noData: false });
    active.live(bar(1));
    expect(active.updates).toHaveLength(0);
    expect(active.feed.unsubscribeBars).toHaveBeenCalledTimes(1);
  });
  it('loads an uncached target, preserves the viewport and reuses its coverage', async () => {
    const f = fixture(); f.resolve();
    f.requests[0].callback([bar(10), bar(11)], { noData: false });
    const range = { from: bar(0).time / 1000, to: bar(2).time / 1000 };
    const result = f.session.ensureVisibleRange(range);
    expect(f.requests[1].period).toMatchObject({ ...range, firstDataRequest: false });
    f.live(bar(11, 108));
    f.requests[1].callback([bar(0), bar(1), bar(2), bar(11)], { noData: false });
    await result;
    expect(f.updates.at(-1)).toEqual({ bars: [bar(0), bar(1), bar(2), bar(10), bar(11, 108)], preserveViewport: true });
    await f.session.ensureVisibleRange(range);
    expect(f.requests).toHaveLength(2);
  });

  it('rejects no data, unrelated countBack bars and feed errors distinctly', async () => {
    const f = fixture(); f.resolve(); f.requests[0].callback([bar(10)], { noData: false });
    const range = { from: bar(0).time / 1000, to: bar(2).time / 1000 };
    const empty = f.session.ensureVisibleRange(range);
    f.requests[1].callback([], { noData: true });
    await expect(empty).rejects.toThrow('No data');
    const unrelated = f.session.ensureVisibleRange(range);
    f.requests[2].callback([bar(-2)], { noData: false });
    await expect(unrelated).rejects.toThrow('No data');
    const failed = f.session.ensureVisibleRange(range);
    f.requests[3].error('Network failed');
    await expect(failed).rejects.toThrow('Network failed');
    expect(f.updates).toHaveLength(1);
  });

  it('serializes rapid jumps, rejects superseded requests and ignores their response', async () => {
    const f = fixture(); f.resolve(); f.requests[0].callback([bar(10)], { noData: false });
    const first = f.session.ensureVisibleRange({ from: bar(0).time / 1000, to: bar(1).time / 1000 });
    const second = f.session.ensureVisibleRange({ from: bar(3).time / 1000, to: bar(4).time / 1000 });
    await expect(first).rejects.toThrow('superseded');
    expect(f.requests).toHaveLength(2);
    f.requests[1].callback([bar(0)], { noData: false });
    expect(f.requests).toHaveLength(3);
    expect(f.updates).toHaveLength(1);
    f.requests[2].callback([bar(3)], { noData: false });
    await second;
    expect(f.updates.at(-1)?.bars).toEqual([bar(3), bar(10)]);
  });

  it('cancels navigation on reset or disposal and discards stale callbacks', async () => {
    const f = fixture(); f.resolve(); f.requests[0].callback([bar(10)], { noData: false });
    const range = { from: bar(0).time / 1000, to: bar(1).time / 1000 };
    const reset = f.session.ensureVisibleRange(range);
    f.reset();
    await expect(reset).rejects.toThrow('reset');
    f.requests[2].callback([bar(11)], { noData: false });
    f.requests[1].callback([bar(0)], { noData: false });
    expect(f.updates.at(-1)?.bars).toEqual([bar(11)]);
    const disposed = f.session.ensureVisibleRange(range);
    f.session.dispose();
    await expect(disposed).rejects.toThrow('disposal');
    f.requests[3].callback([bar(0)], { noData: false });
    expect(f.updates.at(-1)?.bars).toEqual([bar(11)]);
  });

  it('reports loading, empty, error and connection recovery without hiding source', () => {
    const statuses: any[] = [];
    let connection: (value: 'connecting' | 'connected' | 'disconnected') => void = () => {};
    let result: HistoryCallback = () => {};
    let fail: (error: string) => void = () => {};
    const unsubscribe = vi.fn();
    const feed: RustChartSessionFeed = {
      resolveSymbol: (_symbol, resolve) => resolve({} as LibrarySymbolInfo),
      getBars: (_info, _res, _period, callback, error) => { result = callback; fail = error; },
      subscribeBars: () => {}, unsubscribeBars: () => {},
      subscribeConnectionStatus: (callback) => { connection = callback; callback('connecting'); return unsubscribe; },
    };
    const session = new RustChartDataSession({ id: 'status', symbol: 'BTC', resolution: '1', feed, onUpdate: () => {}, onError: () => {}, onStatus: status => statuses.push(status) });
    session.start();
    result([], { noData: true, source: 'mock' } as any);
    expect(statuses.at(-1)).toMatchObject({ history: 'empty', source: 'mock', connection: 'connecting' });
    connection('disconnected');
    expect(statuses.at(-1).connection).toBe('disconnected');
    connection('connected');
    session.reload();
    fail('offline');
    expect(statuses.at(-1)).toMatchObject({ history: 'error', connection: 'connected', error: 'offline' });
    session.dispose();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

});
