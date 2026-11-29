/**
 * WebSocket market streamer with connection status
 */

import type {
  Bar,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  WsServerMarketMessage,
  WsClientMessage,
  MarketUpstreamStatus,
} from '@tradingopen/shared';

type BarCallback = (bar: Bar) => void;
type TickerCallback = (quote: TickerQuote) => void;
export type MarketConnectionStatus = 'connecting' | 'connected' | 'disconnected';
type AlertCallback = (alert: any) => void;

class MarketWebSocket {
  private ws: WebSocket | null = null;
  private reconnectTimer: any = null;
  private isConnecting = false;
  private isConnected = false;
  private connectionStatus: MarketConnectionStatus = 'connecting';
  private errorSubscribers = new Set<(message: string) => void>();
  private statusSubscribers = new Set<(status: MarketConnectionStatus) => void>();

  private barSubscribers = new Map<string, Set<BarCallback>>();
  private tickerSubscribers = new Map<string, Set<TickerCallback>>();
  private tickerTimestamps = new Map<string, number>();
  private alertSubscribers = new Set<AlertCallback>();
  private upstreamSubscribers = new Map<ExchangeId, Set<(status: MarketUpstreamStatus) => void>>();
  private upstreamStatuses = new Map<ExchangeId, MarketUpstreamStatus>();

  subscribeUpstreamStatus(exchange: ExchangeId, callback: (status: MarketUpstreamStatus) => void): () => void {
    let subscribers = this.upstreamSubscribers.get(exchange);
    if (!subscribers) {
      subscribers = new Set();
      this.upstreamSubscribers.set(exchange, subscribers);
      this.send({ action: 'subscribe_upstream_status', exchange });
    }
    subscribers.add(callback);
    callback(this.upstreamStatuses.get(exchange) ?? { exchange, source: 'unknown', status: this.isConnected ? 'connecting' : this.connectionStatus });
    return () => {
      const current = this.upstreamSubscribers.get(exchange);
      if (!current) return;
      current.delete(callback);
      if (current.size === 0) {
        this.upstreamSubscribers.delete(exchange);
        this.upstreamStatuses.delete(exchange);
        this.send({ action: 'unsubscribe_upstream_status', exchange });
      }
    };
  }

  private resetUpstreamStatuses(status: MarketConnectionStatus): void {
    for (const [exchange, subscribers] of this.upstreamSubscribers) {
      const next: MarketUpstreamStatus = { exchange, source: 'unknown', status };
      this.upstreamStatuses.set(exchange, next);
      subscribers.forEach((callback) => callback(next));
    }
  }

  subscribeStatus(callback: (status: MarketConnectionStatus) => void): () => void {
    this.statusSubscribers.add(callback);
    callback(this.connectionStatus);
    return () => this.statusSubscribers.delete(callback);
  }

  subscribeErrors(callback: (message: string) => void): () => void {
    this.errorSubscribers.add(callback);
    return () => this.errorSubscribers.delete(callback);
  }

  private setStatus(status: MarketConnectionStatus) {
    if (this.connectionStatus === status) return;
    this.connectionStatus = status;
    this.statusSubscribers.forEach((callback) => callback(status));
  }

  constructor() {
    this.connect();
  }

