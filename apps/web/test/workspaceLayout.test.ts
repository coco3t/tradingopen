import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceLayout } from '../src/chart/workspace-layout';

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    getToken: vi.fn<() => string | null>(() => null),
    getAllCharts: vi.fn(),
    saveChart: vi.fn(),
    getChartContent: vi.fn(),
    removeChart: vi.fn(),
  },
}));

vi.mock('../src/services/api', () => ({ api: apiMock }));

const workspace: WorkspaceLayout = {
  schemaVersion: 1,
  engine: 'rust',
  layout: '2x2',
  activeChartIndex: 2,
  charts: [
    { id: 'alpha', symbol: 'BTCUSDT', interval: '15', chartType: 9 },
    { id: 'beta', symbol: 'ETHUSDT', interval: '5', chartType: 2 },
    { id: 'gamma', symbol: 'SOLUSDT', interval: '60', chartType: 10 },
    { id: 'delta', symbol: 'BNBUSDT', interval: '1D', chartType: 0 },
  ],
  syncSymbol: false,
  syncInterval: true,
  theme: 'dark',
  locale: 'en',
  chartStates: { gamma: { viewport: { from: 10, to: 20 } } },
};

function makeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
  };
}

describe('workspace layout persistence', () => {
  it('round-trips the per-chart countdown preference and ignores malformed values', async () => {
    const { parseRustPaneState, parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    const parsed = parseWorkspaceLayout({ ...workspace, chartStates: { alpha: { drawings: [], showCountdown: true }, beta: { drawings: [], showCountdown: 'yes' } } });
    expect(parseRustPaneState(parsed.chartStates.alpha).showCountdown).toBe(true);
    expect(parseRustPaneState(parsed.chartStates.beta).showCountdown).toBeUndefined();
    expect(parseRustPaneState({ drawings: [], showCountdown: 'yes' }).showCountdown).toBeUndefined();
    expect(parseRustPaneState({ drawings: [] }).showCountdown).toBeUndefined();
  });
  it('restores supported per-pane display zones and ignores unknown values', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [], timezone: 'Asia/Shanghai' }))).timezone).toBe('Asia/Shanghai');
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [], timezone: 'exchange' }))).timezone).toBe('exchange');
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [], linePriceSource: 'high' }))).priceSource).toBe('high');
    expect(parseRustPaneState({ drawings: [], linePriceSource: 'volume' }).priceSource).toBeUndefined();
    expect(parseRustPaneState({ drawings: [], priceSource: 'low' }).priceSource).toBe('low');
    expect(parseRustPaneState({ drawings: [], priceSource: 'high', baselinePriceSource: 'low', steplinePriceSource: 'open' })).toMatchObject({ priceSource: 'high', baselinePriceSource: 'low', steplinePriceSource: 'open' });
    expect(parseRustPaneState({ drawings: [], areaPriceSource: 'open', columnPriceSource: 'high', lineWithMarkersPriceSource: 'low' })).toMatchObject({ areaPriceSource: 'open', columnPriceSource: 'high', lineWithMarkersPriceSource: 'low' });
    expect(parseRustPaneState({ drawings: [], baselineBaseLevelPercentage: 25 })).toMatchObject({ baselineBaseLevelPercentage: 25 });
    expect(parseRustPaneState({ drawings: [], baselineBaseLevelPercentage: 101 }).baselineBaseLevelPercentage).toBeUndefined();
    expect(parseRustPaneState({ drawings: [], timezone: 'invalid' }).timezone).toBeUndefined();
  });

  it('restores ATR without inventing a fixed size and restores an explicit fixed size', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const { resolveRenkoBrickSize } = await import('../src/chart/renko-settings');
    const atrPane = parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [], renkoAtrLengths: { NEG: 14 } })));
    expect(resolveRenkoBrickSize(atrPane.renkoSizes?.NEG, -3, atrPane.renkoAtrLengths?.NEG ?? 0)).toEqual({ size: 1, persistSize: false });
    const fixedPane = parseRustPaneState(JSON.parse(JSON.stringify({ ...atrPane, renkoAtrLengths: { NEG: 0 }, renkoSizes: { NEG: 1 } })));
    expect(resolveRenkoBrickSize(fixedPane.renkoSizes?.NEG, -3, fixedPane.renkoAtrLengths?.NEG ?? 0)).toEqual({ size: 1, persistSize: true });
  });
  it('restores validated Renko ATR lengths per symbol', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const saved = JSON.parse(JSON.stringify({ drawings: [], renkoAtrLengths: { BTC: 14, ETH: 0, BAD: -1, FRACTION: 1.5, BIG: 4294967296 } }));
    expect(parseRustPaneState(saved).renkoAtrLengths).toEqual({ BTC: 14, ETH: 0 });
  });
  it('round trips a single-anchor dot marker and rejects malformed point counts', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'dot', type: 'dot', color: '#2962ff', points: [{ timeSec: 1, price: 2 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: [...drawing.points, { timeSec: 3, price: 4 }] }] }).drawings).toEqual([]);
  });
  it('round trips a single-anchor price label and rejects malformed point counts', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'price-label', type: 'price_label', color: '#2962ff', points: [{ timeSec: 1, price: 0.25 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: [...drawing.points, { timeSec: 3, price: 4 }] }] }).drawings).toEqual([]);
  });

  it('restores a nondegenerate Gann fan and rejects invalid axes', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'gann', type: 'gannbox_fan', color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: [drawing.points[0], { timeSec: 1, price: 4 }] }, { ...drawing, points: [drawing.points[0], { timeSec: 3, price: 2 }] }] }).drawings).toEqual([]);
  });
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
    vi.clearAllMocks();
    apiMock.getToken.mockReturnValue(null);
  });

  it('restores two-anchor Fibonacci circles and rejects incomplete drawings', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'circles', type: 'fib_circles', color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: drawing.points.slice(0, 1) }] }).drawings).toEqual([]);
  });

  it('restores two-anchor Fibonacci time zones and rejects zero time intervals', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'tz', type: 'fib_timezone', color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: [drawing.points[0], { timeSec: 1, price: 5 }] }] }).drawings).toEqual([]);
  });

  it('round trips three-anchor trend Fibonacci extensions and rejects incomplete ones', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'fib', type: 'fib_trend_ext', color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }, { timeSec: 5, price: 3 }] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [drawing] }))).drawings).toEqual([drawing]);
    expect(parseRustPaneState({ drawings: [{ ...drawing, points: drawing.points.slice(0, 2) }] }).drawings).toEqual([]);
  });

  it('round trips info lines and trend angles', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawings = ['info_line', 'trend_angle'].map(type => ({ id: type, type, color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }] }));
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings }))).drawings).toEqual(drawings);
    expect(parseRustPaneState({ drawings: drawings.map(d => ({ ...d, points: d.points.slice(0, 1) })) }).drawings).toEqual([]);
  });

  it('round trips a valid parallel channel and rejects malformed or collapsed baselines', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const channel = { id: 'channel', type: 'parallel_channel', color: '#2962ff', points: [
      { timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }, { timeSec: 2, price: 8 },
    ] };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [channel] }))).drawings).toEqual([channel]);
    expect(parseRustPaneState({ drawings: [{ ...channel, points: channel.points.slice(0, 2) }] }).drawings).toEqual([]);
    expect(parseRustPaneState({ drawings: [{ ...channel, points: [channel.points[0], channel.points[0], channel.points[2]] }] }).drawings).toEqual([]);
    const rectangle = { ...channel, type: 'rotated_rectangle', lineWidth: 3, lineStyle: 'dashed' };
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [rectangle] }))).drawings).toEqual([rectangle]);
    expect(parseRustPaneState({ drawings: [{ ...rectangle, points: rectangle.points.slice(0, 2) }, { ...rectangle, points: [rectangle.points[0], rectangle.points[0], rectangle.points[2]] }] }).drawings).toEqual([]);
  });

  it('round trips left and right arrows and flags with exactly one finite anchor', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawings = ['arrow_left', 'arrow_right', 'flag'].map(type => ({ id: type, type, color: '#2962ff', points: [{ timeSec: 1, price: 2 }] }));
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings }))).drawings).toEqual(drawings);
    expect(parseRustPaneState({ drawings: drawings.map(d => ({ ...d, points: [] })) }).drawings).toEqual([]);
    expect(parseRustPaneState({ drawings: drawings.map(d => ({ ...d, points: [...d.points, d.points[0]] })) }).drawings).toEqual([]);
  });

  it('persists relative price scale modes and ignores unknown modes', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    for (const mode of [2, 3]) {
      expect(parseRustPaneState({ viewport: { from: 1, to: 2, priceScaleMode: mode } }).viewport?.priceScaleMode).toBe(mode);
    }
    expect(parseRustPaneState({ viewport: { from: 1, to: 2, priceScaleMode: 4 } }).viewport?.priceScaleMode).toBeUndefined();
  });

  it('round trips Renko styles and valid per-symbol brick sizes', async () => {
    const { parseRustPaneState, parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    const parsed = parseWorkspaceLayout({ ...workspace, charts: [{ ...workspace.charts[0], chartType: 4 }], chartStates: { alpha: { renkoSizes: { BTCUSDT: 600, ETHUSDT: 0, BAD: '2' } } } });
    expect(parsed.charts[0].chartType).toBe(4);
    expect(parseRustPaneState(parsed.chartStates.alpha).renkoSizes).toEqual({ BTCUSDT: 600 });
    expect(parseRustPaneState({ drawings: [] }).renkoSizes).toBeUndefined();
  });

  it('round trips Kagi style and valid per-symbol reversal values alongside legacy state', async () => {
    const { parseRustPaneState, parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    const layout = { ...workspace, charts: [{ ...workspace.charts[0], chartType: 5 }], chartStates: { alpha: { renkoSizes: { BTCUSDT: 600 }, kagiReversals: { BTCUSDT: 12.5, ETHUSDT: 0, BAD: '2', INF: Infinity }, drawings: [] } } };
    const parsed = parseWorkspaceLayout(JSON.parse(JSON.stringify(layout)));
    expect(parsed.charts[0].chartType).toBe(5);
    expect(parseRustPaneState(parsed.chartStates.alpha)).toEqual({ drawings: [], renkoSizes: { BTCUSDT: 600 }, kagiReversals: { BTCUSDT: 12.5 } });
    expect(parseRustPaneState({ renkoSizes: { BTCUSDT: 600 } }).kagiReversals).toBeUndefined();
  });

  it('restores Point and Figure style and rejects invalid per-symbol parameters', async () => {
    const { parseRustPaneState, parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    const parsed = parseWorkspaceLayout({ ...workspace, charts: [{ ...workspace.charts[0], chartType: 6 }], chartStates: { alpha: { pointFigureParameters: {
      BTCUSDT: { boxSize: 100, reversalBoxes: 3 }, BAD_SIZE: { boxSize: 0, reversalBoxes: 3 }, BAD_COUNT: { boxSize: 1, reversalBoxes: 1.5 }, TOO_BIG: { boxSize: 1, reversalBoxes: 4294967296 }, BAD_TYPE: { boxSize: '1', reversalBoxes: 3 },
    } } } });
    expect(parsed.charts[0].chartType).toBe(6);
    expect(parseRustPaneState(parsed.chartStates.alpha).pointFigureParameters).toEqual({ BTCUSDT: { boxSize: 100, reversalBoxes: 3 } });
    expect(parseRustPaneState({}).pointFigureParameters).toBeUndefined();
  });

  it('preserves validated comparison settings for a pane', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const pane = parseRustPaneState({ comparisons: [{ exchange: 'OKX', symbol: 'btc-usdt', color: '#ff9800' }, { exchange: 'bad', symbol: 'X', color: '#ffffff' }] });
    expect(pane.comparisons).toEqual([{ exchange: 'OKX', symbol: 'BTC-USDT', color: '#ff9800' }]);
    const configured = parseRustPaneState({ comparisons: [{ exchange: 'OKX', symbol: 'btc-usdt', color: '#ff9800', priceSource: 'hlc3' }] });
    expect(configured.comparisons?.[0].priceSource).toBe('hlc3');
    expect(parseRustPaneState(JSON.parse(JSON.stringify(configured))).comparisons?.[0].priceSource).toBe('hlc3');
    const independent = parseRustPaneState(JSON.parse(JSON.stringify({ comparisons: [{ exchange: 'OKX', symbol: 'BTC', color: '#ff9800', priceSource: 'high', priceScale: 'new-right' }] })));
    expect(independent.comparisons?.[0]).toMatchObject({ priceSource: 'high', priceScale: 'new-right' });
    expect(parseRustPaneState({ comparisons: [{ exchange: 'OKX', symbol: 'BTC', color: '#ff9800', priceScale: 'bad' }] }).comparisons?.[0].priceScale).toBeUndefined();
    expect(parseRustPaneState({ comparisons: [{ exchange: 'OKX', symbol: 'btc-usdt', color: '#ff9800', priceSource: 'bad' }] }).comparisons?.[0].priceSource).toBeUndefined();
  });

  it('restores valid pane drawings and ignores malformed legacy data', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = { id: 'line', type: 'trendline', color: '#2962ff', points: [{ timeSec: 10, price: 2 }, { timeSec: 20, price: 3 }] };
    expect(parseRustPaneState({ drawings: [drawing, { ...drawing, points: [] }], viewport: { from: 10, to: 20, autoScale: true } })).toEqual({ drawings: [drawing], viewport: { from: 10, to: 20, autoScale: true } });
    expect(parseRustPaneState({ viewport: { from: 20, to: 10 } })).toEqual({ drawings: [] });
    expect(parseRustPaneState(null)).toEqual({ drawings: [] });
    const point = { timeSec: 10, price: 20 };
    const newDrawings = ['horizontal_ray', 'extended', 'arrow', 'circle'].map(type => ({ id: type, type, color: 'blue', points: type === 'horizontal_ray' ? [point] : [point, point] }));
    const state = { drawings: newDrawings, viewport: { from: 1, to: 2, priceScaleMode: 1 } };
    expect(parseRustPaneState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseRustPaneState({ drawings: [{ ...newDrawings[0], points: [point, point] }], viewport: { from: 1, to: 2, priceScaleMode: 4 } })).toEqual({ drawings: [], viewport: { from: 1, to: 2 } });
    const extra = ['cross_line', 'arrow_up', 'arrow_down', 'ellipse', 'triangle'].map(type => ({ id: type, type, color: 'blue', points: Array(type === 'triangle' ? 3 : type === 'ellipse' ? 2 : 1).fill(point) }));
    expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: extra }))).drawings).toEqual(extra);
    expect(parseRustPaneState({ drawings: extra.map(item => ({ ...item, points: [...item.points, point] })) }).drawings).toEqual([]);
  });

  it('parses stable pane IDs, each pane style, and chart state', async () => {
    const { parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    const parsed = parseWorkspaceLayout(JSON.stringify(workspace));
    expect(parsed.charts.map(({ id, chartType }) => [id, chartType])).toEqual([
      ['alpha', 9], ['beta', 2], ['gamma', 10], ['delta', 0],
    ]);
    expect(parsed.activeChartIndex).toBe(2);
    expect(parsed.chartStates).toEqual(workspace.chartStates);
  });

  it('rehydrates the last workspace from local storage', async () => {
    const { readStoredWorkspace, WORKSPACE_STORAGE_KEY } = await import('../src/chart/workspace-layout');
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
    expect(readStoredWorkspace()?.charts.map((chart) => chart.chartType)).toEqual([9, 2, 10, 0]);
  });

  it('rejects duplicate IDs even when a missing pane uses its default ID', async () => {
    const { parseWorkspaceLayout } = await import('../src/chart/workspace-layout');
    expect(() => parseWorkspaceLayout({
      ...workspace,
      charts: [{ id: 'pane_1', symbol: 'BTCUSDT', interval: '15', chartType: 1 }],
    })).toThrow('Duplicate chart pane ID pane_1');
  });

  it('saves, lists, loads, renames, and deletes guest layouts', async () => {
    const { SaveLoadAdapter } = await import('../src/chart/save-load-adapter');
    const adapter = new SaveLoadAdapter();
    const first = await adapter.saveWorkspace('My layout', workspace);
    expect(first.source).toBe('local');
    expect((await adapter.listWorkspaces()).map(({ name }) => name)).toEqual(['My layout']);
    expect(JSON.parse(await adapter.loadWorkspace(first.id)).charts[1].chartType).toBe(2);

    await adapter.saveWorkspace('Updated layout', workspace, first.id);
    expect((await adapter.listWorkspaces())[0].name).toBe('Updated layout');
    await adapter.renameWorkspace(first.id, 'Renamed layout');
    expect((await adapter.listWorkspaces())[0].name).toBe('Renamed layout');
    await adapter.deleteWorkspace(first.id);
    expect(await adapter.listWorkspaces()).toEqual([]);
    await expect(adapter.loadWorkspace(first.id)).rejects.toThrow('not found');
  });

  it('propagates a server save failure for the toolbar to display', async () => {
    const { SaveLoadAdapter } = await import('../src/chart/save-load-adapter');
    apiMock.getToken.mockReturnValue('signed-in');
    apiMock.saveChart.mockRejectedValue(new Error('permission denied'));
    const adapter = new SaveLoadAdapter();
    await expect(adapter.saveWorkspace('My layout', workspace)).rejects.toThrow('permission denied');
  });

  it('restores the active pane and its saved style through the chart store', async () => {
    const { useChartStore } = await import('../src/stores/chartStore');
    useChartStore.getState().restoreLayout(workspace, { id: 'saved-id', name: 'Saved', source: 'local' });
    const state = useChartStore.getState();
    expect(state.activeChartIndex).toBe(2);
    expect(state.symbol).toBe('SOLUSDT');
    expect(state.chartType).toBe(10);
    expect(state.exportLayout().charts.map((chart) => chart.chartType)).toEqual([9, 2, 10, 0]);
    expect(state.savedLayoutId).toBe('saved-id');
  });
  it('persists pane groups independently and retains absent members for drawing undo', async () => {
    const { parseRustPaneState, parseWorkspaceLayout, setDrawingGroups } = await import('../src/chart/workspace-layout');
    const groups = [{ id: 'g', name: 'Notes', collapsed: true, drawingIds: ['deleted-for-now'] }];
    const alpha = setDrawingGroups({ drawings: [], legacyField: 7 }, groups);
    const workspace = parseWorkspaceLayout(JSON.stringify({ charts: [{ id: 'alpha', symbol: 'BTC', interval: '1' }, { id: 'beta', symbol: 'ETH', interval: '1' }], chartStates: { alpha, beta: { drawings: [] } } }));
    expect(parseRustPaneState(workspace.chartStates.alpha).drawingGroups).toEqual(groups);
    expect(parseRustPaneState(workspace.chartStates.beta).drawingGroups).toBeUndefined();
    expect((workspace.chartStates.alpha as Record<string, unknown>).legacyField).toBe(7);
    // Canvas persistence parses and spreads the current state before writing drawings.
    expect(parseRustPaneState({ ...parseRustPaneState(workspace.chartStates.alpha), drawings: [] }).drawingGroups).toEqual(groups);
    expect(parseRustPaneState({ drawingGroups: [groups[0], { ...groups[0] }, { id: 'g2', name: 'Second', drawingIds: ['deleted-for-now', 'other'] }] }).drawingGroups)
      .toEqual([groups[0], { id: 'g2', name: 'Second', collapsed: false, drawingIds: ['other'] }]);
  });

});

