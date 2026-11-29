import { afterEach, describe, expect, it, vi } from 'vitest';
import { UdfClient } from '../src/chart/udf-client';
import { UdfBarPoller } from '../src/chart/udf-bar-poller';

const response = (body: unknown) => new Response(JSON.stringify(body));
const page = (...times: number[]) => response({ s: 'ok', t: times, c: times });
const closingPrices = (times: number[], closes: number[]) => response({ s: 'ok', t: times, c: closes });

describe('limited UDF history', () => {
  it.each([
    ['earliestFirst', [1, 2], [2, 3], [3], [1, 2, 3], 'from=2'],
    ['latestFirst', [3, 4], [2, 3], [1], [1, 2, 3, 4], 'to=3'],
  ] as const)('paginates %s and removes repeated boundary', async (order, first, second, third, expected, query) => {
    const fetcher = vi.fn().mockResolvedValueOnce(page(...first)).mockResolvedValueOnce(page(...second)).mockResolvedValueOnce(page(...third));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: order });
    const result = await client.history({ ticker: 'A' }, '1', { from: 0, to: 10 });
    expect(result.bars.map((bar) => bar.time / 1000)).toEqual(expected);
    expect(String(fetcher.mock.calls[1][0])).toContain(query);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('preserves no_data nextTime and returns the valid first page after follow-up failure', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page(2, 3)).mockResolvedValueOnce(response({ s: 'no_data', nextTime: 1 }))
      .mockResolvedValueOnce(page(2, 3)).mockResolvedValueOnce(response({ s: 'error', errmsg: 'offline' }));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'latestFirst' });
    expect(await client.history({ ticker: 'A' }, '1', { from: 0, to: 5 })).toMatchObject({ meta: { noData: false, nextTime: 1000 } });
    expect(await client.history({ ticker: 'A' }, '1', { from: 0, to: 5 })).toMatchObject({
      bars: [{ time: 2000 }, { time: 3000 }], meta: { noData: false },
    });
  });

  it('still rejects a cancelled follow-up pagination request', async () => {
    const controller = new AbortController();
    let followupStarted!: () => void;
    const started = new Promise<void>(resolve => { followupStarted = resolve; });
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(2, 3))
      .mockImplementationOnce((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        followupStarted();
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'latestFirst' });
    const pending = client.history({ ticker: 'A' }, '1', { from: 0, to: 5 }, controller.signal);
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('stops when a server repeats a full page and does not loop', async () => {
    const fetcher = vi.fn(async () => page(2, 3));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'latestFirst' });
    await expect(client.history({ ticker: 'A' }, '1', { from: 0, to: 5 })).rejects.toThrow('pagination made no progress');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('accounts for a repeated boundary when requesting remaining countback', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const params = new URL(String(url)).searchParams;
      if (params.get('to') === '10') return page(4, 5);
      return page(...[3, 4].slice(-Number(params.get('countback'))));
    });
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'latestFirst' });
    const result = await client.history({ ticker: 'A' }, '1', { from: 0, to: 10, countBack: 3 });
    expect(result.bars.map((bar) => bar.time / 1000)).toEqual([3, 4, 5]);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('countback')).toBe('2');
  });

  it('continues latest-first pagination before from when countback needs older bars', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page(60, 70)).mockResolvedValueOnce(page(40, 50));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'latestFirst' });
    const result = await client.history({ ticker: 'A' }, '1', { from: 100, to: 200, countBack: 4 });
    expect(result.bars.map(bar => bar.time / 1000)).toEqual([40, 50, 60, 70]);
    const next = new URL(String(fetcher.mock.calls[1][0])).searchParams;
    expect(Number(next.get('from'))).toBeLessThan(60);
    expect(next.get('to')).toBe('60');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('continues earliest-first pagination from a countback page before from', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page(40, 50)).mockResolvedValueOnce(page(50, 60)).mockResolvedValueOnce(page(70));
    const client = new UdfClient('https://example.test', fetcher, { maxResponseLength: 2, expectedOrder: 'earliestFirst' });
    const result = await client.history({ ticker: 'A' }, '1', { from: 100, to: 200, countBack: 4 });
    expect(result.bars.map(bar => bar.time / 1000)).toEqual([40, 50, 60, 70]);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('from')).toBe('50');
    expect(new URL(String(fetcher.mock.calls[2][0])).searchParams.get('from')).toBe('60');
  });
});

