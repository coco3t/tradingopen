import { resolutionToSeconds } from '@tradingopen/shared';
import type {
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  IMarketProvider,
  MarketConnectionStatus,
} from './types';

interface SymbolConfig {
  basePrice: number;
  volatility: number;
  precision: number;
  description: string;
}

const DEFAULT_SYMBOLS: Record<string, SymbolConfig> = {
  BTCUSDT: { basePrice: 68500, volatility: 0.002, precision: 2, description: 'Bitcoin / Tether US' },
  ETHUSDT: { basePrice: 3550, volatility: 0.003, precision: 2, description: 'Ethereum / Tether US' },
  SOLUSDT: { basePrice: 185, volatility: 0.004, precision: 2, description: 'Solana / Tether US' },
  BNBUSDT: { basePrice: 610, volatility: 0.0025, precision: 2, description: 'BNB / Tether US' },
  DOGEUSDT: { basePrice: 0.165, volatility: 0.005, precision: 4, description: 'Dogecoin / Tether US' },
  XRPUSDT: { basePrice: 0.62, volatility: 0.0035, precision: 4, description: 'Ripple / Tether US' },
};

function getSymbolConfig(symbol: string): SymbolConfig {
  const clean = symbol.toUpperCase().replace(/[-_/]/g, '');
  if (DEFAULT_SYMBOLS[clean]) return DEFAULT_SYMBOLS[clean];
  return { basePrice: 100, volatility: 0.003, precision: 2, description: `${clean} / Tether US` };
}

