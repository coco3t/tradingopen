import WebSocket from 'ws';
import { fetch } from 'undici';
import { getUndiciDispatcher, getWsProxyAgent } from './proxy';
import { parsePriceIncrement } from './price-increment';
import { klineStore } from './kline-store';
import type {
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  IMarketProvider,
  MarketConnectionStatus,
} from './types';

function formatOkxSymbol(symbol: string): string {
  const clean = symbol.toUpperCase().replace(/[-_/]/g, '');
  if (clean.endsWith('USDT')) {
    return `${clean.slice(0, -4)}-USDT`;
  }
  if (clean.endsWith('USD')) {
    return `${clean.slice(0, -3)}-USD`;
  }
  if (clean.endsWith('BTC')) {
    return `${clean.slice(0, -3)}-BTC`;
  }
  return symbol.includes('-') ? symbol.toUpperCase() : `${symbol.toUpperCase()}-USDT`;
}

function mapResolutionToOkx(resolution: ResolutionString): string {
  const r = String(resolution).toUpperCase();
  if (r === 'D' || r === '1D') return '1Dutc';
  if (r === '3D') return '3Dutc';
  if (r === 'W' || r === '1W') return '1Wutc';
  if (r === 'M' || r === '1M') return '1Mutc';
  const mins = parseInt(r, 10);
  if (!isNaN(mins)) {
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      return `${h}H${h >= 6 ? 'utc' : ''}`;
    }
    return `${mins}m`;
  }
  return '1m';
}

function getOkxCloseTime(openTime: number, period: string): number | undefined {
  const match = /^(\d+)([mHDWM])(?:utc)?$/.exec(period);
  if (!match) return undefined;
  const length = Number(match[1]);
  const unit = match[2];
  if (unit === 'M') {
    const opened = new Date(openTime);
    return Date.UTC(opened.getUTCFullYear(), opened.getUTCMonth() + length, 1);
  }
  const milliseconds: Record<string, number> = { m: 60_000, H: 3_600_000, D: 86_400_000, W: 604_800_000 };
  return openTime + length * milliseconds[unit];
}

export class OkxMarketProvider implements IMarketProvider {
  readonly id: ExchangeId = 'OKX';
  private symbolsCache?: { symbols: SymbolMeta[]; expiresAt: number };
  private bgTailSyncInFlight?: Set<string>;
  private sockets: Partial<Record<'public' | 'business', WebSocket>> = {};
  private pingIntervals: Partial<Record<'public' | 'business', NodeJS.Timeout>> = {};
  private reconnectTimeouts: Partial<Record<'public' | 'business', NodeJS.Timeout>> = {};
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
  private isClosing = false;

  private barListeners = new Map<string, Set<(bar: Bar) => void>>();
  private tickerListeners = new Map<string, Set<(quote: TickerQuote) => void>>();

  constructor() {
    this.connectWs('public');
    this.connectWs('business');
  }

  private connectWs(kind: 'public' | 'business') {
    if (this.isClosing) return;
    this.setConnectionStatus('connecting');
    try {
      const agent = getWsProxyAgent();
      const wsUrl = `wss://ws.okx.com/ws/v5/${kind}`;
      const socket = new WebSocket(wsUrl, {
        agent,
        handshakeTimeout: 5000,
      });
      this.sockets[kind] = socket;

      socket.on('open', () => {
        if (this.isClosing || this.sockets[kind] !== socket) return;
        if (this.sockets.public?.readyState === WebSocket.OPEN && this.sockets.business?.readyState === WebSocket.OPEN) {
          this.setConnectionStatus('connected');
        }
        this.startPing(kind, socket);
        this.resubscribeAll(kind);
      });

      socket.on('message', (data: WebSocket.RawData) => {
        if (this.isClosing || this.sockets[kind] !== socket) return;
        try {
          const text = data.toString();
          if (text === 'pong') return;
          const msg = JSON.parse(text);
          this.handleWsMessage(msg);
        } catch {}
      });

      socket.on('error', () => {
        // Handled by close
      });

      socket.on('close', () => {
        if (this.sockets[kind] !== socket) return;
        delete this.sockets[kind];
        this.setConnectionStatus('disconnected');
        if (this.pingIntervals[kind]) clearInterval(this.pingIntervals[kind]);
        delete this.pingIntervals[kind];
        if (!this.isClosing) {
          this.scheduleReconnect(kind);
        }
      });
    } catch {
      this.setConnectionStatus('disconnected');
      this.scheduleReconnect(kind);
    }
  }

