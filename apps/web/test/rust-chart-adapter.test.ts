import { describe, expect, it, vi } from 'vitest';
import type { WasmChart } from '../src/wasm/rust_charts/rust_charts.js';

const pine = vi.hoisted(() => ({ state: {} as any }));
vi.mock('../src/stores/pineStore', () => ({
  usePineStore: { getState: () => pine.state },
  updatePineChartStudyInputs: (...args: any[]) => pine.state.updateChartInputs(...args),
  validatePineInputs: (defs: any[], values: Record<string, unknown>) => {
    for (const [id, value] of Object.entries(values)) {
      const def = defs.find(item => item.id === id);
      const numeric = def?.type === 'integer' || def?.type === 'float';
      const invalidType = !def || (numeric
        ? typeof value !== 'number' || !Number.isFinite(value) || (def.type === 'integer' && !Number.isInteger(value))
        : typeof value !== (def.type === 'bool' ? 'boolean' : 'string'));
      const invalidRange = !!numeric && !!def && ((def.minval !== undefined && (value as number) < def.minval) || (def.maxval !== undefined && (value as number) > def.maxval));
      const invalidOption = !!def?.options && !def.options.includes(value);
      if (invalidType || invalidRange || invalidOption) throw new Error(`Invalid input ${id}`);
    }
  },
}));

import { createRustChartWidgetAdapter } from '../src/chart/rust-chart-adapter';

