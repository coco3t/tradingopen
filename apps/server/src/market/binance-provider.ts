import WebSocket from 'ws';
import { fetch } from 'undici';
import { getUndiciDispatcher, getWsProxyAgent } from './proxy';
import { klineStore } from './kline-store';
import { parsePriceIncrement } from './price-increment';
import type {
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  IMarketProvider,
  MarketConnectionStatus,
} from './types';

function mapResolutionToBinance(resolution: ResolutionString): string {
  const r = String(resolution).toUpperCase();
  if (r === 'D' || r === '1D') return '1d';
  if (r === '3D') return '3d';
  if (r === 'W' || r === '1W') return '1w';
  if (r === 'M' || r === '1M') return '1M';
  const mins = parseInt(r, 10);
  if (!isNaN(mins)) {
    if (mins >= 60) {
      const hours = Math.floor(mins / 60);
      if (hours === 1) return '1h';
      if (hours === 2) return '2h';
      if (hours === 4) return '4h';
      if (hours === 6) return '6h';
      if (hours === 8) return '8h';
      if (hours === 12) return '12h';
    }
    return `${mins}m`;
  }
  return '1m';
}

function intervalToMs(interval: string): number {
  const unit = interval.slice(-1);
  const value = parseInt(interval.slice(0, -1), 10) || 1;
  switch (unit) {
    case 'm': return value * 60_000;
    case 'h': return value * 3_600_000;
    case 'd': return value * 86_400_000;
    case 'w': return value * 7 * 86_400_000;
    case 'M': return value * 30 * 86_400_000;
    default: return 60_000;
  }
}

function hasRecentGap(bars: Bar[], stepMs: number): boolean {
  const start = Math.max(1, bars.length - 10);
  const maxStep = stepMs * 1.5;
  for (let i = start; i < bars.length; i++) {
    if (bars[i].time - bars[i - 1].time > maxStep) {
      return true;
    }
  }
  return false;
}

function cleanSymbol(symbol: string): string {
  return symbol.toUpperCase().replace(/[-_/]/g, '');
}

export class BinanceMarketProvider implements IMarketProvider {
  readonly id: ExchangeId = 'BINANCE';
  private ws: WebSocket | null = null;
  private wsConnected = false;
  private connectionStatus: MarketConnectionStatus = 'connecting';
  private statusListeners = new Set<(status: MarketConnectionStatus) => void>();

  subscribeConnectionStatus(callback: (status: MarketConnectionStatus) => void): () => void {
    this.statusListeners.add(callback);
    callback(this.connectionStatus);
    return () => { this.statusListeners.delete(callback); };
  }

  private setConnectionStatus(status: MarketConnectionStatus): void {
    if (this.connectionStatus === status) return;
    this.connectionStatus = status;
    for (const listener of this.statusListeners) listener(status);
  }
  private pingInterval: NodeJS.Timeout | null = null;
  private reconnectTimeout: NodeJS.Timeout | null = null;
  private isClosing = false;

  private barListeners = new Map<string, Set<(bar: Bar) => void>>();
  private tickerListeners = new Map<string, Set<(quote: TickerQuote) => void>>();
  private latestBars = new Map<string, Bar>();
  private aggTradeRefCounts = new Map<string, number>();
  private barFlushTimers = new Map<string, NodeJS.Timeout>();
  private barLastEmitMs = new Map<string, number>();
  private readonly aggTradeThrottleMs = 100;
  private symbolsCache?: { symbols: SymbolMeta[]; expiresAt: number };
  private bgTailSyncInFlight?: Set<string>;

  constructor() {
    this.connectWs();
  }

