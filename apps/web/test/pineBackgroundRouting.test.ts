import { afterEach, expect, it, vi } from 'vitest';
import type { IChartingLibraryWidget } from 'charting_library';
import type { Bar } from '@tradingopen/shared';
import type { LibrarySymbolInfo } from 'datafeed-api';

const execution = vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  return { run: vi.fn(), invalidate: vi.fn() };
});
vi.mock('../src/services/pineExecutionClient', () => ({
  executePineBatch: execution.run, invalidatePineWorkerContext: execution.invalidate, profilePine: vi.fn(),
}));
import { pineStudyBridge } from '../src/chart/pine-study-bridge';
import { getPineCsvSnapshot, getPineSecondaryDependencies, importPineWorkspace, registerPineChartSession, replacePineChartIndicators, updatePineChartStudyInputs, usePineStore, validatePineInputs } from '../src/stores/pineStore';
import { useChartStore } from '../src/stores/chartStore';
import { useAlertStore } from '../src/stores/alertStore';

const bar = (time: number, close: number): Bar => ({ time, open: close, high: close, low: close, close, volume: 1, isClosed: true });
const study = { scriptId: 'same', title: 'test', version: 5, code: 'indicator("test")', overlay: true,
  visible: true, inputsMeta: [], inputValues: {}, plotsMeta: [], styleOverrides: {}, drawingsCount: 0 };
const widget = (id: string) => ({ activeChart: () => ({
  createStudy: vi.fn(async () => id), removeEntity: vi.fn(),
  getStudyById: () => ({ setInputValues: vi.fn(), applyOverrides: vi.fn() }),
}) }) as unknown as IChartingLibraryWidget;
const result = (id: number, value: number) => ({ id, duration: 1, studies: [{ id: 'same', inputs: {},
  compiled: { title: 'test', version: 5, diagnostics: [], plots: [{ id: 'p', type: 'line' }], hlines: [], overlay: true },
  result: { plotsData: { p: [value] }, drawings: { commands: [] }, logs: [], alerts: [] },
}] });

it('binds manual background input transactions to the widget and preserves committed state on failure and replacement', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('manual-a'), wb = widget('manual-b'), replacementWidget = widget('manual-new');
  const inputStudy = { ...study, inputsMeta: [{ id: 'length', name: 'Length', type: 'integer' as const, default: 14 }], inputValues: { length: 14 } };
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [inputStudy], indicatorsByChart: { [b.id]: [inputStudy] } });
  const calls: Array<{ request: any; valid: () => boolean; resolve: (result: any) => void }> = [];
  execution.run.mockReset().mockImplementation((request, _bars, valid) => new Promise(resolve => calls.push({ request, valid, resolve })));
  const session = registerPineChartSession({ chartId: b.id, widget: wb, symbol: b.symbol, interval: b.interval });
  session.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  const response = (id: number, length: number) => {
    const r = result(id, length);
    r.studies[0].inputs = { length } as any;
    (r.studies[0].compiled as any).inputs = inputStudy.inputsMeta;
    (r.studies[0] as any).secondaryDependencies = [{ exchange: 'NYSE', symbol: `S${length}`, timeframe: '1' }];
    return r;
  };
  calls[0].resolve(response(1, 14));
  await vi.waitFor(() => expect(getPineSecondaryDependencies(b.id, wb, 'same')).toEqual([{ exchange: 'NYSE', symbol: 'S14', timeframe: '1' }]));
  const first = updatePineChartStudyInputs(b.id, wb, 'same', { length: 20 });
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  const second = updatePineChartStudyInputs(b.id, wb, 'same', { length: 21 });
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  expect(calls[1].valid()).toBe(false);
  usePineStore.setState({ activeChartId: b.id, activeIndicators: usePineStore.getState().indicatorsByChart[b.id], indicatorsByChart: { [a.id]: [inputStudy] } });
  calls[2].resolve(response(3, 21));
  expect(await second).toBe(true);
  calls[1].resolve(response(2, 20));
  expect(await first).toBe(false);
  expect(getPineSecondaryDependencies(b.id, wb, 'same')).toEqual([{ exchange: 'NYSE', symbol: 'S21', timeframe: '1' }]);
  expect(usePineStore.getState().activeIndicators[0].inputValues).toEqual({ length: 21 });
  expect(usePineStore.getState().indicatorsByChart[a.id][0].inputValues).toEqual({ length: 14 });
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [inputStudy], indicatorsByChart: { [b.id]: usePineStore.getState().activeIndicators } });
  const failing = updatePineChartStudyInputs(b.id, wb, 'same', { length: 22 });
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  calls[3].resolve({ id: 4, studies: [{ id: 'same', error: 'failed' }] });
  expect(await failing).toBe(false);
  expect(getPineSecondaryDependencies(b.id, wb, 'same')).toEqual([{ exchange: 'NYSE', symbol: 'S21', timeframe: '1' }]);
  expect(usePineStore.getState().indicatorsByChart[b.id][0].inputValues).toEqual({ length: 21 });
  expect(pineStudyBridge.getPlotSnapshots(b.id)[0].lineSeries[0].values).toEqual([21]);
  const stale = updatePineChartStudyInputs(b.id, wb, 'same', { length: 23 });
  await vi.waitFor(() => expect(calls).toHaveLength(5));
  const replacement = registerPineChartSession({ chartId: b.id, widget: replacementWidget, symbol: b.symbol, interval: b.interval });
  expect(await updatePineChartStudyInputs(b.id, wb, 'same', { length: 24 })).toBe(false);
  calls[4].resolve(response(5, 23));
  expect(await stale).toBe(false);
  expect(getPineSecondaryDependencies(b.id, wb, 'same')).toBeUndefined();
  expect(getPineSecondaryDependencies(b.id, replacementWidget, 'same')).toBeUndefined();
  expect(usePineStore.getState().indicatorsByChart[b.id][0].inputValues).toEqual({ length: 21 });
  replacement.dispose(); session.dispose();
});

