import type { Bar } from '@tradingopen/shared';
import type { DataWindowCrosshair } from './data-window-crosshair';
import type { DisplayCandle } from './display-candle';
import type { DisplayCandlesSnapshot } from './display-candles-bridge';

/** Select the actual rendered brick, then find its underlying bar only for Pine. */
export function selectAggregateDataWindow(
  route: { chartId: string; symbol: string; interval: string; chartType: number },
  crosshair: DataWindowCrosshair | null,
  snapshot: DisplayCandlesSnapshot | null,
  bars: readonly Bar[],
): { candle: DisplayCandle | null; rawBar: Bar | null } {
  const onChart = crosshair?.chartId === route.chartId;
  const candle = onChart
    ? (crosshair.symbol === route.symbol && crosshair.interval === route.interval && crosshair.chartType === route.chartType
      ? crosshair.displayCandle ?? null : null)
    : (snapshot?.chartId === route.chartId && snapshot.symbol === route.symbol && snapshot.interval === route.interval && snapshot.chartType === route.chartType
      ? snapshot.lastCandle : null);
  return { candle, rawBar: candle ? bars.find((bar) => bar.time === candle.time) ?? null : null };
}