  private connectWs() {
    if (this.isClosing) return;
    this.setConnectionStatus('connecting');
    try {
      const agent = getWsProxyAgent();
      const wsUrl = 'wss://stream.binance.com:9443/ws';
      this.ws = new WebSocket(wsUrl, {
        agent,
        handshakeTimeout: 5000,
      });

      this.ws.on('open', () => {
        this.wsConnected = true;
        this.setConnectionStatus('connected');
        // Resubscribe active subscriptions
        this.resubscribeAll();
      });

      this.ws.on('message', (data: WebSocket.RawData) => {
        try {
          const msg = JSON.parse(data.toString());
          this.handleWsMessage(msg);
        } catch {}
      });

      this.ws.on('error', () => {
        // Will close and reconnect
      });

      this.ws.on('close', () => {
        this.wsConnected = false;
        this.setConnectionStatus('disconnected');
        if (!this.isClosing) {
          this.scheduleReconnect();
        }
      });
    } catch {
      this.setConnectionStatus('disconnected');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimeout || this.isClosing) return;
    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      this.connectWs();
    }, 5000);
  }

  private handleWsMessage(msg: any) {
    if (msg.e === 'kline') {
      const k = msg.k;
      const symbol = msg.s;
      const interval = k.i;
      const bar: Bar = {
        time: k.t,
        closeTime: k.T + 1,
        open: parseFloat(k.o),
        high: parseFloat(k.h),
        low: parseFloat(k.l),
        close: parseFloat(k.c),
        volume: parseFloat(k.v),
        isClosed: k.x,
      };

      const targetKey = `${symbol.toLowerCase()}@kline_${interval}`;
      this.latestBars.set(targetKey, bar);
      this.emitBarNow(targetKey, bar);
      klineStore.updateLatestBar(symbol, interval, bar);
    } else if (msg.e === 'aggTrade') {
      const sym = String(msg.s || '').toLowerCase();
      const price = parseFloat(msg.p);
      const tradeTime = Number(msg.T || msg.E || 0);
      if (!sym || !Number.isFinite(price) || price <= 0) return;

      const prefix = `${sym}@kline_`;
      for (const stream of this.barListeners.keys()) {
        if (!stream.startsWith(prefix)) continue;
        const current = this.latestBars.get(stream);
        if (!current || current.isClosed) continue;
        if (current.closeTime && tradeTime >= current.closeTime) continue;
        if (price === current.close && price <= current.high && price >= current.low) continue;

        const updated: Bar = {
          ...current,
          close: price,
          high: Math.max(current.high, price),
          low: Math.min(current.low, price),
        };
        this.latestBars.set(stream, updated);
        this.emitBarThrottled(stream);
      }
    } else if (msg.e === '24hrTicker') {
      const symbol = msg.s;
      const quote: TickerQuote = {
        symbol,
        exchange: 'BINANCE',
        lastPrice: parseFloat(msg.c),
        high24h: parseFloat(msg.h),
        low24h: parseFloat(msg.l),
        volume24h: parseFloat(msg.v),
        quoteVolume24h: parseFloat(msg.q),
        change24h: parseFloat(msg.p),
        change24hPercent: parseFloat(msg.P),
        bid: parseFloat(msg.b),
        ask: parseFloat(msg.a),
        timestamp: msg.E,
      };

      const listeners = this.tickerListeners.get(symbol.toLowerCase());
      if (listeners) {
        for (const cb of listeners) cb(quote);
      }
    }
  }

  private emitBarNow(stream: string, bar: Bar) {
    const pending = this.barFlushTimers.get(stream);
    if (pending) {
      clearTimeout(pending);
      this.barFlushTimers.delete(stream);
    }
    this.barLastEmitMs.set(stream, Date.now());
    const listeners = this.barListeners.get(stream);
    if (listeners) {
      for (const cb of listeners) cb(bar);
    }
  }

  private emitBarThrottled(stream: string) {
    const now = Date.now();
    const last = this.barLastEmitMs.get(stream) ?? 0;
    const elapsed = now - last;
    if (elapsed >= this.aggTradeThrottleMs) {
      const bar = this.latestBars.get(stream);
      if (bar) this.emitBarNow(stream, bar);
      return;
    }
    if (this.barFlushTimers.has(stream)) return;
    const timer = setTimeout(() => {
      this.barFlushTimers.delete(stream);
      const bar = this.latestBars.get(stream);
      if (bar) this.emitBarNow(stream, bar);
    }, this.aggTradeThrottleMs - elapsed);
    this.barFlushTimers.set(stream, timer);
  }

  private resubscribeAll() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const streams: string[] = [];
    for (const key of this.barListeners.keys()) {
      streams.push(`${key}`);
    }
    for (const sym of this.aggTradeRefCounts.keys()) {
      streams.push(`${sym}@aggTrade`);
    }
    for (const sym of this.tickerListeners.keys()) {
      streams.push(`${sym}@ticker`);
    }
    if (streams.length > 0) {
      this.ws.send(JSON.stringify({
        method: 'SUBSCRIBE',
        params: streams,
        id: Date.now(),
      }));
    }
  }

  private sendSub(stream: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        method: 'SUBSCRIBE',
        params: [stream],
        id: Date.now(),
      }));
    }
  }

  private sendUnsub(stream: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        method: 'UNSUBSCRIBE',
        params: [stream],
        id: Date.now(),
      }));
    }
  }

  async getSymbols(): Promise<SymbolMeta[]> {
    if (this.symbolsCache && Date.now() < this.symbolsCache.expiresAt) {
      return this.symbolsCache.symbols;
    }
    const dispatcher = getUndiciDispatcher();
    const res = await fetch('https://api.binance.com/api/v3/exchangeInfo', {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as any;
    if (!Array.isArray(data.symbols)) throw new Error('Binance symbols failed: invalid response');
    const symbols: SymbolMeta[] = [];

    for (const s of data.symbols || []) {
      if (s.status !== 'TRADING') continue;
      const priceFilter = s.filters?.find((f: any) => f.filterType === 'PRICE_FILTER');
      const increment = parsePriceIncrement(priceFilter?.tickSize);
      if (!increment) continue;

      symbols.push({
        name: s.symbol,
        ticker: s.symbol,
        description: `${s.baseAsset} / ${s.quoteAsset}`,
        type: 'crypto',
        session: '24x7',
        exchange: 'BINANCE',
        listed_exchange: 'Binance',
        timezone: 'Etc/UTC',
        ...increment,
        has_intraday: true,
        supported_resolutions: ['1', '3', '5', '15', '30', '60', '120', '240', 'D', 'W'],
        has_daily: true,
        has_weekly_and_monthly: true,
        currency_code: s.quoteAsset,
        base_currency: s.baseAsset,
        quote_currency: s.quoteAsset,
      });
    }
    this.symbolsCache = { symbols, expiresAt: Date.now() + 10 * 60_000 };
    return symbols;
  }

  private refreshTailInBackground(sym: string, interval: string, maxBars: number): void {
    const inFlight = (this.bgTailSyncInFlight ??= new Set<string>());
    const key = `${sym}:${interval}`;
    if (inFlight.has(key)) return;
    inFlight.add(key);
    void klineStore.fetchBinanceBatch(sym, interval, undefined, 1000)
      .then((fresh) => {
        if (fresh.length > 0) {
          klineStore.mergeBars(sym, interval, fresh, 'BINANCE', maxBars);
        }
      })
      .catch((err: any) => {
        console.warn(`[BinanceProvider] background tail sync failed:`, err?.message);
      })
      .finally(() => {
        inFlight.delete(key);
      });
  }

  async getBars(
    symbol: string,
    resolution: ResolutionString,
    from: number,
    to: number,
    countBack?: number
  ): Promise<Bar[]> {
    const sym = cleanSymbol(symbol);
    const interval = mapResolutionToBinance(resolution);
    const requestedCount = Math.max(countBack || 500, 5000);

    const fromMs = from > 1e11 ? from : from * 1000;
    const toMs = to > 1e11 ? to : to * 1000;

    // Check high-depth klineStore first
    let cached = klineStore.loadBars(sym, interval);
    const nowMs = Date.now();
    const stepMs = intervalToMs(interval);

    if (cached.length === 0) {
      try {
        cached = await klineStore.syncSymbolInterval(sym, interval, requestedCount);
      } catch (err: any) {
        console.warn(`[BinanceProvider] syncSymbolInterval failed, falling back to cached:`, err?.message);
      }
    }

    if (cached && cached.length > 0) {
      // Find bars up to toMs
      const toIndex = cached.findIndex((b) => b.time > toMs);
      const endIndex = toIndex === -1 ? cached.length : toIndex;
      const eligible = cached.slice(0, endIndex);

      if (eligible.length > 0) {
        if (nowMs - cached[cached.length - 1].time >= stepMs || hasRecentGap(cached, stepMs)) {
          this.refreshTailInBackground(sym, interval, requestedCount);
        }
        if (countBack && countBack > 0) {
          const sliceCount = Math.min(countBack, eligible.length);
          return eligible.slice(-sliceCount);
        }
        const filtered = eligible.filter((b) => b.time >= fromMs);
        if (filtered.length > 0) {
          return filtered;
        }
        return eligible.slice(-Math.min(eligible.length, requestedCount));
      }
    }

    // Direct single batch fallback if store was empty or earlier bars needed
    const url = new URL('https://api.binance.com/api/v3/klines');
    url.searchParams.set('symbol', sym);
    url.searchParams.set('interval', interval);
    url.searchParams.set('endTime', String(toMs));
    url.searchParams.set('limit', String(Math.min(1000, countBack || requestedCount)));

    const dispatcher = getUndiciDispatcher();
    const res = await fetch(url.toString(), {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Binance klines failed: ${res.status}`);
    const data = (await res.json()) as any[];

    const fetchedBars: Bar[] = data.map((item) => ({
      time: item[0],
      closeTime: item[6] + 1,
      open: parseFloat(item[1]),
      high: parseFloat(item[2]),
      low: parseFloat(item[3]),
      close: parseFloat(item[4]),
      volume: parseFloat(item[5]),
      quoteVolume: parseFloat(item[7]),
      trades: item[8],
      isClosed: item[6] < Date.now(),
    }));

    if (fetchedBars.length > 0 && cached && cached.length > 0) {
      klineStore.saveBars(sym, interval, [...fetchedBars, ...cached]);
    }

    return fetchedBars;
  }

  async getPineBars(symbol: string, resolution: ResolutionString, to: number, countBack: number): Promise<Bar[]> {
    const sym = cleanSymbol(symbol);
    const interval = mapResolutionToBinance(resolution);
    const toMs = to > 1e11 ? to : to * 1000;
    const cached = klineStore.loadBars(sym, interval);
    if (cached.length > 0) {
      const toIndex = cached.findIndex((b) => b.time > toMs);
      const eligible = toIndex === -1 ? cached : cached.slice(0, toIndex);
      if (eligible.length >= countBack) {
        const stepMs = intervalToMs(interval);
        if (Date.now() - cached[cached.length - 1].time >= stepMs) {
          this.refreshTailInBackground(sym, interval, 5000);
        }
        return eligible.slice(-countBack);
      }
    }
    const fetched = await klineStore.fetchBinanceBatch(symbol, interval, to, countBack);
    if (fetched.length > 0) {
      klineStore.mergeBars(sym, interval, fetched, 'BINANCE', 5000);
    }
    return fetched;
  }

  async getTicker(symbol: string): Promise<TickerQuote> {
    const sym = cleanSymbol(symbol);
    const dispatcher = getUndiciDispatcher();
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${sym}`, {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Binance ticker failed: ${res.status}`);
    const msg = (await res.json()) as any;
    if (!Number.isFinite(Number.parseFloat(msg.lastPrice))) throw new Error(`Binance ticker failed: ${msg.msg || 'invalid response'}`);

    return {
      symbol: sym,
      exchange: 'BINANCE',
      lastPrice: parseFloat(msg.lastPrice),
      high24h: parseFloat(msg.highPrice),
      low24h: parseFloat(msg.lowPrice),
      volume24h: parseFloat(msg.volume),
      quoteVolume24h: parseFloat(msg.quoteVolume),
      change24h: parseFloat(msg.priceChange),
      change24hPercent: parseFloat(msg.priceChangePercent),
      bid: parseFloat(msg.bidPrice),
      ask: parseFloat(msg.askPrice),
      timestamp: msg.closeTime || Date.now(),
    };
  }

  subscribeBars(
    symbol: string,
    resolution: ResolutionString,
    callback: (bar: Bar) => void
  ): () => void {
    const sym = cleanSymbol(symbol).toLowerCase();
    const interval = mapResolutionToBinance(resolution);
    const stream = `${sym}@kline_${interval}`;

    if (!this.barListeners.has(stream)) {
      this.barListeners.set(stream, new Set());
      this.sendSub(stream);
      const refCount = (this.aggTradeRefCounts.get(sym) ?? 0) + 1;
      this.aggTradeRefCounts.set(sym, refCount);
      if (refCount === 1) {
        this.sendSub(`${sym}@aggTrade`);
      }
    }
    this.barListeners.get(stream)!.add(callback);

    return () => {
      const set = this.barListeners.get(stream);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.barListeners.delete(stream);
          this.latestBars.delete(stream);
          this.barLastEmitMs.delete(stream);
          const pending = this.barFlushTimers.get(stream);
          if (pending) {
            clearTimeout(pending);
            this.barFlushTimers.delete(stream);
          }
          this.sendUnsub(stream);
          const nextCount = (this.aggTradeRefCounts.get(sym) ?? 1) - 1;
          if (nextCount <= 0) {
            this.aggTradeRefCounts.delete(sym);
            this.sendUnsub(`${sym}@aggTrade`);
          } else {
            this.aggTradeRefCounts.set(sym, nextCount);
          }
        }
      }
    };
  }

  subscribeTicker(
    symbol: string,
    callback: (quote: TickerQuote) => void
  ): () => void {
    const sym = cleanSymbol(symbol).toLowerCase();
    const stream = `${sym}@ticker`;

    if (!this.tickerListeners.has(sym)) {
      this.tickerListeners.set(sym, new Set());
      this.sendSub(stream);
    }
    this.tickerListeners.get(sym)!.add(callback);

    return () => {
      const set = this.tickerListeners.get(sym);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.tickerListeners.delete(sym);
          this.sendUnsub(stream);
        }
      }
    };
  }

  async close() {
    this.isClosing = true;
    this.setConnectionStatus('disconnected');
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    if (this.pingInterval) clearInterval(this.pingInterval);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    for (const timer of this.barFlushTimers.values()) clearTimeout(timer);
    this.barFlushTimers.clear();
    this.latestBars.clear();
    this.barLastEmitMs.clear();
    this.aggTradeRefCounts.clear();
    this.barListeners.clear();
    this.tickerListeners.clear();
  }
}
