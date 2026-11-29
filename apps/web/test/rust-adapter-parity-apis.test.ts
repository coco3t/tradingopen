import { describe, expect, it, vi } from 'vitest';
import { createRustChartWidgetAdapter, type RustChartOverlayLine } from '../src/chart/rust-chart-adapter';

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

function createMockWasmChart() {
  let barSpacing = 6;
  let rightOffset = 10;
  let themeDark = true;
  return {
    chart_bounds: () => new Float64Array([0, 0, 800, 500, 1]),
    visible_from_time: () => 1000,
    visible_to_time: () => 2000,
    has_visible_data: () => true,
    get_bar_spacing: () => barSpacing,
    set_bar_spacing: (v: number) => { barSpacing = v; return true; },
    get_right_offset: () => rightOffset,
    set_right_offset: (v: number) => { rightOffset = v; return true; },
    get_price_scale_mode: () => 0,
    set_price_scale_mode: () => true,
    get_price_inverted: () => false,
    set_price_inverted: () => {},
    get_price_auto_scale: () => true,
    set_price_auto_scale: () => {},
    visible_price_range: () => new Float64Array([100, 200]),
    set_price_range: () => true,
    is_price_to_bar_ratio_locked: () => false,
    set_price_to_bar_ratio_locked: () => true,
    get_price_to_bar_ratio: () => 1,
    set_price_to_bar_ratio: () => true,
    set_visible_range: () => true,
    clear_extra_price_range: () => {},
    x_to_time: (x: number) => 1000 + x,
    y_to_price: (y: number) => 200 - y,
    set_theme: (dark: boolean) => { themeDark = dark; },
    is_dark: () => themeDark,
    reset_view: () => {},
  } as any;
}

