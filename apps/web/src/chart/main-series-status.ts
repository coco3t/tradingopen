import type { Bar } from '@tradingopen/shared';
import type { ChartBarsSnapshot } from './chart-bars-bridge';
import type { DataWindowCrosshair } from './data-window-crosshair';
import type { DisplayCandlesSnapshot } from './display-candles-bridge';
import type { DisplayCandle } from './display-candle';
import { toHeikinAshiBars } from './heikin-ashi';

export interface MainSeriesRoute { chartId: string; symbol: string; interval: string; chartType: number }
export type MainSeriesCandle = Bar | DisplayCandle;

/** Select the rendered candle, preserving empty hover space and exact chart routing. */
export function selectMainSeriesCandle(
  route: MainSeriesRoute,
  snapshot: ChartBarsSnapshot | null,
  display: DisplayCandlesSnapshot | null,
  crosshair: DataWindowCrosshair | null,
): MainSeriesCandle | null {
  const bars = snapshot?.chartId === route.chartId && snapshot.symbol === route.symbol && snapshot.interval === route.interval
    ? snapshot.bars : [];
  const hover = crosshair?.chartId === route.chartId
    && crosshair.symbol === route.symbol
    && crosshair.interval === route.interval
    && crosshair.chartType === route.chartType
    ? crosshair : null;
  if ([4, 5, 6, 7].includes(route.chartType)) {
    if (hover) return hover.symbol === route.symbol && hover.interval === route.interval && hover.chartType === route.chartType
      ? hover.displayCandle ?? null : null;
    return display?.chartId === route.chartId && display.symbol === route.symbol && display.interval === route.interval
      && display.chartType === route.chartType ? display.lastCandle : null;
  }
  const index = hover ? bars.findIndex((bar) => bar.time === hover.time) : bars.length - 1;
  if (index < 0) return null;
  return route.chartType === 8 ? toHeikinAshiBars(bars)[index] ?? null : bars[index] ?? null;
}

/** Previous displayed close for TradingView's bar-change value. Aggregate
 * snapshots currently expose only one brick, so their change is unavailable. */
export function selectMainSeriesPreviousClose(
  route: MainSeriesRoute,
  snapshot: ChartBarsSnapshot | null,
  crosshair: DataWindowCrosshair | null,
): number | null {
  if ([4, 5, 6, 7].includes(route.chartType) || !snapshot ||
      snapshot.chartId !== route.chartId || snapshot.symbol !== route.symbol || snapshot.interval !== route.interval) return null;
  const hover = crosshair?.chartId === route.chartId && crosshair.symbol === route.symbol &&
    crosshair.interval === route.interval && crosshair.chartType === route.chartType ? crosshair : null;
  const index = hover ? snapshot.bars.findIndex(bar => bar.time === hover.time) : snapshot.bars.length - 1;
  if (index <= 0) return null;
  const previous = route.chartType === 8 ? toHeikinAshiBars(snapshot.bars)[index - 1] : snapshot.bars[index - 1];
  return previous && Number.isFinite(previous.close) ? previous.close : null;
}