it('restores the active widget after a data-session replacement without focusing background panes', () => {
  const state = useChartStore.getState();
  useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
  const [active, background] = useChartStore.getState().charts;
  const activeWidget = widget('active');
  const otherWidget = widget('other');
  const first = registerPineChartSession({ chartId: active.id, widget: activeWidget, symbol: active.symbol, interval: active.interval });
  first.dispose();
  expect(pineStudyBridge.getWidget()).toBeNull();
  const replacement = registerPineChartSession({ chartId: active.id, widget: activeWidget, symbol: active.symbol, interval: active.interval });
  const other = registerPineChartSession({ chartId: background.id, widget: otherWidget, symbol: background.symbol, interval: background.interval });
  expect(pineStudyBridge.getWidget()).toBe(activeWidget);
  other.dispose();
  replacement.dispose();
  useChartStore.setState(state);
});

function setupCharts(backgroundInterval = '1') {
  const state = useChartStore.getState();
  const charts = state.charts.map((pane, index) => index === 0 ? { ...pane, symbol: 'BTCUSDT', interval: '1' } :
    index === 1 ? { ...pane, symbol: 'ETHUSDT', interval: backgroundInterval } : pane);
  useChartStore.setState({ charts, symbol: 'BTCUSDT', interval: '1', activeChartIndex: 0, isReplayActive: false });
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('validates Pine input type, bounds, and options', () => {
  const defs = [
    { id: 'n', name: 'n', type: 'integer', default: 2, minval: 1, maxval: 5 },
    { id: 'flag', name: 'flag', type: 'bool', default: false },
    { id: 'choice', name: 'choice', type: 'string', default: 'a', options: ['a', 'b'] },
  ] as const;
  const inputs = defs as unknown as Parameters<typeof validatePineInputs>[0];
  expect(() => validatePineInputs(inputs, { n: 2, flag: true, choice: 'b' })).not.toThrow();
  for (const values of [{ n: 2.5 }, { n: Infinity }, { n: 6 }, { flag: 'true' }, { choice: 'c' }, { missing: 1 }]) {
    expect(() => validatePineInputs(inputs, values)).toThrow();
  }
});

it('isolates resolved external metadata and invalidates stale sessions', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('meta-a'), wb = widget('meta-b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: { [b.id]: [study] } });
  const calls: Array<{ request: any; chart: string; valid: () => boolean; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((request, _bars, valid, chart) => new Promise(resolve => calls.push({ request, chart, valid, resolve })));
  const info = (exchange: string) => ({ name: 'ABC', exchange, type: 'stock', description: exchange,
    timezone: 'America/New_York', session: '0930-1600', minmov: 1, pricescale: 100, base_currency: 'ABC' }) as LibrarySymbolInfo;
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1', externalMarket: true });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1', externalMarket: true });
  sa.setSymbolInfo(info('NYSE')); sb.setSymbolInfo(info('NASDAQ'));
  sa.publish([bar(60_000, 10)]); sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  expect(calls.find(call => call.chart === a.id)!.request.context.symbolInfo.exchange).toBe('NYSE');
  expect(calls.find(call => call.chart === a.id)!.request.context.symbolInfo.basecurrency).toBe('ABC');
  expect(calls.find(call => call.chart === b.id)!.request.context.symbolInfo.exchange).toBe('NASDAQ');
  sa.setSymbolInfo(info('CBOE'));
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  expect(calls[0].valid()).toBe(false);
  expect(calls[2].request.context.symbolInfo.exchange).toBe('CBOE');
  expect(calls[1].valid()).toBe(true);
  const replacement = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1', externalMarket: true });
  sa.setSymbolInfo(info('STALE'));
  expect(calls[2].valid()).toBe(false);
  replacement.setSymbolInfo(info('NEW'));
  replacement.publish([bar(60_000, 30)]);
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  expect(calls[3].request.context.symbolInfo.exchange).toBe('NEW');
  calls.forEach((call, i) => call.resolve(result(i + 1, i)));
  replacement.dispose(); sb.dispose();
});

