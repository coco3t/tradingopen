import { afterEach, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataWindowTab } from '../src/components/DataWindowTab';
import { registerChartBars } from '../src/chart/chart-bars-bridge';
import { registerDisplayCandles } from '../src/chart/display-candles-bridge';
import { registerComparisonDataWindow } from '../src/chart/comparison-data-window';
import { pineStudyBridge } from '../src/chart/pine-study-bridge';
import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { publishDataWindowCrosshair } from '../src/chart/data-window-crosshair';
import { useChartStore } from '../src/stores/chartStore';
import { usePineStore, type ActivePineIndicator } from '../src/stores/pineStore';

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

it('does not use a same-named exchange cache while an external chart is starting', () => {
  const chart = useChartStore.getState().charts[0];
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const cached = vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
    { time: 1700000000000, open: 999, high: 999, low: 999, close: 999, volume: 1 },
  ]);
  try {
    useChartStore.setState({ activeChartIndex: 0, locale: 'en', isReplayActive: false });
    usePineStore.setState({ activeChartId: chart.id, activeIndicators: [] });
    const markup = renderToStaticMarkup(React.createElement(DataWindowTab, { allowExchangeCache: false }));
    expect(markup).toContain('Waiting for this chart');
    expect(markup).not.toContain('999');
    expect(cached).not.toHaveBeenCalled();
  } finally {
    useChartStore.setState(originalChart);
    usePineStore.setState(originalPine);
  }
});

it('ignores a cursor from the previous symbol on the same chart', () => {
  const chart = useChartStore.getState().charts[0];
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const first = { time: 1700000000000, open: 1, high: 2, low: 1, close: 2, volume: 1 };
  const last = { time: 1700000060000, open: 9, high: 10, low: 9, close: 10, volume: 1 };
  const registration = registerChartBars(chart.id, chart.symbol, chart.interval, [first, last]);
  try {
    useChartStore.setState({ activeChartIndex: 0, locale: 'en', isReplayActive: false });
    usePineStore.setState({ activeChartId: chart.id, activeIndicators: [] });
    publishDataWindowCrosshair({ chartId: chart.id, symbol: 'OLD:SYMBOL', interval: chart.interval,
      chartType: chart.chartType, time: first.time });
    const markup = renderToStaticMarkup(React.createElement(DataWindowTab));
    expect(markup).toContain('>10<');
    expect(markup).not.toContain('>2<');
  } finally {
    publishDataWindowCrosshair(null);
    registration.dispose();
    useChartStore.setState(originalChart);
    usePineStore.setState(originalPine);
  }
});
// Render against current store values rather than Zustand's server initial snapshot.
vi.mock('../src/stores/chartStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/stores/chartStore')>();
  const hook = Object.assign((selector: (state: ReturnType<typeof actual.useChartStore.getState>) => unknown) =>
    selector(actual.useChartStore.getState()), actual.useChartStore);
  return { ...actual, useChartStore: hook };
});
vi.mock('../src/stores/pineStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/stores/pineStore')>();
  const hook = Object.assign((selector: (state: ReturnType<typeof actual.usePineStore.getState>) => unknown) =>
    selector(actual.usePineStore.getState()), actual.usePineStore);
  return { ...actual, usePineStore: hook };
});

afterEach(() => vi.restoreAllMocks());

