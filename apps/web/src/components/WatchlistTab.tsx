/**
 * WatchlistTab Component
 * TradingView Desktop-style split-pane Watchlist:
 * Top half: compact 4-column table (Symbol | Last | Chg | Chg%) with circular asset badges.
 * Bottom half: SymbolDetailsPanel (hero price, 24h volume bar, 1W-1Y performance grid).
 */

import React, { useState, useRef, useEffect } from 'react';
import { Plus, Trash2, ChevronDown, Search, X } from 'lucide-react';
import { useWatchlistStore } from '../stores/watchlistStore';
import { useChartStore } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';
import { marketChartSymbol } from '../services/pineMarketData';
import { SymbolDetailsPanel } from './SymbolDetailsPanel';

const QUICK_ADD_SYMBOLS = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'DOGEUSDT',
  'ADAUSDT',
  'AVAXUSDT',
  'LINKUSDT',
  'SUIUSDT',
];

function getAssetBadgeColor(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.startsWith('BTC')) return '#f7931a';
  if (s.startsWith('ETH')) return '#627eea';
  if (s.startsWith('SOL')) return '#9945ff';
  if (s.startsWith('BNB')) return '#f3ba2f';
  if (s.startsWith('XRP')) return '#23292f';
  if (s.startsWith('DOGE')) return '#c2a633';
  if (s.startsWith('ADA')) return '#0033ad';
  if (s.startsWith('AVAX')) return '#e84142';
  return '#2962ff';
}

