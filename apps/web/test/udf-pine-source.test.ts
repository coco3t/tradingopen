import { expect, it, vi } from 'vitest';
import { UdfDatafeed } from '../src/chart/udf-datafeed';
import { createUdfPineSource } from '../src/chart/udf-pine-source';

it('uses the selected UDF symbol and private history with the replay request boundary', async () => {
  const urls: URL[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input)); urls.push(url);
    const body = url.pathname.endsWith('/config') ? { supports_search: true }
      : url.pathname.endsWith('/symbols') ? { name: 'XYZ', ticker: 'NASDAQ:XYZ' }
      : { s: 'ok', t: [60], c: [42] };
    return new Response(JSON.stringify(body));
  });
  const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
  const bars = await createUdfPineSource(feed)({ exchange: 'NASDAQ' as never, symbol: 'XYZ', timeframe: '5', from: 60_000, to: 119_999, countBack: 2 });
  expect(bars[0]).toMatchObject({ time: 60_000, close: 42 });
  expect(bars[0].volume).toBeNaN();
  expect(urls.find(url => url.pathname.endsWith('/symbols'))?.searchParams.get('symbol')).toBe('NASDAQ:XYZ');
  expect(Object.fromEntries(urls.find(url => url.pathname.endsWith('/history'))!.searchParams)).toMatchObject({ symbol: 'NASDAQ:XYZ', resolution: '5', from: '60', to: '120', countback: '2' });
  feed.destroy();
});

it('aborts in-flight private history without affecting another feed request', async () => {
  const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/config')) return Promise.resolve(new Response(JSON.stringify({ supports_search: true })));
    if (path.endsWith('/symbols')) return Promise.resolve(new Response(JSON.stringify({ name: 'XYZ', ticker: 'XYZ' })));
    return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  });
  const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
  const controller = new AbortController();
  const task = createUdfPineSource(feed)({ exchange: '' as never, symbol: 'XYZ', timeframe: '1', signal: controller.signal });
  await vi.waitFor(() => expect(fetcher.mock.calls.length).toBe(3));
  controller.abort();
  await expect(task).rejects.toThrow();
  feed.destroy();
});

it('cancels grouped symbol resolution without cancelling another consumer', async () => {
  const group = { symbol: ['XYZ'], 'exchange-listed': 'X', 'exchange-traded': 'X' };
  const signals: AbortSignal[] = [];
  const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (new URL(String(input)).pathname.endsWith('/config')) return Promise.resolve(new Response(JSON.stringify({ supports_group_request: true })));
    const signal = init?.signal as AbortSignal | undefined;
    signals.push(signal!);
    if (signals.length > 1) return Promise.resolve(new Response(JSON.stringify(group)));
    return new Promise<Response>((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  });
  const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, symbolGroups: ['X'] });
  const controller = new AbortController();
  const old = feed.resolvePrivateSymbol('XYZ', controller.signal);
  await vi.waitFor(() => expect(signals).toHaveLength(1));
  const current = feed.resolvePrivateSymbol('XYZ');
  controller.abort();
  await expect(old).rejects.toThrow();
  expect(signals[0].aborted).toBe(true);
  expect((await current).name).toBe('XYZ');
  expect(signals[1].aborted).toBe(false);
  expect((await feed.resolvePrivateSymbol('XYZ', new AbortController().signal)).name).toBe('XYZ');
  feed.destroy();
});