it('shows comparison values at the active cursor without taking a future bar or another chart', () => {
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const [first, second] = originalChart.charts;
  const a = { ...first, id: 'compare-a', symbol: 'AAA', interval: '1', chartType: 1 };
  const b = { ...second, id: 'compare-b', symbol: 'BBB', interval: '1', chartType: 1 };
  const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1 });
  const aBars = registerChartBars(a.id, a.symbol, a.interval, [bar(60_000, 1), bar(120_000, 2), bar(180_000, 3)]);
  const bBars = registerChartBars(b.id, b.symbol, b.interval, [bar(120_000, 4)]);
  const aCompare = registerComparisonDataWindow(a.id, a.symbol, a.interval, 0);
  const bCompare = registerComparisonDataWindow(b.id, b.symbol, b.interval, 0);
  const series = (symbol: string, bars: ReturnType<typeof bar>[]) => ({ id: symbol, market: { exchange: 'okx' as const, symbol }, color: 'red', status: 'ready' as const, bars });
  aCompare.publish([series('FIRST', [bar(90_000, 12), bar(180_000, 99)])]);
  bCompare.publish([series('SECOND', [bar(120_000, 77)])]);
  try {
    useChartStore.setState({ charts: [a, b], activeChartIndex: 0, locale: 'en', isReplayActive: false, replayEpoch: 0 });
    usePineStore.setState({ activeChartId: a.id, activeIndicators: [] });
    const render = () => renderToStaticMarkup(React.createElement(DataWindowTab));
    publishDataWindowCrosshair({ chartId: a.id, symbol: a.symbol, interval: a.interval, chartType: 1, time: 120_000 });
    expect(render()).toContain('>12<');
    expect(render()).not.toContain('>99<');
    expect(render()).not.toContain('SECOND');
    publishDataWindowCrosshair({ chartId: a.id, symbol: a.symbol, interval: a.interval, chartType: 1, time: 60_000 });
    expect(render()).toContain('No value');
    publishDataWindowCrosshair({ chartId: a.id, symbol: a.symbol, interval: a.interval, chartType: 1, time: 180_000 });
    expect(render()).toContain('>99<');
    useChartStore.setState({ activeChartIndex: 1 });
    expect(render()).toContain('>77<');
    expect(render()).not.toContain('FIRST');
  } finally {
    publishDataWindowCrosshair(null);
    aCompare.dispose(); bCompare.dispose(); aBars.dispose(); bBars.dispose();
    useChartStore.setState(originalChart); usePineStore.setState(originalPine);
  }
});

it('does not display comparisons from a stale replay session', () => {
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const chart = { ...originalChart.charts[0], id: 'compare-replay', interval: '1' };
  const bar = { time: 60_000, closeTime: 120_000, open: 1, high: 1, low: 1, close: 1, volume: 1, isClosed: true };
  const bars = registerChartBars(chart.id, chart.symbol, chart.interval, [bar]);
  const stale = registerComparisonDataWindow(chart.id, chart.symbol, chart.interval, 2, 120_000);
  stale.publish([{ id: 'c', market: { exchange: 'okx', symbol: 'REPLAY' }, color: 'red', status: 'ready', bars: [{ ...bar, close: 42 }] }]);
  try {
    useChartStore.setState({ charts: [chart], activeChartIndex: 0, locale: 'en', isReplayActive: true, replayEpoch: 3, replayCutoffTime: 120_000 });
    usePineStore.setState({ activeChartId: chart.id, activeIndicators: [] });
    const render = () => renderToStaticMarkup(React.createElement(DataWindowTab));
    expect(render()).not.toContain('REPLAY');
    const current = registerComparisonDataWindow(chart.id, chart.symbol, chart.interval, 3, 120_000);
    current.publish([{ id: 'c', market: { exchange: 'okx', symbol: 'REPLAY' }, color: 'red', status: 'ready', bars: [{ ...bar, close: 42 }] }]);
    stale.dispose();
    expect(render()).toContain('>42<');
    publishDataWindowCrosshair({ chartId: chart.id, symbol: chart.symbol, interval: chart.interval, chartType: chart.chartType, time: bar.time, replayEpoch: 2, replayCutoff: 120_000 });
    expect(render()).not.toContain('>42<');
    publishDataWindowCrosshair(null);
    useChartStore.setState({ isReplayActive: false, replayEpoch: 4 });
    expect(render()).not.toContain('REPLAY');
    const live = registerComparisonDataWindow(chart.id, chart.symbol, chart.interval, 4);
    live.publish([{ id: 'c', market: { exchange: 'okx', symbol: 'LIVE' }, color: 'red', status: 'ready', bars: [{ ...bar, close: 43 }] }]);
    expect(render()).toContain('>43<');
    live.dispose();
    current.dispose();
  } finally {
    publishDataWindowCrosshair(null);
    stale.dispose(); bars.dispose();
    useChartStore.setState(originalChart); usePineStore.setState(originalPine);
  }
});

