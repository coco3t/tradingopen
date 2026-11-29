import { describe, expect, it, vi } from 'vitest';
vi.mock('./comparison-series', () => ({ alignComparisonSeries: () => [], comparisonVisibleRange: () => ({ from: 0, to: 1 }), drawComparisonSeries: () => {} }));
import { calculatePaneLayout, createPaneLayout, resizePaneDivider, setPaneCollapsed, studyPaneId, syncPaneStudies } from './pane-layout';
import { renderRustChartOverlay, type OverlayRenderState } from './rust-overlay-renderer';
import { PineEngine } from '@tradingopen/pine-engine';
import { PineStudyBridge } from './pine-study-bridge';
import { RUST_RSI_STUDY_CODE } from './rust-rsi-study';

const rect = { x: 0, y: 0, width: 400, height: 500 };
const state = syncPaneStudies(createPaneLayout(), [
  { scriptId: 'rsi', kind: 'pane' }, { scriptId: 'macd', kind: 'pane' },
]);
const study = (scriptId: string, values: number[]) => ({
  scriptId, kind: 'pane', bars: [{ time: 1000 }, { time: 2000 }],
  lineSeries: [{ values, color: '#123456' }], hlines: [], overrides: {},
});

function render(
  layout: ReturnType<typeof calculatePaneLayout>,
  mainHeight = 400,
  drawings: OverlayRenderState['drawings'] = [],
  bars: any[] = [],
  pinePayload: OverlayRenderState['pinePayload'] = { labels: [], boxes: [], fills: [], bgColors: [], bars: [] },
  adapterLines: OverlayRenderState['adapterLines'] = [],
  symbolMetadata: OverlayRenderState['symbolMetadata'] = null,
  priceLocale = 'en-US',
  studySnapshots: unknown[] = [study('rsi', [10, 20]), study('macd', [1000, 2000])],
  executions: OverlayRenderState['executions'] = [],
) {
  const calls: Array<[string, ...number[]]> = [];
  const labels: string[] = [];
  const timeCalls: number[] = [];
  const colors: Array<[string, string]> = [];
  const context = new Proxy({} as CanvasRenderingContext2D, {
    get(_target, name) {
      if (name === 'measureText') return () => ({ width: 10 });
      if (name === 'fillText') return (text: string) => { labels.push(text); };
      return (...args: number[]) => { calls.push([String(name), ...args]); };
    },
    set(_target, name, value) { if (name === 'strokeStyle' || name === 'fillStyle') colors.push([name, value]); return true; },
  });
  const input = {
    canvas: { width: 800, height: 1000, getContext: () => context },
    chart: {
      chart_bounds: () => [0, 0, 672, mainHeight, 2],
      chart_type: () => 1,
      price_source: () => 'close',
      get_price_scale_mode: () => 0,
      time_to_x: (t: number) => { timeCalls.push(t); return t * 100; },
      price_to_y: (p: number) => p * 2,
    },
    theme: 'dark', bars, comparisons: [], studySnapshots,
    pinePayload, adapterLines, drawings, draftDrawing: null, subPaneCollapsed: false, paneLayout: layout,
    symbolMetadata, priceLocale, executions,
  } as unknown as OverlayRenderState;
  renderRustChartOverlay(input);
  return { calls, labels, timeCalls, colors };
}

