import { describe, expect, it, vi } from 'vitest';
import type { LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import { UdfDatafeed } from '../src/chart/udf-datafeed';
import { RustChartDataSession, mergeChartBars } from '../src/chart/rust-chart-data-session';
import { UdfReplaySource } from '../src/chart/udf-replay-source';
import { ReplayDatafeed } from '../src/chart/replay-datafeed';
import { createUdfPineSource } from '../src/chart/udf-pine-source';

vi.mock('../src/services/api', () => ({ api: { getHistoryWithSource: vi.fn() } }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
const epoch = Date.UTC(1960, 0, 1) / 1000;
const info = { name: 'OLD', ticker: 'OLD', exchange: 'X' } as LibrarySymbolInfo;
const resolution = '1' as ResolutionString;
const json = (body: unknown) => new Response(JSON.stringify(body));

describe('pre-epoch UDF chart pipeline', () => {
  it('paginates, loads the viewport, backfills, and carries milliseconds into Pine and replay', async () => {
    const requests: URL[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input)); requests.push(url);
      if (url.pathname.endsWith('/config')) return json({ supports_search: true });
      if (url.pathname.endsWith('/symbols')) return json(info);
      const from = Number(url.searchParams.get('from')), to = Number(url.searchParams.get('to'));
      const times = [epoch, epoch + 60, epoch + 120].filter(t => t >= from && t <= to).slice(0, 2);
      return times.length ? json({ s: 'ok', t: times, c: times.map(t => 1 + (t - epoch) / 60) }) : json({ s: 'no_data' });
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, limitedHistory: { maxResponseLength: 2, expectedOrder: 'earliestFirst' } });
    const updates: any[] = []; const errors: (string | null)[] = [];
    const session = new RustChartDataSession({ id: 'old', symbol: 'OLD', resolution, feed, now: () => (epoch + 180) * 1000, onUpdate: u => updates.push(u), onError: e => errors.push(e) });
    session.start();
    await vi.waitFor(() => expect(updates.at(-1)?.bars.map((b: any) => b.time)).toEqual([epoch, epoch + 60, epoch + 120].map(t => t * 1000)));
    expect(requests.filter(u => u.pathname.endsWith('/history')).some(u => Number(u.searchParams.get('from')) === epoch + 60)).toBe(true);
    await expect(session.ensureVisibleRange({ from: epoch, to: epoch + 120 })).resolves.toBeUndefined();
    session.requestEarlier(epoch);
    await vi.waitFor(() => expect(requests.some(u => u.pathname.endsWith('/history') && Number(u.searchParams.get('to')) === epoch && Number(u.searchParams.get('from')) < epoch)).toBe(true));
    expect(errors.filter(Boolean)).toEqual([]);
    await expect(session.ensureVisibleRange({ from: epoch - 120_000, to: epoch - 119_940 })).rejects.toThrow('No data available');
    const pine = await createUdfPineSource(feed)({ exchange: '' as never, symbol: 'OLD', timeframe: resolution, to: (epoch + 120) * 1000, countBack: 3 });
    expect(pine.map(b => b.time)).toEqual([epoch, epoch + 60, epoch + 120].map(t => t * 1000));
    const source = new UdfReplaySource(feed); const replay = new ReplayDatafeed(source, undefined, undefined, undefined, source);
    replay.startReplay((epoch + 60) * 1000);
    const replayBars = await new Promise<any[]>((resolve, reject) => replay.getBars(info, resolution, { from: epoch, to: epoch + 180, countBack: 3, firstDataRequest: true }, resolve, reject));
    expect(replayBars.map(b => b.time)).toEqual([epoch * 1000]);
    replay.destroy(); session.dispose(); source.destroy();
  });

  it('follows a negative nextTime hint without treating errors as an empty gap', () => {
    const requests: any[] = []; const updates: any[] = []; const errors: any[] = [];
    const feed = {
      historyNextTimeUnit: 'seconds' as const,
      resolveSymbol: (_: string, ok: any) => ok(info),
      getBars: (_info: any, _resolution: any, period: any, ok: any, error: any) => requests.push({ period, ok, error }),
      subscribeBars: vi.fn(), unsubscribeBars: vi.fn(),
    };
    const session = new RustChartDataSession({ id: 'hint', symbol: 'OLD', resolution, feed, now: () => 1_700_000_000_000, onUpdate: u => updates.push(u), onError: e => errors.push(e) });
    session.start();
    requests[0].ok([], { noData: true, nextTime: epoch });
    expect(requests[1].period).toMatchObject({ from: epoch + 60 - 60_000, to: epoch + 60 });
    requests[1].error('offline');
    expect(errors.at(-1)).toBe('offline');
    expect(updates).toHaveLength(0);
    session.dispose();
  });

  it('keeps precision and duplicate precedence, and rejects malformed UDF timestamps', async () => {
    const bar = { time: epoch * 1000, open: 1, high: 3, low: 1, close: 2 };
    expect(mergeChartBars([bar, { ...bar, time: bar.time + 1 }, { ...bar, close: 3 }])).toMatchObject([{ time: bar.time, close: 3 }]);
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher: vi.fn(async () => json({ s: 'ok', t: [epoch + 0.5], c: [1] })) });
    await expect(feed.fetchPrivateHistory(info, resolution, { from: epoch, to: epoch + 60, firstDataRequest: false })).rejects.toThrow('invalid time');
    feed.destroy();
  });
});