it('resolves exchange timezone per chart and falls back while the next symbol is unresolved', () => {
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const [first, second] = originalChart.charts;
  const a = { ...first, id: 'zone-a', symbol: 'AAA', interval: '1' };
  const b = { ...second, id: 'zone-b', symbol: 'BBB', interval: '1' };
  const sample = { time: 1704067200000, open: 1, high: 1, low: 1, close: 1, volume: 1 };
  const regA = registerChartBars(a.id, a.symbol, a.interval, [sample]);
  const regB = registerChartBars(b.id, b.symbol, b.interval, [sample]);
  regA.publishMetadata({ minmov: 1, pricescale: 100, timezone: 'America/New_York' });
  regB.publishMetadata({ minmov: 1, pricescale: 100, timezone: 'Asia/Tokyo' });
  try {
    useChartStore.setState({ charts: [a, b], activeChartIndex: 0, locale: 'en', isReplayActive: false,
      chartStates: { [a.id]: { timezone: 'exchange' }, [b.id]: { timezone: 'exchange' } } });
    usePineStore.setState({ activeChartId: a.id, activeIndicators: [] });
    expect(renderToStaticMarkup(React.createElement(DataWindowTab))).toContain('America/New_York');
    useChartStore.setState({ activeChartIndex: 1 });
    expect(renderToStaticMarkup(React.createElement(DataWindowTab))).toContain('Asia/Tokyo');
    useChartStore.setState({ charts: [a, { ...b, symbol: 'NEXT' }], activeChartIndex: 1 });
    const next = registerChartBars(b.id, 'NEXT', b.interval, [sample]);
    try {
      expect(renderToStaticMarkup(React.createElement(DataWindowTab))).toContain('Etc/UTC');
      regB.publishMetadata({ minmov: 1, pricescale: 100, timezone: 'Europe/London' });
      expect(renderToStaticMarkup(React.createElement(DataWindowTab))).toContain('Etc/UTC');
    } finally { next.dispose(); }
  } finally {
    regA.dispose(); regB.dispose();
    useChartStore.setState(originalChart); usePineStore.setState(originalPine);
  }
});

it('renders the active chart indicators and values even while Pine focus points at a different chart', () => {
  const chart = useChartStore.getState().charts[0];
  const otherId = 'other-chart';
  const bar = { time: 1700000000000, open: 1, high: 3, low: 1, close: 2, volume: 1 };
  const indicator = (title: string): ActivePineIndicator => ({
    scriptId: 'same-script', title, version: 5, code: '', overlay: true, visible: true,
    inputsMeta: [], inputValues: {}, plotsMeta: [], drawingsCount: 0,
  });
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const registration = registerChartBars(chart.id, chart.symbol, chart.interval, [bar]);
  const getSnapshots = vi.spyOn(pineStudyBridge, 'getPlotSnapshots').mockImplementation((chartId) => [{
    scriptId: 'same-script', slotKey: 'slot', kind: 'overlay', bars: [bar],
    lineSeries: [{ values: [chartId === chart.id ? 12 : 99] } as any], hlines: [],
  }]);
  try {
    useChartStore.setState({ activeChartIndex: 0, locale: 'en', isReplayActive: false });
    usePineStore.setState({ activeChartId: otherId, activeIndicators: [indicator('Other chart')],
      indicatorsByChart: { [chart.id]: [indicator('Active chart')] } });
    const markup = renderToStaticMarkup(React.createElement(DataWindowTab));
    expect(getSnapshots).toHaveBeenCalledWith(chart.id);
    expect(markup).toContain('Active chart');
    expect(markup).toContain('>12<');
    expect(markup).not.toContain('Other chart');
    expect(markup).not.toContain('>99<');
  } finally {
    registration.dispose();
    useChartStore.setState(originalChart);
    usePineStore.setState(originalPine);
  }
});