// Deterministic pseudo-random number generator from seed string
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export class MockMarketProvider implements IMarketProvider {
  private statusListeners = new Set<(status: MarketConnectionStatus) => void>();
  private closed = false;
  subscribeConnectionStatus(callback: (status: MarketConnectionStatus) => void): () => void {
    this.statusListeners.add(callback);
    callback(this.closed ? 'disconnected' : 'connected');
    return () => { this.statusListeners.delete(callback); };
  }
  readonly id: ExchangeId = 'MOCK';
  private tickInterval: NodeJS.Timeout | null = null;
  private barSubscribers = new Map<string, Set<(bar: Bar) => void>>();
  private tickerSubscribers = new Map<string, Set<(quote: TickerQuote) => void>>();
  private currentBars = new Map<string, Bar>();

  constructor() {
    this.startLiveSimulator();
  }

  async getSymbols(): Promise<SymbolMeta[]> {
    return Object.entries(DEFAULT_SYMBOLS).map(([sym, cfg]) => ({
      name: sym,
      ticker: sym,
      description: cfg.description,
      type: 'crypto',
      session: '24x7',
      exchange: 'MOCK',
      listed_exchange: 'MOCK',
      timezone: 'Etc/UTC',
      minmov: 1,
      pricescale: Math.pow(10, cfg.precision),
      has_intraday: true,
      supported_resolutions: ['1', '3', '5', '15', '30', '60', '120', '240', 'D', 'W'],
      has_daily: true,
      has_weekly_and_monthly: true,
      currency_code: 'USDT',
      base_currency: sym.replace('USDT', ''),
      quote_currency: 'USDT',
    }));
  }

  // Deterministically compute bar for a given symbol and bar time
  private generateDeterministicBar(symbol: string, timeSec: number, stepSec: number): Bar {
    const cfg = getSymbolConfig(symbol);
    const symHash = symbol.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);

    // Multi-frequency sinusoidal trends + pseudo-random noise
    const t = timeSec / 60; // in minutes
    const trend =
      Math.sin(t / 1440 + symHash) * 0.08 +
      Math.sin(t / 240 + symHash * 2) * 0.03 +
      Math.sin(t / 30 + symHash * 3) * 0.01;

    const seed = timeSec + symHash;
    const r1 = pseudoRandom(seed) - 0.5;
    const r2 = pseudoRandom(seed + 1) - 0.5;
    const r3 = pseudoRandom(seed + 2);
    const r4 = pseudoRandom(seed + 3);

    const base = cfg.basePrice * (1 + trend);
    const prevBase = cfg.basePrice * (1 + trend - (Math.cos(t / 30) * 0.001));

    const open = prevBase + r1 * cfg.volatility * cfg.basePrice;
    const close = base + r2 * cfg.volatility * cfg.basePrice;
    const high = Math.max(open, close) + r3 * cfg.volatility * cfg.basePrice;
    const low = Math.min(open, close) - r4 * cfg.volatility * cfg.basePrice;
    const volume = Math.floor(10 + pseudoRandom(seed + 4) * 100);

    const p = Math.pow(10, cfg.precision);
    return {
      time: timeSec * 1000,
      open: Math.round(open * p) / p,
      high: Math.round(high * p) / p,
      low: Math.round(low * p) / p,
      close: Math.round(close * p) / p,
      volume: Math.round(volume * 100) / 100,
      isClosed: (timeSec + stepSec) * 1000 <= Date.now(),
    };
  }

  async getBars(
    symbol: string,
    resolution: ResolutionString,
    from: number,
    to: number,
    countBack?: number
  ): Promise<Bar[]> {
    const stepSec = Math.max(60, resolutionToSeconds(resolution));
    let startSec = Math.floor(from / stepSec) * stepSec;
    let endSec = Math.floor(to / stepSec) * stepSec;

    if (countBack && countBack > 0) {
      startSec = Math.max(0, endSec - (countBack - 1) * stepSec);
    }

    // Safety limit
    const maxBars = 1000;
    if ((endSec - startSec) / stepSec > maxBars) {
      startSec = endSec - maxBars * stepSec;
    }

    const bars: Bar[] = [];
    for (let t = startSec; t <= endSec; t += stepSec) {
      bars.push(this.generateDeterministicBar(symbol, t, stepSec));
    }

    // If current active bar exists in memory for the last timestamp, use it
    const subKey = `${symbol}_${resolution}`;
    const liveBar = this.currentBars.get(subKey);
    if (liveBar && bars.length > 0 && Math.abs(bars[bars.length - 1].time - liveBar.time) < stepSec * 1000) {
      bars[bars.length - 1] = { ...liveBar };
    }

    return bars;
  }

  async getTicker(symbol: string): Promise<TickerQuote> {
    const cfg = getSymbolConfig(symbol);
    const nowSec = Math.floor(Date.now() / 1000);
    const currentBar = this.generateDeterministicBar(symbol, nowSec, 60);
    const dayAgoBar = this.generateDeterministicBar(symbol, nowSec - 86400, 60);

    const lastPrice = currentBar.close;
    const change24h = lastPrice - dayAgoBar.close;
    const change24hPercent = (change24h / dayAgoBar.close) * 100;
    const spread = lastPrice * 0.0002;

    const p = Math.pow(10, cfg.precision);
    return {
      symbol,
      exchange: 'MOCK',
      lastPrice: Math.round(lastPrice * p) / p,
      high24h: Math.round(Math.max(lastPrice, dayAgoBar.high) * 1.01 * p) / p,
      low24h: Math.round(Math.min(lastPrice, dayAgoBar.low) * 0.99 * p) / p,
      volume24h: 15420.5,
      quoteVolume24h: Math.round(15420.5 * lastPrice),
      change24h: Math.round(change24h * p) / p,
      change24hPercent: Math.round(change24hPercent * 100) / 100,
      bid: Math.round((lastPrice - spread) * p) / p,
      ask: Math.round((lastPrice + spread) * p) / p,
      timestamp: Date.now(),
    };
  }

  subscribeBars(
    symbol: string,
    resolution: ResolutionString,
    callback: (bar: Bar) => void
  ): () => void {
    const key = `${symbol.toUpperCase()}_${resolution}`;
    if (!this.barSubscribers.has(key)) {
      this.barSubscribers.set(key, new Set());
    }
    this.barSubscribers.get(key)!.add(callback);

    // Initial bar emit
    const stepSec = Math.max(60, resolutionToSeconds(resolution));
    const nowSec = Math.floor(Date.now() / 1000);
    const barSec = Math.floor(nowSec / stepSec) * stepSec;
    const bar = this.generateDeterministicBar(symbol, barSec, stepSec);
    bar.isClosed = false;
    this.currentBars.set(key, bar);
    callback(bar);

    return () => {
      const set = this.barSubscribers.get(key);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.barSubscribers.delete(key);
          this.currentBars.delete(key);
        }
      }
    };
  }

  subscribeTicker(
    symbol: string,
    callback: (quote: TickerQuote) => void
  ): () => void {
    const key = symbol.toUpperCase();
    if (!this.tickerSubscribers.has(key)) {
      this.tickerSubscribers.set(key, new Set());
    }
    this.tickerSubscribers.get(key)!.add(callback);

    this.getTicker(symbol).then(callback).catch(() => {});

    return () => {
      const set = this.tickerSubscribers.get(key);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.tickerSubscribers.delete(key);
        }
      }
    };
  }

  private startLiveSimulator() {
    this.tickInterval = setInterval(() => {
      const nowSec = Math.floor(Date.now() / 1000);

      // Tick bar subscribers
      for (const [key, subscribers] of this.barSubscribers.entries()) {
        if (subscribers.size === 0) continue;
        const [sym, res] = key.split('_');
        const stepSec = Math.max(60, resolutionToSeconds(res as ResolutionString));
        const barSec = Math.floor(nowSec / stepSec) * stepSec;
        const cfg = getSymbolConfig(sym);

        let bar = this.currentBars.get(key);
        const p = Math.pow(10, cfg.precision);

        if (!bar || bar.time !== barSec * 1000) {
          // New bar started; finalize previous if any
          if (bar) {
            bar.isClosed = true;
            for (const cb of subscribers) cb({ ...bar });
          }
          bar = this.generateDeterministicBar(sym, barSec, stepSec);
          bar.isClosed = false;
          this.currentBars.set(key, bar);
        } else {
          // Perturb live price
          const delta = (Math.random() - 0.49) * cfg.volatility * cfg.basePrice * 0.1;
          const newClose = Math.round((bar.close + delta) * p) / p;
          bar.close = newClose;
          bar.high = Math.max(bar.high, newClose);
          bar.low = Math.min(bar.low, newClose);
          bar.volume = Math.round((bar.volume + Math.random() * 0.5) * 100) / 100;
          bar.isClosed = false;
        }

        for (const cb of subscribers) {
          cb({ ...bar });
        }
      }

      // Tick ticker subscribers
      for (const [symbol, subscribers] of this.tickerSubscribers.entries()) {
        if (subscribers.size === 0) continue;
        this.getTicker(symbol).then((quote) => {
          for (const cb of subscribers) {
            cb(quote);
          }
        }).catch(() => {});
      }
    }, 1000);
  }

  async close() {
    this.closed = true;
    for (const listener of this.statusListeners) listener('disconnected');
    this.statusListeners.clear();
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.barSubscribers.clear();
    this.tickerSubscribers.clear();
    this.currentBars.clear();
  }
}
