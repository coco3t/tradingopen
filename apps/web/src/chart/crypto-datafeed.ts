/**
 * Crypto Datafeed implementation for TradingView Charting Library v29
 * Implements IExternalDatafeed & IDatafeedChartApi
 * Integrates with /api/market/ and /ws/market, with explicit error and source reporting
 */

import type {
  IExternalDatafeed,
  IDatafeedChartApi,
  DatafeedConfiguration,
  SearchSymbolsCallback,
  ResolveCallback,
  DatafeedErrorCallback,
  PeriodParams,
  HistoryCallback,
  SubscribeBarsCallback,
  LibrarySymbolInfo,
  ResolutionString,
} from 'datafeed-api';
import type { Bar, ExchangeId } from '@tradingopen/shared';
import { api } from '../services/api';
import { marketWs } from '../services/ws';
import { marketChartSymbol, parseMarketChartSymbol } from '../services/pineMarketData';
import { toFeedBar, toSharedBar } from './bar-volume';

export interface CryptoDatafeedConfig {
  defaultExchange?: ExchangeId;
}

// Keep these values aligned with the resolutions exposed by the market APIs.
// The UI uses 1D/1W/1M aliases, which the providers normalize to D/W/M.
const SUPPORTED_RESOLUTIONS: ResolutionString[] = [
  '1' as ResolutionString,
  '3' as ResolutionString,
  '5' as ResolutionString,
  '15' as ResolutionString,
  '30' as ResolutionString,
  '60' as ResolutionString,
  '120' as ResolutionString,
  '240' as ResolutionString,
  '1D' as ResolutionString,
  '1W' as ResolutionString,
  '1M' as ResolutionString,
];

export class CryptoDatafeed implements IExternalDatafeed, IDatafeedChartApi {
  private config: CryptoDatafeedConfig;
  private subscriptions = new Map<string, () => void>();
  // The chart API has no cancellation handle. Deliver every callback in request order.
  private searchDelivery: Promise<void> = Promise.resolve();
  private lastBarsCache = new Map<string, Bar>();
  private static globalBarsCache = new Map<string, Bar[]>();
  private static barsLoadedListeners = new Set<(symbol: string, resolution: string, count: number, lastTime: number, bars: Bar[], previous: Bar[]) => void>();

  public static subscribeBarsLoaded(
    listener: (symbol: string, resolution: string, count: number, lastTime: number, bars: Bar[], previous: Bar[]) => void
  ): () => void {
    this.barsLoadedListeners.add(listener);
    return () => this.barsLoadedListeners.delete(listener);
  }

  private static mergeBarsIntoCache(key: string, incoming: Bar[]): void {
    const existing = this.globalBarsCache.get(key) || [];
    if (incoming.length === 0) return;

    const latest = existing.at(-1);
    let merged: Bar[];
    const liveTail = incoming.length === 1 && latest && incoming[0].time >= latest.time;
    if (liveTail) {
      const bar = incoming[0];
      if (bar.time === latest.time && CryptoDatafeed.sameBar(latest, bar)) return;
      merged = bar.time === latest.time ? [...existing.slice(0, -1), bar] : [...existing, bar];
    } else {
      const byTime = new Map(existing.map((bar) => [bar.time, bar]));
      for (const bar of incoming) byTime.set(bar.time, bar);
      merged = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    }
    const finalBars = merged.length > 10000 ? merged.slice(-10000) : merged;
    if (!liveTail && finalBars.length === existing.length && finalBars.every((bar, i) => CryptoDatafeed.sameBar(bar, existing[i]))) return;
    this.globalBarsCache.set(key, finalBars);

    const sepIdx = key.lastIndexOf(':');
    const sym = key.slice(0, sepIdx);
    const res = key.slice(sepIdx + 1);
    for (const cb of this.barsLoadedListeners) {
      try {
        cb(sym, res, finalBars.length, finalBars.at(-1)!.time, finalBars, existing);
      } catch {}
    }
  }

  private static sameBar(a: Bar, b: Bar): boolean {
    return a === b || (
      a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low &&
      a.close === b.close && Object.is(a.volume, b.volume) && a.isClosed === b.isClosed && a.closeTime === b.closeTime &&
      a.quoteVolume === b.quoteVolume && a.trades === b.trades
    );
  }