it('passes resolved default exchange metadata into Pine chart context', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [chart] = useChartStore.getState().charts;
  const chartWidget = widget('exchange-meta');
  pineStudyBridge.setWidget(chartWidget, chart.id);
  usePineStore.setState({ activeChartId: chart.id, activeIndicators: [study] });
  const calls: Array<{ request: any; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((request) => new Promise(resolve => calls.push({ request, resolve })));
  const registration = registerPineChartSession({ chartId: chart.id, widget: chartWidget, symbol: 'BTCUSDT', interval: '1' });
  registration.setSymbolInfo({ name: 'BTCUSDT', exchange: 'BINANCE', type: 'crypto', currency_code: 'USDT',
    base_currency: 'BTC', minmov: 1, pricescale: 100 } as LibrarySymbolInfo);
  registration.publish([bar(60_000, 10)]);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0].request.context).toMatchObject({ exchange: 'BINANCE',
    symbolInfo: { exchange: 'BINANCE', currency: 'USDT', basecurrency: 'BTC', minmove: 1, pricescale: 100 } });
  expect(calls[0].request.context.externalMarket).toBeFalsy();
  calls[0].resolve(result(1, 1));
  registration.dispose();
});

it('routes interleaved same-ID studies to their registered chart sessions', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts('5');
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('entity-a'), wb = widget('entity-b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  const pending: Array<{ chart: string; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((_request, _bars, _valid, chart) => new Promise(resolve => pending.push({ chart, resolve })));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '5' });
  sa.publish([bar(60_000, 10)]); sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending.find(item => item.chart === b.id)!.resolve(result(2, 20));
  pending.find(item => item.chart === a.id)!.resolve(result(1, 10));
  await vi.waitFor(() => {
    expect(pineStudyBridge.getPlotSnapshots(a.id)[0]?.lineSeries[0].values).toEqual([10]);
    expect(pineStudyBridge.getPlotSnapshots(b.id)[0]?.lineSeries[0].values).toEqual([20]);
  });
  expect(usePineStore.getState().activeChartId).toBe(a.id);
  expect(usePineStore.getState().logs).toEqual([]);
  sa.dispose(); sb.dispose();
});

it('requeues each valid chart after a layout change without waiting for stale runs', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  useChartStore.setState({ savedLayoutId: 'before', savedLayoutSource: 'server' });
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('layout-a'), wb = widget('layout-b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: { [b.id]: [study] } });
  const calls: Array<{ chart: string; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((_request, _bars, _valid, chart) =>
    new Promise(resolve => calls.push({ chart, resolve })));
  const record = vi.spyOn(useAlertStore.getState(), 'recordPineAlerts');
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sa.publish([bar(60_000, 10)]); sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  useChartStore.setState({ savedLayoutId: 'after' });
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  expect(calls.slice(2).map(call => call.chart).sort()).toEqual([a.id, b.id].sort());
  calls[0].resolve(result(1, 100)); calls[1].resolve(result(2, 200));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(record).not.toHaveBeenCalled();
  calls.find((call, index) => index >= 2 && call.chart === a.id)!.resolve(result(3, 11));
  calls.find((call, index) => index >= 2 && call.chart === b.id)!.resolve(result(4, 21));
  await vi.waitFor(() => {
    expect(pineStudyBridge.getPlotSnapshots(a.id)[0]?.lineSeries[0].values).toEqual([11]);
    expect(pineStudyBridge.getPlotSnapshots(b.id)[0]?.lineSeries[0].values).toEqual([21]);
  });
  sa.dispose(); sb.dispose();
});

it('filters replay snapshots and rejects obsolete handles after replacement', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), old = widget('old'), replacement = widget('new');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] } });
  const calls: Array<{ bars: Bar[]; valid: () => boolean; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((_request, bars, valid) => new Promise(resolve => calls.push({ bars, valid, resolve })));
  const stale = registerPineChartSession({ chartId: b.id, widget: old, symbol: 'ETHUSDT', interval: '1' });
  stale.publish([bar(0, 1)]);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  useChartStore.setState({ isReplayActive: true, replayCutoffTime: 120_000 });
  const current = registerPineChartSession({ chartId: b.id, widget: replacement, symbol: 'ETHUSDT', interval: '1', replayCutoff: 120_000 });
  stale.dispose(); stale.publish([bar(180_000, 9)]);
  expect(calls[0].valid()).toBe(false);
  current.publish([bar(0, 2), bar(120_000, 9)]);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1].bars.map(item => item.close)).toEqual([2]);
  calls[0].resolve(result(1, 1)); calls[1].resolve(result(2, 2));
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(b.id)[0]?.lineSeries[0].values).toEqual([2]));
  current.dispose();
});