it('names the visible RSI plot when the smoothing plot is hidden', () => {
  const chart = useChartStore.getState().charts[0];
  const bar = { time: 1700000000000, open: 1, high: 3, low: 1, close: 2, volume: 1 };
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const registration = registerChartBars(chart.id, chart.symbol, chart.interval, [bar]);
  vi.spyOn(pineStudyBridge, 'getPlotSnapshots').mockReturnValue([{
    scriptId: 'rsi', slotKey: 'slot', kind: 'pane', bars: [bar], lineSeries: [{ values: [65] }],
    hlines: [{ price: 70 }, { price: 50 }, { price: 30 }],
  }]);
  try {
    useChartStore.setState({ activeChartIndex: 0, locale: 'en', isReplayActive: false });
    usePineStore.setState({ activeChartId: chart.id, activeIndicators: [{
      scriptId: 'rsi', title: 'RSI (14)', version: 5, code: '', overlay: false, visible: true,
      inputsMeta: [], inputValues: {}, drawingsCount: 0, styleOverrides: { plot_2: { visible: false } },
      plotsMeta: [{ id: 'plot_1', title: 'RSI', type: 'line' }, { id: 'plot_2', title: 'Smoothed MA', type: 'line' }],
    }] });
    const markup = renderToStaticMarkup(React.createElement(DataWindowTab));
    expect(markup).toContain('>RSI<');
    expect(markup).toContain('>65<');
    expect(markup).not.toContain('Plot 1');
    expect(markup).not.toContain('Smoothed MA');
  } finally {
    registration.dispose();
    useChartStore.setState(originalChart);
    usePineStore.setState(originalPine);
  }
});

