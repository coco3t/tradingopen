/**
 * Watchlist Store (Zustand)
 * Manages watchlist groups, symbols, and live quote updates
 */

import { create } from 'zustand';
import type { TickerQuote, Watchlist, ExchangeId } from '@tradingopen/shared';
import { marketWs } from '../services/ws';

export interface WatchlistSymbol {
  symbol: string;
  exchange: ExchangeId;
  name: string;
}

interface WatchlistState {
  groups: string[];
  activeGroup: string;
  symbolsByGroup: Record<string, WatchlistSymbol[]>;
  quotes: Record<string, TickerQuote>;
  searchQuery: string;

  setActiveGroup: (group: string) => void;
  setSearchQuery: (query: string) => void;
  addSymbol: (group: string, symbol: WatchlistSymbol) => void;
  removeSymbol: (group: string, symbol: string) => void;
  updateQuote: (quote: TickerQuote) => void;
  initSubscriptions: () => void;
}

const DEFAULT_SYMBOLS: Record<string, WatchlistSymbol[]> = {
  'Crypto Majors': [
    { symbol: 'BTCUSDT', exchange: 'BINANCE', name: 'Bitcoin' },
    { symbol: 'ETHUSDT', exchange: 'BINANCE', name: 'Ethereum' },
    { symbol: 'SOLUSDT', exchange: 'BINANCE', name: 'Solana' },
    { symbol: 'BNBUSDT', exchange: 'BINANCE', name: 'BNB' },
    { symbol: 'XRPUSDT', exchange: 'BINANCE', name: 'Ripple' },
    { symbol: 'DOGEUSDT', exchange: 'BINANCE', name: 'Dogecoin' },
  ],
  'OKX Markets': [
    { symbol: 'BTC-USDT', exchange: 'OKX', name: 'Bitcoin OKX' },
    { symbol: 'ETH-USDT', exchange: 'OKX', name: 'Ethereum OKX' },
  ],
  'Favorites': [
    { symbol: 'BTCUSDT', exchange: 'BINANCE', name: 'Bitcoin' },
    { symbol: 'ETHUSDT', exchange: 'BINANCE', name: 'Ethereum' },
  ],
};

export const useWatchlistStore = create<WatchlistState>((set, get) => ({
  groups: ['Crypto Majors', 'OKX Markets', 'Favorites'],
  activeGroup: 'Crypto Majors',
  symbolsByGroup: DEFAULT_SYMBOLS,
  quotes: {},
  searchQuery: '',

  setActiveGroup: (activeGroup: string) => set({ activeGroup }),
  setSearchQuery: (searchQuery: string) => set({ searchQuery }),

  addSymbol: (group: string, symbol: WatchlistSymbol) => {
    const { symbolsByGroup } = get();
    const currentList = symbolsByGroup[group] || [];
    if (currentList.some((s) => s.symbol === symbol.symbol)) return;

    set({
      symbolsByGroup: {
        ...symbolsByGroup,
        [group]: [...currentList, symbol],
      },
    });

    marketWs.subscribeTicker(symbol.exchange, symbol.symbol, (quote) => {
      get().updateQuote(quote);
    });
  },

  removeSymbol: (group: string, symbol: string) => {
    const { symbolsByGroup } = get();
    const currentList = symbolsByGroup[group] || [];
    set({
      symbolsByGroup: {
        ...symbolsByGroup,
        [group]: currentList.filter((s) => s.symbol !== symbol),
      },
    });
  },

  updateQuote: (quote: TickerQuote) => {
    set((state) => ({
      quotes: {
        ...state.quotes,
        [quote.symbol]: quote,
      },
    }));
  },

  initSubscriptions: () => {
    const { symbolsByGroup } = get();
    for (const list of Object.values(symbolsByGroup)) {
      for (const item of list) {
        marketWs.subscribeTicker(item.exchange, item.symbol, (quote) => {
          get().updateQuote(quote);
        });
      }
    }
  },
}));
