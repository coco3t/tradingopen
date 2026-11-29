import {
  aggregateCandles, canonicalTimeframe, parseTimeframe, selectSubTimeframe, splitTickerModifier, PineRuntimeError,
  timeframeBarEnd, timeframeBarStart, timeframeSeconds,
  type Kline, type MarketDataSource, type ISymbolInfo,
} from 'pinets';
import type { Bar, ExchangeId, PineRuntimeOptions } from './types';
import { PINE_MARKET_NATIVE_RESOLUTIONS } from '@tradingopen/shared';

const DEFAULT_TIMEFRAME = '60';
const supportedExchanges = new Set<string>(['BINANCE', 'OKX', 'MOCK']);
const nativeTimeframes = new Set<string>(PINE_MARKET_NATIVE_RESOLUTIONS);

export function getPineBarCloseTime(bar: Pick<Bar, 'time' | 'closeTime'>, timeframe: string): number {
  if (typeof bar.closeTime === 'number' && Number.isFinite(bar.closeTime)) return bar.closeTime;
  const openTime = bar.time;
  const period = parseTimeframe(timeframe);
  if (!period) throw new Error(`Invalid Pine timeframe: ${timeframe}`);
  return timeframeBarEnd(openTime, period);
}

export function getPineMarketFetchPlan(timeframe: string, from?: number) {
  const key = canonicalTimeframe(timeframe);
  if (!key) throw new Error(`Invalid Pine timeframe: ${timeframe}`);
  const native = nativeTimeframes.has(key) ? key : selectSubTimeframe(key, nativeTimeframes);
  if (!native) throw new Error(`No candle feed supports Pine timeframe ${timeframe}.`);
  const target = parseTimeframe(key)!;
  const base = parseTimeframe(native)!;
  return {
    native,
    from: from === undefined ? undefined : timeframeBarStart(from, target),
    ratio: key === native ? 1 : target.unit === 'M' ? target.multiplier * 31 : Math.ceil(timeframeSeconds(target) / timeframeSeconds(base)),
  };
}

export function aggregatePineMarketBars(bars: Bar[], timeframe: string, native: string): Bar[] {
  return aggregateCandles(toKlines(bars, native), timeframe, native, { calendarGrid: true }).map((bar) => ({
    time: bar.openTime,
    closeTime: bar.closeTime,
    open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume,
    quoteVolume: bar.quoteAssetVolume,
    trades: bar.numberOfTrades,
    isClosed: bar.closeTime <= Date.now(),
  }));
}

function readTicker(ticker: string, defaultExchange: ExchangeId) {
  const { symbol: plain, modifier } = splitTickerModifier(ticker);
  const separator = plain.indexOf(':');
  const exchange = separator < 0 ? defaultExchange : plain.slice(0, separator).toUpperCase();
  const symbol = plain.slice(separator + 1).toUpperCase();
  if (!symbol || !supportedExchanges.has(exchange)) throw new Error(`Unsupported Pine market symbol: ${ticker}`);
  if (modifier && modifier !== 'standard') throw new Error(`Unsupported Pine market data modifier: ${modifier}`);
  return { exchange: exchange as ExchangeId, symbol };
}

function readExternalTicker(ticker: string, defaultExchange: string) {
  const { symbol: plain, modifier } = splitTickerModifier(ticker);
  const separator = plain.indexOf(':');
  const exchange = separator < 0 ? defaultExchange : plain.slice(0, separator).toUpperCase();
  const symbol = plain.slice(separator + 1).toUpperCase();
  if (!symbol || (modifier && modifier !== 'standard')) throw new Error(`Unsupported Pine market symbol: ${ticker}`);
  return { exchange, symbol };
}

export function toKlines(bars: Bar[], timeframe: string, endTime?: number): Kline[] {
  const seen = new Map<number, Kline>();
  for (const bar of bars) {
    const openTime = bar.time;
    const closeTime = getPineBarCloseTime(bar, timeframe);
    if (endTime !== undefined && (closeTime > endTime || bar.isClosed === false)) continue;
    seen.set(openTime, {
      openTime, closeTime,
      open: bar.open, high: bar.high, low: bar.low, close: bar.close,
      volume: bar.volume ?? NaN,
      isClosed: endTime === undefined ? bar.isClosed : true,
      quoteAssetVolume: bar.quoteVolume ?? 0,
      numberOfTrades: bar.trades ?? 0,
      takerBuyBaseAssetVolume: 0,
      takerBuyQuoteAssetVolume: 0,
      ignore: '',
    });
  }
  return [...seen.values()].sort((left, right) => left.openTime - right.openTime);
}