it('rejects an in-flight background study removed before its response', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  let finish!: (result: unknown) => void;
  execution.run.mockReset().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(finish).toBeDefined());
  replacePineChartIndicators(b.id, []);
  finish(result(1, 20));
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(pineStudyBridge.getPlotSnapshots(b.id)).toEqual([]);
  expect(usePineStore.getState().activeIndicators).toEqual([]);
  expect(usePineStore.getState().logs).toEqual([]);
  sb.dispose();
});


it('keeps a registered chart run alive across a focus change', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: { [b.id]: [] }, logs: [] });
  let finish!: (result: unknown) => void;
  let valid!: () => boolean;
  execution.run.mockReset().mockImplementation((_request, _bars, check) => new Promise(resolve => { valid = check; finish = resolve; }));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sa.publish([bar(60_000, 10)]);
  await vi.waitFor(() => expect(finish).toBeDefined());
  useChartStore.setState({ activeChartIndex: 1 });
  pineStudyBridge.setWidget(wb, b.id);
  expect(valid()).toBe(true);
  finish(result(1, 10));
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(a.id)[0]?.lineSeries[0].values).toEqual([10]));
  expect(pineStudyBridge.getPlotSnapshots(b.id)).toEqual([]);
  expect(usePineStore.getState().activeIndicators).toEqual([]);
  expect(usePineStore.getState().logs).toEqual([]);
  sa.dispose(); sb.dispose();
});

it('recalculates a changed background study from its own last snapshot', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  execution.run.mockReset().mockImplementation(async (request, bars) => result(request.studies[0].inputs.length, bars[0].close));
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(b.id)).toHaveLength(1));
  replacePineChartIndicators(b.id, [{ ...study, inputValues: { length: 17 } }]);
  await vi.waitFor(() => expect(execution.run.mock.calls.some(call => call[0].studies[0].inputs.length === 17)).toBe(true));
  expect(usePineStore.getState().activeIndicators).toEqual([]);
  expect(usePineStore.getState().logs).toEqual([]);
  sb.dispose();
});

it('blocks an old live response immediately when replay begins, before canvas re-registers', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  let finish!: (value: unknown) => void;
  let valid!: () => boolean;
  execution.run.mockReset().mockImplementation((_request, _bars, check) => new Promise(resolve => { valid = check; finish = resolve; }));
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([]);
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(execution.run).not.toHaveBeenCalled();
  sb.publish([bar(60_000, 20)]);
  await vi.waitFor(() => expect(finish).toBeDefined());
  useChartStore.setState({ isReplayActive: true, replayCutoffTime: 60_000 });
  expect(valid()).toBe(false);
  finish(result(1, 20));
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(pineStudyBridge.getPlotSnapshots(b.id)).toEqual([]);
  sb.dispose();
});


it('keeps background alerts disabled when event identity is not reliable', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] } });
  useAlertStore.setState({ pineNotifications: [], alerts: [] });
  execution.run.mockReset().mockImplementation(async () => {
    const response = result(1, 20);
    response.studies[0].result.alerts = [{ message: 'ambiguous', freq: 'all', barIndex: 0,
      barTime: 60_000, timestamp: 60_000, symbol: 'ETHUSDT' }] as never[];
    return response;
  });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([{ ...bar(60_000, 20), isClosed: false }]);
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(b.id)).toHaveLength(1));
  expect(useAlertStore.getState().pineNotifications).toEqual([]);
  sb.dispose();
});