describe('Rust chart adapter viewport', () => {
  it('connects price-to-bar ratio and both lock APIs to the chart engine', () => {
    let ratio = Number.NaN;
    let locked = false;
    let allowLock = true;
    const setRatio = vi.fn((value: number) => { ratio = value; return true; });
    const setLock = vi.fn((value: boolean) => {
      if (value && !allowLock) return false;
      locked = value;
      return true;
    });
    const invalidate = vi.fn();
    const visibleRangeSet = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => ({
        get_price_to_bar_ratio: () => ratio, set_price_to_bar_ratio: setRatio,
        is_price_to_bar_ratio_locked: () => locked, set_price_to_bar_ratio_locked: setLock,
      }) as unknown as WasmChart,
      getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: invalidate, onVisibleRangeSet: visibleRangeSet,
    });
    const chart = widget.activeChart();
    const scale = chart.getPanes()[0].getMainSourcePriceScale();
    expect(chart.getPriceToBarRatio()).toBeNull();
    chart.setPriceToBarRatio(2);
    expect(setRatio).toHaveBeenCalledWith(2);
    expect(chart.getPriceToBarRatio()).toBe(2);
    expect(() => chart.setPriceToBarRatio(0)).toThrow(RangeError);
    expect(setRatio).toHaveBeenCalledTimes(1);
    chart.setPriceToBarRatioLocked(true);
    expect(scale.isLocked()).toBe(true);
    scale.setLocked(false);
    expect(chart.isPriceToBarRatioLocked()).toBe(false);
    allowLock = false;
    expect(() => scale.setLocked(true)).toThrow(/Unable/);
    expect(chart.isPriceToBarRatioLocked()).toBe(false);
    expect(visibleRangeSet).toHaveBeenCalledTimes(3);
    expect(invalidate).toHaveBeenCalledTimes(3);
    widget.dispose();
  });

  it('reads countdown action state from the chart and leaves failed actions unchanged', () => {
    let visible = true;
    const widget = createRustChartWidgetAdapter({
      getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn(),
      getCountdownVisible: () => visible,
      executeAction: action => {
        if (action !== 'showCountdown') throw new Error('unavailable');
        visible = !visible;
      },
    });
    const chart = widget.activeChart();
    expect(chart.getCheckableActionState('showCountdown')).toBe(true);
    chart.executeActionById('showCountdown');
    expect(chart.getCheckableActionState('showCountdown')).toBe(false);
    expect(() => chart.executeActionById('lineHide')).toThrow('unavailable');
    expect(chart.getCheckableActionState('lineHide')).toBe(false);
    widget.dispose();
  });

  it('resets only the time scale for timeScaleReset', () => {
    const resetView = vi.fn();
    const setBarSpacing = vi.fn(() => true);
    const setRightOffset = vi.fn(() => true);
    const invalidate = vi.fn();
    const visibleRangeSet = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => ({ reset_view: resetView, set_bar_spacing: setBarSpacing, set_right_offset: setRightOffset }) as unknown as WasmChart,
      getCanvas: () => null, getOverlayCanvas: () => null, getLinesStore: () => new Map(),
      onOverlayInvalidate: invalidate, onVisibleRangeSet: visibleRangeSet,
    });
    widget.activeChart().executeActionById('timeScaleReset');
    expect(resetView).not.toHaveBeenCalled();
    expect(setBarSpacing).toHaveBeenCalledWith(6);
    expect(setRightOffset).toHaveBeenCalledWith(10);
    expect(visibleRangeSet).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    widget.dispose();
  });

  it('applies countdown overrides through the chart action and preserves its state', () => {
    let visible = false;
    const executeAction = vi.fn((action: string) => {
      expect(action).toBe('showCountdown');
      visible = !visible;
    });
    const setChartType = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn(), setChartType,
      getCountdownVisible: () => visible, executeAction,
    });
    widget.applyOverrides({ 'mainSeriesProperties.showCountdown': true });
    expect(widget.activeChart().getCheckableActionState('showCountdown')).toBe(true);
    widget.applyOverrides({ 'mainSeriesProperties.showCountdown': true });
    expect(executeAction).toHaveBeenCalledTimes(1);
    expect(() => widget.applyOverrides({ 'mainSeriesProperties.style': 2, 'mainSeriesProperties.showCountdown': 'true' } as any)).toThrow(/boolean/);
    expect(setChartType).not.toHaveBeenCalled();
    widget.activeChart().executeActionById('showCountdown');
    expect(widget.activeChart().getCheckableActionState('showCountdown')).toBe(false);
    widget.dispose();
  });

  it('exposes supported display zones and emits only successful changes', () => {
    let zone: import('../src/chart/display-timezone').TimezoneSelection = 'Etc/UTC';
    const changed = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn(),
      getTimezone: () => zone, setTimezone: value => { zone = value; },
    });
    const api = widget.activeChart().getTimezoneApi();
    api.onTimezoneChanged().subscribe(null, changed);
    expect(api.availableTimezones().some(item => item.id === 'America/New_York')).toBe(true);
    api.setTimezone('America/New_York');
    expect(api.getTimezone().id).toBe('America/New_York');
    expect(changed).toHaveBeenCalledTimes(1);
    api.setTimezone('exchange');
    expect(api.getTimezone().id).toBe('exchange');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenLastCalledWith('exchange');
    api.setTimezone('exchange');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(() => api.setTimezone('invalid')).toThrow(/Unsupported/);
    zone = 'Asia/Shanghai';
    widget.notifyTimezoneChanged(zone);
    expect(changed).toHaveBeenLastCalledWith('Asia/Shanghai');
    widget.dispose();
    widget.notifyTimezoneChanged('Etc/UTC');
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('reports capability limitations and preserves fluent line compatibility', async () => {
    const lines = new Map();
    const widget = createRustChartWidgetAdapter({
      getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => lines, onOverlayInvalidate: vi.fn(),
    });
    const capabilities = widget.getCapabilities();
    expect(capabilities.studyListing.status).toBe('available');
    expect(capabilities.viewport.status).toBe('conditional');
    expect(capabilities.viewport.detail).toMatch(/not ready/i);
    expect(capabilities.symbol.status).toBe('unsupported');
    expect(capabilities.lineQuantity.status).toBe('conditional');
    expect(capabilities.lineBodyColors.status).toBe('conditional');
    const line = await widget.activeChart().createPositionLine();
    expect(line.setPrice(42).setText('position').setQuantity('2').setBodyBorderColor('red').setBodyBackgroundColor('blue')).toBe(line);
    expect([...lines.values()][0]).toMatchObject({ price: 42, text: 'position', quantity: '2', bodyBorderColor: 'red', bodyBackgroundColor: 'blue' });
    line.remove();
    expect(lines.size).toBe(0);
  });

  it('rejects unsupported overrides before applying any supported override', () => {
    const setChartType = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn(), setChartType,
    });
    expect(() => widget.applyOverrides({ 'mainSeriesProperties.style': 1, 'paneProperties.background': 'red' } as any)).toThrow(/Unsupported chart overrides/);
    expect(setChartType).not.toHaveBeenCalled();
    widget.applyOverrides({ 'mainSeriesProperties.style': 2 } as any);
    expect(setChartType).toHaveBeenCalledWith(2);
    expect(() => widget.activeChart().getStudyById('missing' as any)).toThrow(/Study not found/);
  });

  it('rejects relative modes when comparison series exist', () => {
    const setMode = vi.fn(() => true);
    const clearRange = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => ({ set_price_scale_mode: setMode, clear_extra_price_range: clearRange }) as unknown as WasmChart,
      getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn(), hasComparisons: () => true,
    });
    const scale = widget.activeChart().getPanes()[0].getMainSourcePriceScale();
    expect(() => scale.setMode(2)).toThrow(/comparison/i);
    expect(setMode).not.toHaveBeenCalled();
    expect(clearRange).not.toHaveBeenCalled();
    widget.dispose();
  });

  it('rejects invalid price scale modes before any chart mutation', () => {
    const setMode = vi.fn((_mode: number) => true);
    const clearRange = vi.fn();
    const invalidate = vi.fn();
    const changed = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => ({ set_price_scale_mode: setMode, clear_extra_price_range: clearRange }) as unknown as WasmChart,
      getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: invalidate, onPriceScaleModeChanged: changed,
    });
    const scale = widget.activeChart().getPanes()[0].getMainSourcePriceScale();
    for (const mode of [-1, 4, 2.5, NaN, Infinity, '2', null, undefined]) {
      expect(() => scale.setMode(mode as number)).toThrow(/unsupported scale mode/i);
    }
    expect(setMode).not.toHaveBeenCalled();
    expect(clearRange).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    scale.setMode(1);
    expect(clearRange).not.toHaveBeenCalled();
    scale.setMode(2);
    expect(clearRange).toHaveBeenCalledTimes(1);
    expect(setMode.mock.calls.map(call => call[0])).toEqual([1, 2]);
    widget.dispose();
  });

  it('uses logical spacing and sends changes only to active subscribers', async () => {
    let spacing = 6;
    let offset = 10;
    let range = { from: 100, to: 200 };
    const chart = {
      chart_bounds: () => new Float32Array([0, 0, 1600, 800, 2]),
      get_bar_spacing: () => spacing,
      set_bar_spacing: (value: number) => { spacing = value; return true; },
      get_right_offset: () => offset,
      set_right_offset: (value: number) => { offset = value; return true; },
      has_visible_data: () => true, visible_from_time: () => range.from,
      visible_to_time: () => range.to,
      set_visible_range: (from: number, to: number) => { range = { from, to }; return true; },
    } as unknown as WasmChart;
    const invalidate = vi.fn();
    const widget = createRustChartWidgetAdapter({
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      onOverlayInvalidate: invalidate,
    });
    const api = widget.activeChart();
    const scale = api.getTimeScale();
    const owner = {};
    const onRange = vi.fn();
    const once = vi.fn();
    const dataReady = vi.fn();
    api.onVisibleRangeChanged().subscribe(owner, onRange);
    scale.barSpacingChanged().subscribe(owner, once, true);
    expect(api.dataReady(dataReady)).toBe(false);
    widget.notifyDataLoaded();
    expect(dataReady).toHaveBeenCalledTimes(1);
    expect(api.dataReady()).toBe(true);
    widget.notifyDataLoading();
    expect(api.dataReady()).toBe(false);
    widget.notifyViewportChanged();
    expect(scale.barSpacing()).toBe(6);
    expect(onRange).toHaveBeenCalledWith({ from: 100, to: 200 });
    scale.setBarSpacing(12);
    expect(spacing).toBe(12);
    expect(once).toHaveBeenCalledTimes(1);
    await api.setVisibleRange({ from: 50, to: 125 });
    expect(onRange).toHaveBeenLastCalledWith({ from: 50, to: 125 });
    api.onVisibleRangeChanged().unsubscribeAll(owner);
    await api.setVisibleRange({ from: 30, to: 100 });
    expect(onRange).toHaveBeenCalledTimes(2);
    widget.dispose();
    expect(() => scale.barSpacing()).toThrow('disposed');
    expect(invalidate).toHaveBeenCalled();
  });

  it('emits epoch zero after an empty viewport and still reports scale changes while empty', () => {
    let visible = false;
    let spacing = 6;
    const chart = {
      has_visible_data: () => visible, visible_from_time: () => 0, visible_to_time: () => 0,
      chart_bounds: () => new Float32Array([0, 0, 800, 600, 1]),
      get_bar_spacing: () => spacing, get_right_offset: () => 0,
    } as unknown as WasmChart;
    const widget = createRustChartWidgetAdapter({ getChart: () => chart, getCanvas: () => null,
      getOverlayCanvas: () => null, getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const api = widget.activeChart(), onRange = vi.fn(), onSpacing = vi.fn();
    api.onVisibleRangeChanged().subscribe({}, onRange);
    api.getTimeScale().barSpacingChanged().subscribe({}, onSpacing);
    widget.notifyViewportChanged();
    expect(onRange).not.toHaveBeenCalled();
    expect(onSpacing).toHaveBeenCalledWith(6);
    visible = true;
    widget.notifyViewportChanged();
    expect(onRange).toHaveBeenLastCalledWith({ from: 0, to: 0 });
    visible = false; spacing = 7;
    widget.notifyViewportChanged();
    expect(onSpacing).toHaveBeenLastCalledWith(7);
    visible = true;
    widget.notifyViewportChanged();
    expect(onRange).toHaveBeenCalledTimes(2);
    widget.dispose();
  });

  it('applies TradingView percentRightMargin after locating the latest bar', async () => {
    let range = { from: 100, to: 200 };
    let rightOffset = 0;
    const chart = {
      has_visible_data: () => true,
      visible_from_time: () => range.from,
      visible_to_time: () => range.to,
      set_visible_range: (from: number, to: number) => { range = { from, to }; return true; },
      get_bar_spacing: () => 6,
      get_right_offset: () => rightOffset,
      set_right_offset: (offset: number) => { rightOffset = offset; return true; },
    } as unknown as WasmChart;
    const widget = createRustChartWidgetAdapter({
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      getBars: () => [{ time: 100000, open: 1, high: 2, low: 0, close: 1, volume: 1 }, { time: 200000, open: 1, high: 2, low: 0, close: 1, volume: 1 }],
      onOverlayInvalidate: vi.fn(),
    });
    await widget.activeChart().setVisibleRange({ from: 100, to: 150 }, { percentRightMargin: 20 });
    expect(range).toEqual({ from: 100, to: 200 });
    expect(rightOffset).toBeCloseTo(0.5);
  });

  it('applies the TradingView default right margin when requested', async () => {
    let rightOffset = 2;
    const chart = {
      has_visible_data: () => true,
      visible_from_time: () => 100,
      visible_to_time: () => 200,
      set_visible_range: () => true,
      get_bar_spacing: () => 6,
      get_right_offset: () => rightOffset,
      set_right_offset: (offset: number) => { rightOffset = offset; return true; },
    } as unknown as WasmChart;
    const widget = createRustChartWidgetAdapter({
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      getBars: () => [{ time: 200000, open: 1, high: 2, low: 0, close: 1, volume: 1 }],
      onOverlayInvalidate: vi.fn(),
    });
    await widget.activeChart().setVisibleRange({ from: 100, to: 150 }, { applyDefaultRightMargin: true });
    expect(rightOffset).toBe(10);
  });

  it('rejects a visible range request when the data loader exceeds rejectByTimeout', async () => {
    const chart = {
      has_visible_data: () => true,
      visible_from_time: () => 100,
      visible_to_time: () => 200,
      set_visible_range: () => true,
      get_bar_spacing: () => 6,
      get_right_offset: () => 0,
      set_right_offset: () => true,
    } as unknown as WasmChart;
    const widget = createRustChartWidgetAdapter({
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      getBars: () => [],
      ensureVisibleRange: () => new Promise<void>(() => {}),
      onOverlayInvalidate: vi.fn(),
    });
    await expect(widget.activeChart().setVisibleRange({ from: 100, to: 200 }, { rejectByTimeout: 5 })).rejects.toThrow('timed out');
  });

  it('rejects unsupported study names and accepts internal Pine bridge entities', async () => {
    pine.state = { removeActiveIndicator: vi.fn() };
    const widget = createRustChartWidgetAdapter({
      getChart: () => null,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      onOverlayInvalidate: vi.fn(),
    });
    const chart = widget.activeChart();
    await expect(chart.createStudy('No Such Indicator')).rejects.toThrow('Unsupported study');
    const id = await chart.createStudy('TradingOpen Pine Overlay 8-0-0');
    const study = chart.getStudyById(id!);
    await study.setInputValues([{ id: 'pine_revision' as any, value: 3 }]);
    expect(study.getInputValues()).toContainEqual({ id: 'pine_revision', value: 3 });
    expect(() => study.setInputValues([{ id: 'pine_script_key' as any, value: 'other' }])).toThrow();
    expect(chart.getAllStudies()).toEqual([{ id, name: 'TradingOpen Pine Overlay 8-0-0' }]);
    chart.removeEntity(id!);
    expect(chart.getAllStudies()).toEqual([]);
  });

  it('routes builtin inputs to their owning active chart and reports failed evaluation', async () => {
    const record = { scriptId: '', inputsMeta: [{ id: 'len', name: 'Length', type: 'integer' }], inputValues: { len: 14 } };
    const update = vi.fn().mockResolvedValue(false);
    pine.state = { activeChartId: 'a', activeIndicators: [record], indicatorsByChart: {}, updateChartInputs: update,
      compileAndAddToChart: vi.fn(async (id: string) => { record.scriptId = id; return true; }) };
    const widget = createRustChartWidgetAdapter({ chartId: 'a', getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const id = await widget.activeChart().createStudy('Relative Strength Index (RSI)');
    const study = widget.activeChart().getStudyById(id!);
    expect(study.getInputValues()).toEqual([{ id: 'len', value: 14 }]);
    await expect(study.setInputValues([{ id: 'len' as any, value: 20 }])).rejects.toThrow(/Could not update/);
    expect(study.getInputValues()).toEqual([{ id: 'len', value: 14 }]);
    pine.state.indicatorsByChart.a = [record];
    pine.state.activeChartId = 'b';
    pine.state.activeIndicators = [];
    await expect(study.setInputValues([{ id: 'len' as any, value: 20 }])).rejects.toThrow(/Could not update/);
    await expect(widget.activeChart().createStudy('Relative Strength Index (RSI)')).rejects.toThrow(/inactive chart/);
    expect(() => widget.activeChart().removeEntity(id!)).toThrow(/inactive chart/);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith('a', widget, id, { len: 20 });
  });

  it('validates MACD source and MA choices in the backend setter before per-chart update', async () => {
    const record = {
      scriptId: '',
      inputsMeta: [
        { id: 'fastLength', name: 'Fast Length', type: 'integer', minval: 1, maxval: 2000 },
        { id: 'slowLength', name: 'Slow Length', type: 'integer', minval: 1, maxval: 2000 },
        { id: 'signalLength', name: 'Signal Length', type: 'integer', minval: 1, maxval: 50 },
        { id: 'source', name: 'Source', type: 'source', options: ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'] },
        { id: 'oscillatorMAType', name: 'Oscillator MA Type', type: 'string', options: ['SMA', 'EMA', 'WMA'] },
        { id: 'signalMAType', name: 'Signal Line MA Type', type: 'string', options: ['SMA', 'EMA', 'WMA'] },
      ],
      inputValues: { fastLength: 12, slowLength: 26, signalLength: 9, source: 'close', oscillatorMAType: 'EMA', signalMAType: 'EMA' },
    };
    const update = vi.fn().mockResolvedValue(true);
    pine.state = {
      activeChartId: 'a', activeIndicators: [record], indicatorsByChart: {}, updateChartInputs: update,
      compileAndAddToChart: vi.fn(async (id: string) => { record.scriptId = id; return true; }), removeActiveIndicator: vi.fn(),
    };
    const widget = createRustChartWidgetAdapter({ chartId: 'a', getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const id = await widget.activeChart().createStudy('MACD');
    const study = widget.activeChart().getStudyById(id!);

    expect(() => study.setInputValues([{ id: 'source' as any, value: 'hlcc4' }])).toThrow(/Invalid input source/);
    expect(() => study.setInputValues([{ id: 'oscillatorMAType' as any, value: 'RMA' }])).toThrow(/Invalid input oscillatorMAType/);
    expect(update).not.toHaveBeenCalled();

    await study.setInputValues([{ id: 'source' as any, value: 'ohlc4' }]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenLastCalledWith('a', widget, id, { ...record.inputValues, source: 'ohlc4' });
    widget.dispose();
  });

  it('exposes TradingView study visibility and updates the owning indicator', async () => {
    const record = { scriptId: '', visible: true, inputValues: {} };
    const toggleIndicatorVisibility = vi.fn(async (scriptId: string) => {
      expect(scriptId).toBe(record.scriptId);
      record.visible = false;
    });
    pine.state = {
      activeChartId: 'a', activeIndicators: [record], indicatorsByChart: {}, toggleIndicatorVisibility,
      compileAndAddToChart: vi.fn(async (id: string) => { record.scriptId = id; return true; }), removeActiveIndicator: vi.fn(),
    };
    const widget = createRustChartWidgetAdapter({ chartId: 'a', getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const chart = widget.activeChart();
    const id = await chart.createStudy('Relative Strength Index (RSI)');
    const study = chart.getStudyById(id!);
    expect(study.isVisible()).toBe(true);
    study.setVisible(false);
    await Promise.resolve();
    expect(toggleIndicatorVisibility).toHaveBeenCalledOnce();
    expect(study.isVisible()).toBe(false);
    chart.removeEntity(id!);
    expect(() => study.isVisible()).toThrow(/not found/);
    widget.dispose();
  });

  it('hides RSI smoothing by default, accepts explicit visibility, and declares ATR bounds', async () => {
    const compile = vi.fn().mockResolvedValue(true);
    const record = { scriptId: '', inputValues: {} };
    const updateIndicatorInputs = vi.fn();
    pine.state = { activeChartId: 'a', activeIndicators: [record], compileAndAddToChart: compile, updateIndicatorInputs };
    const widget = createRustChartWidgetAdapter({ chartId: 'a', getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const chart = widget.activeChart();
    const id = await chart.createStudy('Relative Strength Index (RSI)');
    record.scriptId = id!;
    expect(compile.mock.calls[0][2]).toEqual({ plot_2: { visible: false } });
    chart.getStudyById(id!).applyOverrides({ plot_1: { color: '#123456' } } as any);
    expect(updateIndicatorInputs).toHaveBeenLastCalledWith(id, {}, { plot_2: { visible: false }, plot_1: { color: '#123456' } });
    await chart.createStudy('Relative Strength Index (RSI)', false, false, {}, { plot_2: { visible: true } } as any);
    expect(compile.mock.calls[1][2]).toEqual({ plot_2: { visible: true } });
    await chart.createStudy('Average True Range (ATR)');
    const { PineEngine } = await import('@tradingopen/pine-engine');
    const atr = PineEngine.compile(compile.mock.calls[2][4]);
    expect(atr.inputs[0]).toMatchObject({ minval: 1, maxval: 2000 });
  });

  it('validates input changes atomically and rejects stale study handles', async () => {
    const record = { scriptId: '', inputsMeta: [{ id: 'len', name: 'Length', type: 'integer', minval: 1, maxval: 30 }], inputValues: { len: 14 } };
    const update = vi.fn().mockResolvedValue(true);
    pine.state = { activeChartId: 'a', activeIndicators: [record], indicatorsByChart: {}, updateChartInputs: update,
      compileAndAddToChart: vi.fn(async (id: string) => { record.scriptId = id; return true; }), removeActiveIndicator: vi.fn() };
    const widget = createRustChartWidgetAdapter({ chartId: 'a', getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null,
      getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });
    const id = await widget.activeChart().createStudy('Relative Strength Index (RSI)');
    const study = widget.activeChart().getStudyById(id!);
    for (const item of [{ id: 'len', value: 1.5 }, { id: 'len', value: 31 }, { id: 'unknown', value: 2 }]) {
      expect(() => study.setInputValues([item as any])).toThrow();
    }
    expect(update).not.toHaveBeenCalled();
    widget.activeChart().removeEntity(id!);
    expect(() => study.getInputValues()).toThrow(/not found/);
    widget.dispose();
    expect(() => study.setInputValues([])).toThrow(/disposed/);
  });

  it('settles symbol changes only after matching data arrives and cancels stale requests', async () => {
    let symbol = 'BTCUSDT';
    const widget = createRustChartWidgetAdapter({
      getChart: () => null,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      getLinesStore: () => new Map(),
      onOverlayInvalidate: vi.fn(),
      getSymbol: () => symbol,
      setSymbol: next => { symbol = next; },
    });
    const chart = widget.activeChart();
    const callback = vi.fn();
    const stale = chart.setSymbol('ETHUSDT');
    const current = chart.setSymbol('SOLUSDT', callback);
    expect(await stale).toBe(false);
    expect(callback).not.toHaveBeenCalled();
    widget.notifyDataLoaded();
    expect(await current).toBe(true);
    expect(callback).toHaveBeenCalledTimes(1);
    const failure = chart.setSymbol('XRPUSDT');
    widget.notifyDataError();
    expect(await failure).toBe(false);
  });
});