/** Reject corrupt secondary candles before they can enter a Pine series or its cache. */
function validateSecondaryBars(bars: Bar[], ticker: string, timeframe: string): void {
  for (let index = 0; index < bars.length; index++) {
    const bar = bars[index];
    const validTime = Number.isSafeInteger(bar?.time) &&
      (bar.closeTime === undefined || (Number.isSafeInteger(bar.closeTime) && bar.closeTime > bar.time));
    const validPrices = Number.isFinite(bar?.open) && Number.isFinite(bar?.high) &&
      Number.isFinite(bar?.low) && Number.isFinite(bar?.close) &&
      bar.low <= bar.high && bar.low <= bar.open && bar.open <= bar.high &&
      bar.low <= bar.close && bar.close <= bar.high;
    if (!validTime || !validPrices) {
      throw new PineRuntimeError(`Invalid Pine secondary candle for ${ticker} (${timeframe}) at index ${index}.`, 'request.provider');
    }
  }
}

/** Preserve PineTS's established crypto defaults when chart metadata is only a patch. */
function defaultExchangeSymbolInfo(ticker: string, tickerid: string, klines: Kline[]): ISymbolInfo {
  let minDiff = Infinity;
  for (let i = 0; i < klines.length; i++) {
    const kline = klines[i];
    const candleMoves = [Math.abs(kline.close - kline.open), Math.abs(kline.high - kline.low)];
    if (i > 0) candleMoves.push(Math.abs(kline.close - klines[i - 1].close));
    for (const move of candleMoves) if (move > 0 && move < minDiff) minDiff = move;
  }
  let mintick = 0.01;
  if (Number.isFinite(minDiff) && minDiff > 0) {
    const exponent = Math.floor(Math.log10(minDiff));
    const leading = Math.floor(minDiff / (10 ** exponent) + 1e-12);
    const bucketed = (leading < 5 ? 1 : 10) * (10 ** exponent);
    mintick = bucketed >= 1 ? 0.01 : bucketed;
  }
  const currency = ticker.endsWith('USDT') ? 'USDT' : ticker.endsWith('USDC') ? 'USDC' : 'USD';
  const basecurrency = ticker.endsWith(currency) && ticker.length > currency.length ? ticker.slice(0, -currency.length) : ticker;
  const pricescale = Math.max(1, Math.round(1 / mintick));
  return {
    ticker, tickerid, main_tickerid: tickerid, prefix: tickerid.includes(':') ? tickerid.slice(0, tickerid.indexOf(':')) : '',
    root: ticker, description: basecurrency !== ticker ? `${basecurrency} / ${currency}` : ticker, type: 'crypto',
    current_contract: '', isin: '', basecurrency, currency, timezone: 'Etc/UTC', country: '', mintick, pricescale, minmove: 1,
    pointvalue: 1, mincontract: 1, session: 'regular', volumetype: 'base', expiration_date: NaN,
    employees: NaN, industry: '', sector: '', shareholders: NaN, shares_outstanding_float: NaN, shares_outstanding_total: NaN,
    recommendations_buy: NaN, recommendations_buy_strong: NaN, recommendations_date: NaN, recommendations_hold: NaN,
    recommendations_sell: NaN, recommendations_sell_strong: NaN, recommendations_total: NaN,
    target_price_average: NaN, target_price_date: NaN, target_price_estimates: NaN, target_price_high: NaN,
    target_price_low: NaN, target_price_median: NaN,
  };
}

function canAggregate(from: string, to: string): boolean {
  const source = parseTimeframe(from)!;
  const target = parseTimeframe(to)!;
  const fromSeconds = timeframeSeconds(source);
  const toSeconds = timeframeSeconds(target);
  if (fromSeconds >= toSeconds) return false;
  if (target.unit === 'M' || target.unit === 'W') return fromSeconds <= 86_400 && 86_400 % fromSeconds === 0;
  return toSeconds % fromSeconds === 0;
}