it('persists and restores speed/resistance fan anchors and explicit reverse orientation', async () => {
  const { parseRustPaneState } = await import('../src/chart/workspace-layout');
  const fan = {
    id: 'fan-1', type: 'fib_speed_resist_fan', color: '#2962ff', reverse: true,
    points: [{ timeSec: 1, price: 10 }, { timeSec: 3, price: 20 }],
  };
  const state = parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [fan] })));
  expect(state.drawings).toEqual([fan]);
  // Canvas persists by spreading the parsed pane state, so fan orientation survives later writes.
  expect(parseRustPaneState({ ...state, drawings: state.drawings }).drawings).toEqual([fan]);
  expect(parseRustPaneState({ drawings: [{ ...fan, reverse: 'yes' }] }).drawings).toEqual([]);
});


describe('drawing property persistence', () => {
  it('restores supported styles and drops malformed optional styles without dropping the drawing', async () => {
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const line = { id: 'x', type: 'trendline', color: '#123456', points: [{ timeSec: 1, price: 2 }, { timeSec: 3, price: 4 }] };
    const valid = parseRustPaneState({ drawings: [{ ...line, lineWidth: 3, lineStyle: 'dashed' }] }).drawings[0];
    expect(valid.lineWidth).toBe(3); expect(valid.lineStyle).toBe('dashed');
    const malformed = parseRustPaneState({ drawings: [{ ...line, lineWidth: -10, lineStyle: 'bad' }] }).drawings[0];
    expect(malformed).toBeDefined(); expect(malformed.lineWidth).toBeUndefined(); expect(malformed.lineStyle).toBeUndefined();
    expect(parseRustPaneState({ drawings: [line] }).drawings[0]).toEqual(line);
  });
});
