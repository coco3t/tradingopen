import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppFeed } from '../src/chart/app-datafeed';
import { RustChartDataSession } from '../src/chart/rust-chart-data-session';

vi.mock('../src/services/ws', () => ({ marketWs: {} }));
vi.mock('../src/services/api', () => ({ api: {} }));
const json = (value: unknown) => new Response(JSON.stringify(value));
afterEach(() => vi.useRealTimers());

describe('application UDF feed', () => {
  it('only enables exchange comparisons for the built-in crypto feed', () => {
    const options = { onCutoff: vi.fn(), activeSeries: () => ({ bars: [], resolution: '1' }), onPlaying: vi.fn() };
    const crypto = createAppFeed(options);
    const udf = createAppFeed({ ...options, udf: { url: 'https://udf.test' } });
    expect(crypto.replay.supportsExchangeComparisons).toBe(true);
    expect(udf.replay.supportsExchangeComparisons).toBe(false);
    crypto.destroy(); udf.destroy();
  });
  it('routes search, resolution, history and live polling through the selected feed and tears down', async () => {
    vi.useFakeTimers();
    let history = 0;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (path.includes('/config')) return json({ supports_search: true });
      if (path.includes('/search')) return json([{ symbol: 'A', ticker: 'A', full_name: 'X:A', exchange: 'X' }]);
      if (path.includes('/symbols')) return json({ name: 'A', ticker: 'A', 'exchange-listed': 'X', 'exchange-traded': 'X' });
      history++;
      return json({ s: 'ok', t: [1700000000], c: [history] });
    });
    const owner = createAppFeed({ udf: { url: 'https://udf.test', fetcher, pollingIntervalMs: 1000 }, onCutoff: vi.fn(), activeSeries: () => ({ bars: [], resolution: '1', symbol: 'X:A' }), onPlaying: vi.fn() });
    const search = vi.fn(); owner.replay.searchSymbols('A', '', '', search);
    const update = vi.fn(); const error = vi.fn();
    const session = new RustChartDataSession({ id: 'one', symbol: 'X:A', resolution: '1', feed: owner.replay, onUpdate: update, onError: error });
    session.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(search.mock.calls[0][0][0].full_name).toBe('X:A');
    expect(update.mock.calls.at(-1)?.[0].bars[0].close).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(update.mock.calls.at(-1)?.[0].bars[0].close).toBe(2);
    session.dispose(); owner.destroy();
    const count = fetcher.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetcher).toHaveBeenCalledTimes(count);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('surfaces history errors without falling back to exchange data', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/config') ? json({ supports_search: true }) : String(url).includes('/symbols') ? json({ name: 'A', ticker: 'A' }) : json({ s: 'error', errmsg: 'history failed' }));
    const owner = createAppFeed({ udf: { url: 'https://udf.test', fetcher }, onCutoff: vi.fn(), activeSeries: () => ({ bars: [], resolution: '1' }), onPlaying: vi.fn() });
    const error = vi.fn(); const session = new RustChartDataSession({ id: 'one', symbol: 'A', resolution: '1', feed: owner.replay, onUpdate: vi.fn(), onError: error });
    session.start();
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('history failed'));
    session.dispose(); owner.destroy();
  });
});