describe('UDF bar polling', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('requests and delivers second-resolution bars', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    const fetcher = vi.fn().mockImplementation(async () => page(90, 95));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const callback = vi.fn();
    poller.subscribe('seconds', { ticker: 'A' }, '5S', callback);
    await vi.advanceTimersByTimeAsync(1000);
    const query = new URL(String(fetcher.mock.calls[0][0])).searchParams;
    expect(query.get('resolution')).toBe('5S');
    expect(Number(query.get('to')) - Number(query.get('from'))).toBe(50);
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({ time: 95_000 }));
    poller.dispose();
  });

  it('reports a gap when a slow seconds poll skips the previous bar', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    const fetcher = vi.fn().mockResolvedValueOnce(page(90, 92)).mockResolvedValueOnce(page(98, 100));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 10_000);
    const callback = vi.fn(); const onError = vi.fn(); const status = vi.fn();
    poller.subscribe('seconds', { ticker: 'A' }, '2S', callback, onError);
    poller.subscribeStatus('seconds', status);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(new Error('UDF polling: previous bar unavailable'));
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('UDF polling: previous bar unavailable') });
    poller.dispose();
  });

  it('backfills skipped bars in order and retries only the failed listener', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    const fetcher = vi.fn().mockResolvedValueOnce(page(90, 92)).mockResolvedValueOnce(page(98, 100))
      .mockResolvedValueOnce(page(92, 94, 96, 98, 100)).mockResolvedValueOnce(page(100, 102))
      .mockResolvedValueOnce(page(96, 98, 100, 102));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const good: number[] = [], retried: number[] = [];
    let fail = true;
    poller.subscribe('good', { ticker: 'A' }, '2S', bar => good.push(bar.time));
    poller.subscribe('retry', { ticker: 'A' }, '2S', bar => {
      if (bar.time === 96_000 && fail) { fail = false; throw new Error('temporary'); }
      retried.push(bar.time);
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(good).toEqual([92_000, 92_000, 94_000, 96_000, 98_000, 100_000, 100_000, 102_000]);
    expect(retried).toEqual([92_000, 92_000, 94_000, 96_000, 96_000, 98_000, 100_000, 102_000]);
    expect(fetcher).toHaveBeenCalledTimes(5);
    poller.dispose();
  });

  it('does not deliver a late backfill after unsubscribe', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    let finish!: (response: Response) => void;
    const fetcher = vi.fn().mockResolvedValueOnce(page(90, 92)).mockResolvedValueOnce(page(98, 100))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const callback = vi.fn();
    poller.subscribe('seconds', { ticker: 'A' }, '2S', callback);
    await vi.advanceTimersByTimeAsync(2000);
    poller.unsubscribe('seconds');
    finish(page(92, 94, 96, 98, 100));
    await vi.advanceTimersByTimeAsync(0);
    expect(callback).toHaveBeenCalledTimes(1);
    poller.dispose();
  });

  it('does not deliver backfill bars newer than the pulse and then regress', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    const fetcher = vi.fn().mockResolvedValueOnce(page(90, 92)).mockResolvedValueOnce(page(98, 100))
      .mockResolvedValueOnce(page(92, 94, 96, 98, 100, 102));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const delivered: number[] = [];
    poller.subscribe('seconds', { ticker: 'A' }, '2S', bar => delivered.push(bar.time));
    await vi.advanceTimersByTimeAsync(2000);
    expect(delivered).toEqual([92_000, 92_000, 94_000, 96_000, 98_000, 100_000]);
    poller.dispose();
  });

  it('retains every skipped bar when a failed backfill crosses more bars before retry', async () => {
    vi.useFakeTimers(); vi.setSystemTime(100_000);
    const fetcher = vi.fn().mockResolvedValueOnce(page(90, 92)).mockResolvedValueOnce(page(98, 100))
      .mockResolvedValueOnce(page(92, 94, 96, 98, 100)).mockResolvedValueOnce(page(106, 108))
      .mockResolvedValueOnce(page(94, 96, 98, 100, 102, 104, 106, 108));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const accepted: number[] = [], other: number[] = [];
    let fail = true;
    poller.subscribe('retry', { ticker: 'A' }, '2S', bar => {
      if (bar.time === 96_000 && fail) { fail = false; throw new Error('temporary'); }
      accepted.push(bar.time);
    });
    poller.subscribe('other', { ticker: 'A' }, '2S', bar => other.push(bar.time));
    await vi.advanceTimersByTimeAsync(3000);
    expect(accepted).toEqual([92_000, 92_000, 94_000, 96_000, 96_000, 98_000, 100_000, 102_000, 104_000, 106_000, 108_000]);
    expect(other).toEqual([92_000, 92_000, 94_000, 96_000, 98_000, 100_000, 100_000, 102_000, 104_000, 106_000, 108_000]);
    poller.dispose();
  });
  it('shares requests, delivers previous and new bars, and stops its timer', async () => {
    vi.useFakeTimers(); vi.setSystemTime(1_700_000_000_000);
    const fetcher = vi.fn().mockResolvedValueOnce(page(1, 2)).mockResolvedValueOnce(page(2, 3));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const a = vi.fn(); const b = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', a); poller.subscribe('b', { ticker: 'A' }, '1', b);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(1); expect(a.mock.calls.map(([bar]) => bar.time)).toEqual([2000]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000, 3000]);
    expect(b).toHaveBeenCalledTimes(3);
    poller.unsubscribe('a'); poller.unsubscribe('b');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('suppresses pending responses after unsubscribe and dispose', async () => {
    vi.useFakeTimers();
    let finish!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const callback = vi.fn(); poller.subscribe('a', { ticker: 'A' }, '1', callback);
    await vi.advanceTimersByTimeAsync(1000);
    poller.unsubscribe('a'); finish(page(1, 2)); await vi.advanceTimersByTimeAsync(0);
    expect(callback).not.toHaveBeenCalled();
    poller.subscribe('b', { ticker: 'A' }, '1', callback);
    await vi.advanceTimersByTimeAsync(1000); poller.dispose(); finish(page(1, 2)); await vi.advanceTimersByTimeAsync(0);
    expect(callback).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it('does not send an in-flight pulse to listeners added after its tick began', async () => {
    vi.useFakeTimers();
    const pending: Array<(response: Response) => void> = [];
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const a = vi.fn(); const b = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', a);
    await vi.advanceTimersByTimeAsync(1000);
    poller.subscribe('b', { ticker: 'A' }, '1', b);
    pending[0](page(1, 2)); await vi.advanceTimersByTimeAsync(0);
    expect(a.mock.calls.map(([bar]) => bar.time)).toEqual([2000]);
    expect(b).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    pending[1](page(2, 3)); await vi.advanceTimersByTimeAsync(0);
    expect(a.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000, 3000]);
    expect(b.mock.calls.map(([bar]) => bar.time)).toEqual([3000]);
    poller.dispose();
  });

  it('does not overlap slow requests and reports polling errors', async () => {
    vi.useFakeTimers();
    let finish!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const onError = vi.fn(); poller.subscribe('a', { ticker: 'A' }, '1', vi.fn(), onError);
    await vi.advanceTimersByTimeAsync(3000); expect(fetcher).toHaveBeenCalledTimes(1);
    finish(response({ s: 'error', errmsg: 'offline' })); await vi.advanceTimersByTimeAsync(0);
    expect(onError.mock.calls[0][0].message).toBe('offline'); poller.dispose();
  });

  it('isolates throwing bar callbacks without advancing that listener', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(page(1, 2)).mockResolvedValueOnce(page(2, 3));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const bad = vi.fn(() => { throw new Error('consumer bug'); });
    const good = vi.fn(); const errorA = vi.fn(); const errorB = vi.fn(); const statusA = vi.fn(); const statusB = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', bad, errorA);
    poller.subscribe('b', { ticker: 'A' }, '1', good, errorB);
    poller.subscribeStatus('a', statusA); poller.subscribeStatus('b', statusB);
    await vi.advanceTimersByTimeAsync(2000);
    expect(bad.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000]);
    expect(good.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000, 3000]);
    expect(errorA).not.toHaveBeenCalled(); expect(errorB).not.toHaveBeenCalled();
    expect(statusA).toHaveBeenLastCalledWith({ status: 'error', error: new Error('consumer bug') });
    expect(statusB).toHaveBeenLastCalledWith({ status: 'ready' });
    poller.dispose();
  });

  it('retries a callback-failed bar before delivering the next bar and then recovers', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(page(1, 2)).mockResolvedValueOnce(page(2, 3));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const delivered: number[] = [];
    let shouldThrow = true;
    const callback = vi.fn((bar: { time: number }) => {
      if (shouldThrow) { shouldThrow = false; throw new Error('temporary consumer failure'); }
      delivered.push(bar.time);
    });
    const status = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', callback);
    poller.subscribeStatus('a', status);

    await vi.advanceTimersByTimeAsync(1000);
    expect(delivered).toEqual([]);
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('temporary consumer failure') });

    await vi.advanceTimersByTimeAsync(1000);
    expect(delivered).toEqual([2000, 2000, 3000]);
    expect(callback.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000, 2000, 3000]);
    expect(status).toHaveBeenLastCalledWith({ status: 'ready' });
    poller.dispose();
  });

  it('replays a failed new bar after its previous bar was accepted', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(closingPrices([1, 2], [10, 20]))
      .mockResolvedValueOnce(closingPrices([2, 3], [20, 30]))
      .mockResolvedValueOnce(closingPrices([3, 4], [31, 40]));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const accepted: [number, number][] = [];
    const attempted: [number, number][] = [];
    let shouldThrowOnThree = true;
    const callback = vi.fn((bar: { time: number; close: number }) => {
      attempted.push([bar.time, bar.close]);
      if (bar.time === 3000 && bar.close === 30 && shouldThrowOnThree) {
        shouldThrowOnThree = false;
        throw new Error('new bar callback failed');
      }
      accepted.push([bar.time, bar.close]);
    });
    const status = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', callback);
    poller.subscribeStatus('a', status);

    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(accepted).toEqual([[2000, 20], [2000, 20]]);
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('new bar callback failed') });

    await vi.advanceTimersByTimeAsync(1000);
    expect(attempted).toEqual([[2000, 20], [2000, 20], [3000, 30], [3000, 30], [3000, 31], [4000, 40]]);
    expect(accepted).toEqual([[2000, 20], [2000, 20], [3000, 30], [3000, 31], [4000, 40]]);
    expect(status).toHaveBeenLastCalledWith({ status: 'ready' });
    poller.dispose();
  });

  it('continues emitting updates to the current bar timestamp', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(page(1, 2)).mockResolvedValueOnce(page(2));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const callback = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', callback);
    await vi.advanceTimersByTimeAsync(2000);
    expect(callback.mock.calls.map(([bar]) => bar.time)).toEqual([2000, 2000]);
    poller.dispose();
  });

  it('does not declare a stale poll ready after replaying a failed callback', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(page(2, 3)).mockResolvedValueOnce(page(1, 2)).mockResolvedValueOnce(page(2, 3));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    let fail = true;
    const callback = vi.fn(() => { if (fail) { fail = false; throw new Error('temporary'); } });
    const status = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', callback);
    poller.subscribeStatus('a', status);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('temporary') });
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('temporary') });
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenLastCalledWith({ status: 'ready' });
    poller.dispose();
  });

  it('does not retry a retained callback-failed bar after unsubscribe', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue(page(1, 2));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const callback = vi.fn(() => { throw new Error('consumer bug'); });
    const status = vi.fn();
    poller.subscribe('a', { ticker: 'A' }, '1', callback);
    poller.subscribeStatus('a', status);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenLastCalledWith({ status: 'error', error: new Error('consumer bug') });

    poller.unsubscribe('a');
    await vi.advanceTimersByTimeAsync(2000);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenLastCalledWith({ status: 'stopped' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('isolates throwing error callbacks and protects replaced subscriptions during fan-out', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(response({ s: 'error', errmsg: 'offline' })).mockResolvedValueOnce(page(1, 2));
    const poller = new UdfBarPoller(new UdfClient('https://example.test', fetcher), 1000);
    const old = vi.fn(); const replacement = vi.fn(); const otherError = vi.fn(); const other = vi.fn();
    const errorA = vi.fn(() => {
      poller.unsubscribe('b');
      poller.subscribe('b', { ticker: 'A' }, '1', replacement);
      throw new Error('consumer bug');
    });
    poller.subscribe('a', { ticker: 'A' }, '1', vi.fn(), errorA);
    poller.subscribe('b', { ticker: 'A' }, '1', old, otherError);
    poller.subscribe('c', { ticker: 'A' }, '1', other, otherError);
    const bStatus = vi.fn(); const cStatus = vi.fn();
    poller.subscribeStatus('b', bStatus); poller.subscribeStatus('c', cStatus);
    await vi.advanceTimersByTimeAsync(1000);
    expect(bStatus).toHaveBeenLastCalledWith({ status: 'stopped' });
    expect(otherError).toHaveBeenCalledTimes(1);
    expect(cStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }));
    expect(replacement).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(old).not.toHaveBeenCalled(); expect(replacement).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1); expect(cStatus).toHaveBeenLastCalledWith({ status: 'ready' });
    poller.dispose();
  });
});