describe('RustChartAdapter TradingView v29.4.0 API parity', () => {
  it('implements IChartingLibraryWidget watched values, theme, symbolInterval, CSS vars, save/load, and watermark', async () => {
    const lines = new Map<string, RustChartOverlayLine>();
    let symbol = 'BINANCE:BTCUSDT';
    let resolution = '15';
    let chartType = 1;
    let timezone: any = 'Etc/UTC';
    const chart = createMockWasmChart();
    const onOverlayInvalidate = vi.fn();

    const widget: any = createRustChartWidgetAdapter({
      chartId: 'test-1',
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      onOverlayInvalidate,
      getLinesStore: () => lines,
      getSymbol: () => symbol,
      setSymbol: (s) => { symbol = s; },
      getResolution: () => resolution,
      setResolution: (r) => { resolution = r; },
      getChartType: () => chartType,
      setChartType: (t) => { chartType = t; },
      getTimezone: () => timezone,
      setTimezone: (tz) => { timezone = tz; },
      getSymbolMetadata: () => ({ minmov: 1, pricescale: 100 }),
    });

    await expect(widget.headerReady()).resolves.toBeUndefined();
    expect(widget.symbolInterval()).toEqual({ symbol: 'BINANCE:BTCUSDT', interval: '15' });
    expect(widget.getLanguage()).toBe('en');
    expect(widget.getTheme()).toBe('Dark');
    await widget.changeTheme('Light');
    expect(widget.getTheme()).toBe('Light');
    expect(widget.supportedChartTypes().value()).toContain(1);
    expect(widget.supportedChartTypes().value()).toHaveLength(18);
    expect(widget.mainSeriesPriceFormatter().format(123.456)).toBe('123.46');

    const seen: boolean[] = [];
    widget.magnetEnabled().subscribe((v: boolean) => seen.push(v), { callWithLast: true });
    widget.magnetEnabled().setValue(true);
    expect(seen).toEqual([false, true]);

    widget.setCSSCustomProperty('--tv-color-platform-background', '#111');
    expect(widget.getCSSCustomPropertyValue('--tv-color-platform-background')).toBe('#111');

    widget.watermark().visibility().setValue(true);
    widget.watermark().color().setValue('rgba(255,0,0,0.2)');
    expect(widget.watermark().visibility().value()).toBe(true);
    expect(widget.watermark().color().value()).toBe('rgba(255,0,0,0.2)');

    let saved: any = null;
    widget.save((state: any) => { saved = state; });
    expect(saved).toMatchObject({ engine: 'rust', symbol: 'BINANCE:BTCUSDT', resolution: '15', chartType: 1 });
    await widget.load({ symbol: 'BINANCE:ETHUSDT', resolution: '60', chartType: 2 });
    expect(symbol).toBe('BINANCE:ETHUSDT');
    expect(resolution).toBe('60');
    expect(chartType).toBe(2);

    widget.remove();
  });

  it('implements IChartWidgetApi series, selection, shapesGroupController, selectBar, zoom, period bounds, and line tools state', async () => {
    const lines = new Map<string, RustChartOverlayLine>();
    const chart = createMockWasmChart();
    const widget: any = createRustChartWidgetAdapter({
      chartId: 'test-2',
      getChart: () => chart,
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      onOverlayInvalidate: vi.fn(),
      getLinesStore: () => lines,
      getResolution: () => '15',
    });

    const active = widget.activeChart();
    expect(active.barTimeToEndOfPeriod(1000)).toBe(1900);
    expect(active.endOfPeriodToBarTime(1900)).toBe(1000);

    expect(active.getSeries().isVisible()).toBe(true);
    active.getSeries().setVisible(false);
    expect(active.getSeries().isVisible()).toBe(false);

    expect(active.canZoomOut()).toBe(true);
    active.zoomOut();
    expect(active.getTimeScale().barSpacing()).toBeCloseTo(4.8);
    expect(active.getTimeScale().defaultRightOffset().value()).toBe(10);
    expect(active.getTimeScale().usePercentageRightOffset().value()).toBe(false);

    // Select bar lifecycle
    expect(active.isSelectBarRequested()).toBe(false);
    const barPromise = active.requestSelectBar();
    expect(active.isSelectBarRequested()).toBe(true);
    expect(active.resolveSelectBar(1700000000)).toBe(true);
    await expect(barPromise).resolves.toBe(1700000000);
    expect(active.isSelectBarRequested()).toBe(false);

    const cancelled = active.requestSelectBar();
    active.cancelSelectBar();
    await expect(cancelled).rejects.toThrow('cancelled');

    // Shapes, ILineDataSourceApi, Selection, and ShapesGroupController
    const s1 = await active.createShape({ time: 100, price: 50 }, { shape: 'horizontal_line', text: 'S1' });
    const s2 = await active.createAnchoredShape({ x: 0.25, y: 0.5 }, { shape: 'anchored_text', text: 'Note' });
    const api2 = active.getShapeById(s2);
    expect(api2.getAnchoredPosition()).toEqual({ x: 0.25, y: 0.5 });
    api2.setAnchoredPosition({ x: 0.5, y: 0.75 });
    expect(api2.getAnchoredPosition()).toEqual({ x: 0.5, y: 0.75 });
    api2.setSavingEnabled(false);
    expect(api2.isSavingEnabled()).toBe(false);
    api2.setShowInObjectsTreeEnabled(false);
    expect(api2.isShowInObjectsTreeEnabled()).toBe(false);
    api2.setUserEditEnabled(false);
    expect(api2.isUserEditEnabled()).toBe(false);

    active.selection().set([s1, s2]);
    expect(active.selection().allSources()).toEqual([s1, s2]);
    const groupId = active.shapesGroupController().createGroupFromSelection();
    expect(active.shapesGroupController().shapesInGroup(groupId)).toEqual([s1, s2]);
    active.shapesGroupController().setGroupName(groupId, 'My Group');
    expect(active.shapesGroupController().getGroupName(groupId)).toBe('My Group');
    active.shapesGroupController().setGroupLock(groupId, true);
    expect(active.shapesGroupController().groupLock(groupId)).toBe('Locked');

    // Line tools state only includes savingEnabled shapes (s1, not s2)
    const state = active.getLineToolsState();
    expect(state.sources.size).toBe(1);
    await active.applyLineToolsState(state);
    expect(active.getAllShapes()).toHaveLength(1);

    widget.dispose();
  });

  it('implements complete IOrderLineAdapter and IPositionLineAdapter getters, setters, and callbacks', async () => {
    const lines = new Map<string, RustChartOverlayLine>();
    const widget: any = createRustChartWidgetAdapter({
      chartId: 'test-3',
      getChart: () => createMockWasmChart(),
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      onOverlayInvalidate: vi.fn(),
      getLinesStore: () => lines,
    });

    const active = widget.activeChart();
    const order = await active.createOrderLine();
    const modifySpy = vi.fn();
    order
      .setPrice(50000)
      .setText('LIMIT BUY')
      .setQuantity('1.5')
      .setTooltip('Order tip')
      .setModifyTooltip('Edit')
      .setCancelTooltip('Cancel')
      .setEditable(false)
      .setCancellable(true)
      .setExtendLeft(false)
      .setLineLength(25, 'pixel')
      .setBodyFont('bold 11px Inter')
      .setQuantityFont('11px Inter')
      .setQuantityBackgroundColor('#123456')
      .onModify('payload', modifySpy);

    expect(order.getPrice()).toBe(50000);
    expect(order.getText()).toBe('LIMIT BUY');
    expect(order.getQuantity()).toBe('1.5');
    expect(order.getTooltip()).toBe('Order tip');
    expect(order.getModifyTooltip()).toBe('Edit');
    expect(order.getCancelTooltip()).toBe('Cancel');
    expect(order.getEditable()).toBe(false);
    expect(order.getCancellable()).toBe(true);
    expect(order.getExtendLeft()).toBe(false);
    expect(order.getLineLength()).toBe(25);
    expect(order.getLineLengthUnit()).toBe('pixel');
    expect(order.getBodyFont()).toBe('bold 11px Inter');
    expect(order.getQuantityBackgroundColor()).toBe('#123456');

    order._trigger('modify');
    expect(modifySpy).toHaveBeenCalledWith('payload');

    const pos = await active.createPositionLine();
    const closeSpy = vi.fn();
    pos
      .setPrice(49500)
      .setProtectTooltip('Protect')
      .setCloseTooltip('Close')
      .setReverseTooltip('Reverse')
      .setReverseButtonIconColor('#ff0000')
      .onClose(closeSpy);
    expect(pos.getProtectTooltip()).toBe('Protect');
    expect(pos.getCloseTooltip()).toBe('Close');
    expect(pos.getReverseTooltip()).toBe('Reverse');
    expect(pos.getReverseButtonIconColor()).toBe('#ff0000');
    pos._trigger('close');
    expect(closeSpy).toHaveBeenCalledTimes(1);

    order.remove();
    pos.remove();
    expect(lines.size).toBe(0);
    widget.dispose();
  });

  it('applies TradingView ChartPropertiesOverrides for candleStyle, lineStyle.priceSource, and baselineStyle.baseLevelPercentage', () => {
    const lines = new Map<string, RustChartOverlayLine>();
    let candleStyle = {
      upColor: '#089981', downColor: '#f23645',
      borderUpColor: '#089981', borderDownColor: '#f23645',
      wickUpColor: '#089981', wickDownColor: '#f23645',
      drawBody: true, drawBorder: true, drawWick: true,
    };
    let linePriceSource: 'open' | 'high' | 'low' | 'close' = 'close';
    let baselineLevel = 50;
    const widget: any = createRustChartWidgetAdapter({
      chartId: 'test-4',
      getChart: () => createMockWasmChart(),
      getCanvas: () => null,
      getOverlayCanvas: () => null,
      onOverlayInvalidate: vi.fn(),
      getLinesStore: () => lines,
      getCandleStyle: () => candleStyle,
      setCandleStyle: (s) => { candleStyle = s; },
      getLinePriceSource: () => linePriceSource,
      setLinePriceSource: (s) => { linePriceSource = s; },
      getBaselineBaseLevelPercentage: () => baselineLevel,
      setBaselineBaseLevelPercentage: (p) => { baselineLevel = p; },
    });

    widget.applyOverrides({
      'mainSeriesProperties.candleStyle.upColor': '#00ff00',
      'mainSeriesProperties.candleStyle.drawWick': false,
      'mainSeriesProperties.lineStyle.priceSource': 'open',
      'mainSeriesProperties.baselineStyle.baseLevelPercentage': 35,
    });
    expect(candleStyle.upColor).toBe('#00ff00');
    expect(candleStyle.drawWick).toBe(false);
    expect(linePriceSource).toBe('open');
    expect(baselineLevel).toBe(35);
    expect(() => widget.applyOverrides({ 'unknown.key': 1 })).toThrow('Unsupported chart overrides');
    widget.dispose();
  });
});
