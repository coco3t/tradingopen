/**
 * ChartType ids whose Rust display axis is one-to-one with source bar times.
 * Keep this in sync with `ChartType::uses_source_bar_times` and
 * `ChartEngine::display_candles`; Renko/Kagi/Point & Figure/Line Break build
 * independent display timelines and must never participate.
 */
const SOURCE_BAR_TIME_CHART_TYPES: ReadonlySet<number> = new Set([
  0, 1, 2, 3, // Bars, Candles, Line, Area
  8, 9, 10, // Heikin-Ashi, Hollow Candles, Baseline
  12, 13, 14, 15, 16, // HiLo, Column, Line with Markers, Stepline, HLC Area
  19, 21, // Volume Candle, HLC Bars
]);

export function usesSourceBarTimes(chartType: number): boolean {
  return SOURCE_BAR_TIME_CHART_TYPES.has(chartType);
}

/** Resolve a source bar time against the receiving chart's own bars. */
export function synchronizedBarTime(bars: readonly { time: number }[], time: number, resolution: string): number | null {
  if (!Number.isSafeInteger(time) || !bars.length) return null;
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time <= time) lo = mid + 1; else hi = mid;
  }
  if (lo === 0) return null;
  const start = bars[lo - 1].time;
  if (start === time) return start;
  // Intraday minute bars have a fixed span. Calendar bars require session
  // metadata, so only exact opens are safe for them.
  if (!/^[1-9]\d*$/.test(resolution)) return null;
  const span = Number(resolution) * 60_000;
  return Number.isSafeInteger(span) && time < start + span ? start : null;
}

/** Only local pointer events from a visible, current source are consumed. */
export function eligibleCrosshairTime(
  event: { chartId: string; layoutRevision?: number; syncTime?: number; chartType?: number; symbol?: string; interval?: string } | null,
  targetId: string, revision: number, enabled: boolean,
  visible: readonly { id: string; symbol: string; interval: string; chartType: number }[],
): number | null {
  if (!enabled || !event || event.chartId === targetId || event.layoutRevision !== revision ||
      !Number.isSafeInteger(event.syncTime) || event.chartType === undefined || !usesSourceBarTimes(event.chartType)) return null;
  const source = visible.find(p => p.id === event.chartId);
  const target = visible.find(p => p.id === targetId);
  return source && target && usesSourceBarTimes(target.chartType) && source.symbol === event.symbol && source.interval === event.interval && source.chartType === event.chartType
    ? event.syncTime! : null;
}