  connect() {
    if (this.ws || this.isConnecting) return;
    this.isConnecting = true;
    this.setStatus('connecting');
    this.resetUpstreamStatuses('connecting');

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/market`;

      this.ws = new WebSocket(wsUrl);
      const socket = this.ws;

      this.ws.onopen = () => {
        this.isConnected = true;
        this.setStatus('connected');
        this.isConnecting = false;
        // Resubscribe active feeds
        this.resubscribeAll();
      };

      this.ws.onmessage = (event) => {
        if (this.ws !== socket) return;
        try {
          const msg = JSON.parse(event.data) as WsServerMarketMessage | any;
          this.handleServerMessage(msg);
        } catch {
          // ignore invalid json
        }
      };

      this.ws.onclose = () => {
        if (this.ws !== socket) return;
        this.cleanup();
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        if (this.ws !== socket) return;
        this.cleanup();
        this.scheduleReconnect();
      };
    } catch {
      this.cleanup();
      this.scheduleReconnect();
    }
  }

  private cleanup() {
    this.isConnected = false;
    this.isConnecting = false;
    this.setStatus('disconnected');
    this.resetUpstreamStatuses('disconnected');
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 5000);
  }

  private send(msg: WsClientMessage) {
    if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private resubscribeAll() {
    for (const exchange of this.upstreamSubscribers.keys()) {
      this.send({ action: 'subscribe_upstream_status', exchange });
    }
    for (const key of this.barSubscribers.keys()) {
      const [exchange, symbol, resolution] = key.split(':');
      this.send({
        action: 'subscribe_bars',
        exchange: (exchange || 'BINANCE') as ExchangeId,
        symbol: symbol || 'BTCUSDT',
        resolution: (resolution || '1') as ResolutionString,
      });
    }

    for (const key of this.tickerSubscribers.keys()) {
      const [exchange, symbol] = key.split(':');
      this.send({
        action: 'subscribe_ticker',
        exchange: (exchange || 'BINANCE') as ExchangeId,
        symbol: symbol || 'BTCUSDT',
      });
    }
  }

  private handleServerMessage(msg: WsServerMarketMessage | any) {
    if (msg.type === 'upstream_status') {
      const subscribers = this.upstreamSubscribers.get(msg.exchange);
      if (!subscribers) return;
      const status: MarketUpstreamStatus = { exchange: msg.exchange, source: msg.source, status: msg.status };
      this.upstreamStatuses.set(msg.exchange, status);
      subscribers.forEach((callback) => callback(status));
    } else if (msg.type === 'bar_update' || msg.type === 'bar') {
      const key = `${msg.exchange}:${msg.symbol}:${msg.resolution}`;
      const subs = this.barSubscribers.get(key);
      if (subs) {
        subs.forEach((cb) => cb(msg.bar));
      }
    } else if (msg.type === 'ticker_update' || msg.type === 'ticker') {
      const key = `${msg.exchange}:${msg.symbol}`;
      const subs = this.tickerSubscribers.get(key);
      const quote = msg.quote;
      const previous = this.tickerTimestamps.get(key);
      if (subs && quote && Number.isFinite(quote.lastPrice) && quote.lastPrice > 0 &&
          Number.isFinite(quote.timestamp) && (previous === undefined || quote.timestamp >= previous)) {
        this.tickerTimestamps.set(key, quote.timestamp);
        subs.forEach((cb) => cb(msg.quote));
      }
    } else if (msg.type === 'error' && typeof msg.message === 'string') {
      this.errorSubscribers.forEach((callback) => callback(msg.message));
    } else if (msg.type === 'alert') {
      this.alertSubscribers.forEach((cb) => cb(msg));
    }
  }

  subscribeBars(
    exchange: ExchangeId,
    symbol: string,
    resolution: ResolutionString,
    callback: BarCallback
  ): () => void {
    const key = `${exchange}:${symbol}:${resolution}`;
    if (!this.barSubscribers.has(key)) {
      this.barSubscribers.set(key, new Set());
      this.send({
        action: 'subscribe_bars',
        exchange,
        symbol,
        resolution,
      });
    }
    this.barSubscribers.get(key)!.add(callback);

    return () => {
      const subs = this.barSubscribers.get(key);
      if (subs) {
        subs.delete(callback);
        if (subs.size === 0) {
          this.barSubscribers.delete(key);
          this.send({
            action: 'unsubscribe_bars',
            exchange,
            symbol,
            resolution,
          });
        }
      }
    };
  }

  subscribeTicker(exchange: ExchangeId, symbol: string, callback: TickerCallback): () => void {
    const key = `${exchange}:${symbol}`;
    if (!this.tickerSubscribers.has(key)) {
      this.tickerSubscribers.set(key, new Set());
      this.send({
        action: 'subscribe_ticker',
        exchange,
        symbol,
      });
    }
    this.tickerSubscribers.get(key)!.add(callback);

    return () => {
      const subs = this.tickerSubscribers.get(key);
      if (subs) {
        subs.delete(callback);
        if (subs.size === 0) {
          this.tickerSubscribers.delete(key);
          this.tickerTimestamps.delete(key);
          this.send({
            action: 'unsubscribe_ticker',
            exchange,
            symbol,
          });
        }
      }
    };
  }

  subscribeAlerts(callback: AlertCallback): () => void {
    this.alertSubscribers.add(callback);
    return () => this.alertSubscribers.delete(callback);
  }

}

export const marketWs = new MarketWebSocket();
