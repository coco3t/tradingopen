import { EventEmitter } from 'node:events';
import { MockMarketProvider } from './mock-provider';
import { BinanceMarketProvider } from './binance-provider';
import { OkxMarketProvider } from './okx-provider';
import { config } from '../config';
import type { MarketUpstreamStatus } from '@tradingopen/shared';
import type {
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  IMarketProvider,
} from './types';

export interface PriceUpdateEvent {
  exchange: ExchangeId;
  symbol: string;
  price: number;
  timestamp: number;
}

export class MarketHub extends EventEmitter {
  private mockProvider: MockMarketProvider;
  private binanceProvider: BinanceMarketProvider | null = null;
  private okxProvider: OkxMarketProvider | null = null;

  // Track upstream subscriptions to avoid duplicate connections
  private barSubscriptions = new Map<string, { unsub: () => void; count: number }>();
  private tickerSubscriptions = new Map<string, { unsub: () => void; count: number }>();

  // Cached latest prices
  private latestPrices = new Map<string, { event: PriceUpdateEvent; expiresAt: number; lastTickerTimestamp?: number; source: 'ticker' | 'bar' }>();
  private readonly priceCacheLimit = 1000;
  private readonly priceCacheTtlMs = 60_000;

  constructor() {
    super();
    this.mockProvider = new MockMarketProvider();

    if (!config.useMockMarket && !config.isTest) {
      try {
        this.binanceProvider = new BinanceMarketProvider();
      } catch (e) {
        console.warn('[MarketHub] Failed to initialize Binance provider:', e);
      }
      try {
        this.okxProvider = new OkxMarketProvider();
      } catch (e) {
        console.warn('[MarketHub] Failed to initialize OKX provider:', e);
      }
    }
  }

  private getProvider(exchange?: ExchangeId): IMarketProvider {
    const ex = (exchange || 'BINANCE').toUpperCase() as ExchangeId;
    if (config.useMockMarket || config.isTest || ex === 'MOCK') {
      return this.mockProvider;
    }
    if (ex === 'BINANCE' && this.binanceProvider) {
      return this.binanceProvider;
    }
    if (ex === 'OKX' && this.okxProvider) {
      return this.okxProvider;
    }
    throw new Error(`${ex} market data is unavailable.`);
  }

  subscribeUpstreamStatus(exchange: ExchangeId, listener: (status: MarketUpstreamStatus) => void): () => void {
    const ex = exchange.toUpperCase() as ExchangeId;
    let provider: IMarketProvider;
    try {
      provider = this.getProvider(ex);
    } catch {
      listener({ exchange: ex, source: 'unknown', status: 'disconnected' });
      return () => {};
    }
    const source = provider.id === 'MOCK' ? 'mock' : provider.id;
    return provider.subscribeConnectionStatus((status) => listener({ exchange: ex, source, status }));
  }

  getBarsSource(exchange: ExchangeId): string {
    return config.useMockMarket || config.isTest || exchange === 'MOCK' ? 'mock' : exchange;
  }

  async getSymbols(exchange?: ExchangeId): Promise<SymbolMeta[]> {
    return this.getProvider(exchange).getSymbols();
  }

  async getBars(
    exchange: ExchangeId,
    symbol: string,
    resolution: ResolutionString,
    from: number,
    to: number,
    countBack?: number
  ): Promise<Bar[]> {
    const provider = this.getProvider(exchange);
    return provider.getBars(symbol, resolution, from, to, countBack);
  }

  async getPineBars(exchange: ExchangeId, symbol: string, resolution: ResolutionString, from: number, to: number, countBack: number): Promise<Bar[]> {
    if (config.useMockMarket || config.isTest || exchange === 'MOCK') {
      return this.mockProvider.getBars(symbol, resolution, Math.floor(from / 1000), Math.floor(to / 1000), countBack);
    }
    if (exchange === 'BINANCE' && this.binanceProvider) return this.binanceProvider.getPineBars(symbol, resolution, to, countBack);
    if (exchange === 'OKX' && this.okxProvider) {
      const historical = to < Date.now() - 24 * 3_600_000;
      return this.okxProvider.getBars(symbol, resolution, from, to, countBack, historical);
    }
    throw new Error(`${exchange} market data is unavailable.`);
  }

  async getTicker(exchange: ExchangeId, symbol: string): Promise<TickerQuote> {
    return this.getProvider(exchange).getTicker(symbol);
  }

  getLatestPrice(exchange: ExchangeId, symbol: string): number | undefined {
    const key = `${exchange.toUpperCase()}:${symbol.toUpperCase().replace(/[-_/]/g, '')}`;
    const cached = this.latestPrices.get(key);
    if (!cached) return undefined;
    if (Date.now() >= cached.expiresAt) {
      this.latestPrices.delete(key);
      return undefined;
    }
    return cached.event.price;
  }