it('delivers trusted background alerts locally once and retains deduplication across focus', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  useAlertStore.setState({ pineNotifications: [], alerts: [{ id: 'local-bg', chartId: b.id, name: 'test',
    symbol: 'ETHUSDT', exchange: 'BINANCE', targetPrice: 0, condition: 'pine_alert', isActive: true,
    scriptId: 'same', resolution: '1' }] });
  const response = () => {
    const value = result(1, 20);
    value.studies[0].result.alerts = [{ alertId: 'site', callsiteId: 'site', message: 'signal', freq: 'once_per_bar',
      barIndex: 0, barTime: 60_000, timestamp: 60_000, symbol: 'ETHUSDT' }] as never[];
    return value;
  };
  execution.run.mockReset().mockImplementation(async () => response());
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([{ ...bar(60_000, 20), isClosed: false }]);
  await vi.waitFor(() => expect(useAlertStore.getState().pineNotifications).toHaveLength(1));
  expect(usePineStore.getState().logs).toEqual([]);
  useChartStore.setState({ activeChartIndex: 1, symbol: 'ETHUSDT', interval: '1' });
  pineStudyBridge.setWidget(wb, b.id);
  sb.publish([{ ...bar(60_000, 21), isClosed: false }]);
  await vi.waitFor(() => expect(execution.run.mock.calls.length).toBeGreaterThan(1));
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(useAlertStore.getState().pineNotifications).toHaveLength(1);
  sb.dispose();
});

it('does not emit a trusted alert from a removed study or a replaced data lifetime', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] } });
  useAlertStore.setState({ pineNotifications: [], alerts: [{ id: 'local-bg', chartId: b.id, name: 'test',
    symbol: 'ETHUSDT', exchange: 'BINANCE', targetPrice: 0, condition: 'pine_alert', isActive: true,
    scriptId: 'same', resolution: '1' }] });
  let finish!: (value: unknown) => void;
  execution.run.mockReset().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([{ ...bar(60_000, 20), isClosed: false }]);
  await vi.waitFor(() => expect(finish).toBeDefined());
  replacePineChartIndicators(b.id, []);
  const replacement = registerPineChartSession({ chartId: b.id, widget: widget('new'), symbol: 'ETHUSDT', interval: '1' });
  const value = result(1, 20);
  value.studies[0].result.alerts = [{ alertId: 'site', callsiteId: 'site', message: 'signal', freq: 'once_per_bar',
    barIndex: 0, barTime: 60_000, timestamp: 60_000, symbol: 'ETHUSDT' }] as never[];
  finish(value);
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(useAlertStore.getState().pineNotifications).toEqual([]);
  sb.dispose(); replacement.dispose();
});

it('never submits trusted alert events from replay sessions', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  useChartStore.setState({ isReplayActive: true, replayCutoffTime: 120_000 });
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] } });
  useAlertStore.setState({ pineNotifications: [], alerts: [{ id: 'replay-local', chartId: b.id, name: 'test',
    symbol: 'ETHUSDT', exchange: 'BINANCE', targetPrice: 0, condition: 'pine_alert', isActive: true,
    scriptId: 'same', resolution: '1' }] });
  const record = vi.spyOn(useAlertStore.getState(), 'recordPineAlerts');
  execution.run.mockReset().mockImplementation(async () => {
    const value = result(1, 20);
    value.studies[0].result.alerts = [{ alertId: 'replay', callsiteId: 'replay', message: 'signal', freq: 'once_per_bar',
      barIndex: 0, barTime: 0, timestamp: 60_000, symbol: 'ETHUSDT' }] as never[];
    return value;
  });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1', replayCutoff: 120_000 });
  sb.publish([bar(0, 20)]);
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(b.id)).toHaveLength(1));
  expect(record).not.toHaveBeenCalled();
  expect(useAlertStore.getState().pineNotifications).toEqual([]);
  sb.dispose();
});

