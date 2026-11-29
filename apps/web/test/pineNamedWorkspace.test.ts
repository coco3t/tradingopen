import { describe, expect, it, vi } from 'vitest';
import type { IChartingLibraryWidget } from 'charting_library';

const execution = vi.hoisted(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  return { run: vi.fn(), invalidate: vi.fn(), storage };
});
vi.mock('../src/services/pineExecutionClient', () => ({
  executePineBatch: execution.run, invalidatePineWorkerContext: execution.invalidate, profilePine: vi.fn(),
}));
import { pineStudyBridge } from '../src/chart/pine-study-bridge';
import { CryptoDatafeed } from '../src/chart/crypto-datafeed';
import { useChartStore } from '../src/stores/chartStore';
import { exportPineWorkspace, importPineWorkspace, usePineStore } from '../src/stores/pineStore';
import { RUST_MACD_PERIOD_INPUT_STUDY_CODE, RUST_MACD_STUDY_CODE } from '../src/chart/rust-macd-study';

const indicator = (title: string, visible: boolean, length: number, color: string) => ({
  scriptId: 'shared', title, version: 5, code: `indicator("${title}")`, overlay: true, visible,
  inputsMeta: [], inputValues: { length }, plotsMeta: [], styleOverrides: { p: { color } }, drawingsCount: 0,
});

describe('named Pine workspace', () => {
  it('persists built-in identity, upgrades legacy MACD layouts and preserves ordinary identical Pine code', () => {
    const [chart] = useChartStore.getState().charts;
    const legacyStyles = { plot_1: { color: '#ff9800' } };
    const legacyMacd = {
      scriptId: 'builtin_macd_old_instance', title: 'MACD', version: 5, code: RUST_MACD_PERIOD_INPUT_STUDY_CODE,
      overlay: false, visible: true, inputValues: { fastLength: 7, slowLength: 31, signalLength: 5 }, styleOverrides: legacyStyles,
    };
    const copiedPine = {
      scriptId: 'pine_tab_custom_copy', title: 'MACD', version: 5, code: RUST_MACD_STUDY_CODE,
      overlay: false, visible: true, inputValues: { source: 'hlcc4' }, styleOverrides: {},
    };
    expect(importPineWorkspace({ version: 1, indicatorsByChart: { [chart.id]: [legacyMacd, copiedPine] } })).toBe(true);

    const restored = usePineStore.getState().activeIndicators;
    expect(restored[0]).toMatchObject({
      scriptId: legacyMacd.scriptId, builtinStudy: 'macd', code: RUST_MACD_STUDY_CODE,
      inputValues: legacyMacd.inputValues, styleOverrides: legacyStyles,
    });
    expect(restored[1].builtinStudy).toBeUndefined();
    expect(restored[1].code).toBe(RUST_MACD_STUDY_CODE);

    const snapshot = exportPineWorkspace();
    expect(snapshot.indicatorsByChart[chart.id][0]).toMatchObject({ builtinStudy: 'macd', inputValues: legacyMacd.inputValues, styleOverrides: legacyStyles });
    expect(snapshot.indicatorsByChart[chart.id][1].builtinStudy).toBeUndefined();
    expect(importPineWorkspace(snapshot)).toBe(true);
    expect(usePineStore.getState().activeIndicators[0].builtinStudy).toBe('macd');
    expect(usePineStore.getState().activeIndicators[0].inputValues).toEqual(legacyMacd.inputValues);
  });

  it('round trips each chart, detaches snapshots and preserves existing state for old or invalid layouts', () => {
    const [a, b] = useChartStore.getState().charts;
    usePineStore.setState({ activeChartId: a.id, activeIndicators: [indicator('A', true, 7, 'red')],
      indicatorsByChart: { [b.id]: [indicator('B', false, 20, 'blue')] } });
    const snapshot = exportPineWorkspace();
    usePineStore.getState().activeIndicators[0].inputValues.length = 99;
    expect(snapshot.indicatorsByChart[a.id][0].inputValues.length).toBe(7);
    expect(importPineWorkspace(undefined)).toBe(false);
    expect(importPineWorkspace({ version: 1, indicatorsByChart: { [a.id]: [{}] } })).toBe(false);
    expect(usePineStore.getState().activeIndicators[0].inputValues.length).toBe(99);
    const clear = vi.spyOn(pineStudyBridge, 'clearStudyForChart');
    expect(importPineWorkspace(snapshot)).toBe(true);
    expect(clear).toHaveBeenCalledWith(a.id, 'shared', true);
    expect(clear).toHaveBeenCalledWith(b.id, 'shared', true);
    expect(usePineStore.getState().activeIndicators[0]).toMatchObject({ title: 'A', inputValues: { length: 7 }, visible: true });
    expect(usePineStore.getState().indicatorsByChart[b.id][0]).toMatchObject({ title: 'B', visible: false,
      inputValues: { length: 20 }, styleOverrides: { p: { color: 'blue' } } });
    const stored = JSON.parse(execution.storage.get('tradingopen_pine_workspace_v1')!);
    expect(stored.indicatorsByChart[b.id][0].visible).toBe(false);
    clear.mockRestore();
  });

  it('rejects a worker response started before restoring a workspace on the same chart', async () => {
    const id = useChartStore.getState().charts[0].id;
    pineStudyBridge.setWidget({ activeChart: () => ({}) } as IChartingLibraryWidget, id);
    vi.spyOn(CryptoDatafeed, 'getLoadedBars').mockReturnValue([
      { time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ]);
    const allocate = vi.spyOn(pineStudyBridge, 'allocateStudySlot');
    let resolve!: (value: unknown) => void;
    execution.run.mockImplementation(() => new Promise(r => { resolve = r; }));
    const pending = usePineStore.getState().compileAndAddToChart('late', undefined, undefined, undefined,
      'indicator("late")\nplot(close)', 'late');
    await vi.waitFor(() => expect(execution.run).toHaveBeenCalled());
    expect(importPineWorkspace({ version: 1, indicatorsByChart: { [id]: [] } })).toBe(true);
    resolve({ studies: [{ id: 'late', compiled: {}, result: {} }] });
    expect(await pending).toBe(false);
    expect(allocate).not.toHaveBeenCalled();
    expect(usePineStore.getState().activeIndicators).toEqual([]);
    vi.restoreAllMocks();
  });
});