it('keeps multi-chart Data Window snapshots inside the shared replay boundary', () => {
  const originalChart = useChartStore.getState();
  const originalPine = usePineStore.getState();
  const [firstChart, secondChart, ...remainingCharts] = originalChart.charts;
  const charts = [
    { ...firstChart, id: 'replay-main', symbol: 'BTCUSDT', interval: '1', chartType: 1 },
    { ...secondChart, id: 'replay-aggregate', symbol: 'ETHUSDT', interval: '1', chartType: 4 },
    ...remainingCharts,
  ];
  const mainBars = [
    { time: 0, closeTime: 60_000, open: 10, high: 12, low: 9, close: 11, volume: Number.NaN, isClosed: false },
    { time: 60_000, closeTime: 120_000, open: 20, high: 23, low: 19, close: 22, volume: Number.NaN, isClosed: true },
    { time: 120_000, closeTime: 180_000, open: 30, high: 34, low: 29, close: 33, volume: 0, isClosed: true },
    { time: 180_000, closeTime: 240_000, open: 998, high: 1000, low: 997, close: 999, volume: 1, isClosed: true },
  ];
  const aggregateBars = [
    { time: 60_000, closeTime: 120_000, open: 40, high: 44, low: 39, close: 43, volume: 1, isClosed: true },
    { time: 120_000, closeTime: 180_000, open: 50, high: 54, low: 49, close: 53, volume: 1, isClosed: true },
    { time: 180_000, closeTime: 240_000, open: 898, high: 901, low: 897, close: 900, volume: 1, isClosed: true },
  ];
  const indicator: ActivePineIndicator = {
    scriptId: 'replay-study', title: 'Replay study', version: 5, code: '', overlay: true, visible: true,
    inputsMeta: [], inputValues: {}, plotsMeta: [{ id: 'plot_1', title: 'Replay output', type: 'line' }], drawingsCount: 0,
  };
  const pineByChart: Record<string, any[]> = {
    [charts[0].id]: [{ scriptId: indicator.scriptId, slotKey: 'replay-slot', kind: 'overlay', bars: mainBars,
      lineSeries: [{ values: [111, 222, 777, 999] }], hlines: [] }],
  };
  const registrationA = registerChartBars(charts[0].id, charts[0].symbol, charts[0].interval, mainBars);
  const registrationB = registerChartBars(charts[1].id, charts[1].symbol, charts[1].interval, aggregateBars);
  const staleDisplay = registerDisplayCandles(charts[1].id, charts[1].symbol, charts[1].interval, 4, {
    index: 2, time: 180_000, open: 898, high: 901, low: 897, close: 900, volume: null,
  });
  vi.spyOn(pineStudyBridge, 'getPlotSnapshots').mockImplementation((chartId) => pineByChart[chartId ?? ''] ?? []);
  try {
    publishDataWindowCrosshair(null);
    useChartStore.setState({ charts, layout: '1x2', activeChartIndex: 0, locale: 'en', isReplayActive: true, replayCutoffTime: 180_000, replayEpoch: 10 });
    usePineStore.setState({ ...originalPine, activeChartId: 'different-pane', activeIndicators: [],
      indicatorsByChart: { ...originalPine.indicatorsByChart, [charts[0].id]: [indicator] } });

    const render = () => renderToStaticMarkup(React.createElement(DataWindowTab));
    const initial = render();
    expect(initial).toContain('>33<');
    expect(initial).not.toContain('>11<'); // the unfinished first bar is excluded
    expect(initial).not.toContain('>999<'); // cutoff is milliseconds, before 1970-era future bar
    expect(initial).not.toContain('>777<'); // pre-replay Pine snapshot contains post-cutoff bars
    expect(initial).toContain('Waiting for indicator output');

    // A replay snapshot must preserve bar order, length, OHLCV and NaN-volume
    // semantics before any indicator output is shown.
    const visibleBars = mainBars.slice(1, 3);
    pineByChart[charts[0].id] = [{ scriptId: indicator.scriptId, slotKey: 'replay-slot', kind: 'overlay',
      bars: [...visibleBars].reverse(), lineSeries: [{ values: [888, 777] }], hlines: [] }];
    expect(render()).not.toContain('>777<');
    pineByChart[charts[0].id] = [{ scriptId: indicator.scriptId, slotKey: 'replay-slot', kind: 'overlay',
      bars: [visibleBars[0], { ...visibleBars[1], high: visibleBars[1].high + 1 }],
      lineSeries: [{ values: [888, 777] }], hlines: [] }];
    expect(render()).not.toContain('>777<');
    pineByChart[charts[0].id] = [{ scriptId: indicator.scriptId, slotKey: 'replay-slot', kind: 'overlay',
      bars: visibleBars, lineSeries: [{ values: [222, 333] }], hlines: [] }];
    expect(render()).not.toContain('>333<'); // same primary bars do not prove the secondary data was replay-scoped
    pineByChart[charts[0].id][0].replayEpoch = 10;
    pineByChart[charts[0].id][0].replayCutoff = 180_000;
    expect(render()).toContain('>333<');

    useChartStore.setState({ activeChartIndex: 1 });
    const otherPane = render();
    expect(otherPane).toContain('ETHUSDT');
    expect(otherPane).not.toContain('>33<');
    expect(otherPane).not.toContain('>900<'); // stale aggregate candle has no replay-visible source bar
    expect(otherPane).not.toContain('Replay study');

    const safeDisplay = registerDisplayCandles(charts[1].id, charts[1].symbol, charts[1].interval, 4, {
      index: 1, time: 120_000, open: 52, high: 57, low: 51, close: 56, volume: null,
    });
    expect(render()).not.toContain('>56<'); // source timestamp alone does not prove the aggregate was replay-scoped
    safeDisplay.publish({ index: 1, time: 120_000, open: 52, high: 57, low: 51, close: 56, volume: null }, { epoch: 10, cutoff: 180_000 });
    expect(render()).toContain('>56<');
    expect(render()).not.toContain('>33<');

    // An empty replay result must not fall back to stale bars or Pine output.
    useChartStore.setState({ activeChartIndex: 0, replayCutoffTime: 0 });
    const emptyHistoricalPane = render();
    expect(emptyHistoricalPane).toContain('No candle is available at this replay point.');
    expect(emptyHistoricalPane).not.toContain('>33<');
    safeDisplay.dispose();
  } finally {
    publishDataWindowCrosshair(null);
    staleDisplay.dispose();
    registrationA.dispose();
    registrationB.dispose();
    useChartStore.setState(originalChart);
    usePineStore.setState(originalPine);
  }
});