// Independent store-to-adapter fixture. The execution responses are injected;
// this does not claim an end-to-end Pine compiler or real market validation.
it('exercises background once and close alerts through a two-chart mock data session', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('a'), wb = widget('b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: { [b.id]: [study] }, logs: [] });
  useAlertStore.setState({ pineNotifications: [], alerts: [{ id: 'bg-fixture', chartId: b.id, name: 'test',
    symbol: 'ETHUSDT', exchange: 'BINANCE', targetPrice: 0, condition: 'pine_alert', isActive: true,
    scriptId: 'same', resolution: '1' }] });
  let batch = 0;
  execution.run.mockReset().mockImplementation(async (_request, bars: Bar[]) => {
    const value = result(++batch, bars[0].close);
    const base = { barIndex: 0, barTime: 60_000, timestamp: 120_000, symbol: 'ETHUSDT', message: 'same' };
    value.studies[0].result.alerts = [
      { ...base, alertId: 'a', callsiteId: 'fixture-open', freq: 'once_per_bar' },
      { ...base, alertId: 'b', callsiteId: 'fixture-close', freq: 'once_per_bar_close' },
      { ...base, alertId: 'c', callsiteId: 'fixture-all', freq: 'all' },
      { ...base, alertId: 'no-identity', freq: 'once_per_bar' },
    ] as never[];
    return value;
  });
  let sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sb.publish([{ ...bar(60_000, 20), isClosed: false }]);
  await vi.waitFor(() => expect(useAlertStore.getState().pineNotifications).toHaveLength(1));
  sb.publish([{ ...bar(60_000, 21), isClosed: false }]);
  await vi.waitFor(() => expect(batch).toBeGreaterThanOrEqual(2));
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(useAlertStore.getState().pineNotifications).toHaveLength(1);
  sb.publish([bar(60_000, 21)]);
  await vi.waitFor(() => expect(useAlertStore.getState().pineNotifications).toHaveLength(2));
  expect(useAlertStore.getState().pineNotifications.map(item => item.callsiteId).sort()).toEqual(['fixture-close', 'fixture-open']);
  useChartStore.setState({ activeChartIndex: 1, symbol: 'ETHUSDT', interval: '1' });
  pineStudyBridge.setWidget(wb, b.id);
  sb.publish([bar(60_000, 21)]);
  await vi.waitFor(() => expect(batch).toBeGreaterThanOrEqual(4));
  useChartStore.setState({ isReplayActive: true, replayCutoffTime: 60_060_000 });
  const next = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1', replayCutoff: 60_060_000 });
  sb.dispose(); sb = next; sb.publish([bar(60_000, 21)]);
  await vi.waitFor(() => expect(batch).toBeGreaterThanOrEqual(5));
  await new Promise(resolve => setTimeout(resolve, 20));
  // Legacy active semantics may publish freq_all on the active chart; verify replay
  // itself cannot add notifications, with no server or webhook in this fixture.
  const countBeforeReplay = useAlertStore.getState().pineNotifications.length;
  sb.publish([bar(60_000, 21)]);
  await vi.waitFor(() => expect(batch).toBeGreaterThanOrEqual(6));
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(useAlertStore.getState().pineNotifications).toHaveLength(countBeforeReplay);
  sb.dispose();
});


it('recalculates both restored charts when history arrived before workspace restoration', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('restore-a'), wb = widget('restore-b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [], indicatorsByChart: {} });
  execution.run.mockReset().mockImplementation(async (_request, bars, _valid, chartId) =>
    result(chartId === a.id ? 1 : 2, bars[0].close));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  sa.publish([bar(60_000, 10)]); sb.publish([bar(60_000, 20)]);
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(execution.run).not.toHaveBeenCalled();
  expect(importPineWorkspace({ version: 1, indicatorsByChart: { [a.id]: [study], [b.id]: [study] } })).toBe(true);
  await vi.waitFor(() => {
    expect(pineStudyBridge.getPlotSnapshots(a.id)[0]?.lineSeries[0].values).toEqual([10]);
    expect(pineStudyBridge.getPlotSnapshots(b.id)[0]?.lineSeries[0].values).toEqual([20]);
  });
  sa.dispose(); sb.dispose();
});

it('retries the latest chart data skipped while a manual study run was pending', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a] = useChartStore.getState().charts;
  const wa = widget('manual-a');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: {} });
  let finish!: (value: unknown) => void;
  execution.run.mockReset().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockImplementation(async (_request, bars) => result(2, bars[0].close));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  sa.publish([bar(60_000, 10)]);
  const manual = usePineStore.getState().compileAndAddToChart('same');
  await vi.waitFor(() => expect(finish).toBeDefined());
  sa.publish([bar(60_000, 20)]);
  await new Promise(resolve => setTimeout(resolve, 60));
  expect(execution.run).toHaveBeenCalledTimes(1);
  finish(result(1, 10));
  await manual;
  await vi.waitFor(() => expect(pineStudyBridge.getPlotSnapshots(a.id)[0]?.lineSeries[0].values).toEqual([20]));
  sa.dispose();
});

