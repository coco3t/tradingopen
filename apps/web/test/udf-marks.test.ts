import { describe, expect, it, vi } from 'vitest';
import type { LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import { UdfDatafeed } from '../src/chart/udf-datafeed';
import { discoverAppMarkSource } from '../src/chart/app-mark-source';

const symbol = { ticker: 'X:A' } as LibrarySymbolInfo;
const resolution = '15' as ResolutionString;
const json = (value: unknown) => new Response(JSON.stringify(value));
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('UDF marks', () => {
  it('discovers capabilities and adapts array and column responses with request parameters', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith('/config')) return json({ supports_search: true, supports_marks: true, supports_timescale_marks: true });
      expect(Object.fromEntries(u.searchParams)).toEqual({ symbol: 'X:A', from: '10', to: '20', resolution: '15' });
      return u.pathname.endsWith('/timescale_marks')
        ? json({ id: [1, 2], time: [11, 12], color: 'blue', label: ['A', 'B'], tooltip: [['first'], ['second']], imageUrl: ['a.png', 'b.png'] })
        : json([{ id: 'bar', time: 11, imageUrl: 'bar.png' }]);
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const source = await new Promise<any>(resolve => discoverAppMarkSource(feed, resolve));
    expect(source.capabilities).toEqual({ supports_marks: true, supports_timescale_marks: true });
    const bars = await new Promise<any>(resolve => feed.getMarks(symbol, 10, 20, resolve, resolution));
    const times = await new Promise<any>(resolve => feed.getTimescaleMarks(symbol, 10, 20, resolve, resolution));
    expect(bars).toEqual([{ id: 'bar', time: 11, imageUrl: 'bar.png', color: 'red', text: '', label: '', labelFontColor: 'white', minSize: 14 }]);
    expect(times).toMatchObject([{ id: 1, time: 11, color: 'blue', label: 'A', tooltip: ['first'], imageUrl: 'a.png' }, { id: 2, tooltip: ['second'] }]);
    feed.destroy();
  });

  it('does not request disabled channels and returns empty data on malformed responses', async () => {
    const report = vi.fn();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/config')
      ? json({ supports_search: true, supports_marks: true, supports_timescale_marks: false })
      : json({ id: [1, 2], time: [10] }));
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, onError: report });
    const disabled = vi.fn(); feed.getTimescaleMarks(symbol, 10, 20, disabled, resolution);
    expect(await new Promise(resolve => feed.getMarks(symbol, 10, 20, resolve, resolution))).toEqual([]);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('invalid time array') }));
    expect(disabled).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(2);
    feed.destroy();
  });

  it('supports column bar marks and object timescale marks, and reports HTTP errors', async () => {
    const report = vi.fn();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/config')) return json({ supports_search: true, supports_marks: true, supports_timescale_marks: true });
      if (path.endsWith('/timescale_marks')) return json([{ id: 'event', time: 12, color: 'green', label: 'E', tooltip: ['detail'], shape: 'earning' }]);
      if (path.endsWith('/marks')) return json({ id: [1, 2], time: [10, 11], color: 'green', text: ['one', 'two'], label: 'A', minSize: 20 });
      return new Response('', { status: 500 });
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, onError: report });
    expect(await new Promise<any>(resolve => feed.getMarks(symbol, 10, 20, resolve, resolution))).toMatchObject([{ id: 1, color: 'green', text: 'one', label: 'A', minSize: 20 }, { id: 2, text: 'two' }]);
    expect(await new Promise<any>(resolve => feed.getTimescaleMarks(symbol, 10, 20, resolve, resolution))).toMatchObject([{ id: 'event', tooltip: ['detail'], shape: 'earning' }]);
    fetcher.mockResolvedValueOnce(new Response('', { status: 503 }));
    expect(await new Promise(resolve => feed.getMarks(symbol, 10, 20, resolve, resolution))).toEqual([]);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'UDF marks: HTTP 503' }));
    feed.destroy();
  });

  it('suppresses late data and errors after destruction', async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn((url: RequestInfo | URL) => String(url).includes('/config')
      ? Promise.resolve(json({ supports_search: true, supports_marks: true }))
      : new Promise<Response>(resolve => { finish = resolve; }));
    const report = vi.fn(); const callback = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, onError: report });
    feed.getMarks(symbol, 10, 20, callback, resolution);
    await flush(); expect(finish).toBeTypeOf('function');
    feed.destroy(); finish(json([{ id: 1, time: 11 }])); await flush();
    expect(callback).not.toHaveBeenCalled(); expect(report).not.toHaveBeenCalled();
  });
});
