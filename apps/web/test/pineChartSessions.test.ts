import { describe, expect, it, vi } from 'vitest';
import type { IChartingLibraryWidget } from 'charting_library';
import { PineStudyBridge } from '../src/chart/pine-study-bridge';
import { PineEngine } from '@tradingopen/pine-engine';
import { OFFICIAL_TEMPLATES } from '../src/services/templates';

function widget(chart: object): IChartingLibraryWidget {
  return { activeChart: () => chart } as IChartingLibraryWidget;
}

function writePlot(bridge: PineStudyBridge, value: number) {
  const slot = bridge.allocateStudySlot('same-script', 'overlay', { lines: 1, candles: 0, bars: 0 });
  bridge.setPinePlotSeries(slot, [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }],
    [{ values: [value] }], [], [], []);
  return slot;
}

describe('Pine chart sessions', () => {
  it('resolves the actual RSI fill and keeps it isolated per chart', async () => {
    const code = OFFICIAL_TEMPLATES.find(t => t.id === 'tpl_rsi')!.code;
    const bars = Array.from({ length: 30 }, (_, i) => ({ time: (i + 1) * 60000, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1 }));
    const compiled = PineEngine.compile(code);
    const result = await PineEngine.execute(code, bars);
    const bridge = new PineStudyBridge();
    const a = vi.fn(), b = vi.fn();
    bridge.subscribeLabelChanges(a, 'a'); bridge.subscribeLabelChanges(b, 'b');
    bridge.setWidget(widget({ removeEntity: vi.fn() }), 'a');
    await bridge.syncPineDrawingsForScript('rsi', result.drawings.commands, bars, [], undefined,
      compiled.fills, result.plotsData, result.hlines);
    await Promise.resolve();
    const fill = a.mock.lastCall![0].fills[0];
    expect(fill).toMatchObject({ scriptId: 'rsi', hlinePrice1: 70, hlinePrice2: 30 });
    expect(fill.colors.some(Boolean)).toBe(true);
    expect(b.mock.lastCall![0].fills).toEqual([]);
    await bridge.syncPineDrawingsForScript('unresolved', [], bars, [], undefined,
      [{ id: 'unknown', plot1: 'missing', plot2: 'also_missing', color: 'red' }], result.plotsData, result.hlines);
    await Promise.resolve();
    expect(a.mock.lastCall![0].fills.map((item: { scriptId: string }) => item.scriptId)).toEqual(['rsi']);
    bridge.clearStudyForChart('a', 'rsi', false);
    await Promise.resolve();
    expect(a.mock.lastCall![0].fills).toEqual([]);
  });

  it('commits staged plots only for the still-current creation', async () => {
    const bridge = new PineStudyBridge();
    let resolve!: (id: string) => void;
    const chart = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    bridge.setWidget(widget(chart), 'a');
    const slot = bridge.allocateStudySlot('same-script', 'overlay', { lines: 1, candles: 0, bars: 0 });
    let valid = true;
    const commit = vi.fn(() => bridge.setPinePlotSeries(slot,
      [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }], [{ values: [42] }], [], [], []));
    const pending = bridge.applyStudyToChart('same-script', slot, {}, () => valid, commit);
    await vi.waitFor(() => expect(chart.createStudy).toHaveBeenCalled());
    expect(bridge.getPlotSnapshots('a')).toEqual([]);
    valid = false;
    resolve('stale');
    expect(await pending).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    expect(bridge.getPlotSnapshots('a')).toEqual([]);
    expect(chart.removeEntity).toHaveBeenCalledWith('stale');
  });

  it('refreshes a new study after committing staged plots', async () => {
    const bridge = new PineStudyBridge();
    const setInputValues = vi.fn();
    const chart = { createStudy: vi.fn(async () => 'new'), getStudyById: vi.fn(() => ({ setInputValues })), removeEntity: vi.fn() };
    bridge.setWidget(widget(chart), 'a');
    const slot = bridge.allocateStudySlot('same-script', 'overlay', { lines: 1, candles: 0, bars: 0 });
    const commit = vi.fn(() => bridge.setPinePlotSeries(slot,
      [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }], [{ values: [42] }], [], [], []));
    expect(await bridge.applyStudyToChart('same-script', slot, {}, () => true, commit)).toBe('new');
    expect(commit).toHaveBeenCalledOnce();
    expect(setInputValues).toHaveBeenCalledOnce();
    expect(bridge.getPlotSnapshots('a')[0].lineSeries[0].values).toEqual([42]);
  });
  it('restores the last plot when refresh and replacement both fail', async () => {
    const bridge = new PineStudyBridge();
    const setInputValues = vi.fn();
    const chart = { createStudy: vi.fn().mockResolvedValueOnce('first').mockRejectedValueOnce(new Error('creation failed')),
      getStudyById: vi.fn(() => ({ setInputValues, applyOverrides: vi.fn() })), removeEntity: vi.fn() };
    bridge.setWidget(widget(chart), 'a');
    const slot = bridge.allocateStudySlot('same-script', 'overlay', { lines: 1, candles: 0, bars: 0 });
    const commit = (value: number) => () => bridge.setPinePlotSeries(slot,
      [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }], [{ values: [value] }], [], [], []);
    await bridge.applyStudyToChart('same-script', slot, {}, () => true, commit(10));
    expect((bridge as any).session.pinePlotTimeMap.get(slot.slotKey).has(1000)).toBe(true);
    setInputValues.mockImplementation(() => { throw new Error('refresh failed'); });
    await expect(bridge.applyStudyToChart('same-script', slot, {}, () => true, commit(20))).rejects.toThrow('creation failed');
    expect(bridge.getPlotSnapshots('a')[0].lineSeries[0].values).toEqual([10]);
  });
  it('reports adapter lifetimes without treating focus or stale disposal as a lifetime change', () => {
    const bridge = new PineStudyBridge();
    const events = vi.fn();
    const unsubscribe = bridge.subscribeChartLifecycle(events);
    const a = widget({}), b = widget({}), replacement = widget({});
    bridge.setWidget(a, 'a');
    bridge.setWidget(b, 'b');
    bridge.setWidget(a, 'a');
    bridge.setWidget(replacement, 'a');
    bridge.releaseChart('a', a);
    bridge.releaseChart('a', replacement);
    expect(events.mock.calls).toEqual([['a', 'registered'], ['b', 'registered'], ['a', 'registered'], ['a', 'released']]);
    unsubscribe();
    bridge.releaseChart('b', b);
    expect(events).toHaveBeenCalledTimes(4);
  });

  it('routes plots, drawing payloads and tables to their owning chart, even across queued focus changes', async () => {
    const bridge = new PineStudyBridge();
    const a = widget({ removeEntity: vi.fn() });
    const b = widget({ removeEntity: vi.fn() });
    const plotsA = vi.fn(), plotsB = vi.fn(), labelsA = vi.fn(), labelsB = vi.fn(), tablesA = vi.fn(), tablesB = vi.fn();
    bridge.subscribePlotChanges(plotsA, 'a'); bridge.subscribePlotChanges(plotsB, 'b');
    bridge.subscribeLabelChanges(labelsA, 'a'); bridge.subscribeLabelChanges(labelsB, 'b');
    bridge.subscribeTableChanges(tablesA, 'a'); bridge.subscribeTableChanges(tablesB, 'b');
    bridge.setWidget(a, 'a');
    writePlot(bridge, 10);
    await bridge.syncPineDrawingsForScript('same-script', [
      { type: 'line', x1: 0, y1: 10, x2: 1, y2: 11 },
      { type: 'table', tableData: { position: 'top_right', cells: [['A']] } },
    ] as any);
    bridge.setWidget(b, 'b');
    writePlot(bridge, 20);
    await bridge.syncPineDrawingsForScript('same-script', [
      { type: 'line', x1: 0, y1: 20, x2: 1, y2: 21 },
      { type: 'table', tableData: { position: 'top_right', cells: [['B']] } },
    ] as any);
    await Promise.resolve();
    expect(plotsA.mock.lastCall![0][0].lineSeries[0].values).toEqual([10]);
    expect(plotsB.mock.lastCall![0][0].lineSeries[0].values).toEqual([20]);
    expect(labelsA.mock.lastCall![0].lines[0].y1).toBe(10);
    expect(labelsB.mock.lastCall![0].lines[0].y1).toBe(20);
    expect(tablesA.mock.lastCall![0].cells).toEqual([['A']]);
    expect(tablesB.mock.lastCall![0].cells).toEqual([['B']]);
    bridge.setWidget(a, 'a');
    expect(bridge.getPlotSnapshots()[0].lineSeries[0].values).toEqual([10]);
  });

  it('keeps an in-flight study on its original chart when focus changes', async () => {
    const bridge = new PineStudyBridge();
    let resolve!: (id: string) => void;
    const chartA = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    const a = widget(chartA), b = widget({ removeEntity: vi.fn() });
    bridge.setWidget(a, 'a');
    const slot = writePlot(bridge, 1);
    const pending = bridge.applyStudyToChart('same-script', slot);
    await vi.waitFor(() => expect(chartA.createStudy).toHaveBeenCalled());
    bridge.setWidget(b, 'b');
    resolve('late');
    expect(await pending).toBe('late');
    expect(bridge.getStudyEntityId('a', 'same-script')).toBe('late');
    expect(chartA.removeEntity).not.toHaveBeenCalled();
    const replacement = widget({ removeEntity: vi.fn() });
    bridge.setWidget(replacement, 'a');
    bridge.releaseChart('a', a);
    expect(bridge.getWidget()).toBe(replacement);
    expect(bridge.getPlotSnapshots('a')).toHaveLength(1);
  });

  it('isolates interleaved creation and ignores results from a destroyed and rebuilt chart', async () => {
    const bridge = new PineStudyBridge();
    let resolveA!: (id: string) => void, resolveB!: (id: string) => void;
    const chartA = { createStudy: vi.fn(() => new Promise<string>(r => { resolveA = r; })), removeEntity: vi.fn() };
    const chartB = { createStudy: vi.fn(() => new Promise<string>(r => { resolveB = r; })), removeEntity: vi.fn() };
    const a = widget(chartA), b = widget(chartB);
    bridge.setWidget(a, 'a');
    const slotA = writePlot(bridge, 1);
    const pendingA = bridge.applyStudyToChart('same-script', slotA);
    await vi.waitFor(() => expect(chartA.createStudy).toHaveBeenCalled());
    bridge.setWidget(b, 'b');
    const slotB = writePlot(bridge, 2);
    const pendingB = bridge.applyStudyToChart('same-script', slotB);
    await vi.waitFor(() => expect(chartB.createStudy).toHaveBeenCalled());
    bridge.releaseChart('a', a);
    const replacementChart = { createStudy: vi.fn(async () => 'new-a'), removeEntity: vi.fn() };
    const replacement = widget(replacementChart);
    bridge.setWidget(replacement, 'a');
    const newSlot = writePlot(bridge, 3);
    expect(await bridge.applyStudyToChart('same-script', newSlot)).toBe('new-a');
    resolveB('b'); resolveA('old-a');
    expect(await pendingB).toBe('b');
    expect(await pendingA).toBeNull();
    expect(chartA.removeEntity).toHaveBeenCalledWith('old-a');
    expect(replacementChart.removeEntity).not.toHaveBeenCalled();
    expect(bridge.getStudyEntityId('a', 'same-script')).toBe('new-a');
    expect(bridge.getStudyEntityId('b', 'same-script')).toBe('b');
  });

  it('invalidates a pending study on removal without affecting another chart', async () => {
    const bridge = new PineStudyBridge();
    let resolve!: (id: string) => void;
    const chart = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    bridge.setWidget(widget(chart), 'a');
    const slot = writePlot(bridge, 1);
    const pending = bridge.applyStudyToChart('same-script', slot);
    await vi.waitFor(() => expect(chart.createStudy).toHaveBeenCalled());
    bridge.clearStudyForChart('a', 'same-script', true);
    resolve('late');
    expect(await pending).toBeNull();
    expect(chart.removeEntity).toHaveBeenCalledWith('late');
  });


  it('reads tables by chart and discards a destroyed chart before the same ID is rebuilt', async () => {
    const bridge = new PineStudyBridge();
    const a = widget({ removeEntity: vi.fn() }), b = widget({ removeEntity: vi.fn() });
    bridge.setWidget(a, 'a');
    await bridge.syncPineDrawingsForScript('same-script', [{ type: 'table', tableData: { position: 'top_right', cells: [['A']] } }] as any);
    bridge.setWidget(b, 'b');
    await bridge.syncPineDrawingsForScript('same-script', [{ type: 'table', tableData: { position: 'top_right', cells: [['B']] } }] as any);
    expect(bridge.getTableModel('a')?.cells).toEqual([['A']]);
    expect(bridge.getTableModel('b')?.cells).toEqual([['B']]);
    expect(bridge.getTableModel('missing')).toBeNull();
    bridge.releaseChart('a', a);
    expect(bridge.getTableModel('a')).toBeNull();
    bridge.setWidget(widget({ removeEntity: vi.fn() }), 'a');
    expect(bridge.getTableModel('a')).toBeNull();
    expect(bridge.getTableModel('b')?.cells).toEqual([['B']]);
  });

  it('rejects an old result even when the same adapter object is registered again', async () => {
    const bridge = new PineStudyBridge();
    let resolve!: (id: string) => void;
    const chart = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    const a = widget(chart);
    bridge.setWidget(a, 'a');
    const pending = bridge.applyStudyToChart('same-script', writePlot(bridge, 1));
    await vi.waitFor(() => expect(chart.createStudy).toHaveBeenCalled());
    bridge.releaseChart('a', a);
    bridge.setWidget(a, 'a');
    writePlot(bridge, 2);
    resolve('old');
    expect(await pending).toBeNull();
    expect(chart.removeEntity).not.toHaveBeenCalled();
    expect(bridge.getStudyEntityId('a', 'same-script')).toBeNull();
  });


  it('does not deliver queued table notifications from a destroyed lifetime to its replacement', async () => {
    const bridge = new PineStudyBridge();
    const observed = vi.fn();
    bridge.subscribeTableChanges(observed, 'a');
    const old = widget({ removeEntity: vi.fn() });
    bridge.setWidget(old, 'a');
    void bridge.syncPineDrawingsForScript('same-script', [{ type: 'table', tableData: { position: 'top_right', cells: [['old']] } }] as any);
    bridge.releaseChart('a', old);
    bridge.setWidget(widget({ removeEntity: vi.fn() }), 'a');
    await Promise.resolve();
    expect(observed.mock.calls.some(([table]) => table?.cells?.[0]?.[0] === 'old')).toBe(false);
    expect(observed.mock.lastCall?.[0]).toBeNull();
  });


  it('does not remove a replacement entity when a reused chart returns the same ID', async () => {
    const bridge = new PineStudyBridge();
    let resolveOld!: (id: string) => void;
    const chart = {
      createStudy: vi.fn().mockImplementationOnce(() => new Promise<string>(r => { resolveOld = r; }))
        .mockImplementationOnce(async () => 'reused-id'),
      removeEntity: vi.fn(),
    };
    const adapter = widget(chart);
    bridge.setWidget(adapter, 'a');
    const old = bridge.applyStudyToChart('same-script', writePlot(bridge, 1));
    await vi.waitFor(() => expect(chart.createStudy).toHaveBeenCalledTimes(1));
    bridge.releaseChart('a', adapter);
    bridge.setWidget(adapter, 'a');
    expect(await bridge.applyStudyToChart('same-script', writePlot(bridge, 2))).toBe('reused-id');
    resolveOld('reused-id');
    expect(await old).toBeNull();
    expect(chart.removeEntity).not.toHaveBeenCalled();
    expect(bridge.getStudyEntityId('a', 'same-script')).toBe('reused-id');
  });




  it('isolates explicit chart sessions through interleaved asynchronous study creation', async () => {
    const bridge = new PineStudyBridge();
    let resolveA!: (id: string) => void, resolveB!: (id: string) => void;
    const chartA = { createStudy: vi.fn(() => new Promise<string>(r => { resolveA = r; })), removeEntity: vi.fn() };
    const chartB = { createStudy: vi.fn(() => new Promise<string>(r => { resolveB = r; })), removeEntity: vi.fn() };
    bridge.setWidget(widget(chartA), 'a'); const a = bridge.forChart('a')!;
    bridge.setWidget(widget(chartB), 'b'); const b = bridge.forChart('b')!;
    const bars = [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }];
    const slotA = a.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    const slotB = b.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    a.setPinePlotSeries(slotA, bars, [{ values: [10] }], [], [], []);
    b.setPinePlotSeries(slotB, bars, [{ values: [20] }], [], [], []);
    expect(() => a.setPinePlotSeries(slotB, bars, [{ values: [99] }], [], [], [])).toThrow('another chart session');
    const aLabels = vi.fn(), bLabels = vi.fn(), focusLabels = vi.fn();
    bridge.subscribeLabelChanges(aLabels, 'a'); bridge.subscribeLabelChanges(bLabels, 'b');
    bridge.subscribeLabelChanges(focusLabels);
    await a.syncPineDrawingsForScript('shared', [{ type: 'line', x1: 0, y1: 10, x2: 1, y2: 11 },
      { type: 'table', tableData: { position: 'top_right', cells: [['A']] } }] as any, bars);
    await b.syncPineDrawingsForScript('shared', [{ type: 'line', x1: 0, y1: 20, x2: 1, y2: 21 },
      { type: 'table', tableData: { position: 'top_right', cells: [['B']] } }] as any, bars);
    const pendingA = a.applyStudyToChart('shared', slotA), pendingB = b.applyStudyToChart('shared', slotB);
    await vi.waitFor(() => { expect(chartA.createStudy).toHaveBeenCalled(); expect(chartB.createStudy).toHaveBeenCalled(); });
    expect(bridge.getChartId()).toBe('b');
    resolveB('b-study'); resolveA('a-study');
    expect(await pendingA).toBe('a-study'); expect(await pendingB).toBe('b-study');
    expect(bridge.getStudyEntityId('a', 'shared')).toBe('a-study');
    expect(bridge.getStudyEntityId('b', 'shared')).toBe('b-study');
    expect(aLabels.mock.lastCall![0].lines[0].y1).toBe(10);
    expect(bLabels.mock.lastCall![0].lines[0].y1).toBe(20);
    expect(focusLabels.mock.lastCall![0].lines[0].y1).toBe(20);
    expect(bridge.getTableModel('a')?.cells).toEqual([['A']]);
    expect(bridge.getTableModel('b')?.cells).toEqual([['B']]);
    expect(bridge.getPlotSnapshots('a')[0].lineSeries[0].values).toEqual([10]);
    expect(bridge.getPlotSnapshots('b')[0].lineSeries[0].values).toEqual([20]);
  });

  it('preserves a reentrant focus change during a scoped entity removal', async () => {
    const bridge = new PineStudyBridge();
    const c = widget({ removeEntity: vi.fn() });
    const chartA = { createStudy: vi.fn(async () => 'a-study'), removeEntity: vi.fn(() => bridge.setWidget(c, 'c')) };
    bridge.setWidget(widget(chartA), 'a'); const a = bridge.forChart('a')!;
    const slot = a.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    await a.applyStudyToChart('shared', slot);
    bridge.setWidget(widget({ removeEntity: vi.fn() }), 'b');
    a.removeStudyFromChart('shared');
    expect(bridge.getChartId()).toBe('c');
    expect(bridge.getStudyEntityId('a', 'shared')).toBeNull();
  });

  it('rejects a chart handle from a previous registration', async () => {
    const bridge = new PineStudyBridge();
    let resolve!: (id: string) => void;
    const oldChart = { createStudy: vi.fn(() => new Promise<string>(r => { resolve = r; })), removeEntity: vi.fn() };
    const old = widget(oldChart); bridge.setWidget(old, 'a'); const handle = bridge.forChart('a')!;
    const slot = handle.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    const pending = handle.applyStudyToChart('shared', slot);
    await vi.waitFor(() => expect(oldChart.createStudy).toHaveBeenCalled());
    bridge.releaseChart('a', old);
    const replacement = { createStudy: vi.fn(async () => 'same-id'), removeEntity: vi.fn() };
    bridge.setWidget(widget(replacement), 'a'); const newer = bridge.forChart('a')!;
    const newSlot = newer.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    expect(await newer.applyStudyToChart('shared', newSlot)).toBe('same-id');
    expect(() => handle.removeStudyFromChart('shared')).toThrow('no longer registered');
    resolve('same-id'); expect(await pending).toBeNull();
    expect(oldChart.removeEntity).toHaveBeenCalledWith('same-id');
    expect(replacement.removeEntity).not.toHaveBeenCalled();
  });

  it('routes TradingView plot lookup to the owning session for identical script IDs', () => {
    const bridge = new PineStudyBridge();
    const bars = [{ time: 1000, open: 1, high: 1, low: 1, close: 1, volume: 1 }];
    bridge.setWidget(widget({}), 'a'); const a = bridge.forChart('a')!;
    bridge.setWidget(widget({}), 'b'); const b = bridge.forChart('b')!;
    const slotA = a.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    const slotB = b.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    a.setPinePlotSeries(slotA, bars, [{ values: [10] }], [], [], []);
    b.setPinePlotSeries(slotB, bars, [{ values: [20] }], [], [], []);
    expect(() => a.setPinePlotSeries(slotB, bars, [{ values: [99] }], [], [], [])).toThrow('another chart session');
    expect(slotA.slotKey).not.toBe(slotB.slotKey);
    const indicator: any = bridge.getCustomIndicators({ Std: { time: () => 1000 } }).find(item => item.name === slotA.indicatorName);
    const instance = new indicator.constructor();
    expect(instance.main({}, () => slotA.slotKey)[0]).toBe(10);
    expect(instance.main({}, () => slotB.slotKey)[0]).toBe(20);
  });


  it('uses increasing refresh revisions across newly created session views', async () => {
    const bridge = new PineStudyBridge();
    const setInputValues = vi.fn();
    const chart = {
      createStudy: vi.fn(async () => 'study'),
      getStudyById: vi.fn(() => ({ setInputValues, applyOverrides: vi.fn() })),
      removeEntity: vi.fn(),
    };
    bridge.setWidget(widget(chart), 'a');
    const slot = bridge.forChart('a')!.allocateStudySlot('shared', 'overlay', { lines: 1, candles: 0, bars: 0 });
    await bridge.forChart('a')!.applyStudyToChart('shared', slot);
    await bridge.forChart('a')!.applyStudyToChart('shared', slot);
    await bridge.forChart('a')!.applyStudyToChart('shared', slot);
    await bridge.forChart('a')!.applyStudyToChart('shared', slot);
    const revisions = setInputValues.mock.calls.map(([inputs]) => inputs[0].value);
    expect(revisions).toHaveLength(3);
    expect(revisions[0]).toBeGreaterThan(chart.createStudy.mock.calls[0][3].pine_revision);
    expect(revisions[1]).toBeGreaterThan(revisions[0]);
    expect(revisions[2]).toBeGreaterThan(revisions[1]);
  });

});