  public static getLoadedBars(symbol = 'BTCUSDT', resolution?: string): Bar[] {
    const ticker = marketChartSymbol(symbol);
    if (resolution) {
      const key = `${ticker}:${resolution}`;
      return this.globalBarsCache.get(key) || [];
    }
    // Return any cached bars for this symbol when resolution is unspecified
    for (const [k, v] of this.globalBarsCache.entries()) {
      if (k.startsWith(`${ticker}:`)) return v;
    }
    return [];
  }

  constructor(config: CryptoDatafeedConfig = {}) {
    this.config = {
      defaultExchange: 'BINANCE',
      ...config,
    };
  }

  onReady(callback: (configuration: DatafeedConfiguration) => void): void {
    setTimeout(() => {
      callback({
        supported_resolutions: [...SUPPORTED_RESOLUTIONS],
        // There are no mark endpoints or authoritative server-time source yet.
        supports_marks: false,
        supports_timescale_marks: false,
        supports_time: false,
        exchanges: [
          { value: '', name: 'All Exchanges', desc: 'All Exchanges' },
          { value: 'BINANCE', name: 'Binance', desc: 'Binance' },
          { value: 'OKX', name: 'OKX', desc: 'OKX' },
        ],
        symbols_types: [
          { name: 'Crypto', value: 'crypto' },
          { name: 'All Types', value: '' },
        ],
      });
    }, 0);
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback
  ): void {
    const query = userInput.toUpperCase().trim();
    const venue = exchange.toUpperCase().trim();
    const type = symbolType.toLowerCase().trim();
    const venues: ExchangeId[] = venue ? ([venue].filter((v) => v === 'BINANCE' || v === 'OKX') as ExchangeId[]) : ['BINANCE', 'OKX'];

    // The endpoint returns the full venue catalog; it does not implement its search parameter.
    // Start requests concurrently, but deliver callbacks in invocation order to prevent stale results
    // from arriving after newer ones. Bound the wait since the interface cannot cancel a request.
    const result = (async () => {
      if (!venues.length || (type && type !== 'crypto')) return [];
      const controllers = venues.map(() => new AbortController());
      const catalogs: Array<Awaited<ReturnType<typeof api.getSymbols>> | undefined> = new Array(venues.length);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const requests = venues.map(async (venue, index) => {
          try {
            catalogs[index] = await api.getSymbols(venue, undefined, controllers[index].signal);
          } catch (error) {
            console.error(`Symbol search failed for ${venue}:`, error);
          }
        });
        const completed = await Promise.race([
          Promise.all(requests).then(() => true),
          new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), 10000);
          }),
        ]);
        if (!completed) {
          console.error('Symbol search timed out');
          controllers.forEach((controller, index) => {
            if (catalogs[index] === undefined) controller.abort();
          });
        }
        const seen = new Set<string>();
        return catalogs.flatMap((catalog, index) => (catalog || []).flatMap((s) => {
          if (!s.name) return [];
          const symbol = s.name.toUpperCase();
          const itemExchange = venues[index];
          const fullName = `${itemExchange}:${symbol}`;
          const description = s.description || symbol;
          const itemType = (s.type || 'crypto').toLowerCase();
          if ((type && type !== itemType) || (query && ![symbol, fullName, description.toUpperCase()].some((value) => value.includes(query))) || seen.has(fullName)) return [];
          seen.add(fullName);
          return [{ symbol, full_name: fullName, description, exchange: itemExchange, ticker: fullName, type: itemType }];
        }));
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    })();
    this.searchDelivery = this.searchDelivery.then(async () => {
      const matches = await result;
      try { onResult(matches); } catch (error) { console.error('Symbol search callback failed:', error); }
    });
  }

  resolveSymbol(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: DatafeedErrorCallback
  ): void {
    let cleanName: string;
    let exchange: ExchangeId;
    try {
      const market = parseMarketChartSymbol(symbolName, this.config.defaultExchange === 'BINANCE' ? undefined : this.config.defaultExchange);
      cleanName = market.symbol;
      exchange = market.exchange;
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Unknown market symbol');
      return;
    }

    void (async () => {
      try {
        const catalog = await api.getSymbols(exchange);
        const meta = catalog.find((item) => item.name.toUpperCase() === cleanName);
        if (!meta) throw new Error(`Unknown symbol: ${exchange}:${cleanName}`);
        if (!Number.isFinite(meta.pricescale) || meta.pricescale <= 0 || !Number.isFinite(meta.minmov) || meta.minmov <= 0) {
          throw new Error(`Missing price precision: ${exchange}:${cleanName}`);
        }
        const symbolInfo: LibrarySymbolInfo & { base_currency?: string } = {
          name: cleanName,
          ticker: marketChartSymbol(cleanName, exchange),
          description: meta.description || cleanName,
          type: meta.type || 'crypto',
          session: meta.session || '24x7',
          exchange,
          listed_exchange: meta.listed_exchange || exchange,
          timezone: (meta.timezone || 'Etc/UTC') as LibrarySymbolInfo['timezone'],
          format: meta.format || 'price',
          pricescale: meta.pricescale,
          minmov: meta.minmov,
          variable_tick_size: meta.variable_tick_size,
          has_intraday: meta.has_intraday ?? true,
          has_daily: meta.has_daily ?? true,
          has_weekly_and_monthly: meta.has_weekly_and_monthly ?? true,
          has_empty_bars: meta.has_empty_bars ?? false,
          visible_plots_set: 'ohlcv',
          data_status: meta.data_status === 'pulsed' ? 'streaming' : meta.data_status || 'streaming',
          supported_resolutions: [...SUPPORTED_RESOLUTIONS],
          currency_code: meta.currency_code,
          original_currency_code: meta.original_currency_code,
          // Preserve the exchange catalog's explicit base asset for Pine syminfo.
          base_currency: meta.base_currency,
        };
        onResolve(symbolInfo);
      } catch (error) {
        onError(error instanceof Error ? error.message : 'Unable to resolve symbol');
      }
    })();
  }

  async getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback
  ): Promise<void> {
    const { from, to, countBack, firstDataRequest } = periodParams;

    try {
      // 1. Try to fetch from backend API
      const exchange = (symbolInfo.exchange as ExchangeId) || 'BINANCE';
      const ticker = marketChartSymbol(symbolInfo.name, exchange);
      const effectiveCountBack = Math.max(countBack || 500, firstDataRequest ? 5000 : 500);
      const { bars: history, source } = await api.getHistoryWithSource(
        symbolInfo.name,
        resolution,
        from,
        to,
        exchange,
        effectiveCountBack
      );

      if (history && history.length > 0) {
        const bars = history.map(toSharedBar);
        this.lastBarsCache.set(ticker, bars[bars.length - 1]);
        CryptoDatafeed.mergeBarsIntoCache(`${ticker}:${resolution}`, bars);
        onResult(bars.map(toFeedBar), { noData: false, source } as any);
        return;
      }

      onResult([], { noData: true, source } as any);
    } catch (err: any) {
      onError(err?.message || 'Failed to load historical bars');
    }
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeededCallback: () => void
  ): void {
    const exchange = (symbolInfo.exchange as ExchangeId) || 'BINANCE';
    const ticker = marketChartSymbol(symbolInfo.name, exchange);
    const unsub = marketWs.subscribeBars(
      exchange,
      symbolInfo.name,
      resolution,
      (bar: Bar) => {
        const normalized = toSharedBar(bar);
        this.lastBarsCache.set(ticker, normalized);
        CryptoDatafeed.mergeBarsIntoCache(`${ticker}:${resolution}`, [normalized]);
        onTick(toFeedBar(normalized));
      }
    );

    this.subscriptions.set(listenerGuid, unsub);
  }

  subscribeConnectionStatus(callback: (status: 'connecting' | 'connected' | 'disconnected') => void): () => void {
    return marketWs.subscribeStatus(callback);
  }

  unsubscribeBars(listenerGuid: string): void {
    const unsub = this.subscriptions.get(listenerGuid);
    if (unsub) {
      unsub();
      this.subscriptions.delete(listenerGuid);
    }
  }

}
