/**
 * Data Window for the active chart pane. It reads the same history/live cache
 * used by the chart datafeed and matches Pine outputs by bar timestamp.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { Bar } from '@tradingopen/shared';
import { useChartStore } from '../stores/chartStore';
import { usePineStore, type ActivePineIndicator } from '../stores/pineStore';
import { CryptoDatafeed } from '../chart/crypto-datafeed';
import { getReplayBars } from '../chart/replay-datafeed';
import { getDataWindowCrosshair, subscribeDataWindowCrosshair, type DataWindowCrosshair } from '../chart/data-window-crosshair';
import { pineStudyBridge, type RustStudyPlotSnapshot } from '../chart/pine-study-bridge';
import { marketChartSymbol } from '../services/pineMarketData';
import { useTranslation } from '../services/i18n';
import { toHeikinAshiBars } from '../chart/heikin-ashi';
import { getChartBarsSnapshot, subscribeChartBars, type ChartBarsSnapshot } from '../chart/chart-bars-bridge';
import { getDisplayCandlesSnapshot, subscribeDisplayCandles, type DisplayCandlesSnapshot } from '../chart/display-candles-bridge';
import { selectAggregateDataWindow } from '../chart/data-window-aggregate';
import { parseRustPaneState } from '../chart/workspace-layout';
import { resolveDisplayTimezone, type DisplayTimezone } from '../chart/display-timezone';
import { formatSymbolPrice } from '../chart/symbol-price-format';
import { comparisonValueAt, getComparisonDataWindow, subscribeComparisonDataWindow, type ComparisonDataWindowSnapshot } from '../chart/comparison-data-window';

const LINE_PLOT_TYPES = new Set(['line', 'linebr', 'histogram', 'cross', 'area', 'areabr', 'circles', 'columns']);

function formatVolume(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value);
}

function formatBarTime(time: number, locale: string, timezone: DisplayTimezone): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: timezone,
  }).format(new Date(time));
}

function sameBarData(a: Bar, b: Bar): boolean {
  return a.time === b.time
    && Object.is(a.closeTime, b.closeTime)
    && Object.is(a.open, b.open)
    && Object.is(a.high, b.high)
    && Object.is(a.low, b.low)
    && Object.is(a.close, b.close)
    && Object.is(a.volume, b.volume)
    && Object.is(a.quoteVolume, b.quoteVolume)
    && Object.is(a.isClosed, b.isClosed)
    && Object.is(a.trades, b.trades);
}

function snapshotMatchesBars(snapshot: RustStudyPlotSnapshot, bars: readonly Bar[]): boolean {
  return snapshot.bars.length === bars.length && snapshot.bars.every((bar, index) => sameBarData(bar, bars[index]));
}

function indicatorPlotRows(
  indicator: ActivePineIndicator,
  snapshot: RustStudyPlotSnapshot | undefined,
  bar: Bar | null,
  format: (value: number) => string,
  labels: { missingSnapshot: string; missingBar: string; noValue: string },
) {
  if (!snapshot) {
    return [{ title: 'Output', value: labels.missingSnapshot, missing: true }];
  }
  if (!bar) {
    return [{ title: 'Output', value: labels.missingBar, missing: true }];
  }

  const barIndex = snapshot.bars.findIndex((candidate) => candidate.time === bar.time);
  const plotTitles = indicator.plotsMeta
    .filter((plot) => LINE_PLOT_TYPES.has(plot.type) && plot.display !== 0 && indicator.styleOverrides?.[plot.id]?.visible !== false)
    .map((plot) => plot.title || plot.id);
  const canNamePlots = plotTitles.length === snapshot.lineSeries.length;

  if (snapshot.lineSeries.length === 0) {
    return [{ title: 'Output', value: labels.noValue, missing: true }];
  }

  return snapshot.lineSeries.map((series, index) => {
    const value = barIndex >= 0 ? series.values[barIndex] : null;
    return {
      title: canNamePlots ? plotTitles[index] : `Plot ${index + 1}`,
      value: typeof value === 'number' && Number.isFinite(value) ? format(value) : labels.noValue,
      missing: typeof value !== 'number' || !Number.isFinite(value),
    };
  });
}

export const DataWindowTab: React.FC<{ allowExchangeCache?: boolean }> = ({ allowExchangeCache = true }) => {
  const charts = useChartStore((state) => state.charts);
  const activeChartIndex = useChartStore((state) => state.activeChartIndex);
  const isReplayActive = useChartStore((state) => state.isReplayActive);
  const replayCutoffTime = useChartStore((state) => state.replayCutoffTime);
  const replayEpoch = useChartStore((state) => state.replayEpoch);
  const { locale, t } = useTranslation();
  const activeChart = charts[activeChartIndex] ?? charts[0];
  const activeChartId = activeChart?.id;
  const chartState = useChartStore(state => activeChartId ? state.chartStates[activeChartId] : undefined);
  const paneState = parseRustPaneState(chartState);
  const timezoneSelection = paneState.timezone ?? 'Etc/UTC';
  const activeIndicators = usePineStore((state) => activeChartId === state.activeChartId
    ? state.activeIndicators
    : activeChartId ? state.indicatorsByChart[activeChartId] ?? EMPTY_INDICATORS : EMPTY_INDICATORS);
  const symbol = activeChart?.symbol ?? '';
  const interval = activeChart?.interval ?? '';
  const [rustBarsSnapshot, setRustBarsSnapshot] = useState<ChartBarsSnapshot | null>(
    () => activeChart ? getChartBarsSnapshot(activeChart.id, symbol, interval) : null,
  );
  const timezone = resolveDisplayTimezone(timezoneSelection, rustBarsSnapshot?.chartId === activeChartId && rustBarsSnapshot.symbol === symbol && rustBarsSnapshot.interval === interval ? rustBarsSnapshot.metadata?.timezone : undefined);
  const chartType = activeChart?.chartType ?? 1;
  const isAggregate = chartType === 4 || chartType === 5 || chartType === 6 || chartType === 7;
  const [displaySnapshot, setDisplaySnapshot] = useState<DisplayCandlesSnapshot | null>(
    () => activeChart ? getDisplayCandlesSnapshot(activeChart.id, symbol, interval, chartType) : null,
  );
  const [cacheRevision, setCacheRevision] = useState(0);
  const [crosshair, setCrosshair] = useState<DataWindowCrosshair | null>(() => getDataWindowCrosshair());
  const [comparisonSnapshot, setComparisonSnapshot] = useState<ComparisonDataWindowSnapshot | null>(
    () => activeChart ? getComparisonDataWindow(activeChart.id, symbol, interval) : null,
  );
  const [plotSnapshotState, setPlotSnapshotState] = useState<{ chartId: string | undefined; snapshots: RustStudyPlotSnapshot[] }>(
    () => ({ chartId: activeChartId, snapshots: activeChartId ? pineStudyBridge.getPlotSnapshots(activeChartId) : [] }),
  );
  const plotSnapshots = plotSnapshotState.chartId === activeChartId ? plotSnapshotState.snapshots : [];

  useEffect(() => {
    if (!allowExchangeCache || !symbol || !interval) return;
    const ticker = marketChartSymbol(symbol);
    return CryptoDatafeed.subscribeBarsLoaded((loadedSymbol, resolution) => {
      if (loadedSymbol === ticker && resolution === interval) setCacheRevision((revision) => revision + 1);
    });
  }, [symbol, interval, allowExchangeCache]);

  useEffect(() => {
    if (!activeChart || !symbol || !interval) {
      setRustBarsSnapshot(null);
      return;
    }
    return subscribeChartBars(activeChart.id, symbol, interval, setRustBarsSnapshot);
  }, [activeChart?.id, symbol, interval]);

  useEffect(() => {
    if (!activeChart || !symbol || !interval || !isAggregate) {
      setDisplaySnapshot(null);
      return;
    }
    return subscribeDisplayCandles(activeChart.id, symbol, interval, chartType, setDisplaySnapshot);
  }, [activeChart?.id, symbol, interval, chartType, isAggregate]);

  useEffect(() => subscribeDataWindowCrosshair(setCrosshair), []);
  useEffect(() => {
    if (!activeChartId || !symbol || !interval) { setComparisonSnapshot(null); return; }
    return subscribeComparisonDataWindow(activeChartId, symbol, interval, setComparisonSnapshot);
  }, [activeChartId, symbol, interval]);
  useEffect(() => {
    if (!activeChartId) return;
    return pineStudyBridge.subscribePlotChanges(
      (snapshots) => setPlotSnapshotState({ chartId: activeChartId, snapshots }), activeChartId,
    );
  }, [activeChartId]);

  const matchingRustSnapshot = rustBarsSnapshot?.chartId === activeChart?.id
    && rustBarsSnapshot.symbol === symbol
    && rustBarsSnapshot.interval === interval
    ? rustBarsSnapshot
    : null;
  const sourceBars = useMemo(() => {
    // An empty Rust snapshot is meaningful: the active pane has loaded no bars.
    // Use the TV cache only when this pane has no registered Rust session.
    if (matchingRustSnapshot) return matchingRustSnapshot.bars;
    if (!allowExchangeCache) return EMPTY_BARS;
    const loaded = CryptoDatafeed.getLoadedBars(symbol, interval);
    return loaded;
  }, [matchingRustSnapshot, symbol, interval, cacheRevision, allowExchangeCache]);
  // A chart session can still publish its pre-replay history while a reset is
  // loading. Apply the same closed-bar cutoff used by ReplayDatafeed to every
  // source so that temporary snapshots cannot reveal future bars.
  const bars = useMemo(() => isReplayActive
    ? getReplayBars([...sourceBars], interval, replayCutoffTime)
    : sourceBars,
  [sourceBars, interval, isReplayActive, replayCutoffTime]);
  const currentPlotSnapshots = isReplayActive
    ? plotSnapshots.filter((snapshot) => snapshot.replayEpoch === replayEpoch && snapshot.replayCutoff === replayCutoffTime && snapshotMatchesBars(snapshot, bars))
    : plotSnapshots;
  const isHeikinAshi = activeChart?.chartType === 8;
  const heikinAshiBars = useMemo(() => isHeikinAshi ? toHeikinAshiBars(bars) : [], [bars, isHeikinAshi]);
  const cursorOnActiveChart = Boolean(activeChart && crosshair?.chartId === activeChart.id &&
    crosshair.symbol === symbol && crosshair.interval === interval && crosshair.chartType === chartType);
  const replayCrosshair = isReplayActive && crosshair?.chartId === activeChart?.id &&
    (crosshair.replayEpoch !== replayEpoch || crosshair.replayCutoff !== replayCutoffTime) ? null : crosshair;
  const replayDisplay = isReplayActive && (displaySnapshot?.replayEpoch !== replayEpoch || displaySnapshot?.replayCutoff !== replayCutoffTime) ? null : displaySnapshot;
  const selectedAggregate = selectAggregateDataWindow(
    { chartId: activeChart?.id ?? '', symbol, interval, chartType }, replayCrosshair, replayDisplay, bars,
  );
  // Aggregate display snapshots can outlive the chart bars during a replay
  // reset. A rendered brick is safe only while its source bar is in the
  // replay-visible series.
  const aggregate = isReplayActive && selectedAggregate.candle && !selectedAggregate.rawBar
    ? { candle: null, rawBar: null }
    : selectedAggregate;
  const currentBar = isAggregate
    ? aggregate.rawBar
    : cursorOnActiveChart
      ? bars.find((bar) => bar.time === crosshair?.time) ?? null
      : bars.at(-1) ?? null;
  const currentBarIndex = currentBar ? bars.findIndex((bar) => bar.time === currentBar.time) : -1;
  const comparisonSeries = comparisonSnapshot?.chartId === activeChartId && comparisonSnapshot.symbol === symbol &&
    comparisonSnapshot.interval === interval && comparisonSnapshot.replayEpoch === replayEpoch &&
    comparisonSnapshot.replayCutoff === (isReplayActive ? replayCutoffTime : undefined)
    ? comparisonSnapshot.series : [];
  const displayedBar = isAggregate ? aggregate.candle : isHeikinAshi ? heikinAshiBars[currentBarIndex] ?? null : currentBar;
  const isUp = displayedBar ? displayedBar.close >= displayedBar.open : true;
  const isHlcBars = activeChart?.chartType === 21;
  const mainPriceSource = activeChart?.chartType === 10 ? paneState?.baselinePriceSource ?? 'close'
    : activeChart?.chartType === 15 ? paneState?.steplinePriceSource ?? 'close'
      : paneState?.priceSource ?? 'close';
  const format = (value: number) => formatSymbolPrice(value, matchingRustSnapshot?.metadata, locale === 'zh' ? 'zh-CN' : 'en-US');
  const noDataMessage = cursorOnActiveChart
    ? (locale === 'zh' ? '光标所在时间没有对应的 K 线。' : 'There is no bar at the cursor time.')
    : isReplayActive
    ? (locale === 'zh' ? '此回放时间点没有可用 K 线。' : 'No candle is available at this replay point.')
    : matchingRustSnapshot
    ? (locale === 'zh' ? '此图表当前没有可用的 K 线。' : 'This chart has no bars available right now.')
    : !allowExchangeCache
    ? (locale === 'zh' ? '等待此图表的数据。' : 'Waiting for this chart’s data.')
    : (locale === 'zh' ? '此商品和周期尚无已缓存的 K 线。' : 'No cached bars are available for this symbol and interval yet.');

  return (
    <div className="flex flex-col h-full bg-trading-surface text-trading-text text-xs select-none">
      <div className="h-9 border-b border-trading-border flex items-center px-3 space-x-1.5 font-bold">
        <BarChart3 className="w-3.5 h-3.5 text-trading-blue" />
        <span>{t('dataWindow')}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <section aria-label={locale === 'zh' ? '主序列数据' : 'Main series data'}>
          <div className="text-[11px] font-bold text-trading-text mb-1 flex items-center justify-between">
            <span>{symbol || '—'}</span>
            <span className="text-trading-textMuted font-normal">{interval || '—'}</span>
          </div>
          {displayedBar ? (
            <>
              <div className="text-[10px] text-trading-textMuted mb-2">
                {formatBarTime(displayedBar.time, locale === 'zh' ? 'zh-CN' : 'en-US', timezone)} {timezone}
                {isReplayActive && <span className="ml-1 text-trading-blue">{locale === 'zh' ? '回放' : 'Replay'}</span>}
              </div>
              <div className="space-y-1.5 font-mono text-[11px]">
                {!isHlcBars && <DataRow label="Open" value={format(displayedBar.open)} color={isUp ? 'up' : 'down'} />}
                <DataRow label="High" value={format(displayedBar.high)} color={isUp ? 'up' : 'down'} />
                <DataRow label="Low" value={format(displayedBar.low)} color={isUp ? 'up' : 'down'} />
                <DataRow label="Close" value={format(displayedBar.close)} color={isUp ? 'up' : 'down'} />
                {[2, 10, 15].includes(activeChart?.chartType ?? -1) && <DataRow label={`${activeChart?.chartType === 10 ? 'Baseline' : activeChart?.chartType === 15 ? 'Stepline' : 'Line'} (${mainPriceSource})`} value={format(displayedBar[mainPriceSource])} color={isUp ? 'up' : 'down'} />}
                <DataRow label="Volume" value={displayedBar.volume == null || !Number.isFinite(displayedBar.volume)
                  ? (locale === 'zh' ? '不可用' : 'Unavailable')
                  : formatVolume(displayedBar.volume, locale === 'zh' ? 'zh-CN' : 'en-US')} />
              </div>
            </>
          ) : (
            <div className="rounded border border-trading-border/60 bg-trading-surfaceHover/40 px-2.5 py-2 text-[11px] text-trading-textMuted" role="status">
              {noDataMessage}
            </div>
          )}
        </section>

        {comparisonSeries.length > 0 && <section className="pt-2 border-t border-trading-border" aria-label={locale === 'zh' ? '比较品种' : 'Comparisons'}>
          {comparisonSeries.map((series) => {
            const value = comparisonValueAt(series, isReplayActive && cursorOnActiveChart && !replayCrosshair ? null : currentBar?.time ?? null);
            const status = series.status === 'loading' ? (locale === 'zh' ? '加载中' : 'Loading')
              : series.status === 'empty' ? (locale === 'zh' ? '无数据' : 'No data')
              : series.status === 'error' ? (series.error || (locale === 'zh' ? '加载失败' : 'Error')) : null;
            return <div key={series.id} className="mb-2">
              <div className="font-semibold text-[11px] truncate" style={{ color: series.color }}>{series.market.symbol}</div>
              <DataRow label="Compare" value={value === null ? (status ?? (locale === 'zh' ? '无值' : 'No value')) : formatSymbolPrice(value, series.metadata, locale === 'zh' ? 'zh-CN' : 'en-US')} />
              {status && value !== null && <div className="text-trading-textMuted" role="status">{status}</div>}
            </div>;
          })}
        </section>}

        <section className="pt-2 border-t border-trading-border" aria-label={t('indicators')}>
          <div className="text-[11px] font-bold text-trading-text mb-2">{t('indicators')}</div>
          {activeIndicators.length === 0 ? (
            <div className="text-[11px] text-trading-textMuted">
              {locale === 'zh' ? '没有已添加的 Pine 指标。' : 'No active Pine indicators.'}
            </div>
          ) : (
            <div className="space-y-2">
              {activeIndicators.map((indicator) => {
                const snapshot = currentPlotSnapshots.find((item) => item.scriptId === indicator.scriptId);
                const rows = indicatorPlotRows(indicator, snapshot, currentBar, format, {
                  missingSnapshot: locale === 'zh' ? '等待指标计算' : 'Waiting for indicator output',
                  missingBar: cursorOnActiveChart
                    ? (locale === 'zh' ? '光标 K 线不可用' : 'Cursor bar unavailable')
                    : (locale === 'zh' ? '当前 K 线不可用' : 'Current bar unavailable'),
                  noValue: locale === 'zh' ? '无值' : 'No value',
                });
                return (
                  <div key={indicator.scriptId} className="p-2 rounded bg-trading-surfaceHover/60 border border-trading-border/60">
                    <div className="font-semibold text-[11px] text-trading-text truncate">{indicator.title}</div>
                    <div className="text-[10px] text-trading-textMuted mt-0.5 mb-1 flex items-center justify-between">
                      <span>{indicator.overlay ? t('overlayBadge') : t('paneBadge')}</span>
                      {!indicator.visible && <span>{locale === 'zh' ? '已隐藏' : 'Hidden'}</span>}
                    </div>
                    {rows.map((row, index) => (
                      <div key={`${row.title}-${index}`} className="flex justify-between gap-2 py-0.5 font-mono text-[10px]">
                        <span className="truncate text-trading-textMuted">{row.title}</span>
                        <span className={row.missing ? 'text-trading-textMuted' : 'text-trading-text'}>{row.value}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

const EMPTY_INDICATORS: ActivePineIndicator[] = [];
const EMPTY_BARS: Bar[] = [];

const DataRow: React.FC<{ label: string; value: string; color?: 'up' | 'down' }> = ({ label, value, color }) => (
  <div className="flex justify-between">
    <span className="text-trading-textMuted">{label}</span>
    <span className={color === 'up' ? 'text-trading-green' : color === 'down' ? 'text-trading-red' : 'text-trading-text'}>{value}</span>
  </div>
);
