import type { Bar } from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';
import { comparisonSourceValue, type ComparisonSeries } from './comparison-series';

export interface IndependentComparisonPoint { time: number; value: number | null }
export interface IndependentComparisonScale {
  min: number;
  max: number;
  points: IndependentComparisonPoint[];
}

export function combinedIndependentComparisonScale(primary: readonly Bar[], series: readonly ComparisonSeries[], visible: { from: number; to: number }): IndependentComparisonScale | null {
  const scales = series.filter(item => item.priceScale === 'new-right').map(item => independentComparisonScale(primary, item, visible)).filter((scale): scale is IndependentComparisonScale => scale !== null);
  if (!scales.length) return null;
  const min = Math.min(...scales.map(scale => scale.min));
  const max = Math.max(...scales.map(scale => scale.max));
  return { min, max, points: [] };
}

/** Adopt the secondary source onto primary bars and fit only the visible part. */
export function independentComparisonScale(
  primary: readonly Bar[], series: ComparisonSeries, visible: { from: number; to: number },
): IndependentComparisonScale | null {
  const source = series.bars.filter(bar => Number.isFinite(bar.time) && Number.isFinite(comparisonSourceValue(bar, series.priceSource)))
    .slice().sort((a, b) => a.time - b.time);
  let next = 0;
  let current: number | null = null;
  let min = Infinity;
  let max = -Infinity;
  const points = primary.map(bar => {
    const time = barTimeToSeconds(bar.time);
    while (next < source.length && source[next].time <= bar.time) current = comparisonSourceValue(source[next++], series.priceSource);
    if (time >= visible.from && time <= visible.to && current !== null) {
      min = Math.min(min, current);
      max = Math.max(max, current);
    }
    return { time, value: current };
  });
  if (!Number.isFinite(min)) return null;
  const padding = min === max ? Math.max(Math.abs(min) * 0.05, 1e-8) : (max - min) * 0.05;
  return { min: min - padding, max: max + padding, points };
}

export function independentComparisonY(value: number, scale: Pick<IndependentComparisonScale, 'min' | 'max'>, top: number, height: number): number {
  return top + (scale.max - value) / (scale.max - scale.min) * height;
}