  private recordPrice(key: string, event: PriceUpdateEvent, ticker = false): boolean {
    const now = Date.now();
    const previous = this.latestPrices.get(key);
    // A ticker timestamp is an exchange event time. A candle timestamp is its
    // opening time and must not be used as a measure of update freshness.
    if (!Number.isFinite(event.price) || event.price <= 0) return false;
    if (ticker && (!Number.isFinite(event.timestamp) || event.timestamp > now + 5_000 ||
      now - event.timestamp >= this.priceCacheTtlMs ||
      (previous?.lastTickerTimestamp !== undefined && event.timestamp < previous.lastTickerTimestamp))) return false;
    // A bar carries its opening time, not the time of the last price change.
    // Do not let it replace a fresh ticker, or mask a stalled ticker feed.
    if (!ticker && (this.tickerSubscriptions.has(key) ||
      (previous?.source === 'ticker' && previous.expiresAt > now))) return false;
    this.latestPrices.delete(key);
    this.latestPrices.set(key, {
      event,
      expiresAt: ticker ? Math.min(event.timestamp, now) + this.priceCacheTtlMs : now + this.priceCacheTtlMs,
      lastTickerTimestamp: ticker ? event.timestamp : previous?.lastTickerTimestamp,
      source: ticker ? 'ticker' : 'bar',
    });
    while (this.latestPrices.size > this.priceCacheLimit) {
      this.latestPrices.delete(this.latestPrices.keys().next().value!);
    }
    return true;
  }

  subscribeBars(
    exchange: ExchangeId,
    symbol: string,
    resolution: ResolutionString,
    listener: (bar: Bar) => void
  ): () => void {
    const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
    const ex = exchange.toUpperCase() as ExchangeId;
    const key = `${ex}:${cleanSym}:${resolution}`;
    const eventName = `bar:${key}`;

    const provider = this.getProvider(ex);
    this.on(eventName, listener);

    let sub = this.barSubscriptions.get(key);
    if (!sub) {
      const unsubProvider = provider.subscribeBars(symbol, resolution, (bar) => {
        // Record price update
        const priceEvent: PriceUpdateEvent = {
          exchange: ex,
          symbol: cleanSym,
          price: bar.close,
          timestamp: bar.time,
        };
        if (this.recordPrice(`${ex}:${cleanSym}`, priceEvent)) this.emit('price_update', priceEvent);

        this.emit(eventName, bar);
      });

      sub = { unsub: unsubProvider, count: 0 };
      this.barSubscriptions.set(key, sub);
    }
    sub.count++;

    return () => {
      this.off(eventName, listener);
      const current = this.barSubscriptions.get(key);
      if (current) {
        current.count--;
        if (current.count <= 0) {
          current.unsub();
          this.barSubscriptions.delete(key);
        }
      }
    };
  }

  subscribeTicker(
    exchange: ExchangeId,
    symbol: string,
    listener: (quote: TickerQuote) => void
  ): () => void {
    const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
    const ex = exchange.toUpperCase() as ExchangeId;
    const key = `${ex}:${cleanSym}`;
    const eventName = `ticker:${key}`;

    const provider = this.getProvider(ex);
    this.on(eventName, listener);

    let sub = this.tickerSubscriptions.get(key);
    if (!sub) {
      const unsubProvider = provider.subscribeTicker(symbol, (quote) => {
        const priceEvent: PriceUpdateEvent = {
          exchange: ex,
          symbol: cleanSym,
          price: quote.lastPrice,
          timestamp: quote.timestamp,
        };
        if (this.recordPrice(key, priceEvent, true)) {
          this.emit('price_update', priceEvent);
          this.emit(eventName, quote);
        }
      });

      sub = { unsub: unsubProvider, count: 0 };
      this.tickerSubscriptions.set(key, sub);
    }
    sub.count++;

    return () => {
      this.off(eventName, listener);
      const current = this.tickerSubscriptions.get(key);
      if (current) {
        current.count--;
        if (current.count <= 0) {
          current.unsub();
          this.tickerSubscriptions.delete(key);
        }
      }
    };
  }

  async close() {
    for (const sub of this.barSubscriptions.values()) sub.unsub();
    for (const sub of this.tickerSubscriptions.values()) sub.unsub();
    this.barSubscriptions.clear();
    this.tickerSubscriptions.clear();
    this.latestPrices.clear();

    await this.mockProvider.close();
    if (this.binanceProvider) await this.binanceProvider.close();
    if (this.okxProvider) await this.okxProvider.close();
  }
}

export const marketHub = new MarketHub();
