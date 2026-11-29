import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { registerChartBars, getChartBarsSnapshot } from '../src/chart/chart-bars-bridge';
import { registerDisplayCandles, getDisplayCandlesSnapshot } from '../src/chart/display-candles-bridge';
import { selectMainSeriesCandle, selectMainSeriesPreviousClose } from '../src/chart/main-series-status';
import { MainSeriesStatusLine } from '../src/components/MainSeriesStatusLine';
import { useChartStore } from '../src/stores/chartStore';

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

const route = { chartId: 'status-pane', symbol: 'BTC', interval: '1', chartType: 1 };
const bars = [
  { time: 1000, open: 10, high: 12, low: 9, close: 11, volume: 2 },
  { time: 2000, open: 11, high: 15, low: 10, close: 14, volume: 3 },
];

describe('main series status', () => {
  it('selects current and hovered bars, empty space, and isolates chart routes', () => {
    const owner = registerChartBars(route.chartId, route.symbol, route.interval, bars);
    const snapshot = getChartBarsSnapshot(route.chartId, route.symbol, route.interval);
    expect(selectMainSeriesCandle(route, snapshot, null, null)).toEqual(bars[1]);
    expect(selectMainSeriesCandle(route, snapshot, null, { ...route, time: 1000 })).toEqual(bars[0]);
    expect(selectMainSeriesCandle(route, snapshot, null, { ...route, time: null })).toBeNull();
    expect(selectMainSeriesCandle(route, snapshot, null, { ...route, symbol: 'ETH', time: 1000 })).toEqual(bars[1]);
    expect(selectMainSeriesCandle({ ...route, symbol: 'ETH' }, snapshot, null, null)).toBeNull();
    expect(selectMainSeriesCandle(route, snapshot, null, { ...route, chartId: 'other', time: 1000 })).toEqual(bars[1]);
    owner.publish([]);
    expect(selectMainSeriesCandle(route, getChartBarsSnapshot(route.chartId, route.symbol, route.interval), null, null)).toBeNull();
    owner.dispose();
  });
  it('uses displayed synthetic bricks, including same-time hover and missing volume', () => {
    const aggregate = { ...route, chartType: 4 };
    const first = { index: 1, time: 1000, open: 1, high: 3, low: 1, close: 3, volume: null };
    const second = { ...first, index: 2, open: 3, high: 4, close: 4 };
    const owner = registerDisplayCandles(aggregate.chartId, aggregate.symbol, aggregate.interval, aggregate.chartType, second);
    const snapshot = getDisplayCandlesSnapshot(aggregate.chartId, aggregate.symbol, aggregate.interval, aggregate.chartType);
    expect(selectMainSeriesCandle(aggregate, null, snapshot, null)).toEqual(second);
    expect(selectMainSeriesCandle(aggregate, null, snapshot, { ...aggregate, time: 1000, displayCandle: first })).toEqual(first);
    expect(selectMainSeriesCandle(aggregate, null, snapshot, { ...aggregate, time: null, displayCandle: null })).toBeNull();
    expect(selectMainSeriesCandle({ ...aggregate, chartType: 5 }, null, snapshot, null)).toBeNull();
    owner.dispose();
  });
  it('renders formatted fractional prices, HLC and a zero-open percentage safely', () => {
    const owner = registerChartBars(route.chartId, route.symbol, route.interval, [{ ...bars[0], open: 0, close: 1.5 }]);
    owner.publishMetadata({ minmov: 1, pricescale: 32, fractional: true });
    const html = renderToStaticMarkup(React.createElement(MainSeriesStatusLine, { ...route, chartType: 21 }));
    expect(html).toContain("1&#x27;16");
    expect(html).not.toContain('O 0');
    expect(html).not.toContain('%');
    expect(html).toContain('Vol 2');
    owner.dispose();
  });
  it('uses the previous close for bar change and omits it when unavailable', () => {
    const gap = [bars[0], { ...bars[1], open: 20, high: 21, low: 20, close: 21 }];
    const owner = registerChartBars(route.chartId, route.symbol, route.interval, gap);
    const snapshot = getChartBarsSnapshot(route.chartId, route.symbol, route.interval);
    expect(selectMainSeriesPreviousClose(route, snapshot, null)).toBe(11);
    expect(selectMainSeriesPreviousClose(route, snapshot, { ...route, time: 1000 })).toBeNull();
    expect(selectMainSeriesPreviousClose({ ...route, chartType: 4 }, snapshot, null)).toBeNull();
    const html = renderToStaticMarkup(React.createElement(MainSeriesStatusLine, route));
    expect(html).toContain('+10');
    expect(html).toContain('+90.91%');
    owner.dispose();
  });
  it('uses transformed Heikin Ashi candles', () => {
    const owner = registerChartBars(route.chartId, route.symbol, route.interval, bars);
    const snapshot = getChartBarsSnapshot(route.chartId, route.symbol, route.interval);
    const candle = selectMainSeriesCandle({ ...route, chartType: 8 }, snapshot, null, null);
    expect(candle?.open).toBe(10.5);
    expect(candle?.close).toBe(12.5);
    owner.dispose();
  });
  it('does not show future bars or stale aggregate snapshots during replay', () => {
    const previous = useChartStore.getState();
    const replayBars = [
      { ...bars[0], time: 60_000, closeTime: 120_000, isClosed: true },
      { ...bars[1], time: 120_000, closeTime: 180_000, isClosed: true },
    ];
    const owner = registerChartBars(route.chartId, route.symbol, route.interval, replayBars);
    const aggregate = registerDisplayCandles(route.chartId, route.symbol, route.interval, 4,
      { index: 1, time: 120_000, open: 11, high: 15, low: 10, close: 14, volume: 3 });
    try {
      useChartStore.setState({ isReplayActive: true, replayEpoch: 7, replayCutoffTime: 120_000 });
      const html = renderToStaticMarkup(React.createElement(MainSeriesStatusLine, route));
      expect(html).toContain('C 11');
      expect(html).not.toContain('C 14');
      const aggregateHtml = renderToStaticMarkup(React.createElement(MainSeriesStatusLine, { ...route, chartType: 4 }));
      expect(aggregateHtml).not.toContain('C 14');
    } finally {
      useChartStore.setState({ isReplayActive: previous.isReplayActive, replayEpoch: previous.replayEpoch, replayCutoffTime: previous.replayCutoffTime });
      aggregate.dispose();
      owner.dispose();
    }
  });
});
