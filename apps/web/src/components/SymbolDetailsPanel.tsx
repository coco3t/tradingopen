/**
 * SymbolDetailsPanel
 * TradingView Desktop-style bottom-right symbol details card:
 * Hero price display, live market status, 24h volume / range bar,
 * and 2x3 Performance grid (1W, 1M, 3M, 6M, YTD, 1Y) computed from daily bars.
 */

import React, { useEffect, useState } from 'react';
import { useChartStore } from '../stores/chartStore';
import { useWatchlistStore } from '../stores/watchlistStore';
import { api } from '../services/api';
import { useTranslation } from '../services/i18n';
import { parseMarketChartSymbol } from '../services/pineMarketData';

interface PerfMetric {
  label: string;
  pct: number | null;
}

const perfCache = new Map<string, PerfMetric[]>();

function getAssetBadgeColor(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.startsWith('BTC')) return '#f7931a';
  if (s.startsWith('ETH')) return '#627eea';
  if (s.startsWith('SOL')) return '#9945ff';
  if (s.startsWith('BNB')) return '#f3ba2f';
  if (s.startsWith('XRP')) return '#23292f';
  if (s.startsWith('DOGE')) return '#c2a633';
  return '#2962ff';
}

function formatCompactVolume(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '--';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)} M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(2)} K`;
  return v.toFixed(2);
}

export const SymbolDetailsPanel: React.FC = () => {
  const symbol = useChartStore((s) => s.symbol);
  const quotes = useWatchlistStore((s) => s.quotes);
  const { t } = useTranslation();

  const [perfMetrics, setPerfMetrics] = useState<PerfMetric[]>([
    { label: '1W', pct: null },
    { label: '1M', pct: null },
    { label: '3M', pct: null },
    { label: '6M', pct: null },
    { label: 'YTD', pct: null },
    { label: '1Y', pct: null },
  ]);

  let market: ReturnType<typeof parseMarketChartSymbol> | undefined;
  try { market = parseMarketChartSymbol(symbol); } catch {}
  const candidate = market ? quotes[market.symbol] : undefined;
  const quote = candidate?.exchange === market?.exchange && Number.isFinite(candidate?.lastPrice) && (candidate?.lastPrice ?? 0) > 0 ? candidate : undefined;
  const price = quote?.lastPrice ?? 0;
  const change = quote?.change24h;
  const changePct = quote?.change24hPercent;
  const isUp = (changePct ?? 0) >= 0;

  useEffect(() => {
    let cancelled = false;
    setPerfMetrics([{ label: '1W', pct: null }, { label: '1M', pct: null }, { label: '3M', pct: null }, { label: '6M', pct: null }, { label: 'YTD', pct: null }, { label: '1Y', pct: null }]);
    const cached = perfCache.get(symbol);
    if (cached) {
      setPerfMetrics(cached);
      return;
    }

    const loadPerf = async () => {
      try {
        const to = Math.floor(Date.now() / 1000);
        const from = to - 370 * 86400;
        const bars = await api.getHistory(market?.symbol ?? symbol, '1D', from, to, market?.exchange ?? 'BINANCE', 370);
        if (cancelled || !bars || bars.length < 2) return;

        const latest = bars[bars.length - 1].close;
        const calcReturn = (daysAgo: number): number | null => {
          const idx = bars.length - 1 - daysAgo;
          if (idx < 0 || !bars[idx]?.close) return null;
          return ((latest - bars[idx].close) / bars[idx].close) * 100;
        };

        const nowYear = new Date().getUTCFullYear();
        const ytdBar = bars.find((b) => new Date(b.time).getUTCFullYear() === nowYear);
        const ytdPct = ytdBar && ytdBar.open > 0 ? ((latest - ytdBar.open) / ytdBar.open) * 100 : null;

        const computed: PerfMetric[] = [
          { label: '1W', pct: calcReturn(7) },
          { label: '1M', pct: calcReturn(30) },
          { label: '3M', pct: calcReturn(90) },
          { label: '6M', pct: calcReturn(180) },
          { label: 'YTD', pct: ytdPct },
          { label: '1Y', pct: calcReturn(365) },
        ];
        perfCache.set(symbol, computed);
        setPerfMetrics(computed);
      } catch {
        // Leave null placeholders if offline
      }
    };

    void loadPerf();
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const decimals = price >= 1000 ? 1 : price >= 1 ? 2 : 4;
  const formattedPrice = price > 0
    ? price.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : '--';
  const [intPart, decPart] = formattedPrice.split('.');

  const high24h = quote?.high24h ?? 0;
  const low24h = quote?.low24h ?? 0;
  const rangePct =
    high24h > low24h && price > 0
      ? Math.max(0, Math.min(100, ((price - low24h) / (high24h - low24h)) * 100))
      : 50;

  const badgeColor = getAssetBadgeColor(symbol);
  const tickerShort = symbol.replace(/USDT|-USDT/i, '');

  return (
    <div className="flex flex-col h-full overflow-y-auto px-3 py-2.5 bg-trading-surface text-trading-text text-xs select-none">
      {/* Header */}
      <div className="flex items-center space-x-2 mb-1">
        <span
          className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
          style={{ backgroundColor: badgeColor }}
          data-keep-white="true"
        >
          {tickerShort.slice(0, 1)}
        </span>
        <span className="font-bold text-sm text-trading-text truncate">{symbol}</span>
      </div>

      <div className="text-[11px] text-trading-textMuted mb-2.5 truncate">
        {tickerShort} / TetherUS · BINANCE · Crypto
      </div>

      {/* Hero Price */}
      <div className="flex items-baseline flex-wrap gap-x-1.5 mb-0.5">
        <span className="text-2xl font-bold font-mono tracking-tight text-trading-text leading-none">
          {intPart}
          {decPart !== undefined && (
            <span className="text-lg font-semibold">.{decPart}</span>
          )}
        </span>
        <span className="text-[10px] font-semibold text-trading-textMuted uppercase">USDT</span>
        <span className={`text-xs font-mono font-semibold ${isUp ? 'text-trading-green' : 'text-trading-red'}`}>
          {change == null || !Number.isFinite(change) ? '—' : `${change >= 0 ? '+' : ''}${change.toFixed(decimals)}`}
        </span>
        <span className={`text-xs font-mono font-semibold ${isUp ? 'text-trading-green' : 'text-trading-red'}`}>
          {changePct == null || !Number.isFinite(changePct) ? '—' : `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`}
        </span>
      </div>

      {/* Market Open status */}
      {quote && <div className="flex items-center space-x-1.5 text-[11px] text-trading-green mb-3">
        <span className="w-1.5 h-1.5 rounded-full bg-trading-green inline-block" />
        <span>{t('marketOpen')}</span>
      </div>}

      {/* 24h Volume & Range Bar */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-[11px] text-trading-textMuted mb-1">
          <span>{t('volume24h')}</span>
          <span>{t('avgVolume30d')}</span>
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-trading-text mb-1.5">
          <span>{formatCompactVolume(quote?.volume24h ?? 0)}</span>
          <span>
            {low24h > 0 && high24h > 0
              ? `${low24h.toLocaleString(undefined, { maximumFractionDigits: decimals })} – ${high24h.toLocaleString(undefined, { maximumFractionDigits: decimals })}`
              : '--'}
          </span>
        </div>
        {quote && high24h > low24h && <div className="w-full h-1.5 rounded-full bg-trading-surfaceHover overflow-hidden flex">
          <div
            className="h-full bg-trading-blue transition-all duration-300"
            style={{ width: `${rangePct}%` }}
          />
          <div
            className="h-full bg-teal-400/70 transition-all duration-300"
            style={{ width: `${100 - rangePct}%` }}
          />
        </div>}
      </div>

      {/* Performance 2x3 Grid */}
      <div className="mt-1">
        <div className="text-xs font-bold text-trading-text mb-2">{t('performance')}</div>
        <div className="grid grid-cols-3 gap-1.5">
          {perfMetrics.map((m) => {
            const hasVal = m.pct !== null && Number.isFinite(m.pct);
            const pos = (m.pct ?? 0) >= 0;
            return (
              <div
                key={m.label}
                className={`rounded px-1.5 py-1.5 text-center border transition ${
                  !hasVal
                    ? 'bg-trading-surfaceHover/60 border-trading-border/60 text-trading-textMuted'
                    : pos
                      ? 'bg-trading-green/10 border-trading-green/20 text-trading-green'
                      : 'bg-trading-red/10 border-trading-red/20 text-trading-red'
                }`}
              >
                <div className="text-[11px] font-mono font-bold leading-tight">
                  {hasVal ? `${pos ? '+' : ''}${m.pct!.toFixed(2)}%` : '--'}
                </div>
                <div className="text-[10px] text-trading-textMuted mt-0.5">{m.label}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
