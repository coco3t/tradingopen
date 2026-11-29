/**
 * SymbolSearchModal Component
 * TradingView Desktop-style Symbol Search dialog with live Binance/OKX symbol fetching,
 * exchange/watchlist filter tabs, keyboard navigation (Up/Down/Enter/Esc),
 * arbitrary symbol entry, and one-click Watchlist add/remove.
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, Star, Plus, Check, ArrowRight } from 'lucide-react';
import type { ExchangeId, SymbolMeta } from '@tradingopen/shared';
import { api } from '../services/api';
import { marketChartSymbol } from '../services/pineMarketData';
import { useChartStore } from '../stores/chartStore';
import { useWatchlistStore } from '../stores/watchlistStore';

interface SymbolSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FilterTab = 'ALL' | 'BINANCE' | 'OKX' | 'WATCHLIST';
type SearchSource = 'curated' | 'exchanges' | 'partial';

interface SearchItem {
  symbol: string;
  description: string;
  exchange: ExchangeId;
  type: string;
}

const CURATED_SYMBOLS: SearchItem[] = [
  { symbol: 'BTCUSDT', description: 'Bitcoin / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'ETHUSDT', description: 'Ethereum / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'SOLUSDT', description: 'Solana / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'BNBUSDT', description: 'BNB / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'XRPUSDT', description: 'Ripple / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'DOGEUSDT', description: 'Dogecoin / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'ADAUSDT', description: 'Cardano / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'AVAXUSDT', description: 'Avalanche / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'LINKUSDT', description: 'Chainlink / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'SUIUSDT', description: 'Sui / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'TONUSDT', description: 'Toncoin / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'PEPEUSDT', description: 'Pepe / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'ARBUSDT', description: 'Arbitrum / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'OPUSDT', description: 'Optimism / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'DOTUSDT', description: 'Polkadot / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'UNIUSDT', description: 'Uniswap / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'LTCUSDT', description: 'Litecoin / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'BCHUSDT', description: 'Bitcoin Cash / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'NEARUSDT', description: 'NEAR Protocol / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'APTUSDT', description: 'Aptos / TetherUS', exchange: 'BINANCE', type: 'crypto' },
  { symbol: 'BTC-USDT', description: 'Bitcoin / TetherUS', exchange: 'OKX', type: 'crypto' },
  { symbol: 'ETH-USDT', description: 'Ethereum / TetherUS', exchange: 'OKX', type: 'crypto' },
  { symbol: 'SOL-USDT', description: 'Solana / TetherUS', exchange: 'OKX', type: 'crypto' },
];

let cachedRemoteSymbols: SearchItem[] | null = null;

// Fetch both venue catalogs independently and cancel the HTTP requests when the dialog closes.
export async function loadSymbolCatalog(signal: AbortSignal) {
  const exchanges: ExchangeId[] = ['BINANCE', 'OKX'];
  const responses = await Promise.allSettled(exchanges.map((exchange) => api.getSymbols(exchange, undefined, signal)));
  if (signal.aborted) return null;
  return {
    lists: responses.map((response) => response.status === 'fulfilled' ? response.value : [] as SymbolMeta[]),
    failed: exchanges.filter((_, index) => responses[index].status === 'rejected'),
  };
}

function getSymbolKey(symbol: string, exchange: ExchangeId): string {
  return `${exchange}:${symbol.trim().toUpperCase()}`;
}

function matchesQuery(item: SearchItem, query: string): boolean {
  return [item.symbol, marketChartSymbol(item.symbol, item.exchange), item.description, item.exchange]
    .some((field) => field.toUpperCase().includes(query));
}

function getBadgeColor(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.startsWith('BTC')) return '#f7931a';
  if (s.startsWith('ETH')) return '#627eea';
  if (s.startsWith('SOL')) return '#9945ff';
  if (s.startsWith('BNB')) return '#f3ba2f';
  if (s.startsWith('XRP')) return '#23292f';
  if (s.startsWith('DOGE')) return '#c2a633';
  if (s.startsWith('ADA')) return '#0033ad';
  if (s.startsWith('AVAX')) return '#e84142';
  if (s.startsWith('LINK')) return '#2a5ada';
  if (s.startsWith('SUI')) return '#4da2ff';
  return '#2962ff';
}

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({ isOpen, onClose }) => {
  const { symbol: currentSymbol, setSymbol, locale } = useChartStore();
  const { activeGroup, symbolsByGroup, addSymbol, removeSymbol } = useWatchlistStore();
  const isZh = locale === 'zh';

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [allSymbols, setAllSymbols] = useState<SearchItem[]>(cachedRemoteSymbols || CURATED_SYMBOLS);
  const [isLoading, setIsLoading] = useState(false);
  const [searchSource, setSearchSource] = useState<SearchSource>(cachedRemoteSymbols ? 'exchanges' : 'curated');
  const [watchlistFeedback, setWatchlistFeedback] = useState('');
  const [failedExchanges, setFailedExchanges] = useState<ExchangeId[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Fetch live exchange symbols once and cache
  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    setWatchlistFeedback('');
    setFailedExchanges([]);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);

    if (cachedRemoteSymbols) {
      setAllSymbols(cachedRemoteSymbols);
      setSearchSource('exchanges');
      setIsLoading(false);
      return () => window.clearTimeout(focusTimer);
    }

    setAllSymbols(CURATED_SYMBOLS);
    setSearchSource('curated');
    const controller = new AbortController();
    const loadRemote = async () => {
      setIsLoading(true);
      try {
        const catalog = await loadSymbolCatalog(controller.signal);
        if (!catalog) return;
        const [binanceList, okxList] = catalog.lists;
        const failed = catalog.failed;
        const failedCount = failed.length;

        const map = new Map<string, SearchItem>();
        for (const item of CURATED_SYMBOLS) {
          map.set(`${item.exchange}:${item.symbol}`, item);
        }
        for (const s of binanceList) {
          if (!s?.name) continue;
          const key = `BINANCE:${s.name}`;
          if (!map.has(key)) {
            map.set(key, {
              symbol: s.name,
              description: s.description || `${s.name} / USDT`,
              exchange: 'BINANCE',
              type: s.type || 'crypto',
            });
          }
        }
        for (const s of okxList) {
          if (!s?.name) continue;
          const key = `OKX:${s.name}`;
          if (!map.has(key)) {
            map.set(key, {
              symbol: s.name,
              description: s.description || `${s.name} / USDT`,
              exchange: 'OKX',
              type: s.type || 'crypto',
            });
          }
        }

        const merged = Array.from(map.values());
        if (!controller.signal.aborted) {
          if (failedCount === 0) cachedRemoteSymbols = merged;
          setAllSymbols(merged);
          setFailedExchanges(failed);
          setSearchSource(failedCount === 0 ? 'exchanges' : failedCount === 2 ? 'curated' : 'partial');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    void loadRemote();
    return () => {
      controller.abort();
      window.clearTimeout(focusTimer);
    };
  }, [isOpen]);

  const watchlistSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const list of Object.values(symbolsByGroup)) {
      for (const item of list) set.add(getSymbolKey(item.symbol, item.exchange));
    }
    return set;
  }, [symbolsByGroup]);
  const activeGroupSymbols = symbolsByGroup[activeGroup] || [];
  const activeGroupSymbolKeys = useMemo(
    () => new Set(activeGroupSymbols.map((item) => getSymbolKey(item.symbol, item.exchange))),
    [activeGroupSymbols]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toUpperCase();
    let base = allSymbols;

    if (activeTab === 'BINANCE') {
      base = base.filter((i) => i.exchange === 'BINANCE');
    } else if (activeTab === 'OKX') {
      base = base.filter((i) => i.exchange === 'OKX');
    } else if (activeTab === 'WATCHLIST') {
      base = base.filter((i) => watchlistSymbols.has(getSymbolKey(i.symbol, i.exchange)));
    }

    if (!q) {
      return base.slice(0, 60);
    }

    const scored = base
      .filter((i) => matchesQuery(i, q))
      .sort((a, b) => {
        const score = (item: SearchItem) => {
          const ticker = item.symbol.toUpperCase();
          const chartTicker = marketChartSymbol(item.symbol, item.exchange).toUpperCase();
          if (ticker === q || chartTicker === q) return 0;
          if (ticker.startsWith(q) || chartTicker.startsWith(q)) return 1;
          return 2;
        };
        const aExact = score(a);
        const bExact = score(b);
        if (aExact !== bExact) return aExact - bExact;
        return a.symbol.length - b.symbol.length || a.exchange.localeCompare(b.exchange);
      })
      .slice(0, 60);

    return scored;
  }, [allSymbols, activeTab, query, watchlistSymbols]);

  const cleanQuery = query.trim().toUpperCase();
  const hasExactMatch = filteredItems.some((i) =>
    i.symbol.toUpperCase() === cleanQuery || marketChartSymbol(i.symbol, i.exchange).toUpperCase() === cleanQuery
  );
  const customExchange: ExchangeId = activeTab === 'OKX' ? 'OKX' : 'BINANCE';
  const customSymbol = marketChartSymbol(cleanQuery, customExchange);
  const showCustomEntry = cleanQuery.length >= 2 && !hasExactMatch && activeTab !== 'WATCHLIST';

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, activeTab]);

  if (!isOpen) return null;

  const totalCount = filteredItems.length + (showCustomEntry ? 1 : 0);

  const handleSelectItem = (sym: string) => {
    setSymbol(sym);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (totalCount > 0 ? (prev + 1) % totalCount : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (totalCount > 0 ? (prev - 1 + totalCount) % totalCount : 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex < filteredItems.length) {
        const item = filteredItems[selectedIndex];
        handleSelectItem(marketChartSymbol(item.symbol, item.exchange));
      } else if (showCustomEntry) {
        handleSelectItem(customSymbol);
      }
    }
  };

  const handleToggleWatchlist = (e: React.MouseEvent, item: SearchItem) => {
    e.stopPropagation();
    const itemKey = getSymbolKey(item.symbol, item.exchange);
    if (activeGroupSymbolKeys.has(itemKey)) {
      removeSymbol(activeGroup, item.symbol);
      setWatchlistFeedback(isZh ? `已从 ${activeGroup} 移除 ${item.symbol}` : `Removed ${item.symbol} from ${activeGroup}`);
    } else {
      const sameTicker = activeGroupSymbols.find((entry) => entry.symbol.toUpperCase() === item.symbol.toUpperCase());
      if (sameTicker) {
        setWatchlistFeedback(isZh
          ? `${activeGroup} 已有 ${sameTicker.symbol} (${sameTicker.exchange})，自选表暂不支持同代码多交易所`
          : `${activeGroup} already contains ${sameTicker.symbol} (${sameTicker.exchange}); duplicate tickers across exchanges are not supported in a group`);
        return;
      }
      addSymbol(activeGroup, {
        symbol: item.symbol,
        exchange: item.exchange,
        name: item.description.split('/')[0].trim() || item.symbol,
      });
      setWatchlistFeedback(isZh ? `已添加 ${item.symbol} 到 ${activeGroup}` : `Added ${item.symbol} to ${activeGroup}`);
    }
  };

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'ALL', label: isZh ? '全部' : 'All' },
    { id: 'BINANCE', label: 'BINANCE' },
    { id: 'OKX', label: 'OKX' },
    { id: 'WATCHLIST', label: isZh ? '自选表' : 'Watchlist' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-[620px] mx-4 bg-trading-surface border border-trading-border rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-trading-border">
          <h2 className="text-sm font-bold text-trading-text">
            {isZh ? '商品代码搜索' : 'Symbol Search'}
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input */}
        <div className="px-4 py-2.5 border-b border-trading-border flex items-center space-x-2">
          <Search className="w-4 h-4 text-trading-textMuted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isZh
                ? '搜索商品代码或名称，如 BTCUSDT、ETH、PEPEUSDT...'
                : 'Search symbol or name, e.g. BTCUSDT, ETH, PEPEUSDT...'
            }
            className="flex-1 bg-transparent text-sm text-trading-text placeholder:text-trading-textMuted focus:outline-none"
          />
          {query && (
            <button
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-0.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="px-4 py-2 border-b border-trading-border flex items-center justify-between">
          <div className="flex items-center space-x-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-trading-text text-trading-bg font-semibold'
                    : 'bg-trading-surfaceHover/70 text-trading-textMuted hover:text-trading-text hover:bg-trading-surfaceHover'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-trading-textMuted text-right" aria-live="polite">
            {watchlistFeedback || (isLoading
              ? isZh
                ? '正在同步交易所列表...'
                : 'Syncing symbols...'
              : `${filteredItems.length} ${isZh ? '个结果' : 'results'} · ${
                  searchSource === 'exchanges'
                    ? isZh ? '交易所目录和内置列表' : 'Exchange catalog and built-in list'
                    : searchSource === 'partial'
                      ? isZh ? `${failedExchanges.join('、')} 加载失败，含内置列表` : `${failedExchanges.join(', ')} failed; includes built-in list`
                      : isZh ? '交易所加载失败，显示内置列表' : 'Exchanges unavailable; built-in list'
                }`)}
          </span>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto divide-y divide-trading-border/40">
          {filteredItems.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            const isCurrent = marketChartSymbol(item.symbol, item.exchange) === marketChartSymbol(currentSymbol);
            const inWatchlist = activeGroupSymbolKeys.has(getSymbolKey(item.symbol, item.exchange));
            const badgeColor = getBadgeColor(item.symbol);
            const shortTicker = item.symbol.replace(/USDT|-USDT/i, '');

            return (
              <div
                key={`${item.exchange}:${item.symbol}`}
                onClick={() => handleSelectItem(marketChartSymbol(item.symbol, item.exchange))}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`flex items-center justify-between px-4 py-2.5 cursor-pointer transition ${
                  isSelected ? 'bg-trading-surfaceHover' : 'hover:bg-trading-surfaceHover/60'
                }`}
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                    style={{ backgroundColor: badgeColor }}
                    data-keep-white="true"
                  >
                    {shortTicker.slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-xs text-trading-text">{item.symbol}</span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.2 rounded bg-trading-blue/15 text-trading-blue text-[10px] font-semibold">
                          {isZh ? '当前' : 'Active'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-trading-textMuted truncate">{item.description}</div>
                  </div>
                </div>

                <div className="flex items-center space-x-2.5 shrink-0 ml-2">
                  <span className="text-[10px] uppercase text-trading-textMuted">{item.type}</span>
                  <span className="px-1.5 py-0.5 rounded bg-trading-surfaceHover border border-trading-border text-[10px] font-semibold text-trading-text">
                    {item.exchange}
                  </span>
                  <button
                    onClick={(e) => handleToggleWatchlist(e, item)}
                    aria-label={inWatchlist
                      ? isZh ? `从自选表移除 ${item.symbol} (${item.exchange})` : `Remove ${item.symbol} (${item.exchange}) from watchlist`
                      : isZh ? `添加 ${item.symbol} (${item.exchange}) 到自选表` : `Add ${item.symbol} (${item.exchange}) to watchlist`}
                    aria-pressed={inWatchlist}
                    className={`p-1 rounded transition ${
                      inWatchlist
                        ? 'text-amber-500 hover:bg-amber-500/10'
                        : 'text-trading-textMuted hover:text-trading-blue hover:bg-trading-blue/10'
                    }`}
                    title={
                      inWatchlist
                        ? isZh
                          ? '已加入自选表 (点击移除)'
                          : 'In Watchlist (Click to remove)'
                        : isZh
                          ? '添加到自选表'
                          : 'Add to Watchlist'
                    }
                  >
                    {inWatchlist ? (
                      <Star className="w-3.5 h-3.5 fill-amber-500" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}

          {/* Custom / Arbitrary Symbol Option */}
          {showCustomEntry && (
            <div
              onClick={() => handleSelectItem(customSymbol)}
              onMouseEnter={() => setSelectedIndex(filteredItems.length)}
              className={`flex items-center justify-between px-4 py-3 cursor-pointer transition ${
                selectedIndex === filteredItems.length
                  ? 'bg-trading-blue/10'
                  : 'hover:bg-trading-surfaceHover'
              }`}
            >
              <div className="flex items-center space-x-2.5">
                <ArrowRight className="w-4 h-4 text-trading-blue" />
                <div>
                  <div className="text-xs font-bold text-trading-blue">
                    {isZh ? `直接打开 "${customSymbol}"` : `Open "${customSymbol}" directly`}
                  </div>
                  <div className="text-[11px] text-trading-textMuted">
                    {isZh ? `从 ${customExchange} 拉取实时与历史 K 线` : `Fetch live & historical bars from ${customExchange}`}
                  </div>
                </div>
              </div>
              <Check className="w-4 h-4 text-trading-blue" />
            </div>
          )}

          {isLoading && filteredItems.length === 0 && !showCustomEntry && (
            <div className="py-10 text-center text-xs text-trading-textMuted" role="status">
              {isZh ? '正在搜索交易所商品...' : 'Searching exchange symbols...'}
            </div>
          )}
          {!isLoading && filteredItems.length === 0 && !showCustomEntry && (
            <div className="py-10 text-center text-xs text-trading-textMuted">
              {activeTab === 'WATCHLIST'
                ? isZh ? '自选表中没有匹配商品' : 'No matching watchlist symbols'
                : searchSource === 'curated'
                  ? isZh ? '内置列表中没有匹配商品' : 'No matches in the built-in list'
                  : isZh ? '未找到匹配的商品代码' : 'No matching symbols found'}
            </div>
          )}
        </div>

        {/* Footer Shortcuts */}
        <div className="px-4 py-2 border-t border-trading-border bg-trading-surfaceHover/40 flex items-center justify-between text-[11px] text-trading-textMuted">
          <div className="flex items-center space-x-3">
            <span>↑↓ {isZh ? '选择' : 'Navigate'}</span>
            <span>Enter {isZh ? '打开' : 'Select'}</span>
            <span>Esc {isZh ? '关闭' : 'Close'}</span>
          </div>
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
