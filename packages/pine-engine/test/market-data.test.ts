import { describe, expect, it, vi } from 'vitest';
import { PineEngine } from '../src/engine';
import { createPineMarketData, getPineBarCloseTime, toKlines } from '../src/market-data';
import type { Bar, PineMarketRequest, PineRuntimeOptions } from '../src/types';

const start = Date.UTC(2024, 0, 1);
const minute = 60_000;

function series(prices: number[], step = minute, time = start): Bar[] {
  return prices.map((price, i) => ({ time: time + i * step, open: price, high: price, low: price, close: price, volume: 1 }));
}

async function plots(code: string, bars: Bar[], options: PineRuntimeOptions = { timeframe: '1' }) {
  const result = await PineEngine.execute(`//@version=6\nindicator("Market data")\n${code}`, bars, options);
  return Object.values(result.plotsData);
}

describe('Pine market contexts', () => {
  it.each([false, true])('discovers normalized secondary accesses per context (external=%s)', async externalMarket => {
    const dependencies = vi.fn();
    const base = series([1, 2, 3]);
    const loader = vi.fn(async () => base);
    const options: PineRuntimeOptions = externalMarket
      ? { symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true, externalLoadBars: loader, onSecondaryDependency: dependencies }
      : { symbol: 'BINANCE:ABC', timeframe: '1', loadBars: loader, onSecondaryDependency: dependencies };
    const source = createPineMarketData(base, options).source;
    const exchange = externalMarket ? 'NYSE' : 'BINANCE';
    await source.getMarketData(`${exchange}:ABC`, '1');
    expect(dependencies).not.toHaveBeenCalled();
    await source.getMarketData('xyz', '1');
    await source.getMarketData(`${exchange}:XYZ`, '1', 1);
    await source.getMarketData(`${exchange}:XYZ`, '5');
    expect(dependencies.mock.calls.map(([dependency]) => dependency)).toEqual([
      { exchange, symbol: 'XYZ', timeframe: '1' },
      { exchange, symbol: 'XYZ', timeframe: '5' },
    ]);
    const other = createPineMarketData(base, options).source;
    await other.getMarketData('XYZ', '1');
    expect(dependencies).toHaveBeenCalledTimes(3);
  });

  it('reports tentative dependencies on failure but not on already cancelled calls', async () => {
    const dependencies = vi.fn();
    const source = createPineMarketData(series([1]), {
      timeframe: '1', onSecondaryDependency: dependencies, loadBars: async () => { throw new Error('offline'); },
    }).source;
    const controller = new AbortController();
    controller.abort();
    await expect(source.getMarketData('OKX:ABC', '1', undefined, undefined, undefined, { signal: controller.signal })).rejects.toThrow();
    expect(dependencies).not.toHaveBeenCalled();
    await expect(source.getMarketData('OKX:ABC', '1')).rejects.toThrow('offline');
    expect(dependencies).toHaveBeenCalledWith({ exchange: 'OKX', symbol: 'ABC', timeframe: '1' });
  });

  it('discovers requests from actual Pine execution', async () => {
    const dependencies = vi.fn();
    await plots('plot(request.security("OKX:XYZ", "1", close))', series([1, 2, 3]), {
      symbol: 'BINANCE:ABC', timeframe: '1', loadBars: async () => series([3, 4, 5]), onSecondaryDependency: dependencies,
    });
    expect(dependencies).toHaveBeenCalledWith({ exchange: 'OKX', symbol: 'XYZ', timeframe: '1' });
  });
  it.each([false, true])('rejects invalid secondary candles from %s external feed and retries without caching failure', async externalMarket => {
    const base = series([1, 2, 3]);
    const invalid: Array<Partial<Bar>> = [
      { time: NaN }, { time: 1.5 }, { closeTime: NaN }, { closeTime: start },
      { open: NaN }, { high: Infinity }, { low: -Infinity }, { close: NaN },
      { high: 0 }, { low: 2 }, { open: 2 }, { close: 2 },
    ];
    for (const bad of invalid) {
      const loader = vi.fn().mockResolvedValueOnce([{ ...base[0], ...bad }]).mockResolvedValueOnce(base);
      const options: PineRuntimeOptions = externalMarket
        ? { symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true, externalLoadBars: loader }
        : { symbol: 'BINANCE:ABC', timeframe: '1', loadBars: loader };
      const source = createPineMarketData(base, options).source;
      const target = externalMarket ? 'NYSE:XYZ' : 'OKX:XYZ';
      await expect(source.getMarketData(target, '1')).rejects.toThrow('Invalid Pine secondary candle');
      expect((await source.getMarketData(target, '1')).map(bar => bar.close)).toEqual([1, 2, 3]);
      expect(loader).toHaveBeenCalledTimes(2);
    }
  });

  it('propagates corrupt secondary data even with ignore_invalid_symbol and validates replay responses', async () => {
    const base = series([1, 2, 3]);
    const loader = vi.fn(async () => [base[0], { ...base[2], high: NaN }]);
    const options: PineRuntimeOptions = { symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true,
      externalLoadBars: loader, endTime: start + minute };
    await expect(plots('plot(request.security("NYSE:XYZ", "1", close, ignore_invalid_symbol=true))', base, options))
      .rejects.toThrow('Invalid Pine secondary candle');
    expect(loader).toHaveBeenCalledWith(expect.objectContaining({ exchange: 'NYSE', symbol: 'XYZ', to: start + minute - 1 }));
  });

  it('preserves missing and zero secondary volume and leaves primary candles unchanged', async () => {
    const base = series([1, 2, 3]);
    const secondary = [{ ...base[0], volume: undefined }, { ...base[1], volume: NaN }, { ...base[2], volume: 0 }];
    const market = createPineMarketData(base, { timeframe: '1', loadBars: async () => secondary });
    const values = await market.source.getMarketData('OKX:XYZ', '1');
    expect(values[0].volume).toBeNaN();
    expect(values[1].volume).toBeNaN();
    expect(values[2].volume).toBe(0);
    const malformedPrimary = [{ ...base[0], close: NaN }];
    expect(createPineMarketData(malformedPrimary, { timeframe: '1' }).klines[0].close).toBeNaN();
  });

  it('isolates loader failures across charts and honors cancellation after a loader resolves', async () => {
    const base = series([1, 2]);
    const bad = createPineMarketData(base, { symbol: 'NYSE:A', timeframe: '1', externalMarket: true,
      externalLoadBars: async () => [{ ...base[0], close: NaN }] }).source;
    const good = createPineMarketData(base, { symbol: 'NYSE:A', timeframe: '5', externalMarket: true,
      externalLoadBars: async () => series([42], 5 * minute) }).source;
    await expect(bad.getMarketData('NYSE:B', '1')).rejects.toThrow('Invalid Pine secondary candle');
    expect((await good.getMarketData('NYSE:B', '5'))[0].close).toBe(42);

    let release!: (bars: Bar[]) => void;
    const source = createPineMarketData(base, { timeframe: '1', loadBars: () => new Promise(resolve => { release = resolve; }) }).source;
    const controller = new AbortController();
    const pending = source.getMarketData('OKX:XYZ', '1', undefined, undefined, undefined, { signal: controller.signal });
    controller.abort(new Error('cancelled'));
    release(base);
    await expect(pending).rejects.toThrow('cancelled');
  });
  it('uses resolved exchange metadata while retaining default secondary-market routing', async () => {
    const loadBars = vi.fn(async ({ exchange, symbol }: PineMarketRequest) => series([exchange === 'OKX' && symbol === 'ETH-USDT' ? 42 : 0]));
    const options: PineRuntimeOptions = { symbol: 'ETHUSDT', exchange: 'BINANCE', timeframe: '1', loadBars,
      symbolInfo: { name: 'ETHUSDT', exchange: 'BINANCE', type: 'crypto', timezone: 'Etc/UTC', session: '24x7',
        currency: 'USDT', basecurrency: 'ETH', minmove: 1, pricescale: 100 } };
    const market = createPineMarketData(series([1, 2]), options);
    const info = await market.source.getSymbolInfo!('BINANCE:ETHUSDT');
    expect(info).toMatchObject({ prefix: 'BINANCE', ticker: 'ETHUSDT', currency: 'USDT', basecurrency: 'ETH', mintick: 0.01,
      pointvalue: 1, mincontract: 1, root: 'ETHUSDT', session: '24x7', volumetype: 'base' });
    expect(await plots(`plot(syminfo.basecurrency == "ETH" and syminfo.currency == "USDT" ? 1 : 0)
plot(syminfo.pointvalue)
plot(syminfo.mincontract)
plot(syminfo.root == "ETHUSDT" ? 1 : 0)
plot(syminfo.volumetype == "base" ? 1 : 0)`, series([1, 2]), options)).toEqual([[1, 1], [1, 1], [1, 1], [1, 1], [1, 1]]);
    const secondary = await market.source.getMarketData('OKX:ETH-USDT', '1');
    expect(secondary[0].close).toBe(42);
    expect(loadBars).toHaveBeenCalledWith(expect.objectContaining({ exchange: 'OKX', symbol: 'ETH-USDT' }));
    const secondaryInfo = await market.source.getSymbolInfo!('OKX:BTCUSDT');
    expect(secondaryInfo).toMatchObject({ ticker: 'BTCUSDT', tickerid: 'OKX:BTCUSDT', main_tickerid: 'BINANCE:ETHUSDT', prefix: 'OKX', basecurrency: 'BTC' });
    expect(await plots('plot(request.security("OKX:BTCUSDT", "1", syminfo.basecurrency == "BTC" ? 1 : 0))', series([1, 2]), options)).toEqual([[1, null]]);
  });

  it('exposes external feed metadata instead of inferred crypto defaults', async () => {
    const options: PineRuntimeOptions = { symbol: 'NASDAQ:AAPL', timeframe: '1', externalMarket: true,
      symbolInfo: { name: 'AAPL', exchange: 'NASDAQ', type: 'stock', description: 'Apple',
        timezone: 'America/New_York', session: '0930-1600', currency: 'USD', basecurrency: 'AAPL', minmove: 1, pricescale: 100 } };
    const info = await createPineMarketData(series([1]), options).source.getSymbolInfo!('NASDAQ:AAPL');
    expect(info).toMatchObject({ ticker: 'AAPL', tickerid: 'NASDAQ:AAPL', prefix: 'NASDAQ', type: 'stock',
      timezone: 'America/New_York', session: '0930-1600', currency: 'USD', basecurrency: 'AAPL', mintick: 0.01 });
    expect(info.pointvalue).toBeNaN();
    expect(await plots('plot(syminfo.prefix == "NASDAQ" and syminfo.type == "stock" ? syminfo.mintick : 0)', series([1, 2]), options)).toEqual([[0.01, 0.01]]);
    const unknown = await createPineMarketData(series([1]), { symbol: 'ABC', externalMarket: true }).source.getSymbolInfo!('ABC');
    expect(unknown.prefix).toBe('');
    expect(unknown.type).toBe('');
    expect(unknown.mintick).toBeNaN();
    const secondary = await createPineMarketData(series([1]), options).source.getSymbolInfo!('NYSE:IBM');
    expect(secondary).toMatchObject({ ticker: 'IBM', tickerid: 'NYSE:IBM', main_tickerid: 'NASDAQ:AAPL', prefix: 'NYSE', type: '', currency: '', basecurrency: '' });
    expect(secondary.mintick).toBeNaN();
  });
  it('keeps the main ticker in requested contexts with and without supplied metadata', async () => {
    const loadBars = vi.fn(async () => series([10, 20]));
    const code = `plot(request.security("OKX:BTCUSDT", "1", syminfo.tickerid == "OKX:BTCUSDT" and syminfo.main_tickerid == "BINANCE:ETHUSDT" ? 1 : 0))
plot(request.security("BINANCE:SOLUSDT", "1", syminfo.tickerid == "BINANCE:SOLUSDT" and syminfo.main_tickerid == "BINANCE:ETHUSDT" ? 1 : 0))`;
    const options: PineRuntimeOptions = { symbol: 'ETHUSDT', exchange: 'BINANCE', timeframe: '1', loadBars };
    expect(await plots(code, series([1, 2]), options)).toEqual([[1, 1], [1, 1]]);
    expect(await plots(code, series([1, 2]), { ...options, symbolInfo: { name: 'ETHUSDT' } })).toEqual([[1, 1], [1, 1]]);
    const external = { symbol: 'NASDAQ:AAPL', timeframe: '1', externalMarket: true, externalLoadBars: loadBars };
    expect(await plots('plot(request.security("NYSE:IBM", "1", syminfo.tickerid == "NYSE:IBM" and syminfo.main_tickerid == "NASDAQ:AAPL" ? 1 : 0))', series([1, 2]), external)).toEqual([[1, 1]]);
  });
  it('keeps external chart bars isolated from crypto secondary sources', async () => {
    const loadBars = vi.fn(async () => series([99, 99, 99]));
    const options: PineRuntimeOptions = { symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true, loadBars };
    const base = series([1, 2, 3]);
    expect(await plots('plot(request.security(syminfo.tickerid, "1", close))', base, options)).toEqual([[1, 2, 3]]);
    await expect(plots('plot(request.security("BINANCE:ABC", "1", close))', base, options)).rejects.toThrow('current chart feed');
    await expect(plots('plot(request.security(syminfo.tickerid, "5", close))', base, options)).rejects.toThrow('current chart feed');
    expect(loadBars).not.toHaveBeenCalled();
  });
  it('uses only the explicitly supplied external loader and enforces the replay boundary', async () => {
    const endTime = start + 2 * minute;
    const externalLoadBars = vi.fn(async (_request: PineMarketRequest) => series([10, 20, 30, 40], 2 * minute));
    const loadBars = vi.fn(async () => series([99]));
    const result = await plots('plot(request.security("NASDAQ:XYZ", "2", close, lookahead=barmerge.lookahead_on))', series([1, 2, 3, 4]),
      { symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true, externalLoadBars, loadBars, endTime });
    expect(result).toEqual([[10, 10]]);
    expect(externalLoadBars.mock.calls[0][0]).toMatchObject({ exchange: 'NASDAQ', symbol: 'XYZ', timeframe: '2', to: endTime - 1 });
    expect(loadBars).not.toHaveBeenCalled();
  });
  it('isolates cancellation between identical secondary requests and retries failures', async () => {
    const controllers: AbortSignal[] = [];
    const resolvers: Array<(bars: Bar[]) => void> = [];
    const loadBars = vi.fn(({ signal }: PineMarketRequest) => new Promise<Bar[]>((resolve, reject) => {
      if (signal) {
        controllers.push(signal);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }
      resolvers.push(resolve);
    }));
    const { source } = createPineMarketData(series([1]), { timeframe: '1', loadBars });
    const first = new AbortController();
    const second = new AbortController();
    const a = source.getMarketData('OKX:BTCUSDT', '1', undefined, undefined, undefined, { signal: first.signal });
    const b = source.getMarketData('OKX:BTCUSDT', '1', undefined, undefined, undefined, { signal: second.signal });
    expect(controllers).toEqual([first.signal, second.signal]);
    first.abort(new Error('cancelled'));
    await expect(a).rejects.toThrow('cancelled');
    resolvers[1](series([42]));
    expect((await b)[0].close).toBe(42);

    const retryLoad = vi.fn().mockRejectedValueOnce(new Error('temporary')).mockResolvedValue(series([7]));
    const retrySource = createPineMarketData(series([1]), { timeframe: '1', loadBars: retryLoad }).source;
    await expect(retrySource.getMarketData('OKX:BTCUSDT', '1')).rejects.toThrow('temporary');
    expect((await retrySource.getMarketData('OKX:BTCUSDT', '1'))[0].close).toBe(7);
    expect(retryLoad).toHaveBeenCalledTimes(2);
  });

  it('requests independent close prices when symbol or venue changes', async () => {
    const base = series([1, 2, 3]);
    const loadBars = vi.fn(async ({ exchange, symbol }: PineMarketRequest) =>
      symbol === 'ETHUSDT' ? series([11, 12, 13]) : exchange === 'OKX' ? series([21, 22, 23]) : []
    );
    const output = await plots(`
plot(request.security("BINANCE:ETHUSDT", "1", close))
plot(request.security("OKX:BTCUSDT", "1", close))
plot(request.security("", "", close))`, base, { timeframe: '1', loadBars });
    expect(output).toEqual([[11, 12, 13], [21, 22, 23], [1, 2, 3]]);
    expect(loadBars.mock.calls.map(([request]) => `${request.exchange}:${request.symbol}`)).toEqual(['BINANCE:ETHUSDT', 'OKX:BTCUSDT']);
  });

  it('aligns higher-timeframe bars with distinct lookahead semantics', async () => {
    const base = series(Array.from({ length: 10 }, (_, i) => i + 1));
    const output = await plots(`
plot(request.security(syminfo.tickerid, "5", close, lookahead=barmerge.lookahead_off))
plot(request.security(syminfo.tickerid, "5", close, lookahead=barmerge.lookahead_on))`, base);
    expect(output).toEqual([
      [null, null, null, null, 5, 5, 5, 5, 5, 10],
      [5, 5, 5, 5, 5, 10, 10, 10, 10, 10],
    ]);
  });

  it('evaluates all lower-timeframe intrabars from the requested market', async () => {
    const loadBars = vi.fn(async (_request: PineMarketRequest) => series([1, 2, 3, 4, 5, 6], 5 * minute));
    const output = await plots(`
values = request.security_lower_tf("OKX:BTC-USDT", "5", close)
plot(array.size(values))
plot(array.sum(values))`, series([100, 200], 15 * minute), { timeframe: '15', loadBars });
    expect(output).toEqual([[3, 3], [6, 15]]);
    expect(loadBars.mock.calls[0][0]).toMatchObject({ exchange: 'OKX', symbol: 'BTC-USDT', timeframe: '5' });
  });

  it('does not substitute chart bars when the target market is unavailable', async () => {
    const base = series([1, 2, 3]);
    await expect(plots('plot(request.security("OKX:BTCUSDT", "1", close))', base)).rejects.toThrow('Pine market data unavailable');
    expect(await plots('plot(request.security("OKX:BTCUSDT", "1", close, ignore_invalid_symbol=true))', base)).toEqual([[null, null, null]]);
  });

  it('excludes future and unclosed bars while replaying', async () => {
    const endTime = start + 2 * minute;
    const loadBars = vi.fn(async (_request: PineMarketRequest) => series([10, 20, 30, 40], 2 * minute));
    const result = await plots(`
plot(close)
plot(request.security("OKX:BTC-USDT", "2", close, lookahead=barmerge.lookahead_on))`, series([1, 2, 3, 4]), { timeframe: '1', loadBars, endTime });
    expect(result).toEqual([[1, 2], [10, 10]]);
    expect(loadBars.mock.calls[0][0].to).toBe(endTime - 1);
  });

  it('preserves early millisecond bar times and applies the replay close boundary', async () => {
    const early = series([1, 2, 3], minute, minute);
    expect(getPineBarCloseTime(early[0], '1')).toBe(120_000);
    expect(getPineBarCloseTime({ ...early[0], closeTime: 125_000 }, '1')).toBe(125_000);
    expect(toKlines(early, '1', 180_000).map(bar => [bar.openTime, bar.closeTime]))
      .toEqual([[60_000, 120_000], [120_000, 180_000]]);
    const loadBars = vi.fn(async () => early);
    const market = createPineMarketData(early, { timeframe: '1', endTime: 180_000, loadBars });
    expect(market.bars.map(bar => bar.time)).toEqual([60_000, 120_000]);
    expect((await market.source.getMarketData('OKX:BTCUSDT', '1')).map(bar => bar.openTime))
      .toEqual([60_000, 120_000]);
    expect(loadBars.mock.calls[0][0].to).toBe(179_999);
  });

  it('loads pre-epoch secondary candles and applies a pre-epoch replay cutoff', async () => {
    const past = series([10, 20, 30], minute, Date.UTC(1960, 0, 1));
    const cutoff = past[1].time + minute;
    for (const externalMarket of [false, true]) {
      const loader = vi.fn(async (_request: PineMarketRequest) => past);
      const options: PineRuntimeOptions = externalMarket
        ? { symbol: 'NYSE:A', timeframe: '1', externalMarket: true, externalLoadBars: loader }
        : { symbol: 'BINANCE:A', timeframe: '1', loadBars: loader };
      const target = externalMarket ? 'NYSE:B' : 'OKX:B';
      const historical = createPineMarketData(past, options).source;
      expect((await historical.getMarketData(target, '1')).map(bar => bar.close)).toEqual([10, 20, 30]);
      const replay = createPineMarketData(past, { ...options, endTime: cutoff }).source;
      expect((await replay.getMarketData(target, '1')).map(bar => bar.close)).toEqual([10, 20]);
      expect(loader.mock.calls[1][0]).toMatchObject({ to: cutoff - 1 });
    }
  });

  it('computes actual timeframe boundaries and honors the venue closed flag', async () => {
    const base = [
      ...series([1]),
      ...series([2, 3], minute, start + 301 * minute),
    ];
    expect(await plots('plot((time_close - time) / 60000)', base)).toEqual([[1, 1, 1]]);
    expect(getPineBarCloseTime({ time: Date.UTC(2024, 1, 1) }, 'M')).toBe(Date.UTC(2024, 2, 1));

    const now = Math.floor(Date.now() / minute) * minute;
    const [bar] = series([1], minute, now);
    const output = await plots(`
plot(barstate.isconfirmed ? 1 : 0)
plot(barstate.isrealtime ? 1 : 0)`, [{ ...bar, isClosed: true }]);
    expect(output).toEqual([[1], [0]]);
  });
});
