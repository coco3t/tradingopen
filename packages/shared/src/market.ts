/**
 * Market Data Types and Contracts
 */

export type ExchangeId = 'BINANCE' | 'OKX' | 'MOCK';
export type MarketConnectionStatus = 'connecting' | 'connected' | 'disconnected';
export type MarketDataSource = 'BINANCE' | 'OKX' | 'mock' | 'unknown';

export interface MarketUpstreamStatus {
  exchange: ExchangeId;
  source: MarketDataSource;
  status: MarketConnectionStatus;
}


export const PINE_MARKET_NATIVE_RESOLUTIONS = ['1', '3', '5', '15', '30', '60', '120', '240', '360', '720', 'D', 'W', 'M'] as const;

export type ResolutionString =
  | '1'
  | '3'
  | '5'
  | '15'
  | '30'
  | '45'
  | '60'
  | '120'
  | '180'
  | '240'
  | '360'
  | '720'
  | 'D'
  | '1D'
  | '2D'
  | '3D'
  | 'W'
  | '1W'
  | 'M'
  | '1M'
  | string;

export interface Bar {
  /** UTC timestamp in milliseconds */
  time: number;
  /** UTC close boundary in milliseconds, when supplied by the venue. */
  closeTime?: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Nonnegative volume; NaN represents unavailable volume in memory (JSON cannot encode NaN). */
  volume: number;
  quoteVolume?: number;
  /** Whether this bar is finalized/closed */
  isClosed?: boolean;
  trades?: number;
}

export interface SymbolMeta {
  name: string;
  ticker?: string;
  description?: string;
  type?: 'crypto' | 'forex' | 'stock' | 'index' | string;
  session?: string;
  exchange: ExchangeId | string;
  listed_exchange?: string;
  timezone: string;
  minmov: number;
  pricescale: number;
  minmove2?: number;
  fractional?: boolean;
  /** TradingView variable tick-size rules, e.g. `0.01 10 0.02 25 0.05`. */
  variable_tick_size?: string;
  has_intraday?: boolean;
  supported_resolutions: ResolutionString[];
  intraday_multipliers?: string[];
  has_seconds?: boolean;
  has_daily?: boolean;
  has_weekly_and_monthly?: boolean;
  has_empty_bars?: boolean;
  force_session_rebuild?: boolean;
  has_no_volume?: boolean;
  volume_precision?: number;
  data_status?: 'streaming' | 'endofday' | 'pulsed' | 'delayed_streaming';
  currency_code?: string;
  original_currency_code?: string;
  base_currency?: string;
  quote_currency?: string;
  format?: 'price' | 'volume';
}

export interface TickerQuote {
  symbol: string;
  exchange: ExchangeId;
  lastPrice: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  quoteVolume24h: number;
  change24h: number;
  change24hPercent: number;
  bid: number;
  ask: number;
  bidSize?: number;
  askSize?: number;
  timestamp: number;
}

/**
 * WebSocket Inbound (Client -> Server) Message Contracts
 */
export interface WsSubscribeBarsMessage {
  action: 'subscribe_bars' | 'sub_bars';
  symbol: string;
  resolution: ResolutionString;
  exchange: ExchangeId;
}

export interface WsUnsubscribeBarsMessage {
  action: 'unsubscribe_bars' | 'unsub_bars';
  symbol: string;
  resolution: ResolutionString;
  exchange: ExchangeId;
}

export interface WsSubscribeTickerMessage {
  action: 'subscribe_ticker' | 'sub_ticker';
  symbol: string;
  exchange: ExchangeId;
}

export interface WsUnsubscribeTickerMessage {
  action: 'unsubscribe_ticker' | 'unsub_ticker';
  symbol: string;
  exchange: ExchangeId;
}

export interface WsPineRunMessage {
  action: 'pine_run';
  executionId?: string;
  scriptId?: string;
  code: string;
  symbol: string;
  resolution: ResolutionString;
  exchange: ExchangeId;
  inputs?: Record<string, unknown>;
  range?: {
    from: number;
    to: number;
  };
}

export interface WsPineCancelMessage {
  action: 'pine_cancel';
  executionId: string;
}

export interface WsPingMessage {
  action: 'ping';
  timestamp?: number;
}

export interface WsUpstreamStatusSubscriptionMessage {
  action: 'subscribe_upstream_status' | 'unsubscribe_upstream_status';
  exchange: ExchangeId;
}

export type WsClientMessage =
  | WsUpstreamStatusSubscriptionMessage
  | WsSubscribeBarsMessage
  | WsUnsubscribeBarsMessage
  | WsSubscribeTickerMessage
  | WsUnsubscribeTickerMessage
  | WsPineRunMessage
  | WsPineCancelMessage
  | WsPingMessage;

/**
 * WebSocket Outbound (Server -> Client) Message Contracts
 */
export interface WsBarUpdateMessage {
  type: 'bar_update';
  symbol: string;
  resolution: ResolutionString;
  exchange: ExchangeId;
  bar: Bar;
}

export interface WsTickerUpdateMessage {
  type: 'ticker_update';
  symbol: string;
  exchange: ExchangeId;
  quote: TickerQuote;
}

export interface WsPongMessage {
  type: 'pong';
  timestamp: number;
}

export interface WsErrorMessage {
  type: 'error';
  code?: string;
  message: string;
}

export interface WsUpstreamStatusMessage extends MarketUpstreamStatus {
  type: 'upstream_status';
}

export type WsServerMarketMessage =
  | WsUpstreamStatusMessage
  | WsBarUpdateMessage
  | WsTickerUpdateMessage
  | WsPongMessage
  | WsErrorMessage;

/**
 * Resolution helper functions
 */
export function resolutionToSeconds(resolution: ResolutionString): number {
  const res = String(resolution).toUpperCase().trim();
  if (res === 'D' || res === '1D') return 86400;
  if (res === '2D') return 172800;
  if (res === '3D') return 259200;
  if (res === 'W' || res === '1W') return 604800;
  if (res === 'M' || res === '1M') return 2592000;

  const num = parseInt(res, 10);
  if (!isNaN(num)) {
    return num * 60;
  }
  return 60; // fallback default 1 minute
}

export function resolutionToMs(resolution: ResolutionString): number {
  return resolutionToSeconds(resolution) * 1000;
}

export function isDailyOrHigher(resolution: ResolutionString): boolean {
  const res = String(resolution).toUpperCase().trim();
  return (
    res === 'D' ||
    res === '1D' ||
    res === '2D' ||
    res === '3D' ||
    res === 'W' ||
    res === '1W' ||
    res === 'M' ||
    res === '1M'
  );
}

export function normalizeResolution(res: string): ResolutionString {
  const upper = res.toUpperCase().trim();
  if (upper === '1D' || upper === 'D') return '1D';
  if (upper === '1W' || upper === 'W') return '1W';
  if (upper === '1M' || upper === 'M') return '1M';
  return upper;
}
