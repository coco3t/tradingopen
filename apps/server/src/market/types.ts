import type {
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  MarketConnectionStatus,
} from '@tradingopen/shared';

export type { Bar, SymbolMeta, TickerQuote, ExchangeId, ResolutionString, MarketConnectionStatus };

export interface IMarketProvider {
  readonly id: ExchangeId;
  subscribeConnectionStatus(callback: (status: MarketConnectionStatus) => void): () => void;
  getSymbols(): Promise<SymbolMeta[]>;
  getBars(
    symbol: string,
    resolution: ResolutionString,
    from: number,
    to: number,
    countBack?: number
  ): Promise<Bar[]>;
  getTicker(symbol: string): Promise<TickerQuote>;
  subscribeBars(
    symbol: string,
    resolution: ResolutionString,
    callback: (bar: Bar) => void
  ): () => void;
  subscribeTicker(
    symbol: string,
    callback: (quote: TickerQuote) => void
  ): () => void;
  close?(): Promise<void>;
}