it('exports only committed outputs for the exact chart session and bar revision', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a, b] = useChartStore.getState().charts;
  const wa = widget('csv-a'), wb = widget('csv-b');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: { [b.id]: [study] } });
  const calls: Array<{ chart: string; resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation((_request, _bars, _valid, chart) => new Promise(resolve => calls.push({ chart, resolve })));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const sb = registerPineChartSession({ chartId: b.id, widget: wb, symbol: 'ETHUSDT', interval: '1' });
  const ba = [bar(60_000, 10)], bb = [bar(60_000, 20)];
  sa.publish(ba); sb.publish(bb);
  expect(() => getPineCsvSnapshot(a.id, wa, ba)).toThrow();
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  calls.find(c => c.chart === a.id)!.resolve(result(1, 10));
  calls.find(c => c.chart === b.id)!.resolve(result(2, 20));
  await vi.waitFor(() => expect(getPineCsvSnapshot(a.id, wa, ba)[0].values).toEqual([10]));
  expect(getPineCsvSnapshot(b.id, wb, bb)[0].values).toEqual([20]);
  expect(() => getPineCsvSnapshot(a.id, wb, ba)).toThrow();
  const revised = [bar(60_000, 11)];
  sa.publish(revised);
  expect(() => getPineCsvSnapshot(a.id, wa, revised)).toThrow();
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  calls[2].resolve(result(3, 11));
  await vi.waitFor(() => expect(getPineCsvSnapshot(a.id, wa, revised)[0].values).toEqual([11]));
  const committed = usePineStore.getState().activeIndicators;
  for (const change of [{ title: 'renamed' }, { version: 6 }, { plotsMeta: [{ id: 'different', title: 'Changed', type: 'line' as const }] }, { hlines: [{ id: 'h', title: 'Level', price: 10 }] }]) {
    usePineStore.setState({ activeIndicators: committed.map(item => ({ ...item, ...change })) });
    expect(() => getPineCsvSnapshot(a.id, wa, revised)).toThrow();
    usePineStore.setState({ activeIndicators: committed });
  }
  usePineStore.setState(state => ({ activeIndicators: state.activeIndicators.map(item => ({ ...item, inputValues: { length: 5 } })) }));
  expect(() => getPineCsvSnapshot(a.id, wa, revised)).toThrow();
  usePineStore.setState(state => ({ activeIndicators: state.activeIndicators.map(item => ({ ...item, visible: false })) }));
  expect(getPineCsvSnapshot(a.id, wa, revised)).toEqual([]);
  useChartStore.setState({ isReplayActive: true, replayCutoffTime: 60_000 });
  expect(() => getPineCsvSnapshot(a.id, wa, revised)).toThrow();
  sa.dispose(); sb.dispose();
  expect(() => getPineCsvSnapshot(b.id, wb, bb)).toThrow();
});

it('exports hline-only and incrementally merged plots without dropping columns', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a] = useChartStore.getState().charts;
  const wa = widget('csv-incremental');
  pineStudyBridge.setWidget(wa, a.id);
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: {} });
  const calls: Array<{ resolve: (result: unknown) => void }> = [];
  execution.run.mockReset().mockImplementation(() => new Promise(resolve => calls.push({ resolve })));
  const sa = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  const bars = [bar(60_000, 10), bar(120_000, 20)];
  sa.publish(bars);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  const initial = result(1, 10);
  initial.studies[0].result.plotsData.p = [10, 20];
  calls[0].resolve(initial);
  await vi.waitFor(() => expect(getPineCsvSnapshot(a.id, wa, bars)[0].values).toEqual([10, 20]));
  const updated = [bars[0], bar(120_000, 21), bar(180_000, 30)];
  sa.publish(updated);
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  const tail = { ...result(2, 21), studies: [{ ...result(2, 21).studies[0], tailFrom: 1,
    result: { ...result(2, 21).studies[0].result, plotsData: { p: [21, 30] } } }] };
  calls[1].resolve(tail);
  await vi.waitFor(() => expect(getPineCsvSnapshot(a.id, wa, updated)[0].values).toEqual([10, 21, 30]));
  sa.dispose();

  const sb = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  sb.publish(bars);
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  const horizontal = result(3, 0);
  horizontal.studies[0].compiled.plots = [];
  (horizontal.studies[0].compiled.hlines as any[]).push({ id: 'level', title: 'Threshold', price: 42 });
  calls[2].resolve(horizontal);
  await vi.waitFor(() => expect(getPineCsvSnapshot(a.id, wa, bars)).toEqual([{ title: 'test: Threshold', times: [60, 120], values: [42, 42] }]));
  sb.dispose();
  const sc = registerPineChartSession({ chartId: a.id, widget: wa, symbol: 'BTCUSDT', interval: '1' });
  sc.publish(bars);
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  const shape = result(4, 0);
  (shape.studies[0].compiled.plots as any[])[0] = { id: 'shape', type: 'shape' };
  calls[3].resolve(shape);
  await vi.waitFor(() => expect(() => getPineCsvSnapshot(a.id, wa, bars)).toThrow('output types'));
  sc.dispose();
});


