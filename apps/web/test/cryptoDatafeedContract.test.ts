import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';

const { getHistory, getSymbols, subscribeBars } = vi.hoisted(() => ({
  getHistory: vi.fn(),
  getSymbols: vi.fn(),
  subscribeBars: vi.fn(),
}));

vi.mock('../src/services/api', () => ({ api: { getHistoryWithSource: getHistory, getSymbols } }));
vi.mock('../src/services/ws', () => ({ marketWs: { subscribeBars } }));

import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { ReplayDatafeed } from '../src/chart/replay-datafeed';

const expectedResolutions = ['1', '3', '5', '15', '30', '60', '120', '240', '1D', '1W', '1M'];

const sampleBar: Bar = {
  time: 1_735_689_600_000,
  open: 100,
  high: 105,
  low: 99,
  close: 103,
  volume: 12,
};

describe('CryptoDatafeed charting-library contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('advertises only implemented mark and time capabilities and supported market resolutions', async () => {
    const feed = new CryptoDatafeed();
    const config = await new Promise<Parameters<Parameters<CryptoDatafeed['onReady']>[0]>[0]>((resolve) => feed.onReady(resolve));

    expect(config.supported_resolutions).toEqual(expectedResolutions);
    expect(config.supports_marks).toBe(false);
    expect(config.supports_timescale_marks).toBe(false);
    expect(config.supports_time).toBe(false);
    expect(feed).not.toHaveProperty('getMarks');
    expect(feed).not.toHaveProperty('getTimescaleMarks');
    expect(feed).not.toHaveProperty('getServerTime');
  });

  it('keeps the replay wrapper aligned with the base feed capabilities', async () => {
    const feed = new ReplayDatafeed(new CryptoDatafeed());
    const config = await new Promise<Parameters<Parameters<ReplayDatafeed['onReady']>[0]>[0]>((resolve) => feed.onReady(resolve));

    expect(config.supported_resolutions).toEqual(expectedResolutions);
    expect(config.supports_marks).toBe(false);
    expect(config.supports_timescale_marks).toBe(false);
    expect(config.supports_time).toBe(false);
  });

  it('searches live catalogs with exchange and type filters and unique tickers', async () => {
    getSymbols.mockImplementation(async (venue: string) => venue === 'OKX'
      ? [{ name: 'BTCUSDT', description: 'Bitcoin', type: 'crypto' }]
      : [{ name: 'BTCUSDT', description: 'Bitcoin', type: 'crypto' }]);
    const feed = new CryptoDatafeed();
    const search = (query: string, exchange = '', type = '') => new Promise<any[]>((resolve) => feed.searchSymbols(query, exchange, type, resolve));
    const results = await search('btc');
    expect(results.map((item) => item.ticker)).toEqual(['BINANCE:BTCUSDT', 'OKX:BTCUSDT']);
    expect((await search('okx:btc', 'OKX', 'crypto')).map((item) => item.exchange)).toEqual(['OKX']);
    expect(await search('okx:btc', 'BINANCE', 'crypto')).toEqual([]);
    expect(await search('btc', '', 'stock')).toEqual([]);
    expect(getSymbols.mock.calls.slice(2).map(([requestedExchange]) => requestedExchange)).toEqual(['OKX', 'BINANCE']);
  });

  it('keeps a successful venue catalog when the other venue fails', async () => {
    getSymbols.mockImplementation(async (venue: string) => {
      if (venue === 'BINANCE') throw new Error('Binance offline');
      return [{ name: 'ETHUSDT', description: 'Ether', type: 'crypto' }];
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const feed = new CryptoDatafeed();
    const results = await new Promise<any[]>((resolve) => feed.searchSymbols('eth', '', '', resolve));

    expect(results.map((item) => item.ticker)).toEqual(['OKX:ETHUSDT']);
    expect(log).toHaveBeenCalledWith('Symbol search failed for BINANCE:', expect.any(Error));
    log.mockRestore();
  });

  it('delivers each callback in request order despite out-of-order responses', async () => {
    let finishFirst!: (value: any[]) => void;
    getSymbols.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }));
    getSymbols.mockResolvedValueOnce([{ name: 'ETHUSDT', type: 'crypto' }]);
    const feed = new CryptoDatafeed();
    const calls: string[] = [];
    feed.searchSymbols('btc', 'BINANCE', '', (items) => calls.push(`first:${items[0]?.symbol}`));
    feed.searchSymbols('eth', 'BINANCE', '', (items) => calls.push(`second:${items[0]?.symbol}`));
    await Promise.resolve();
    expect(calls).toEqual([]);
    finishFirst([{ name: 'BTCUSDT', type: 'crypto' }]);
    await vi.waitFor(() => expect(calls).toEqual(['first:BTCUSDT', 'second:ETHUSDT']));
  });

  it('returns an empty result when every venue fails', async () => {
    getSymbols.mockRejectedValue(new Error('offline'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const feed = new CryptoDatafeed();
    const result = await new Promise<any[]>((resolve) => feed.searchSymbols('BTC', '', '', resolve));
    expect(result).toEqual([]);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it('returns completed catalogs after the deadline and aborts unfinished venue requests once', async () => {
    vi.useFakeTimers();
    let okxSignal: AbortSignal | undefined;
    getSymbols.mockImplementation((venue: string, _search: undefined, signal: AbortSignal) => venue === 'BINANCE'
      ? Promise.resolve([{ name: 'BTCUSDT', type: 'crypto' }])
      : new Promise((_resolve, reject) => {
        okxSignal = signal;
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const feed = new CryptoDatafeed();
    const callback = vi.fn();

    feed.searchSymbols('btc', '', '', callback);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(callback).toHaveBeenCalledOnce());

    expect(callback.mock.calls[0][0].map((item: any) => item.ticker)).toEqual(['BINANCE:BTCUSDT']);
    expect(okxSignal?.aborted).toBe(true);
    expect(callback).toHaveBeenCalledOnce();
  });

  it('resolves only known symbols with authoritative price precision', async () => {
    getSymbols.mockResolvedValue([{ name: 'ETHUSDT', pricescale: 10000, minmov: 1, description: 'ETH / USDT', timezone: 'Etc/UTC',
      base_currency: 'ETH', quote_currency: 'USDT', currency_code: 'USDT' }]);
    const feed = new CryptoDatafeed();
    const resolve = (name: string) => new Promise<any>((done) => feed.resolveSymbol(name, (info) => done(info), (error) => done({ error })));
    expect(await resolve('BINANCE:ETHUSDT')).toEqual(expect.objectContaining({ pricescale: 10000, minmov: 1, description: 'ETH / USDT',
      currency_code: 'USDT', base_currency: 'ETH' }));
    expect(await resolve('BINANCE:UNKNOWN')).toEqual(expect.objectContaining({ error: expect.stringContaining('Unknown symbol') }));
    getSymbols.mockResolvedValue([{ name: 'ETHUSDT' }]);
    expect(await resolve('ETHUSDT')).toEqual(expect.objectContaining({ error: expect.stringContaining('Missing price precision') }));
    getSymbols.mockRejectedValue(new Error('offline'));
    expect(await resolve('ETHUSDT')).toEqual({ error: 'offline' });
  });

  it('still loads historical bars and forwards realtime updates', async () => {
    getHistory.mockResolvedValue({ bars: [sampleBar], source: 'BINANCE' });
    let emitLiveBar: ((bar: Bar) => void) | undefined;
    subscribeBars.mockImplementation((_exchange, _symbol, _resolution, callback) => {
      emitLiveBar = callback;
      return vi.fn();
    });

    const feed = new CryptoDatafeed();
    const symbolInfo = {
      name: 'BTCUSDT',
      ticker: 'BTCUSDT',
      exchange: 'BINANCE',
      pricescale: 100,
    } as any;
    const history = vi.fn();
    const error = vi.fn();

    await feed.getBars(symbolInfo, '1' as any, {
      from: 1_735_680_000,
      to: 1_735_690_000,
      countBack: 1,
      firstDataRequest: true,
    } as any, history, error);
    expect(history).toHaveBeenCalledWith([sampleBar], { noData: false, source: 'BINANCE' });
    expect(error).not.toHaveBeenCalled();

    const live = vi.fn();
    feed.subscribeBars(symbolInfo, '1' as any, live, 'listener-1', vi.fn());
    const nextBar = { ...sampleBar, time: sampleBar.time + 60_000, close: 104 };
    emitLiveBar?.(nextBar);
    expect(live).toHaveBeenCalledWith(nextBar);
    expect(subscribeBars).toHaveBeenCalledOnce();
  });
  it('keeps missing volume out of datafeed callbacks and uses NaN in the shared cache', async () => {
    const missing = { ...sampleBar, volume: null }; const zero = { ...sampleBar, time: sampleBar.time + 60_000, volume: 0 };
    getHistory.mockResolvedValue({ bars: [missing, zero], source: 'BINANCE' });
    let emit!: (bar: unknown) => void;
    subscribeBars.mockImplementation((_exchange, _symbol, _resolution, callback) => { emit = callback; return vi.fn(); });
    const feed = new CryptoDatafeed(); const info = { name: 'VOLUME_TEST', exchange: 'BINANCE' } as any;
    const history = vi.fn(); const tick = vi.fn();
    await feed.getBars(info, '1' as any, { from: 0, to: 2, countBack: 2, firstDataRequest: true }, history, vi.fn());
    expect(history.mock.calls[0][0].map((value: any) => value.volume)).toEqual([undefined, 0]);
    expect(CryptoDatafeed.getLoadedBars('BINANCE:VOLUME_TEST', '1').map(value => value.volume)).toEqual([NaN, 0]);
    feed.subscribeBars(info, '1' as any, tick, 'volume', vi.fn());
    emit({ ...missing, time: zero.time + 60_000 });
    expect(tick.mock.calls[0][0]).not.toHaveProperty('volume');
    emit({ ...zero, time: zero.time + 120_000 });
    expect(tick.mock.calls[1][0].volume).toBe(0);
    expect(CryptoDatafeed.getLoadedBars('BINANCE:VOLUME_TEST', '1').slice(-2).map(value => value.volume)).toEqual([NaN, 0]);
  });
  it('reports empty history and API failures without fabricating candles', async () => {
    const feed = new CryptoDatafeed();
    const info = { name: 'BTCUSDT', exchange: 'BINANCE' } as any;
    const period = { from: 1, to: 2, countBack: 1, firstDataRequest: true } as any;
    const result = vi.fn();
    const error = vi.fn();
    getHistory.mockResolvedValueOnce({ bars: [], source: 'BINANCE' });
    await feed.getBars(info, '1' as any, period, result, error);
    expect(result).toHaveBeenCalledWith([], { noData: true, source: 'BINANCE' });
    getHistory.mockRejectedValueOnce(new Error('Network unavailable'));
    await feed.getBars(info, '1' as any, period, result, error);
    expect(error).toHaveBeenCalledWith('Network unavailable');
    expect(result).toHaveBeenCalledTimes(1);
  });

});
