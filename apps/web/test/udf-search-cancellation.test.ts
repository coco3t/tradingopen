import { describe, expect, it, vi } from 'vitest';
import { UdfDatafeed } from '../src/chart/udf-datafeed';

const json = (value: unknown) => new Response(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

describe('cancellable UDF searches', () => {
  it('aborts an old search without affecting a concurrent search or the callback contract', async () => {
    let oldSignal: AbortSignal | undefined;
    let finishOld!: (response: Response) => void;
    const fetcher = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/config')) return Promise.resolve(json({ supports_search: true }));
      if (String(url).includes('query=OLD')) {
        oldSignal = init?.signal ?? undefined;
        return new Promise<Response>(resolve => { finishOld = resolve; });
      }
      return Promise.resolve(json([{ symbol: 'NEW' }]));
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const controller = new AbortController();
    const old = feed.searchPrivateSymbols('old', '', '', controller.signal);
    await tick();
    const current = feed.searchPrivateSymbols('new');
    controller.abort();
    await expect(old).rejects.toBeDefined();
    expect(oldSignal?.aborted).toBe(true);
    expect(await current).toEqual([{ symbol: 'NEW' }]);
    finishOld(json([{ symbol: 'OLD' }]));
    expect(await new Promise(resolve => feed.searchSymbols('new', '', '', resolve))).toEqual([{ symbol: 'NEW' }]);
    feed.destroy();
  });

  it('does not start a search after cancellation while shared configuration loads', async () => {
    let finishConfig!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { finishConfig = resolve; }));
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher });
    const controller = new AbortController();
    const request = feed.searchPrivateSymbols('old', '', '', controller.signal);
    controller.abort();
    finishConfig(json({ supports_search: true }));
    await expect(request).rejects.toBeDefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    feed.destroy();
  });

  it('cancels owned group requests without poisoning shared requests or retries', async () => {
    const signals: AbortSignal[] = [];
    let finishOld!: (response: Response) => void;
    const group = { symbol: ['AAA'], 'exchange-listed': 'X', 'exchange-traded': 'X', description: ['Alpha'] };
    const fetcher = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/config')) return Promise.resolve(json({ supports_group_request: true }));
      signals.push(init!.signal as AbortSignal);
      if (signals.length === 1) return new Promise<Response>(resolve => { finishOld = resolve; });
      return Promise.resolve(json(group));
    });
    const feed = new UdfDatafeed({ url: 'https://udf.test', fetcher, symbolGroups: ['X'] });
    const controller = new AbortController();
    const old = feed.searchPrivateSymbols('a', '', '', controller.signal);
    await tick();
    const shared = new Promise(resolve => feed.searchSymbols('a', '', '', resolve));
    controller.abort();
    await expect(old).rejects.toBeDefined();
    expect(signals[0].aborted).toBe(true);
    expect(await shared).toMatchObject([{ symbol: 'AAA' }]);
    finishOld(json(group));
    expect(await feed.searchPrivateSymbols('a', '', '', new AbortController().signal)).toMatchObject([{ symbol: 'AAA' }]);
    feed.destroy();
  });
});