it('removes applied dependencies on study deletion and session disposal', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a] = useChartStore.getState().charts;
  const wa = widget('dependencies');
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: {} });
  execution.run.mockReset().mockImplementation(async () => {
    const response = result(1, 10);
    (response.studies[0] as any).secondaryDependencies = [{ exchange: 'OKX', symbol: 'ETHUSDT', timeframe: '5' }];
    return response;
  });
  const session = registerPineChartSession({ chartId: a.id, widget: wa, symbol: a.symbol, interval: a.interval });
  session.publish([bar(60_000, 10)]);
  await vi.waitFor(() => expect(getPineSecondaryDependencies(a.id, wa, 'same')).toEqual([{ exchange: 'OKX', symbol: 'ETHUSDT', timeframe: '5' }]));
  let resolvePending!: (response: unknown) => void;
  execution.run.mockImplementationOnce(() => new Promise(resolve => { resolvePending = resolve; }));
  const pending = usePineStore.getState().compileAndAddToChart('same', {}, {}, true, study.code, study.title);
  await vi.waitFor(() => expect(resolvePending).toBeDefined());
  usePineStore.getState().removeActiveIndicator('same');
  expect(getPineSecondaryDependencies(a.id, wa, 'same')).toBeUndefined();
  usePineStore.setState({ activeIndicators: [study] });
  const stale = result(2, 20);
  (stale.studies[0] as any).secondaryDependencies = [{ exchange: 'NYSE', symbol: 'STALE', timeframe: '1' }];
  resolvePending(stale);
  expect(await pending).toBe(false);
  expect(getPineSecondaryDependencies(a.id, wa, 'same')).toBeUndefined();
  session.publish([bar(60_000, 10)]);
  await vi.waitFor(() => expect(getPineSecondaryDependencies(a.id, wa, 'same')).toHaveLength(1));
  session.dispose();
  expect(getPineSecondaryDependencies(a.id, wa, 'same')).toBeUndefined();
  const replacement = registerPineChartSession({ chartId: a.id, widget: wa, symbol: a.symbol, interval: a.interval });
  expect(getPineSecondaryDependencies(a.id, wa, 'same')).toBeUndefined();
  replacement.dispose();
});


it('withholds old dependencies after a partial run until a complete dynamic-branch result commits', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  setupCharts();
  const [a] = useChartStore.getState().charts;
  const wa = widget('dynamic-dependencies');
  usePineStore.setState({ activeChartId: a.id, activeIndicators: [study], indicatorsByChart: {} });
  const earlier = { exchange: 'NYSE', symbol: 'EARLIER', timeframe: '1' };
  const newBranch = { exchange: 'NYSE', symbol: 'NEW', timeframe: '5' };
  const first = result(1, 10);
  (first.studies[0] as any).secondaryDependencies = [earlier];
  const partial = result(2, 11);
  (partial.studies[0] as any).tailFrom = 0;
  const full = result(3, 12);
  (full.studies[0] as any).secondaryDependencies = [earlier, newBranch];
  execution.run.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(partial).mockResolvedValueOnce(full);
  const session = registerPineChartSession({ chartId: a.id, widget: wa, symbol: a.symbol, interval: a.interval });
  session.publish([bar(60_000, 10)]);
  await vi.waitFor(() => expect(getPineSecondaryDependencies(a.id, wa, 'same')).toEqual([earlier]));
  session.publish([bar(60_000, 11)]);
  await vi.waitFor(() => expect(getPineSecondaryDependencies(a.id, wa, 'same')).toBeUndefined());
  session.publish([bar(60_000, 12)]);
  await vi.waitFor(() => expect(getPineSecondaryDependencies(a.id, wa, 'same')).toEqual([earlier, newBranch]));
  session.dispose();
});