  private startPing(kind: 'public' | 'business', socket: WebSocket) {
    if (this.pingIntervals[kind]) clearInterval(this.pingIntervals[kind]);
    this.pingIntervals[kind] = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send('ping');
      }
    }, 20000);
  }

  private scheduleReconnect(kind: 'public' | 'business') {
    if (this.reconnectTimeouts[kind] || this.isClosing) return;
    this.reconnectTimeouts[kind] = setTimeout(() => {
      delete this.reconnectTimeouts[kind];
      this.connectWs(kind);
    }, 5000);
  }

  private handleWsMessage(msg: any) {
    if (!msg.data || !Array.isArray(msg.data)) return;
    const channel = msg.arg?.channel;
    const instId = msg.arg?.instId;
    if (!channel || !instId) return;

    if (channel.startsWith('candle')) {
      const barParam = channel.replace('candle', '');
      const item = msg.data[0];
      if (item) {
        const bar: Bar = {
          time: parseInt(item[0], 10),
          closeTime: getOkxCloseTime(Number(item[0]), barParam),
          open: parseFloat(item[1]),
          high: parseFloat(item[2]),
          low: parseFloat(item[3]),
          close: parseFloat(item[4]),
          volume: parseFloat(item[5]),
          quoteVolume: parseFloat(item[6]),
          isClosed: item[8] === '1',
        };

        klineStore.updateLatestBar(instId, barParam, bar, 'OKX');
        const key = `${instId}_${barParam}`;
        const listeners = this.barListeners.get(key);
        if (listeners) {
          for (const cb of listeners) cb(bar);
        }
      }
    } else if (channel === 'tickers') {
      const item = msg.data[0];
      if (item) {
        const quote: TickerQuote = {
          symbol: instId,
          exchange: 'OKX',
          lastPrice: parseFloat(item.last),
          high24h: parseFloat(item.high24h),
          low24h: parseFloat(item.low24h),
          volume24h: parseFloat(item.vol24h),
          quoteVolume24h: parseFloat(item.volCcy24h),
          change24h: parseFloat(item.last) - parseFloat(item.open24h),
          change24hPercent: ((parseFloat(item.last) - parseFloat(item.open24h)) / parseFloat(item.open24h)) * 100,
          bid: parseFloat(item.bidPx),
          ask: parseFloat(item.askPx),
          bidSize: parseFloat(item.bidSz),
          askSize: parseFloat(item.askSz),
          timestamp: parseInt(item.ts, 10),
        };

        const listeners = this.tickerListeners.get(instId);
        if (listeners) {
          for (const cb of listeners) cb(quote);
        }
      }
    }
  }

  private resubscribeAll(kind: 'public' | 'business') {
    const socket = this.sockets[kind];
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const args: any[] = [];
    if (kind === 'business') for (const key of this.barListeners.keys()) {
      const [instId, barParam] = key.split('_');
      args.push({ channel: `candle${barParam}`, instId });
    }
    if (kind === 'public') for (const instId of this.tickerListeners.keys()) {
      args.push({ channel: 'tickers', instId });
    }
    if (args.length > 0) {
      socket.send(JSON.stringify({ op: 'subscribe', args }));
    }
  }

  async getSymbols(): Promise<SymbolMeta[]> {
    if (this.symbolsCache && Date.now() < this.symbolsCache.expiresAt) {
      return this.symbolsCache.symbols;
    }
    const dispatcher = getUndiciDispatcher();
    const res = await fetch('https://www.okx.com/api/v5/public/instruments?instType=SPOT', {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as any;
    if (json.code !== '0' || !Array.isArray(json.data)) throw new Error(`OKX symbols failed: ${json.msg || json.code || 'invalid response'}`);
    const symbols: SymbolMeta[] = [];

    for (const inst of json.data || []) {
      if (inst.state !== 'live') continue;
      const increment = parsePriceIncrement(inst.tickSz);
      if (!increment) continue;

      symbols.push({
        name: inst.instId,
        ticker: inst.instId,
        description: `${inst.baseCcy} / ${inst.quoteCcy}`,
        type: 'crypto',
        session: '24x7',
        exchange: 'OKX',
        listed_exchange: 'OKX',
        timezone: 'Etc/UTC',
        ...increment,
        has_intraday: true,
        supported_resolutions: ['1', '3', '5', '15', '30', '60', '120', '240', 'D', 'W'],
        has_daily: true,
        has_weekly_and_monthly: true,
        currency_code: inst.quoteCcy,
        base_currency: inst.baseCcy,
        quote_currency: inst.quoteCcy,
      });
    }
    this.symbolsCache = { symbols, expiresAt: Date.now() + 10 * 60_000 };
    return symbols;
  }

  private async fetchOkxBars(instId: string, barParam: string, toMs: number, limit: number, historical: boolean): Promise<Bar[]> {
    const url = new URL(historical ? 'https://www.okx.com/api/v5/market/history-candles' : 'https://www.okx.com/api/v5/market/candles');
    url.searchParams.set('instId', instId);
    url.searchParams.set('bar', barParam);
    url.searchParams.set('after', String(historical ? toMs + 1 : toMs));
    url.searchParams.set('limit', String(limit));

    const dispatcher = getUndiciDispatcher();
    const res = await fetch(url.toString(), {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`OKX candles failed: ${res.status}`);
    const json = (await res.json()) as any;
    if (json.code !== '0') throw new Error(`OKX candles failed: ${json.msg || json.code || 'invalid response'}`);
    if (!Array.isArray(json.data)) throw new Error('OKX candles failed: invalid response');
    const data = json.data || [];

    // OKX returns newest first, so reverse to chronological
    return data.reverse().map((item: any[]) => ({
      time: parseInt(item[0], 10),
      closeTime: getOkxCloseTime(Number(item[0]), barParam),
      open: parseFloat(item[1]),
      high: parseFloat(item[2]),
      low: parseFloat(item[3]),
      close: parseFloat(item[4]),
      volume: parseFloat(item[5]),
      quoteVolume: parseFloat(item[6]),
      isClosed: item[8] === '1',
    }));
  }

  private refreshOkxTailInBackground(instId: string, barParam: string): void {
    const inFlight = (this.bgTailSyncInFlight ??= new Set<string>());
    const key = `${instId}:${barParam}`;
    if (inFlight.has(key)) return;
    inFlight.add(key);
    void this.fetchOkxBars(instId, barParam, Date.now(), 300, false)
      .then((fresh) => {
        if (fresh.length > 0) {
          klineStore.mergeBars(instId, barParam, fresh, 'OKX');
        }
      })
      .catch((err: any) => {
        console.warn(`[OkxProvider] background tail sync failed:`, err?.message);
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
    countBack?: number,
    historical = false,
  ): Promise<Bar[]> {
    const instId = formatOkxSymbol(symbol);
    const barParam = mapResolutionToOkx(resolution);
    const maxPageSize = historical ? 100 : 300;
    const limit = Math.min(maxPageSize, countBack && countBack > 0 ? countBack : maxPageSize);

    const fromMs = from > 1e11 ? from : from * 1000;
    const toMs = to > 1e11 ? to : to * 1000;

    const useCache = process.env.NODE_ENV !== 'test';
    const cached = useCache ? klineStore.loadBars(instId, barParam, 'OKX') : [];
    if (cached.length > 0) {
      const toIndex = cached.findIndex((b) => b.time > toMs);
      const endIndex = toIndex === -1 ? cached.length : toIndex;
      const eligible = cached.slice(0, endIndex);
      if (eligible.length >= limit || (eligible.length > 0 && eligible[0].time <= fromMs)) {
        const stepMs = (getOkxCloseTime(0, barParam) ?? 60_000);
        if (!historical && Date.now() - cached[cached.length - 1].time >= stepMs) {
          this.refreshOkxTailInBackground(instId, barParam);
        }
        if (countBack && countBack > 0) {
          return eligible.slice(-Math.min(countBack, eligible.length));
        }
        const filtered = eligible.filter((b) => b.time >= fromMs);
        return filtered.length > 0 ? filtered : eligible.slice(-limit);
      }
    }

    const bars = await this.fetchOkxBars(instId, barParam, toMs, limit, historical);
    if (useCache && bars.length > 0) {
      klineStore.mergeBars(instId, barParam, bars, 'OKX');
    }
    return bars;
  }

  async getTicker(symbol: string): Promise<TickerQuote> {
    const instId = formatOkxSymbol(symbol);
    const dispatcher = getUndiciDispatcher();
    const res = await fetch(`https://www.okx.com/api/v5/market/ticker?instId=${instId}`, {
      dispatcher,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`OKX ticker failed: ${res.status}`);
    const json = (await res.json()) as any;
    if (json.code !== '0') throw new Error(`OKX ticker failed: ${json.msg || json.code || 'invalid response'}`);
    const item = json.data?.[0];
    if (!item || !Number.isFinite(Number.parseFloat(item.last))) throw new Error('No valid ticker data from OKX');

    return {
      symbol: instId,
      exchange: 'OKX',
      lastPrice: parseFloat(item.last),
      high24h: parseFloat(item.high24h),
      low24h: parseFloat(item.low24h),
      volume24h: parseFloat(item.vol24h),
      quoteVolume24h: parseFloat(item.volCcy24h),
      change24h: parseFloat(item.last) - parseFloat(item.open24h),
      change24hPercent: ((parseFloat(item.last) - parseFloat(item.open24h)) / parseFloat(item.open24h)) * 100,
      bid: parseFloat(item.bidPx),
      ask: parseFloat(item.askPx),
      bidSize: parseFloat(item.bidSz),
      askSize: parseFloat(item.askSz),
      timestamp: parseInt(item.ts, 10),
    };
  }

  subscribeBars(
    symbol: string,
    resolution: ResolutionString,
    callback: (bar: Bar) => void
  ): () => void {
    const instId = formatOkxSymbol(symbol);
    const barParam = mapResolutionToOkx(resolution);
    const key = `${instId}_${barParam}`;

    if (!this.barListeners.has(key)) {
      this.barListeners.set(key, new Set());
      if (this.sockets.business?.readyState === WebSocket.OPEN) {
        this.sockets.business.send(JSON.stringify({
          op: 'subscribe',
          args: [{ channel: `candle${barParam}`, instId }],
        }));
      }
    }
    this.barListeners.get(key)!.add(callback);

    return () => {
      const set = this.barListeners.get(key);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.barListeners.delete(key);
          if (this.sockets.business?.readyState === WebSocket.OPEN) {
            this.sockets.business.send(JSON.stringify({
              op: 'unsubscribe',
              args: [{ channel: `candle${barParam}`, instId }],
            }));
          }
        }
      }
    };
  }

  subscribeTicker(
    symbol: string,
    callback: (quote: TickerQuote) => void
  ): () => void {
    const instId = formatOkxSymbol(symbol);

    if (!this.tickerListeners.has(instId)) {
      this.tickerListeners.set(instId, new Set());
      if (this.sockets.public?.readyState === WebSocket.OPEN) {
        this.sockets.public.send(JSON.stringify({
          op: 'subscribe',
          args: [{ channel: 'tickers', instId }],
        }));
      }
    }
    this.tickerListeners.get(instId)!.add(callback);

    return () => {
      const set = this.tickerListeners.get(instId);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.tickerListeners.delete(instId);
          if (this.sockets.public?.readyState === WebSocket.OPEN) {
            this.sockets.public.send(JSON.stringify({
              op: 'unsubscribe',
              args: [{ channel: 'tickers', instId }],
            }));
          }
        }
      }
    };
  }

  async close() {
    this.isClosing = true;
    this.setConnectionStatus('disconnected');
    for (const kind of ['public', 'business'] as const) {
      if (this.reconnectTimeouts[kind]) clearTimeout(this.reconnectTimeouts[kind]);
      if (this.pingIntervals[kind]) clearInterval(this.pingIntervals[kind]);
      this.sockets[kind]?.close();
      delete this.sockets[kind];
    }
    this.barListeners.clear();
    this.tickerListeners.clear();
  }
}