export function createPineMarketData(bars: Bar[], options: PineRuntimeOptions) {
  const suppliedTimeframe = options.timeframe ?? DEFAULT_TIMEFRAME;
  const timeframe = canonicalTimeframe(suppliedTimeframe);
  if (!timeframe) throw new Error(`Invalid Pine timeframe: ${suppliedTimeframe}`);
  const primaryTicker = options.externalMarket
    ? readExternalTicker(options.symbol || 'BTCUSDT', '')
    : readTicker(options.symbol || 'BTCUSDT', options.exchange ?? 'BINANCE');
  const ticker = primaryTicker.exchange ? `${primaryTicker.exchange}:${primaryTicker.symbol}` : primaryTicker.symbol;
  const endTime = options.endTime;
  const eligibleBars = new Map<number, Bar>();
  for (const bar of bars) {
    if (endTime !== undefined && (bar.isClosed === false || getPineBarCloseTime(bar, timeframe) > endTime)) continue;
    eligibleBars.set(bar.time, bar);
  }
  const primaryBars = [...eligibleBars.entries()].sort(([a], [b]) => a - b).map(([, bar]) => bar);
  const klines = toKlines(primaryBars, timeframe, endTime);
  const requests = new Map<string, Promise<Kline[]>>();
  const discovered = new Set<string>();

  const source: MarketDataSource = {
    acceptsQualifiedTickers: true,
    ...((options.externalMarket || options.symbolInfo) ? { getSymbolInfo: async (requestedTicker: string): Promise<ISymbolInfo> => {
      const requested = options.externalMarket
        ? readExternalTicker(requestedTicker, primaryTicker.exchange)
        : readTicker(requestedTicker, primaryTicker.exchange as ExchangeId);
      const sameMarket = requested.exchange === primaryTicker.exchange && requested.symbol === primaryTicker.symbol;
      const info = sameMarket ? options.symbolInfo : undefined;
      const requestedId = requested.exchange ? `${requested.exchange}:${requested.symbol}` : requested.symbol;
      const minmove = info?.minmove && Number.isFinite(info.minmove) && info.minmove > 0 ? info.minmove : undefined;
      const pricescale = info?.pricescale && Number.isFinite(info.pricescale) && info.pricescale > 0 ? info.pricescale : undefined;
      if (!options.externalMarket) {
        const defaults = defaultExchangeSymbolInfo(requested.symbol, requestedId, sameMarket ? klines : []);
        return {
          ...defaults,
          main_tickerid: ticker,
          ticker: info?.name ?? defaults.ticker,
          prefix: info?.exchange ?? defaults.prefix,
          root: info?.name ?? defaults.root,
          description: info?.description ?? defaults.description,
          type: info?.type ?? defaults.type,
          timezone: info?.timezone ?? defaults.timezone,
          session: info?.session ?? defaults.session,
          currency: info?.currency ?? defaults.currency,
          basecurrency: info?.basecurrency ?? defaults.basecurrency,
          minmove: minmove ?? defaults.minmove,
          pricescale: pricescale ?? defaults.pricescale,
          mintick: minmove && pricescale ? minmove / pricescale : defaults.mintick,
          pointvalue: info?.pointvalue ?? defaults.pointvalue,
        };
      }
      return {
        ticker: info?.name ?? requested.symbol, tickerid: requestedId, main_tickerid: ticker,
        prefix: info?.exchange ?? requested.exchange, description: info?.description ?? '', type: info?.type ?? '',
        timezone: info?.timezone ?? '', session: info?.session ?? '', currency: info?.currency ?? '',
        basecurrency: info?.basecurrency ?? '', minmove: minmove ?? NaN, pricescale: pricescale ?? NaN,
        mintick: minmove && pricescale && pricescale > 0 ? minmove / pricescale : NaN,
        pointvalue: info?.pointvalue ?? NaN, mincontract: NaN, root: '', current_contract: '', isin: '', country: '',
        volumetype: '', expiration_date: NaN, employees: NaN, industry: '', sector: '', shareholders: NaN,
        shares_outstanding_float: NaN, shares_outstanding_total: NaN, recommendations_buy: NaN,
        recommendations_buy_strong: NaN, recommendations_date: NaN, recommendations_hold: NaN,
        recommendations_sell: NaN, recommendations_sell_strong: NaN, recommendations_total: NaN,
        target_price_average: NaN, target_price_date: NaN, target_price_estimates: NaN, target_price_high: NaN,
        target_price_low: NaN, target_price_median: NaN,
      };
    } } : {}),
    async getMarketData(requestTicker, requestTimeframe, limit, from, to, requestOptions) {
      requestOptions?.signal?.throwIfAborted();
      const { exchange, symbol } = options.externalMarket
        ? readExternalTicker(requestTicker, primaryTicker.exchange)
        : readTicker(requestTicker, primaryTicker.exchange as ExchangeId);
      const interval = canonicalTimeframe(requestTimeframe);
      if (!interval) throw new Error(`Invalid Pine timeframe: ${requestTimeframe}`);
      const sameMarket = exchange === primaryTicker.exchange && symbol === primaryTicker.symbol;
      if (sameMarket && interval === timeframe) return klines;

      // Record actual accesses, not static source references or page/range requests.
      // The enclosing execution owns this tentative set and its commit lifecycle.
      const dependencyKey = JSON.stringify([exchange, symbol, interval]);
      if (!discovered.has(dependencyKey)) {
        discovered.add(dependencyKey);
        options.onSecondaryDependency?.({ exchange, symbol, timeframe: interval });
      }

      const before = Math.min(to ?? Infinity, endTime ?? Infinity);
      const parsed = parseTimeframe(interval)!;
      const toRequest = Number.isFinite(before) ? before - 1 : undefined;
      const key = JSON.stringify([exchange, symbol, interval, limit, from, toRequest]);
      // A caller's cancellation signal must never govern another caller's request.
      // Signal-bearing requests are independent; the host may safely deduplicate
      // its underlying transport while keeping cancellation per consumer.
      let result = requestOptions?.signal ? undefined : requests.get(key);
      if (!result) {
        result = (async () => {
          let series: Kline[];
          if (options.externalMarket) {
            if (!options.externalLoadBars) throw new Error(`Pine secondary market data unavailable from the current chart feed for ${exchange}:${symbol} (${interval}).`);
            const fetched = await options.externalLoadBars({ exchange: exchange as ExchangeId, symbol, timeframe: interval, from, to: toRequest, countBack: limit, signal: requestOptions?.signal });
            requestOptions?.signal?.throwIfAborted();
            validateSecondaryBars(fetched, `${exchange}:${symbol}`, interval);
            series = toKlines(fetched, interval, endTime);
          } else if (sameMarket && !options.loadBars && canAggregate(timeframe, interval)) {
            series = aggregateCandles(klines, interval, timeframe, { calendarGrid: true });
          } else if (options.loadBars) {
            const fetched = await options.loadBars({ exchange: exchange as ExchangeId, symbol, timeframe: interval, from, to: toRequest, countBack: limit, signal: requestOptions?.signal });
            requestOptions?.signal?.throwIfAborted();
            validateSecondaryBars(fetched, `${exchange}:${symbol}`, interval);
            series = toKlines(fetched, interval, endTime);
          } else {
            throw new Error(`Pine market data unavailable for ${exchange}:${symbol} (${interval}).`);
          }

          const lower = from === undefined ? -Infinity : timeframeBarStart(from, parsed);
          const eligible = series.filter((bar) => bar.openTime >= lower && bar.openTime < before && (endTime === undefined || bar.closeTime <= endTime));
          if (eligible.length === 0) throw new Error(`No Pine market data for ${exchange}:${symbol} (${interval}) in the requested range.`);
          return limit === undefined ? eligible : eligible.slice(-limit);
        })();
        if (!requestOptions?.signal) {
          requests.set(key, result);
          void result.catch(() => {
            if (requests.get(key) === result) requests.delete(key);
          });
        }
      }
      return result;
    },
  };
  return { source, ticker, timeframe, klines, bars: primaryBars };
}