export const WatchlistTab: React.FC = () => {
  const {
    groups,
    activeGroup,
    setActiveGroup,
    symbolsByGroup,
    quotes,
    addSymbol,
    removeSymbol,
  } = useWatchlistStore();

  const { symbol: activeChartSymbol, setSymbol } = useChartStore();
  const { t } = useTranslation();

  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [splitRatio, setSplitRatio] = useState(0.52); // 52% watchlist, 48% details

  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = (e.clientY - rect.top) / rect.height;
      setSplitRatio(Math.min(0.78, Math.max(0.25, ratio)));
    };
    const onMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        document.body.style.cursor = '';
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const symbols = symbolsByGroup[activeGroup] || [];

  const handleAddSymbol = (sym: string) => {
    addSymbol(activeGroup, { symbol: sym, exchange: 'BINANCE', name: sym.replace('USDT', '') });
    setSearch('');
    setAddOpen(false);
  };

  return (
    <div ref={containerRef} className="flex flex-col h-full bg-trading-surface text-trading-text text-xs select-none overflow-hidden">
      {/* TOP HALF: WATCHLIST TABLE */}
      <div style={{ height: `${splitRatio * 100}%` }} className="flex flex-col min-h-0">
        {/* Header Bar */}
        <div className="h-9 px-3 border-b border-trading-border flex items-center justify-between shrink-0 relative">
          <div className="relative">
            <button
              onClick={() => setGroupMenuOpen(!groupMenuOpen)}
              className="flex items-center space-x-1 font-bold text-xs text-trading-text hover:text-trading-blue transition"
            >
              <span>{activeGroup === 'Crypto Majors' ? t('watchlist') : activeGroup}</span>
              <ChevronDown className="w-3.5 h-3.5 text-trading-textMuted" />
            </button>

            {groupMenuOpen && (
              <div className="absolute left-0 mt-1.5 w-40 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50">
                {groups.map((grp) => (
                  <button
                    key={grp}
                    onClick={() => {
                      setActiveGroup(grp);
                      setGroupMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-trading-surfaceHover transition ${
                      activeGroup === grp ? 'text-trading-blue font-bold bg-trading-blue/10' : 'text-trading-text'
                    }`}
                  >
                    {grp}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setAddOpen(!addOpen)}
            className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title={t('addSymbolPlaceholder')}
          >
            {addOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-4 h-4" />}
          </button>
        </div>

        {/* Inline Add Symbol Search (when toggled via +) */}
        {addOpen && (
          <div className="px-2.5 py-1.5 border-b border-trading-border bg-trading-surfaceHover/40 relative shrink-0">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-2 text-trading-textMuted" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    handleAddSymbol(search.trim().toUpperCase());
                  }
                }}
                placeholder={t('addSymbolPlaceholder')}
                className="w-full pl-7 pr-2 py-1 bg-trading-bg border border-trading-border rounded text-xs text-trading-text focus:outline-none focus:border-trading-blue"
              />
            </div>
            <div className="mt-1 max-h-32 overflow-y-auto space-y-0.5">
              {QUICK_ADD_SYMBOLS.filter((s) =>
                !search.trim() || s.toLowerCase().includes(search.toLowerCase())
              )
                .slice(0, 6)
                .map((s) => (
                  <button
                    key={s}
                    onClick={() => handleAddSymbol(s)}
                    className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-trading-surfaceHover text-[11px] transition"
                  >
                    <span className="font-semibold text-trading-text">{s}</span>
                    <span className="text-trading-blue text-[10px]">+</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* 4-Column Table Header */}
        <div className="grid grid-cols-[1.25fr_0.9fr_0.75fr_0.75fr] px-2.5 py-1.5 border-b border-trading-border/70 text-[10px] font-medium text-trading-textMuted shrink-0">
          <span>{t('symbolColumn')}</span>
          <span className="text-right">{t('lastPriceColumn')}</span>
          <span className="text-right">{t('changeColumn')}</span>
          <span className="text-right">{t('changePctColumn')}</span>
        </div>

        {/* High-Density Quote Rows */}
        <div className="flex-1 overflow-y-auto px-1 py-0.5">
          {symbols.map((item) => {
            const candidate = quotes[item.symbol];
            const quote = candidate?.exchange === item.exchange && Number.isFinite(candidate.lastPrice) && candidate.lastPrice > 0 ? candidate : undefined;
            const price = quote?.lastPrice;
            const change = quote?.change24h;
            const changePct = quote?.change24hPercent;
            const isUp = (changePct ?? 0) >= 0;
            const chartSymbol = marketChartSymbol(item.symbol, item.exchange);
            const isSelected = marketChartSymbol(activeChartSymbol) === chartSymbol;
            const decimals = (price ?? 0) >= 1000 ? 1 : (price ?? 0) >= 1 ? 2 : 4;
            const badgeColor = getAssetBadgeColor(item.symbol);
            const shortTicker = item.symbol.replace(/USDT|-USDT/i, '');

            return (
              <div
                key={item.symbol}
                onClick={() => setSymbol(chartSymbol)}
                className={`group relative grid grid-cols-[1.25fr_0.9fr_0.75fr_0.75fr] items-center px-1.5 py-1.5 rounded cursor-pointer transition ${
                  isSelected
                    ? 'ring-1 ring-inset ring-trading-text/70 bg-trading-surfaceHover/50 font-semibold'
                    : 'hover:bg-trading-surfaceHover'
                }`}
              >
                {/* Symbol + Badge */}
                <div className="flex items-center space-x-1.5 min-w-0">
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-white shrink-0"
                    style={{ backgroundColor: badgeColor }}
                    data-keep-white="true"
                  >
                    {shortTicker.slice(0, 1)}
                  </span>
                  <span className="truncate text-[11px] font-semibold text-trading-text">
                    {item.symbol}
                  </span>
                </div>

                {/* Last Price */}
                <span className="text-right font-mono text-[11px] tabular-nums text-trading-text">
                  {price == null ? '—' : price.toLocaleString(undefined, {
                    minimumFractionDigits: decimals,
                    maximumFractionDigits: decimals,
                  })}
                </span>

                {/* 24h Change */}
                <span
                  className={`text-right font-mono text-[11px] tabular-nums ${
                    isUp ? 'text-trading-green' : 'text-trading-red'
                  }`}
                >
                  {change == null || !Number.isFinite(change) ? '—' : `${change >= 0 ? '+' : ''}${change.toFixed(decimals)}`}
                </span>

                {/* 24h Change % */}
                <span
                  className={`text-right font-mono text-[11px] tabular-nums ${
                    isUp ? 'text-trading-green' : 'text-trading-red'
                  }`}
                >
                  {changePct == null || !Number.isFinite(changePct) ? '—' : `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`}
                </span>

                {/* Hover Delete Action */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeSymbol(activeGroup, item.symbol);
                  }}
                  className="opacity-0 group-hover:opacity-100 absolute right-1 p-0.5 rounded bg-trading-surface shadow text-trading-textMuted hover:text-trading-red transition"
                  title="Remove"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* DRAGGABLE HORIZONTAL SPLITTER */}
      <div
        onMouseDown={() => {
          isDraggingRef.current = true;
          document.body.style.cursor = 'row-resize';
        }}
        className="h-1 bg-trading-border hover:bg-trading-blue/60 cursor-row-resize shrink-0 transition"
        title="Resize watchlist / details"
      />

      {/* BOTTOM HALF: SYMBOL DETAILS PANEL */}
      <div style={{ height: `${(1 - splitRatio) * 100}%` }} className="min-h-0 overflow-hidden">
        <SymbolDetailsPanel />
      </div>
    </div>
  );
};
