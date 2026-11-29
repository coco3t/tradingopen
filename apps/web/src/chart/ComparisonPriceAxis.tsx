import React, { useMemo } from 'react';
import type { Bar } from '@tradingopen/shared';
import { combinedIndependentComparisonScale } from './comparison-independent-scale';
import type { ComparisonSeries } from './comparison-series';
import { formatSymbolPrice } from './symbol-price-format';

export const COMPARISON_AXIS_WIDTH = 72;
export function ComparisonPriceAxis({ bars, series, range, top, height, zoom, onZoomChange, locale = 'en-US' }: {
  bars: readonly Bar[]; series: readonly ComparisonSeries[]; range: { from: number; to: number }; top: number; height: number; zoom: number; onZoomChange: (zoom: number) => void; locale?: string;
}) {
  const scale = useMemo(() => combinedIndependentComparisonScale(bars, series, range), [bars, series, range.from, range.to]);
  if (!scale || height <= 0) return null;
  const center = (scale.min + scale.max) / 2;
  const half = (scale.max - scale.min) / (2 * zoom);
  const min = center - half, max = center + half;
  const ticks = Array.from({ length: 6 }, (_, index) => max - (max - min) * index / 5);
  const reset = () => onZoomChange(1);
  return <aside aria-label="Comparison price scale" className="absolute right-0 z-20 border-l border-trading-border bg-trading-surface/95 text-[10px] text-trading-textMuted select-none" style={{ width: COMPARISON_AXIS_WIDTH, top, height }}
    onWheel={event => { event.preventDefault(); onZoomChange(Math.max(0.25, Math.min(16, zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2)))); }}>
    <button type="button" title="Reset comparison scale" aria-label="Reset comparison scale" onClick={reset} className="absolute right-1 top-1 z-10 max-w-[66px] truncate bg-trading-surface px-1 text-[9px] text-trading-text">{series.length === 1 ? series[0].market.symbol : `${series.length} comparisons`}</button>
    {ticks.map((value, index) => <div key={index} className="absolute left-0 right-0 -translate-y-1/2 border-t border-trading-border/50 px-1 pt-px text-right font-mono" style={{ top: `${8 + index * Math.max(0, height - 16) / 5}px` }}>{formatSymbolPrice(value, series[0]?.metadata, locale)}</div>)}
  </aside>;
}
