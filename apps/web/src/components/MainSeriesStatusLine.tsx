import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { getChartBarsSnapshot, subscribeChartBars, type ChartBarsSnapshot } from '../chart/chart-bars-bridge';
import { getDataWindowCrosshair, subscribeDataWindowCrosshair } from '../chart/data-window-crosshair';
import { getDisplayCandlesSnapshot, subscribeDisplayCandles, type DisplayCandlesSnapshot } from '../chart/display-candles-bridge';
import { selectMainSeriesCandle, selectMainSeriesPreviousClose, type MainSeriesRoute } from '../chart/main-series-status';
import { formatSymbolPrice } from '../chart/symbol-price-format';
import { getReplayBars } from '../chart/replay-datafeed';
import { useChartStore } from '../stores/chartStore';

/** Compact main-series legend for a single Rust chart pane. */
export const MainSeriesStatusLine: React.FC<MainSeriesRoute & { locale?: string }> = ({ chartId, symbol, interval, chartType, locale = 'en-US' }) => {
  const [bars, setBars] = useState<ChartBarsSnapshot | null>(() => getChartBarsSnapshot(chartId, symbol, interval));
  const [display, setDisplay] = useState<DisplayCandlesSnapshot | null>(() => getDisplayCandlesSnapshot(chartId, symbol, interval, chartType));
  const [crosshair, setCrosshair] = useState(getDataWindowCrosshair);
  const chartStoreState = useSyncExternalStore(useChartStore.subscribe, useChartStore.getState, useChartStore.getState);
  const isReplayActive = chartStoreState.isReplayActive;
  const replayEpoch = chartStoreState.replayEpoch;
  const replayCutoff = chartStoreState.replayCutoffTime;
  useEffect(() => subscribeChartBars(chartId, symbol, interval, setBars), [chartId, symbol, interval]);
  useEffect(() => subscribeDisplayCandles(chartId, symbol, interval, chartType, setDisplay), [chartId, symbol, interval, chartType]);
  useEffect(() => subscribeDataWindowCrosshair(setCrosshair), []);

  const route = { chartId, symbol, interval, chartType };
  const replayBars = isReplayActive && bars ? { ...bars, bars: getReplayBars([...bars.bars], interval, replayCutoff) } : bars;
  const replayCrosshair = isReplayActive && crosshair && (crosshair.replayEpoch !== replayEpoch || crosshair.replayCutoff !== replayCutoff) ? null : crosshair;
  const replayDisplay = isReplayActive && display && (display.replayEpoch !== replayEpoch || display.replayCutoff !== replayCutoff) ? null : display;
  let candle = selectMainSeriesCandle(route, replayBars, replayDisplay, replayCrosshair);
  if (isReplayActive && candle && [4, 5, 6, 7].includes(chartType) && !replayBars?.bars.some(bar => bar.time === candle?.time)) candle = null;
  const metadata = bars?.chartId === chartId && bars.symbol === symbol && bars.interval === interval ? bars.metadata : null;
  const numberLocale = locale === 'zh' ? 'zh-CN' : locale === 'en' ? 'en-US' : locale;
  const price = (value: number) => formatSymbolPrice(value, metadata, numberLocale);
  const previousClose = selectMainSeriesPreviousClose(route, replayBars, replayCrosshair);
  const difference = candle && previousClose !== null ? candle.close - previousClose : null;
  const percent = difference !== null && previousClose !== null ? difference / Math.abs(previousClose || 1) * 100 : null;
  const signed = (value: number, format: (value: number) => string) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${format(Math.abs(value))}`;
  const color = !candle ? 'text-trading-textMuted' : candle.close >= candle.open ? 'text-trading-green' : 'text-trading-red';
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 select-none" aria-label={locale.startsWith('zh') ? '主序列状态' : 'Main series status'}>
      <span className="font-semibold text-trading-text">{symbol || '—'}</span>
      <span className="text-trading-textMuted">{interval || '—'}</span>
      <span className={color}>
        {chartType !== 21 && <>O {candle ? price(candle.open) : '—'} </>}
        H {candle ? price(candle.high) : '—'} L {candle ? price(candle.low) : '—'} C {candle ? price(candle.close) : '—'}
      </span>
      {difference !== null && percent !== null && <span className={color}>{signed(difference, price)} ({signed(percent, (value) => value.toFixed(2))}%)</span>}
      <span className="text-trading-textMuted">Vol {candle?.volume == null || !Number.isFinite(candle.volume) ? '—' : new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 8 }).format(candle.volume)}</span>
    </div>
  );
};
