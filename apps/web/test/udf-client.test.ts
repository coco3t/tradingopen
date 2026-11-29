import { describe, expect, it, vi } from 'vitest';
import { UdfClient } from '../src/chart/udf-client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('UDF HTTP protocol', () => {
  it('shares configuration and maps symbol aliases and extension parameters', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('/config')
      ? json({ supports_search: true, supported_resolutions: ['1D'] })
      : json({ name: 'BTC', ticker: 'BTC', 'exchange-listed': 'EX', 'exchange-traded': 'EX2', 'session-regular': '24x7', 'currency-code': 'USD', 'base-currency': 'BTC', minmovement: 1 }));
    const client = new UdfClient('https://example.test/udf/', fetcher);
    const [symbol, config] = await Promise.all([client.resolve('BTC', { currencyCode: 'USD', unitId: 'kg' }), client.configuration()]);
    expect(config.exchanges).toEqual([]);
    expect(symbol).toMatchObject({ base_name: ['EX:BTC'], exchange: 'EX2', session: '24x7', currency_code: 'USD', base_currency: 'BTC', supported_resolutions: ['1D'], has_daily: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls.find(([url]) => String(url).includes('/symbols'))?.[0])).toContain('currencyCode=USD&unitId=kg');
  });

  it('encodes search filters and history parameters, and converts seconds to milliseconds', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('/search') ? json([{ symbol: 'BTC' }]) : json({ s: 'ok', t: [1700000000], c: ['2'], o: ['1'], h: ['3'], l: ['0.5'], v: ['4'] }));
    const client = new UdfClient('https://example.test', fetcher);
    expect(await client.search('btc/usd', 'X Y', 'crypto')).toEqual([{ symbol: 'BTC' }]);
    expect(String(fetcher.mock.calls[0][0])).toContain('query=BTC%2FUSD&type=crypto&exchange=X+Y');
    const result = await client.history({ ticker: 'X:BTC', currency_code: 'USD', unit_id: 'kg' }, '60', { from: 1, to: 2, countBack: 50 });
    expect(result).toEqual({ bars: [{ time: 1700000000000, open: 1, high: 3, low: 0.5, close: 2, volume: 4 }], meta: { noData: false } });
    expect(String(fetcher.mock.calls[1][0])).toContain('from=1&to=2&countback=50&currencyCode=USD&unitId=kg');
  });

  it('handles close-only and converts no_data nextTime to metadata milliseconds', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ s: 'ok', t: [5], c: [8] })).mockResolvedValueOnce(json({ s: 'no_data', nextTime: 4 }));
    const client = new UdfClient('https://example.test', fetcher);
    expect((await client.history({ ticker: 'A' }, '1', { from: 1, to: 9 })).bars[0]).toEqual({ time: 5000, open: 8, high: 8, low: 8, close: 8 });
    expect(await client.history({ ticker: 'A' }, '1', { from: 1, to: 9 })).toEqual({ bars: [], meta: { noData: true, nextTime: 4000 } });
  });

  it('rejects HTTP, protocol, malformed and failed configuration responses and permits retry', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ supports_search: true })).mockResolvedValueOnce(json({ s: 'error', errmsg: 'bad symbol' })).mockResolvedValueOnce(json({ s: 'ok', t: [1, 2], c: [3] }));
    const client = new UdfClient('https://example.test', fetcher);
    await expect(client.configuration()).rejects.toThrow('HTTP 500');
    await expect(client.configuration()).resolves.toMatchObject({ supports_search: true });
    await expect(client.search('x')).rejects.toThrow('bad symbol');
    await expect(client.history({ ticker: 'x' }, '1', { from: 1, to: 2 })).rejects.toThrow('invalid c array');
  });

  it('keeps overlapping requests independent when they finish out of order', async () => {
    const pending: Array<(response: Response) => void> = [];
    const client = new UdfClient('https://example.test', vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve))));
    const first = client.search('old');
    const second = client.search('new');
    pending[1](json([{ symbol: 'NEW' }]));
    pending[0](json([{ symbol: 'OLD' }]));
    expect(await second).toEqual([{ symbol: 'NEW' }]);
    expect(await first).toEqual([{ symbol: 'OLD' }]);
  });
});

describe('UDF history edge cases', () => {
  it('preserves missing and zero volumes and treats timestamps as seconds even near the epoch', async () => {
    const client = new UdfClient('https://example.test', vi.fn().mockResolvedValue(json({ s: 'ok', t: [1, 2], c: [1, 2], v: [null, 0] })));
    const { bars } = await client.history({ ticker: 'A' }, '1', { from: 0, to: 3 });
    expect(bars.map(bar => [bar.time, bar.volume])).toEqual([[1000, undefined], [2000, 0]]);
  });
  it('keeps an empty ok response distinct from no_data', async () => {
    const client = new UdfClient('https://example.test', vi.fn().mockResolvedValue(new Response(JSON.stringify({ s: 'ok', t: [], c: [] }))));
    await expect(client.history({ ticker: 'A' }, '1D', { from: 1, to: 2 })).resolves.toEqual({ bars: [], meta: { noData: false } });
  });

  it('propagates history server errors and rejects partial OHLC arrays', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ s: 'error', errmsg: 'history unavailable' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ s: 'ok', t: [1], c: [2], o: [2] })));
    const client = new UdfClient('https://example.test', fetcher);
    await expect(client.history({ ticker: 'A' }, '1', { from: 1, to: 2 })).rejects.toThrow('history unavailable');
    await expect(client.history({ ticker: 'A' }, '1', { from: 1, to: 2 })).rejects.toThrow('invalid h array');
  });

  it('rejects out-of-order and duplicate bars without affecting concurrent symbol histories', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const symbol = new URL(String(input)).searchParams.get('symbol');
      return symbol === 'BAD'
        ? json({ s: 'ok', t: [2, 1], c: [20, 10] })
        : symbol === 'DUP'
          ? json({ s: 'ok', t: [1, 1], c: [10, 11] })
          : json({ s: 'ok', t: [1, 2], c: [10, 20] });
    });
    const client = new UdfClient('https://example.test', fetcher);
    const [outOfOrder, duplicate] = await Promise.allSettled([
      client.history({ ticker: 'BAD' }, '1', { from: 0, to: 3 }),
      client.history({ ticker: 'DUP' }, '1', { from: 0, to: 3 }),
    ]);
    expect(outOfOrder).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ message: 'UDF history: bars must be strictly ascending by time' }) });
    expect(duplicate).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ message: 'UDF history: bars must be strictly ascending by time' }) });
    await expect(client.history({ ticker: 'GOOD' }, '1', { from: 0, to: 3 })).resolves.toMatchObject({ bars: [{ time: 1000 }, { time: 2000 }] });
  });
});

