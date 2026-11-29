import { afterEach, describe, expect, it, vi } from 'vitest';
import { UdfDatafeed } from '../src/chart/udf-datafeed';
import { UdfClient } from '../src/chart/udf-client';
const json = (value: unknown) => new Response(JSON.stringify(value));
afterEach(() => vi.useRealTimers());

describe('UDF group and quotes', () => {
  it('keeps successful groups and retries failed groups on the next search', async () => {
    let failures = 1;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const parsed = new URL(String(url));
      if (parsed.pathname.endsWith('/config')) return json({});
      const group = parsed.searchParams.get('group');
      if (group === 'B' && failures-- > 0) return new Response('', { status: 503 });
      return json({ symbol: [group], 'exchange-listed': group, 'exchange-traded': group });
    });
    const client = new UdfClient('https://example.test', fetcher, undefined, ['A', 'B']);
    expect(await client.searchGroups('')).toMatchObject([{ symbol: 'A' }]);
    expect(await client.searchGroups('')).toMatchObject([{ symbol: 'A' }, { symbol: 'B' }]);
    expect(fetcher).toHaveBeenCalledTimes(5);
    await client.searchGroups('');
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('returns an empty result when every group fails and retries later', async () => {
    let available = false;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('/config')) return json({});
      return available ? json({ symbol: ['AAA'], 'exchange-listed': 'X', 'exchange-traded': 'X' }) : new Response('', { status: 503 });
    });
    const client = new UdfClient('https://example.test', fetcher, undefined, ['X']);
    expect(await client.searchGroups('')).toEqual([]);
    available = true;
    expect(await client.searchGroups('')).toMatchObject([{ symbol: 'AAA' }]);
  });

  it('rejects malformed successful group responses', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/config') ? json({}) : json({ symbol: 'invalid' }));
    const client = new UdfClient('https://example.test', fetcher, undefined, ['X']);
    await expect(client.searchGroups('')).rejects.toThrow('UDF symbol_info: invalid response');
  });

  it('loads group columns once, searches and resolves names, full names, and currency', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/config') ? json({ supports_group_request: true, supported_resolutions: ['1D'] }) : json({
      symbol: ['AAA', 'BBB'], ticker: ['A', 'B'], type: 'stock', description: ['Alpha', 'Beta'], 'exchange-listed': 'NYSE', 'exchange-traded': 'NYSE',
      'currency-code': ['USD', 'EUR'], 'unit-id': 'shares', 'supported-resolutions': ['1', '1D'], 'intraday-multipliers': [['1', '5'], ['1']],
      timezone: 'Etc/UTC', pricescale: 100, 'session-regular': '24x7', minmovement: 1,
    }));
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, symbolGroups: ['NYSE', 'NYSE'] });
    expect(await new Promise<any>((resolve) => feed.onReady(resolve))).toMatchObject({ supports_group_request: true });
    expect(await new Promise<any>((resolve) => feed.searchSymbols('beta', 'NYSE', 'stock', resolve))).toMatchObject([{ symbol: 'BBB', full_name: 'NYSE:BBB' }]);
    expect(await new Promise<any>((resolve, reject) => feed.resolveSymbol('NYSE:AAA', resolve, reject, { currencyCode: 'USD' }))).toMatchObject({ ticker: 'A', intraday_multipliers: ['1', '5'], supported_resolutions: ['1', '1D'] });
    await expect(new Promise((resolve, reject) => feed.resolveSymbol('AAA', resolve, reject, { currencyCode: 'EUR' }))).rejects.toBe('invalid symbol');
    expect(fetcher).toHaveBeenCalledTimes(2); feed.destroy();
  });

  it('uses quotes protocol, forwards errors, shares fast and ordinary requests, and cleans up', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const names = new URL(String(url)).searchParams.get('symbols')!.split(',');
      if (names.includes('ERR')) return json({ s: 'error', errmsg: 'quote unavailable' });
      return json({ s: 'ok', d: names.map((n) => ({ n, s: 'ok', v: { lp: 5 } })) });
    });
    const report = vi.fn(); const a = vi.fn(); const b = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, fastQuotesIntervalMs: 1000, quotesIntervalMs: 5000, onError: report });
    const getError = vi.fn(); feed.getQuotes(['ERR'], vi.fn(), getError); await vi.advanceTimersByTimeAsync(0);
    expect(getError).toHaveBeenCalledWith('quote unavailable');
    feed.subscribeQuotes(['A', 'B'], ['A'], a, 'a'); feed.subscribeQuotes(['B'], ['A', 'C'], b, 'b');
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('symbols')).toBe('A,C');
    expect(a.mock.calls[0][0].map((q: any) => q.n)).toEqual(['A']);
    expect(b.mock.calls[0][0].map((q: any) => q.n)).toEqual(['A', 'C']);
    await vi.advanceTimersByTimeAsync(4000);
    const requests = fetcher.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('symbols'));
    expect(requests).toContain('A,B');
    feed.unsubscribeQuotes('a'); feed.unsubscribeQuotes('b'); expect(vi.getTimerCount()).toBe(0); feed.destroy();
  });

  it('continues delivering quotes when another subscriber throws', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => json({ s: 'ok', d: [{ n: 'A', s: 'ok', v: { lp: 5 } }] }));
    const report = vi.fn();
    const received = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, fastQuotesIntervalMs: 1000, onError: report });
    feed.subscribeQuotes(['A'], ['A'], () => { throw new Error('listener failed'); }, 'bad');
    feed.subscribeQuotes(['A'], ['A'], received, 'good');
    await vi.advanceTimersByTimeAsync(2000);
    expect(report).toHaveBeenCalledTimes(2);
    expect(report.mock.calls[0][0]).toMatchObject({ message: 'listener failed' });
    expect(received).toHaveBeenCalledTimes(2);
    expect(received.mock.calls[0][0]).toMatchObject([{ n: 'A' }]);
    feed.destroy();
  });

  it('drops responses for replaced or removed subscriptions and destroys pending work', async () => {
    vi.useFakeTimers(); let finish!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, fastQuotesIntervalMs: 1000 });
    const old = vi.fn(); const next = vi.fn();
    feed.subscribeQuotes([], ['A'], old, 'same'); await vi.advanceTimersByTimeAsync(1000);
    feed.subscribeQuotes([], ['A'], next, 'same'); finish(json({ s: 'ok', d: [{ n: 'A', s: 'ok', v: {} }] })); await vi.advanceTimersByTimeAsync(0);
    expect(old).not.toHaveBeenCalled(); expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000); feed.destroy(); finish(json({ s: 'ok', d: [] })); await vi.advanceTimersByTimeAsync(0);
    expect(next).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it('delivers empty successful quotes and reports polling errors without stopping later ticks', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(json({ s: 'ok', d: [] })).mockResolvedValueOnce(json({ s: 'error', errmsg: 'offline' })).mockResolvedValueOnce(json({ s: 'ok', d: [{ n: 'A', s: 'ok', v: { lp: 3 } }] }));
    const report = vi.fn(); const callback = vi.fn();
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, fastQuotesIntervalMs: 1000, onError: report });
    feed.subscribeQuotes([], ['A'], callback, 'a');
    await vi.advanceTimersByTimeAsync(1000); expect(callback).toHaveBeenCalledWith([]);
    await vi.advanceTimersByTimeAsync(1000); expect(report.mock.calls[0][0].message).toBe('offline');
    await vi.advanceTimersByTimeAsync(1000); expect(callback).toHaveBeenCalledTimes(2);
    feed.destroy();
  });
  it('serializes fast and general requests and eventually runs queued general polling', async () => {
    vi.useFakeTimers();
    const pending: Array<(response: Response) => void> = [];
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
    const feed = new UdfDatafeed({ url: 'https://example.test', fetcher, fastQuotesIntervalMs: 1000, quotesIntervalMs: 1000 });
    const callback = vi.fn();
    feed.subscribeQuotes(['B'], ['A'], callback, 'a');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    pending[0](json({ s: 'ok', d: [{ n: 'A', s: 'ok', v: {} }] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('symbols')).toBe('B');
    feed.destroy();
  });
});

