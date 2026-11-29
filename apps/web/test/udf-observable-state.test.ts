import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import { UdfDatafeed } from '../src/chart/udf-datafeed';

const json = (value: unknown) => new Response(JSON.stringify(value));
const info = { name: 'A', ticker: 'A' } as LibrarySymbolInfo;
const resolution = '1' as ResolutionString;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('UDF observable state', () => {
  it('records the bounds of the actual time request for countdown consumers', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    let monotonic = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
    let resolveTime!: (response: Response) => void;
    const feed = new UdfDatafeed({ url: 'https://u.test', fetcher: vi.fn((url: RequestInfo | URL) => String(url).endsWith('/config')
      ? Promise.resolve(json({ supports_time: true })) : new Promise<Response>(resolve => { resolveTime = resolve; })) });
    const clock = feed.createServerClock(2000);
    clock.refresh(); await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(300);
    monotonic += 300;
    resolveTime(json(123)); await vi.advanceTimersByTimeAsync(0);
    const sample = clock.getState();
    expect(sample.status).toBe('fresh');
    if (sample.status !== 'fresh') throw new Error('expected fresh clock');
    expect(sample.receivedAt - sample.requestStartedAt).toBe(300);
    expect(sample.wallReceivedAt - sample.wallRequestStartedAt).toBe(300);
    expect(sample.wallReceivedAt).toBe(Date.parse('2026-01-01T00:00:00Z') + 300);
    feed.destroy();
  });
  it('isolates concurrent clocks, cancellation, expiry and destruction', async () => {
    vi.useFakeTimers();
    const requests: { resolve: (response: Response) => void; signal: AbortSignal }[] = [];
    const fetcher = vi.fn((url: RequestInfo | URL, init?: RequestInit) => String(url).endsWith('/config')
      ? Promise.resolve(json({ supports_time: true }))
      : new Promise<Response>(resolve => requests.push({ resolve, signal: init!.signal! })));
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const a = feed.createServerClock(500); const b = feed.createServerClock(500);
    a.refresh(); b.refresh(); await vi.advanceTimersByTimeAsync(0);
    expect(requests).toHaveLength(2);
    a.cancel(); expect(requests[0].signal.aborted).toBe(true);
    requests[0].resolve(json(100)); requests[1].resolve(json(200));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.getState()).toEqual({ status: 'idle' });
    expect(b.getState()).toMatchObject({ status: 'fresh', seconds: 200, requestStartedAt: expect.any(Number), receivedAt: expect.any(Number), wallRequestStartedAt: expect.any(Number), wallReceivedAt: expect.any(Number) });
    await vi.advanceTimersByTimeAsync(500);
    expect(b.getState()).toEqual({ status: 'expired' });
    b.refresh(); await vi.advanceTimersByTimeAsync(0);
    expect(requests).toHaveLength(3);
    feed.destroy(); expect(requests[2].signal.aborted).toBe(true);
    requests[2].resolve(json(300)); await vi.advanceTimersByTimeAsync(0);
    expect(a.getState()).toEqual({ status: 'disposed' });
    expect(b.getState()).toEqual({ status: 'disposed' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports unsupported, invalid responses and timeout without inventing time', async () => {
    vi.useFakeTimers();
    const unsupported = new UdfDatafeed({ url: 'https://u.test', fetcher: vi.fn(async () => json({ supports_time: false })) });
    const clock = unsupported.createServerClock(1000); clock.refresh(); await vi.advanceTimersByTimeAsync(0);
    expect(clock.getState()).toEqual({ status: 'unsupported' }); unsupported.destroy();
    let invalid = true;
    const feed = new UdfDatafeed({ url: 'https://u.test', requestTimeoutMs: 50, fetcher: vi.fn((url: RequestInfo | URL) => String(url).endsWith('/config')
      ? Promise.resolve(json({ supports_time: true })) : invalid ? Promise.resolve(json('bad')) : new Promise(() => {})) });
    const sample = feed.createServerClock(1000); sample.refresh(); await vi.advanceTimersByTimeAsync(0);
    expect(sample.getState()).toMatchObject({ status: 'error', error: { message: 'UDF time: invalid response' } });
    invalid = false; sample.refresh(); await vi.advanceTimersByTimeAsync(50);
    expect(sample.getState()).toMatchObject({ status: 'error', error: { message: 'UDF request timed out' } });
    feed.destroy(); expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start a request when an observer cancels or disposes during loading', () => {
    const fetcher = vi.fn(async () => json({ supports_time: true }));
    const feed = new UdfDatafeed({ url: 'https://u.test', fetcher });
    const clock = feed.createServerClock(1000);
    clock.subscribe(state => { if (state.status === 'loading') clock.dispose(); });
    clock.refresh();
    expect(clock.getState()).toEqual({ status: 'disposed' });
    expect(fetcher).not.toHaveBeenCalled();
    feed.destroy();
  });

  it('isolates poll failure and recovery by listener, and stops observers on replacement', async () => {
    vi.useFakeTimers();
    let fail = true;
    const feed = new UdfDatafeed({ url: 'https://u.test', pollingIntervalMs: 100, fetcher: vi.fn(async (url: RequestInfo | URL) => {
      const symbol = new URL(String(url)).searchParams.get('symbol');
      if (symbol === 'A' && fail) throw new Error('offline');
      return json({ s: 'ok', t: [1], c: [2] });
    }) });
    feed.subscribeBars(info, resolution, vi.fn(), 'a', vi.fn());
    feed.subscribeBars({ ...info, ticker: 'B' }, resolution, vi.fn(), 'b', vi.fn());
    const a = vi.fn(); const b = vi.fn();
    feed.subscribeBarPollingStatus('a', a); feed.subscribeBarPollingStatus('b', b);
    await vi.advanceTimersByTimeAsync(100);
    expect(a).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }));
    expect(b).toHaveBeenLastCalledWith({ status: 'ready' });
    fail = false; await vi.advanceTimersByTimeAsync(100);
    expect(a).toHaveBeenLastCalledWith({ status: 'ready' });
    feed.subscribeBars(info, resolution, vi.fn(), 'a', vi.fn());
    expect(a).toHaveBeenLastCalledWith({ status: 'stopped' });
    const count = a.mock.calls.length; await vi.advanceTimersByTimeAsync(100);
    expect(a).toHaveBeenCalledTimes(count);
    feed.destroy(); expect(b).toHaveBeenLastCalledWith({ status: 'stopped' });
  });
});