describe('pane overlay rendering', () => {
  it('executes the built-in RSI, bridges its fill, and paints it in the RSI pane', async () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({ time: (i + 1) * 1000, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: NaN }));
    const compiled = PineEngine.compile(RUST_RSI_STUDY_CODE);
    const result = await PineEngine.execute(RUST_RSI_STUDY_CODE, bars);
    const bridge = new PineStudyBridge();
    bridge.setWidget({ activeChart: () => ({ removeEntity: vi.fn() }) } as any, 'rsi-chart');
    let payload: OverlayRenderState['pinePayload'] | undefined;
    bridge.subscribeLabelChanges(value => { payload = value; }, 'rsi-chart');
    const plots = result.plotsMeta ?? [], hlines = result.hlines ?? [];
    expect(plots.length).toBeGreaterThan(0);
    expect(hlines).toHaveLength(3);
    const slot = bridge.allocateStudySlot('rsi', 'pane', { lines: plots.length + hlines.length, candles: 0, bars: 0 });
    bridge.setPinePlotSeries(slot, bars, plots.map(plot => ({ values: result.plotsData[plot.id] })), hlines, [], []);
    await bridge.syncPineDrawingsForScript('rsi', result.drawings.commands, bars, [], undefined, compiled.fills, result.plotsData, result.hlines);
    await Promise.resolve();
    expect(payload!.fills).toHaveLength(1);
    expect(payload!.fills[0]).toMatchObject({ scriptId: 'rsi', hlinePrice1: 70, hlinePrice2: 30 });
    const color = payload!.fills[0].colors!.find(Boolean);
    expect(color).toBeTruthy();
    const layout = calculatePaneLayout(state, rect);
    const pane = layout.panes.find(p => p.scriptId === 'rsi')!;
    const painted = render(layout, 400, [], bars, payload!, [], null, 'en-US', bridge.getPlotSnapshots('rsi-chart'));
    expect(painted.colors).toContainEqual(['fillStyle', color]);
    expect(painted.calls.some(call => call[0] === 'rect' && call[1] === pane.plotBounds.x && call[2] === pane.plotBounds.y && call[3] === pane.plotBounds.width)).toBe(true);
  });
  it('clips an RSI fill to its pane and draws it behind its levels and series', () => {
    const layout = calculatePaneLayout(state, rect);
    const pane = layout.panes.find(p => p.scriptId === 'rsi')!;
    const rsi = { ...study('rsi', [40, 60]), hlines: [{ price: 70 }, { price: 30 }] };
    const payload = { labels: [], boxes: [], bgColors: [], bars: [], fills: [{ id: 'fill', scriptId: 'rsi', bars: [], color: 'purple', hlinePrice1: 70, hlinePrice2: 30 }] };
    const result = render(layout, 400, [], [], payload as any, [], null, 'en-US', [rsi, study('macd', [1, 2])]);
    expect(result.colors.filter(c => c[0] === 'fillStyle' && c[1] === 'purple')).toHaveLength(1);
    const band = result.calls.find(c => c[0] === 'fillRect' && c[1] === pane.plotBounds.x && c[3] === pane.plotBounds.width && c[4] > 0 && c[4] < pane.plotBounds.height);
    expect(band).toBeDefined();
    expect(band![2]).toBeGreaterThanOrEqual(pane.plotBounds.y);
    expect(band![2] + band![4]).toBeLessThanOrEqual(pane.plotBounds.y + pane.plotBounds.height);
    const bandIndex = result.calls.indexOf(band!);
    expect(result.calls.slice(bandIndex + 1).some(c => c[0] === 'stroke')).toBe(true);
    expect(result.calls.slice(0, bandIndex).some(c => c[0] === 'rect' && c[1] === pane.plotBounds.x && c[2] === pane.plotBounds.y)).toBe(true);
  });
  it('does not paint fills for collapsed or missing studies', () => {
    const payload = { labels: [], boxes: [], bgColors: [], bars: [], fills: [{ id: 'fill', scriptId: 'rsi', bars: [], color: 'purple', hlinePrice1: 70, hlinePrice2: 30 }] };
    const collapsed = calculatePaneLayout(setPaneCollapsed(state, studyPaneId('rsi'), true), rect);
    expect(render(collapsed, 400, [], [], payload as any).colors).not.toContainEqual(['fillStyle', 'purple']);
    expect(render(calculatePaneLayout(state, rect), 400, [], [], payload as any, [], null, 'en-US', [study('macd', [1, 2])]).colors).not.toContainEqual(['fillStyle', 'purple']);
  });
  it('does not bridge missing series values or transparent per-bar colors', () => {
    const payload = { labels: [], boxes: [], bgColors: [], bars: [], fills: [{ id: 'fill', scriptId: 'rsi', color: 'purple',
      bars: [1000, 2000, 3000, 4000].map(time => ({ time })), series1: [10, 20, null, 40], series2: [0, 0, 0, 0], colors: ['red', 'red', null, 'red'] }] };
    const rsi = { ...study('rsi', [10, 40]), bars: payload.fills[0].bars };
    const result = render(calculatePaneLayout(state, rect), 400, [], [], payload as any, [], null, 'en-US', [rsi]);
    expect(result.colors.filter(c => c[0] === 'fillStyle' && c[1] === 'red')).toHaveLength(1);
    const newer = { ...rsi, bars: [...rsi.bars, { time: 5000 }] };
    expect(render(calculatePaneLayout(state, rect), 400, [], [], payload as any, [], null, 'en-US', [newer]).colors).not.toContainEqual(['fillStyle', 'red']);
    const revised = { ...rsi, bars: rsi.bars.map((bar, i) => i === 3 ? { ...bar, close: 7 } : bar) };
    expect(render(calculatePaneLayout(state, rect), 400, [], [], payload as any, [], null, 'en-US', [revised]).colors).not.toContainEqual(['fillStyle', 'red']);
  });
  it.each([NaN, 0, 100])('renders an unchanged fill frame with volume %s and suppresses changed volume', (volume) => {
    const bars = [1000, 2000].map(time => ({ time, open: 10, high: 12, low: 9, close: 11, volume }));
    const fill = { id: 'fill', scriptId: 'rsi', bars, color: 'purple', colors: ['purple', 'purple'], hlinePrice1: 70, hlinePrice2: 30 };
    const payload = { labels: [], boxes: [], bgColors: [], bars: [], fills: [fill] };
    const rsi = { ...study('rsi', [40, 60]), bars: bars.map(bar => ({ ...bar })), hlines: [{ price: 70 }, { price: 30 }] };
    const paint = (snapshot: typeof rsi) => render(calculatePaneLayout(state, rect), 400, [], [], payload as any, [], null, 'en-US', [snapshot]).colors;
    expect(paint(rsi)).toContainEqual(['fillStyle', 'purple']);
    const changed = { ...rsi, bars: rsi.bars.map((bar, i) => i ? { ...bar, volume: volume === 0 ? 1 : 0 } : bar) };
    expect(paint(changed)).not.toContainEqual(['fillStyle', 'purple']);
  });
  it('draws the RSI midpoint from the study snapshot with its dashed style', () => {
    const rsi = { ...study('rsi', [40, 60]), hlines: [
      { price: 70, color: '#787b86', linestyle: 'dashed' },
      { price: 50, color: '#787b86', linestyle: 'dashed' },
      { price: 30, color: '#787b86', linestyle: 'dashed' },
    ] };
    const { calls, colors } = render(calculatePaneLayout(state, rect), 400, [], [], undefined, [], null, 'en-US', [rsi]);
    expect(calls.filter(c => c[0] === 'setLineDash' && Array.isArray(c[1]) && String(c[1]) === '6,4')).toHaveLength(3);
    expect(colors.filter(c => c[0] === 'strokeStyle' && c[1] === '#787b86')).toHaveLength(3);
  });
  it('draws order text and quantity with configured body colors', () => {
    const result = render(calculatePaneLayout(state, rect), 400, [], [], undefined, [{
      id: 'order', kind: 'order', price: 50, text: 'Buy', quantity: '2', color: '#123456', lineStyle: 1, lineWidth: 1,
      bodyBorderColor: '#112233', bodyBackgroundColor: '#445566', bodyTextColor: '#778899',
    }]);
    expect(result.labels).toContain('Buy');
    expect(result.labels).toContain('2');
    expect(result.colors).toContainEqual(['strokeStyle', '#112233']);
    expect(result.colors).toContainEqual(['fillStyle', '#445566']);
    expect(result.colors).toContainEqual(['fillStyle', '#778899']);
  });
  it('converts early-epoch and modern bar_time line and box coordinates from milliseconds', () => {
    const payload: OverlayRenderState['pinePayload'] = {
      labels: [],
      lines: [{
        id: 'early-to-modern', x1: 86_400_999, y1: 10, x2: 1_700_000_000_000, y2: 20,
        xloc: 'bar_time', extend: 'none', color: '#2962ff', style: 'solid', width: 1,
      }],
      boxes: [{
        id: 'modern-to-early', x1: 1_700_000_000_000, y1: 20, x2: 86_400_999, y2: 10,
        xloc: 'bar_time', color: '#2962ff', bgcolor: 'rgba(41, 98, 255, 0.2)',
      }],
      fills: [], bgColors: [], bars: [],
    };

    const { timeCalls } = render(calculatePaneLayout(state, rect), 400, [], [], payload);

    expect(timeCalls).toContain(86_400.999);
    expect(timeCalls).toContain(1_700_000_000);
    expect(timeCalls).not.toContain(86_400_999);
    expect(timeCalls).not.toContain(1_700_000_000_000);
  });

  it('uses already-second Pine shape and label times without converting them again', () => {
    const payload: OverlayRenderState['pinePayload'] = {
      boxes: [], fills: [], bgColors: [], bars: [],
      shapes: [{ id: 'shape', time: 1_700_000_000, price: 10, shape: 'circle', color: '#2962ff' }],
      labels: [{
        id: 'label', time: 86_400, barIndex: -1, price: 10, text: 'epoch',
        color: '#2962ff', textColor: '#fff', style: 'label_down', size: 'small',
      }],
    };

    const { timeCalls } = render(calculatePaneLayout(state, rect), 400, [], [], payload);

    expect(timeCalls).toContain(1_700_000_000);
    expect(timeCalls).toContain(86_400);
    expect(timeCalls).not.toContain(1_700_000);
    expect(timeCalls).not.toContain(86.4);
  });

  it('keeps bar_index lines on the bar-index projection path', () => {
    const bars = [
      { time: 86_400_000, open: 10, high: 20, low: 5, close: 15, volume: 0 },
      { time: 86_460_000, open: 10, high: 20, low: 5, close: 15, volume: 0 },
    ];
    const payload: OverlayRenderState['pinePayload'] = {
      labels: [], boxes: [], fills: [], bgColors: [], bars: [],
      lines: [{
        id: 'indices', x1: 0, y1: 10, x2: 1, y2: 20,
        xloc: 'bar_index', extend: 'none', color: '#2962ff', style: 'solid', width: 1,
      }],
    };

    const { timeCalls } = render(calculatePaneLayout(state, rect), 400, [], bars, payload);

    expect(timeCalls).toContain(86_400);
    expect(timeCalls).toContain(86_460);
  });

  it('renders each range label with loaded bars and no invented volume', () => {
    const bars = [1, 2, 4].map(time => ({ time: time * 1000, open: 10, high: 20, low: 10, close: 15, volume: 500 }));
    for (const type of ['date_range', 'price_range', 'date_price_range'] as const) {
      const drawing = { id: type, type, color: '#2962ff', points: [{ timeSec: 1, price: 10 }, { timeSec: 4, price: 15 }] };
      const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [drawing], bars);
      expect(calls).toContainEqual(['strokeRect', 50, 10, 150, 5]);
      const label = labels.find(value => value.includes('bars') || value.includes('Δ'))!;
      expect(label).toBeDefined();
      expect(label.includes('bars')).toBe(type !== 'price_range');
      expect(label.includes('Δ')).toBe(type !== 'date_range');
      expect(label).not.toContain('500');
    }
  });

  it('draws the three ABCD segments and four labels', () => {
    const shape = { id: 'abcd', type: 'abcd_pattern' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 10 }, { timeSec: 2, price: 20 }, { timeSec: 3, price: 10 }, { timeSec: 4, price: 20 },
    ] };
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [shape]);
    expect(calls).toContainEqual(['moveTo', 50, 10]);
    expect(calls).toContainEqual(['lineTo', 100, 20]);
    expect(calls).toContainEqual(['lineTo', 150, 10]);
    expect(calls).toContainEqual(['lineTo', 200, 20]);
    for (const label of ['A', 'B', 'C', 'D']) expect(labels).toContain(label);
  });
  it('uses the saved dashed style for a drawing', () => {
    const shape = { id: 'line', type: 'trendline' as const, color: '#123456', lineWidth: 4, lineStyle: 'dashed' as const, points: [{ timeSec: 1, price: 10 }, { timeSec: 2, price: 20 }] };
    const { calls } = render(calculatePaneLayout(state, rect), 400, [shape]);
    expect(calls).toContainEqual(['setLineDash', [6, 4]]);
  });
  it('renders a text note at its projected anchor', () => {
    const note = { id: 'note', type: 'text_note' as const, color: '#2962ff', text: 'Hello\nworld', points: [{ timeSec: 1, price: 10 }] };
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [note]);
    expect(calls).toContainEqual(['fillRect', 50, 10, 180, 80]);
    expect(labels).toContain('Hello'); expect(labels).toContain('world');
  });
  it.each([
    [{ minmov: 1, pricescale: 100, fractional: false }, 0.25, '0.25'],
    [{ minmov: 1, pricescale: 10000, fractional: false }, 12.3456, '12.3456'],
    [{ minmov: 1, pricescale: 32, fractional: true }, 0.25, "0'08"],
  ] as const)('formats price labels from the active symbol metadata', (symbolMetadata, price, expected) => {
    const label = { id: 'price-label', type: 'price_label' as const, color: '#2962ff', points: [{ timeSec: 1, price }] };
    const { labels } = render(calculatePaneLayout(state, rect), 400, [label], [], undefined, [], symbolMetadata);
    expect(labels).toContain(expected);
  });
  it('preserves the raw numeric price when symbol metadata is unavailable', () => {
    const label = { id: 'price-label', type: 'price_label' as const, color: '#2962ff', points: [{ timeSec: 1, price: 0.25 }] };
    const { labels } = render(calculatePaneLayout(state, rect), 400, [label]);
    expect(labels).toContain('0.25');
  });
  it('renders a dot marker at its single projected anchor', () => {
    const dot = { id: 'dot', type: 'dot' as const, color: '#2962ff', points: [{ timeSec: 1, price: 10 }] };
    const { calls, colors } = render(calculatePaneLayout(state, rect), 400, [dot]);
    expect(calls).toContainEqual(['arc', 50, 10, 4, 0, Math.PI * 2]);
    expect(calls).toContainEqual(['fill']);
    expect(colors).toContainEqual(['fillStyle', '#2962ff']);
  });
  it('renders nine screen-projected Gann fan rays from the first anchor', () => {
    const fan = { id: 'fan', type: 'gannbox_fan' as const, color: '#2962ff', points: [{ timeSec: 1, price: 10 }, { timeSec: 2, price: 20 }] };
    const { calls } = render(calculatePaneLayout(state, rect), 400, [fan]);
    const starts = calls.filter(call => call[0] === 'moveTo' && call[1] === 50 && call[2] === 10);
    expect(starts).toHaveLength(9);
    const fanLines = calls.filter(call => call[0] === 'lineTo' && call[1] > 100 && call[2] > 10);
    expect(fanLines.length).toBeGreaterThanOrEqual(9);
    expect(fanLines.some(([, x, y]) => Math.abs((y - 10) / (x - 50) - 0.2) < 1e-9)).toBe(true);
  });
  it('renders elliptical Fibonacci rings and background bands', () => {
    const drawing = { id: 'circles', type: 'fib_circles' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 10 }, { timeSec: 2, price: 20 },
    ] };
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [drawing]);
    expect(calls).toContainEqual(['ellipse', 50, 10, 50 * Math.SQRT2, 10 * Math.SQRT2, 0, 0, Math.PI * 2]);
    expect(calls.some(call => call[0] === 'fill' && call[1] === 'evenodd' as unknown)).toBe(true);
    expect(labels).toContain('0.236'); expect(labels).toContain('4.618');
  });
  it('renders Fibonacci time zones at projected bar-index multiples', () => {
    const drawing = { id: 'tz', type: 'fib_timezone' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 10 }, { timeSec: 2, price: 20 },
    ] };
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [drawing]);
    expect(calls).toContainEqual(['moveTo', 50, 0]);
    expect(calls).toContainEqual(['lineTo', 50, 200]);
    expect(calls).toContainEqual(['moveTo', 150, 0]);
    expect(labels).toContain('2');
    expect(labels).not.toContain('89');
  });
  it('renders trend-based Fibonacci prices from all three anchors', () => {
    const drawing = { id: 'fib', type: 'fib_trend_ext' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 10 }, { timeSec: 2, price: 20 }, { timeSec: 3, price: 15 },
    ] };
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [drawing]);
    expect(calls).toContainEqual(['moveTo', 50, 15]);
    expect(calls).toContainEqual(['lineTo', 170, 15]);
    expect(calls).toContainEqual(['moveTo', 50, 25]);
    expect(labels).toContain('1 (25.0000)');
    expect(labels).toContain('1.618 (31.1800)');
    expect(labels).toContain('4.236 (57.3600)');
  });
  it('renders two-anchor speed/resistance fan rays, projected bar levels, bands, and labels', () => {
    const fan = { id: 'fib-fan', type: 'fib_speed_resist_fan' as const, color: '#2962ff', reverse: false, points: [
      { timeSec: 1, price: 10 }, { timeSec: 4, price: 30 },
    ] };
    const bars = [1, 2, 4].map(time => ({ time: time * 1000, open: 10, high: 30, low: 5, close: 20, volume: 1 }));
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, [fan], bars);
    expect(calls).toContainEqual(['moveTo', 50, 30]);
    expect(calls).toContainEqual(['lineTo', 200, 30]);
    // Bar-index coefficient 0.5 rounds to index 1 (time=2), not the screen midpoint.
    expect(calls).toContainEqual(['moveTo', 100, 10]);
    expect(calls).toContainEqual(['lineTo', 100, 30]);
    expect(labels).toEqual(expect.arrayContaining(['0', '0.25', '0.382', '0.5', '0.618', '0.75', '1']));
    expect(calls.some(call => call[0] === 'fill')).toBe(true);
  });
  it('renders measured lines and clearly labels the viewport-dependent angle', () => {
    const markers = (['info_line', 'trend_angle'] as const).map(type => ({ id: type, type, color: '#2962ff', points: [{ timeSec: 1, price: 20 }, { timeSec: 2, price: 30 }] }));
    const { calls, labels } = render(calculatePaneLayout(state, rect), 400, markers);
    expect(calls).toContainEqual(['moveTo', 50, 20]);
    expect(calls).toContainEqual(['lineTo', 100, 30]);
    expect(labels.filter(label => label.includes('screen -11.3°'))).toHaveLength(2);
    expect(labels.some(label => label.includes('— bars'))).toBe(true);
  });
  it('renders both parallel channel edges through their anchors', () => {
    const channel = { id: 'channel', type: 'parallel_channel' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 20 }, { timeSec: 2, price: 30 }, { timeSec: 1.5, price: 40 },
    ] };
    const { calls } = render(calculatePaneLayout(state, rect), 400, [channel]);
    expect(calls).toContainEqual(['moveTo', 50, 20]);
    expect(calls).toContainEqual(['lineTo', 100, 30]);
    expect(calls).toContainEqual(['moveTo', 75, 40]);
    expect(calls).toContainEqual(['lineTo', 125, 50]);
  });
  it('renders a rotated rectangle using the third point as screen-space height', () => {
    const shape = { id: 'rot', type: 'rotated_rectangle' as const, color: '#2962ff', points: [
      { timeSec: 1, price: 20 }, { timeSec: 2, price: 20 }, { timeSec: 1.5, price: 40 },
    ] };
    const { calls } = render(calculatePaneLayout(state, rect), 400, [shape]);
    expect(calls).toContainEqual(['moveTo', 50, 20]);
    expect(calls).toContainEqual(['lineTo', 100, 20]);
    expect(calls).toContainEqual(['lineTo', 100, 40]);
    expect(calls).toContainEqual(['lineTo', 50, 40]);
  });
  it('fills rect with custom backgroundColor and skips fill when backgroundOpacity is 0', () => {
    const customRect = {
      id: 'rect1',
      type: 'rect' as const,
      color: '#089981',
      backgroundColor: '#ff9800',
      backgroundOpacity: 0.35,
      points: [{ timeSec: 1, price: 20 }, { timeSec: 2, price: 40 }],
    };
    const { calls } = render(calculatePaneLayout(state, rect), 400, [customRect]);
    expect(calls).toContainEqual(['fillRect', 50, 20, 50, 20]);
    expect(calls).toContainEqual(['strokeRect', 50, 20, 50, 20]);

    const transparentRect = { ...customRect, id: 'rect2', backgroundOpacity: 0 };
    const { calls: callsNoFill } = render(calculatePaneLayout(state, rect), 400, [transparentRect]);
    expect(callsNoFill).not.toContainEqual(['fillRect', 50, 20, 50, 20]);
    expect(callsNoFill).toContainEqual(['strokeRect', 50, 20, 50, 20]);
  });
  it('renders directional arrow and flag marker paths', () => {
    const markers = (['arrow_left', 'arrow_right', 'flag'] as const).map(type => ({ id: type, type, color: '#2962ff', points: [{ timeSec: 1, price: 20 }] }));
    const { calls } = render(calculatePaneLayout(state, rect), 400, markers);
    expect(calls).toContainEqual(['moveTo', 66, 20]);
    expect(calls).toContainEqual(['moveTo', 34, 20]);
    expect(calls).toContainEqual(['translate', 49.5, -2.5]);
    expect(calls).toContainEqual(['lineTo', 0, 21]);
    expect(calls).toContainEqual(['moveTo', 6.87, 0]);
  });
  it('clips every study to its own plot and draws independent axis values and dividers', () => {
    const layout = calculatePaneLayout(state, rect);
    const { calls, labels } = render(layout);
    for (const pane of layout.panes.slice(1)) {
      const p = pane.plotBounds;
      expect(calls).toContainEqual(['rect', p.x, p.y, p.width, p.height]);
      const a = pane.axisBounds;
      expect(calls).toContainEqual(['rect', a.x, a.y, a.width, a.height]);
    }
    for (const { bounds: b } of layout.dividers) expect(calls).toContainEqual(['fillRect', b.x, b.y, b.width, b.height]);
    expect(labels).toContain('15.0000');
    expect(labels).toContain('1500.00');
  });
  it('uses resized geometry and hides other studies when maximized', () => {
    const resized = calculatePaneLayout(resizePaneDivider(state, rect, 'main', 40), rect);
    const { calls } = render(resized);
    const p = resized.panes[1].plotBounds;
    expect(calls).toContainEqual(['rect', p.x, p.y, p.width, p.height]);
    const maximized = calculatePaneLayout({ ...state, maximizedId: studyPaneId('macd') }, rect);
    const result = render(maximized, 0);
    expect(result.labels).toContain('1500.00');
    expect(result.labels).not.toContain('15.0000');
    const plot = maximized.panes[0].plotBounds;
    expect(result.calls).toContainEqual(['rect', plot.x, plot.y, plot.width, plot.height]);
    const restored = render(calculatePaneLayout(state, rect));
    expect(restored.labels).toContain('15.0000');
    expect(restored.labels).toContain('1500.00');
  });

  it('delegates D03–D10 tools (pitchfork, gannbox, callout, long_position, anchored_vwap, fixed_range_volume_profile) and preserves z-order', () => {
    const bars = [
      { time: 1_000, open: 100, high: 110, low: 95, close: 108, volume: 120 },
      { time: 2_000, open: 108, high: 120, low: 105, close: 118, volume: 240 },
      { time: 3_000, open: 118, high: 126, low: 112, close: 115, volume: 180 },
      { time: 4_000, open: 115, high: 130, low: 114, close: 128, volume: 300 },
    ];
    const drawings = [
      {
        id: 'pf-1',
        type: 'pitchfork',
        color: '#2962ff',
        points: [
          { timeSec: 1, price: 100 },
          { timeSec: 2, price: 120 },
          { timeSec: 3, price: 110 },
        ],
      },
      {
        id: 'gb-1',
        type: 'gannbox',
        color: '#ff9800',
        points: [
          { timeSec: 1, price: 95 },
          { timeSec: 4, price: 130 },
        ],
      },
      {
        id: 'co-1',
        type: 'callout',
        color: '#ffffff',
        text: 'Z-First',
        points: [
          { timeSec: 2, price: 115 },
          { timeSec: 3, price: 125 },
        ],
      },
      {
        id: 'lp-1',
        type: 'long_position',
        color: '#808080',
        points: [
          { timeSec: 1, price: 100 },
          { timeSec: 4, price: 130 },
          { timeSec: 4, price: 90 },
        ],
      },
      {
        id: 'av-1',
        type: 'anchored_vwap',
        color: '#1e88e5',
        points: [{ timeSec: 1, price: 100 }],
      },
      {
        id: 'vp-1',
        type: 'fixed_range_volume_profile',
        color: '#2962ff',
        points: [
          { timeSec: 1, price: 95 },
          { timeSec: 4, price: 130 },
        ],
      },
      {
        id: 'co-2',
        type: 'callout',
        color: '#ffffff',
        text: 'Z-Last',
        points: [
          { timeSec: 3, price: 120 },
          { timeSec: 4, price: 130 },
        ],
      },
    ] as unknown as OverlayRenderState['drawings'];

    const { calls, labels, colors } = render(calculatePaneLayout(state, rect), 400, drawings, bars);

    // Profit/loss zones from long_position + POC line (#ff5252) from fixed_range_volume_profile
    expect(colors).toContainEqual(['fillStyle', '#08998133']);
    expect(colors).toContainEqual(['fillStyle', '#F2364533']);
    expect(colors).toContainEqual(['strokeStyle', '#ff5252']);
    // Risk/Reward stats label rendered
    expect(labels.some((l) => l.includes('R:R 3.00'))).toBe(true);
    // Z-order: earlier drawing label drawn before later drawing label
    const firstIdx = labels.indexOf('Z-First');
    const lastIdx = labels.indexOf('Z-Last');
    expect(firstIdx).toBeGreaterThanOrEqual(0);
    expect(lastIdx).toBeGreaterThan(firstIdx);
    // Anchored VWAP + Pitchfork + GannBox emitted stroke operations
    expect(calls.filter((c) => c[0] === 'stroke').length).toBeGreaterThan(10);
  });

  it('renders multiple execution shapes on the same bar without overlapping arrows', () => {
    const bars = [
      { time: 1_000, open: 100, high: 110, low: 95, close: 108, volume: 100 },
      { time: 2_000, open: 108, high: 120, low: 105, close: 118, volume: 120 },
    ];
    const executions: OverlayRenderState['executions'] = [
      {
        id: 'ex-1',
        chartId: 'c1',
        price: 100,
        time: 2,
        direction: 'buy',
        text: 'Buy #1',
        tooltip: '',
        arrowHeight: 8,
        arrowSpacing: 4,
        font: '12px sans-serif',
        textColor: '#26a69a',
        arrowColor: '#26a69a',
        removed: false,
      },
      {
        id: 'ex-2',
        chartId: 'c1',
        price: 100,
        time: 2,
        direction: 'buy',
        text: 'Buy #2',
        tooltip: '',
        arrowHeight: 8,
        arrowSpacing: 4,
        font: '12px sans-serif',
        textColor: '#26a69a',
        arrowColor: '#26a69a',
        removed: false,
      },
    ];
    const { labels, colors } = render(
      calculatePaneLayout(state, rect),
      400,
      [],
      bars,
      undefined,
      [],
      null,
      'en-US',
      [],
      executions,
    );
    expect(labels).toContain('Buy #1');
    expect(labels).toContain('Buy #2');
    expect(colors.filter((c) => c[0] === 'fillStyle' && c[1] === '#26a69a').length).toBeGreaterThanOrEqual(4);
  });
});

