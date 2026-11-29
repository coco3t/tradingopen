import { describe, expect, it, vi } from 'vitest';
import type { IChartingLibraryWidget } from 'charting_library';

const execution = vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  return { run: vi.fn(), invalidate: vi.fn() };
});
vi.mock('../src/services/pineExecutionClient', () => ({
  executePineBatch: execution.run,
  invalidatePineWorkerContext: execution.invalidate,
  profilePine: vi.fn(),
}));

import { pineStudyBridge } from '../src/chart/pine-study-bridge';
import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { useChartStore } from '../src/stores/chartStore';
import { installPineFeedPolicy, usePineStore } from '../src/stores/pineStore';

describe('Pine execution focus changes', () => {
  it('fails explicitly without an external chart session and never reads crypto caches or network', async () => {
    useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
    const chartId = useChartStore.getState().charts[0].id;
    const widget = { activeChart: () => ({}) } as IChartingLibraryWidget;
    pineStudyBridge.setWidget(widget, chartId);
    usePineStore.setState({ activeChartId: chartId, activeIndicators: [] });
    const cache = vi.spyOn(CryptoDatafeed, 'getLoadedBars');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const releaseOld = installPineFeedPolicy(true);
    const release = installPineFeedPolicy(true);
    releaseOld(); // A stale owner cannot reset the policy.
    execution.run.mockReset();
    const ok = await usePineStore.getState().compileAndAddToChart(undefined, undefined, undefined, undefined,
      'indicator("test")\nplot(close)', 'test');
    expect(ok).toBe(false);
    expect(usePineStore.getState().diagnostics.some(d => d.message.includes('current external feed'))).toBe(true);
    expect(cache).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(execution.run).not.toHaveBeenCalled();
    release();
    installPineFeedPolicy(false); // Restore the built-in source for later tests.
    pineStudyBridge.releaseChart(chartId, widget);
    vi.restoreAllMocks();
  });
  it.each(['replacement', 'release', 'remove', 'replay'] as const)(
    'rejects a delayed result after %s', async change => {
      useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
      const chartId = useChartStore.getState().charts[0].id;
      const old = { activeChart: () => ({}) } as IChartingLibraryWidget;
      pineStudyBridge.setWidget(old, chartId);
      usePineStore.setState({ activeChartId: chartId, activeIndicators: [] });
      vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
        { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
      ]);
      const allocate = vi.spyOn(pineStudyBridge, 'allocateStudySlot');
      let resolve!: (value: unknown) => void;
      execution.run.mockReset().mockImplementation(() => new Promise(r => { resolve = r; }));
      const id = usePineStore.getState().activeTabId;
      const pending = usePineStore.getState().compileAndAddToChart(id, undefined, undefined, undefined,
        'indicator("test")\nplot(close)', 'test');
      await vi.waitFor(() => expect(execution.run).toHaveBeenCalled());
      expect(execution.run.mock.calls[0][3]).toBe(chartId);
      if (change === 'replacement') {
        const replacement = { activeChart: () => ({}) } as IChartingLibraryWidget;
        pineStudyBridge.setWidget(replacement, chartId);
        pineStudyBridge.releaseChart(chartId, old);
      } else if (change === 'release') pineStudyBridge.releaseChart(chartId, old);
      else if (change === 'remove') usePineStore.getState().removeActiveIndicator(id);
      else useChartStore.setState({ isReplayActive: true, replayCutoffTime: 1_700_000_000_000 });
      resolve({ studies: [{ id, compiled: {}, result: {} }] });
      expect(await pending).toBe(false);
      expect(allocate).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    },
  );

  it.each(['layout', 'source', 'revision', 'round-trip'] as const)(
    'invalidates a late result after a same-chart %s change', async change => {
      useChartStore.setState({ activeChartIndex: 0, isReplayActive: false, savedLayoutId: 'layout-a',
        savedLayoutSource: 'server' });
      const chartId = useChartStore.getState().charts[0].id;
      const widget = { activeChart: () => ({}) } as IChartingLibraryWidget;
      pineStudyBridge.setWidget(widget, chartId);
      usePineStore.setState({ activeChartId: chartId, activeIndicators: [] });
      vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
        { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
      ]);
      const allocate = vi.spyOn(pineStudyBridge, 'allocateStudySlot');
      let resolve!: (value: unknown) => void;
      execution.run.mockReset().mockImplementation(() => new Promise(r => { resolve = r; }));
      const id = usePineStore.getState().activeTabId;
      const pending = usePineStore.getState().compileAndAddToChart(id, undefined, undefined, undefined,
        'indicator("test")\nplot(close)', 'test');
      await vi.waitFor(() => expect(execution.run).toHaveBeenCalled());
      const valid = execution.run.mock.calls[0][2] as () => boolean;
      expect(valid()).toBe(true);
      if (change === 'layout' || change === 'round-trip') useChartStore.setState({ savedLayoutId: 'layout-b' });
      if (change === 'source') useChartStore.setState({ savedLayoutSource: 'local' });
      if (change === 'revision') useChartStore.setState({ layoutRevision: useChartStore.getState().layoutRevision + 1 });
      if (change === 'round-trip') useChartStore.setState({ savedLayoutId: 'layout-a' });
      expect(valid()).toBe(false);
      resolve({ studies: [{ id, compiled: {}, result: {} }] });
      expect(await pending).toBe(false);
      expect(allocate).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    },
  );

  it('does not publish a late result into the newly active chart', async () => {
    useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
    const a = { activeChart: () => ({}) } as IChartingLibraryWidget;
    const b = { activeChart: () => ({}) } as IChartingLibraryWidget;
    const [chartA, chartB] = useChartStore.getState().charts;
    pineStudyBridge.setWidget(a, chartA.id);
    vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
      { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ]);
    const allocate = vi.spyOn(pineStudyBridge, 'allocateStudySlot');
    let resolve!: (value: unknown) => void;
    execution.run.mockImplementation(() => new Promise(r => { resolve = r; }));
    const pending = usePineStore.getState().compileAndAddToChart(undefined, undefined, undefined, undefined,
      'indicator("test")\nplot(close)', 'test');
    await vi.waitFor(() => expect(execution.run).toHaveBeenCalled());
    execution.invalidate.mockClear();
    useChartStore.setState({ activeChartIndex: 1 });
    expect(execution.invalidate.mock.calls).toEqual([[chartA.id]]);
    pineStudyBridge.setWidget(b, chartB.id);
    resolve({ studies: [{ id: usePineStore.getState().activeTabId, compiled: {}, result: {} }] });
    expect(await pending).toBe(false);
    expect(allocate).not.toHaveBeenCalled();
    expect(pineStudyBridge.getPlotSnapshots(chartB.id)).toEqual([]);
    vi.restoreAllMocks();
  });

  it('keeps indicator inputs, styles and removal scoped to the focused chart', async () => {
    useChartStore.setState({ activeChartIndex: 0 });
    const [chartA, chartB] = useChartStore.getState().charts;
    const indicator = { scriptId: 'shared', title: 'A', version: 5, code: 'indicator("A")',
      overlay: true, visible: false, inputsMeta: [], inputValues: { length: 7 }, plotsMeta: [],
      styleOverrides: { plot: { color: 'red' } }, drawingsCount: 0 };
    usePineStore.setState({ activeIndicators: [indicator], indicatorsByChart: {}, activeChartId: chartA.id });
    useChartStore.setState({ activeChartIndex: 1 });
    expect(usePineStore.getState().activeIndicators).toEqual([]);
    usePineStore.setState({ activeIndicators: [{ ...indicator, title: 'B', inputValues: { length: 20 },
      styleOverrides: { plot: { color: 'blue' } } }] });
    useChartStore.setState({ activeChartIndex: 0 });
    expect(usePineStore.getState().activeIndicators[0]).toEqual(indicator);
    usePineStore.getState().removeActiveIndicator('shared');
    useChartStore.setState({ activeChartIndex: 1 });
    expect(usePineStore.getState().activeIndicators[0]).toMatchObject({ title: 'B', inputValues: { length: 20 },
      styleOverrides: { plot: { color: 'blue' } } });
    expect(usePineStore.getState().activeChartId).toBe(chartB.id);
  });

  it('cancels a study whose chart loses focus while entity creation is pending', async () => {
    useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
    const [chartA, chartB] = useChartStore.getState().charts;
    let resolve!: (id: string) => void;
    const oldChart = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    const a = { activeChart: () => oldChart } as IChartingLibraryWidget;
    const b = { activeChart: () => ({ removeEntity: vi.fn() }) } as IChartingLibraryWidget;
    pineStudyBridge.setWidget(a, chartA.id);
    usePineStore.setState({ activeChartId: chartA.id, activeIndicators: [] });
    vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
      { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ]);
    execution.run.mockReset().mockImplementation(async (_context, _bars, _valid, _chartId) => ({
      id: 'batch', studies: [{ id: usePineStore.getState().activeTabId,
        compiled: { diagnostics: [], plots: [{ id: 'p', type: 'line' }], hlines: [], overlay: true },
        result: { plotsData: { p: [1] } }, inputs: {} }],
    }));
    const id = usePineStore.getState().activeTabId;
    const pending = usePineStore.getState().compileAndAddToChart(id, undefined, undefined, undefined,
      'indicator("test")\nplot(close)', 'test');
    await vi.waitFor(() => expect(oldChart.createStudy).toHaveBeenCalled());
    useChartStore.setState({ activeChartIndex: 1 });
    pineStudyBridge.setWidget(b, chartB.id);
    resolve('late');
    expect(await pending).toBe(false);
    expect(oldChart.removeEntity).toHaveBeenCalledWith('late');
    expect(pineStudyBridge.getStudyEntityId(chartA.id, id)).toBeNull();
    vi.restoreAllMocks();
  });

  it('does not invalidate the active run when another chart is released', async () => {
    useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
    const [chartA, chartB] = useChartStore.getState().charts;
    const a = { activeChart: () => ({}) } as IChartingLibraryWidget;
    const b = { activeChart: () => ({}) } as IChartingLibraryWidget;
    pineStudyBridge.setWidget(b, chartB.id);
    pineStudyBridge.setWidget(a, chartA.id);
    usePineStore.setState({ activeChartId: chartA.id, activeIndicators: [] });
    vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
      { time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ]);
    let resolve!: (value: unknown) => void;
    execution.run.mockReset().mockImplementation(() => new Promise(r => { resolve = r; }));
    const pending = usePineStore.getState().compileAndAddToChart(undefined, undefined, undefined, undefined,
      'indicator("test")\nplot(close)', 'test');
    await vi.waitFor(() => expect(execution.run).toHaveBeenCalled());
    const isCurrent = execution.run.mock.calls[0][2] as () => boolean;
    expect(isCurrent()).toBe(true);
    pineStudyBridge.releaseChart(chartB.id, b);
    expect(isCurrent()).toBe(true);
    resolve({ studies: [] });
    expect(await pending).toBe(false);
    vi.restoreAllMocks();
  });

  it('starts a replacement generation without waiting for an obsolete queue drain', async () => {
    useChartStore.setState({ activeChartIndex: 0, isReplayActive: false });
    const chartId = useChartStore.getState().charts[0].id;
    const widget = { activeChart: () => ({}) } as IChartingLibraryWidget;
    pineStudyBridge.setWidget(widget, chartId);
    usePineStore.setState({ activeChartId: chartId, activeIndicators: [{ scriptId: 'queued', title: 'test',
      version: 5, code: 'indicator("test")', overlay: true, visible: true, inputsMeta: [], inputValues: {},
      plotsMeta: [], styleOverrides: {}, drawingsCount: 0 }] });
    vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
      { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ]);
    const resolvers: Array<(value: unknown) => void> = [];
    execution.run.mockReset().mockImplementation(() => new Promise(r => resolvers.push(r)));
    const first = usePineStore.getState().recalculateAllActiveIndicators();
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    pineStudyBridge.setWidget({ activeChart: () => ({}) } as IChartingLibraryWidget, chartId);
    const second = usePineStore.getState().recalculateAllActiveIndicators();
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]({ studies: [] });
    await first;
    resolvers[1]({ studies: [] });
    await second;
    vi.restoreAllMocks();
  });

});
