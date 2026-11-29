import { isTimezoneSelection, type TimezoneSelection } from './display-timezone';
import { parseCandleStyle, type CandleStyle } from './candle-style';
import { restorePaneLayout, type PaneLayoutState } from './pane-layout';
import { getToolRequiredPoints } from './drawing-registry';

export type ChartLayoutType = '1x1' | '1x2' | '2x1' | '2x2';

export interface ChartPaneConfig {
  id: string;
  symbol: string;
  interval: string;
  chartType: number;
}

export interface WorkspaceLayout {
  schemaVersion: 1;
  engine: 'rust';
  layout: ChartLayoutType;
  activeChartIndex: number;
  charts: ChartPaneConfig[];
  syncSymbol: boolean;
  syncInterval: boolean;
  syncCrosshair: boolean;
  theme: 'dark' | 'light';
  locale: 'en' | 'zh';
  chartStates: Record<string, unknown>;
  pine?: unknown;
  savedLayoutId?: string;
  savedLayoutName?: string;
  savedLayoutSource?: 'server' | 'local';
}

export const WORKSPACE_STORAGE_KEY = 'tradingopen_workspace_v1';
export const DEFAULT_CHARTS: ChartPaneConfig[] = [
  { id: 'pane_0', symbol: 'BTCUSDT', interval: '15', chartType: 1 },
  { id: 'pane_1', symbol: 'ETHUSDT', interval: '5', chartType: 1 },
  { id: 'pane_2', symbol: 'SOLUSDT', interval: '15', chartType: 1 },
  { id: 'pane_3', symbol: 'BNBUSDT', interval: '60', chartType: 1 },
];

const SUPPORTED_CHART_TYPES = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21]);

export function visiblePaneCount(layout: ChartLayoutType): number {
  return layout === '1x1' ? 1 : layout === '2x2' ? 4 : 2;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseWorkspaceLayout(input: unknown): WorkspaceLayout {
  const value: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  if (!isRecord(value)) throw new Error('Invalid workspace layout');
  if (value.schemaVersion !== undefined && value.schemaVersion !== 1) {
    throw new Error(`Unsupported workspace schema version ${String(value.schemaVersion)}`);
  }
  if (value.engine !== undefined && value.engine !== 'rust') {
    throw new Error('This layout requires its original chart engine');
  }
  if (!Array.isArray(value.charts) || value.charts.length === 0 || value.charts.length > 4) {
    throw new Error('Workspace requires between one and four chart panes');
  }
  const usedIds = new Set<string>();
  const charts = DEFAULT_CHARTS.map((fallback, index) => {
    const chart: unknown = (value.charts as unknown[])[index];
    if (chart === undefined) {
      if (usedIds.has(fallback.id)) throw new Error(`Duplicate chart pane ID ${fallback.id}`);
      usedIds.add(fallback.id);
      return { ...fallback };
    }
    if (!isRecord(chart) || typeof chart.symbol !== 'string' || !chart.symbol.trim()
      || typeof chart.interval !== 'string' || !chart.interval.trim()) {
      throw new Error(`Invalid chart pane ${index + 1}`);
    }
    const id = typeof chart.id === 'string' && chart.id ? chart.id : fallback.id;
    if (usedIds.has(id)) throw new Error(`Duplicate chart pane ID ${id}`);
    usedIds.add(id);
    const chartType = Number.isInteger(chart.chartType) && SUPPORTED_CHART_TYPES.has(Number(chart.chartType))
      ? Number(chart.chartType)
      : Number.isInteger(value.chartType) && SUPPORTED_CHART_TYPES.has(Number(value.chartType))
        ? Number(value.chartType)
        : 1;
    return {
      id, symbol: chart.symbol, interval: chart.interval,
      chartType,
    };
  });
  const layout = ['1x1', '1x2', '2x1', '2x2'].includes(String(value.layout))
    ? value.layout as ChartLayoutType : '1x1';
  const activeChartIndex = Number.isInteger(value.activeChartIndex)
    ? Math.max(0, Math.min(Number(value.activeChartIndex), visiblePaneCount(layout) - 1)) : 0;
  return {
    schemaVersion: 1, engine: 'rust', layout, activeChartIndex, charts,
    syncSymbol: value.syncSymbol !== false, syncInterval: value.syncInterval === true, syncCrosshair: value.syncCrosshair === true,
    theme: value.theme === 'dark' ? 'dark' : 'light', locale: value.locale === 'en' ? 'en' : 'zh',
    chartStates: isRecord(value.chartStates) ? { ...value.chartStates } : {},
    ...(value.pine !== undefined ? { pine: value.pine } : {}),
    ...(typeof value.savedLayoutId === 'string' && value.savedLayoutId ? { savedLayoutId: value.savedLayoutId } : {}),
    ...(typeof value.savedLayoutName === 'string' && value.savedLayoutName ? { savedLayoutName: value.savedLayoutName } : {}),
    ...(value.savedLayoutSource === 'server' || value.savedLayoutSource === 'local'
      ? { savedLayoutSource: value.savedLayoutSource } : {}),
  };
}

export function readStoredWorkspace(): WorkspaceLayout | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    return raw ? parseWorkspaceLayout(raw) : null;
  } catch {
    return null;
  }
}


export interface DrawingGroup {
  id: string;
  name: string;
  collapsed: boolean;
  drawingIds: string[];
}

/** Preferences controlled by the general chart-properties dialog. */
export interface ChartCanvasSettings {
  showGrid: boolean;
  showCrosshair: boolean;
}

export interface ChartLegendSettings {
  showMainSeries: boolean;
  showStudies: boolean;
  showComparisons: boolean;
}

export interface RustPaneState {
  /** TradingView mainSeriesProperties.showCountdown; defaults to false. */
  showCountdown?: boolean;
  timezone?: TimezoneSelection;
  candleStyle?: CandleStyle;
  priceSource?: 'open' | 'high' | 'low' | 'close';
  /** Legacy workspace field retained for migration from earlier builds. */
  linePriceSource?: 'open' | 'high' | 'low' | 'close';
  baselinePriceSource?: 'open' | 'high' | 'low' | 'close';
  steplinePriceSource?: 'open' | 'high' | 'low' | 'close';
  areaPriceSource?: 'open' | 'high' | 'low' | 'close';
  columnPriceSource?: 'open' | 'high' | 'low' | 'close';
  lineWithMarkersPriceSource?: 'open' | 'high' | 'low' | 'close';
  /** TradingView Baseline waterline position; 0 is bottom and 100 is top. */
  baselineBaseLevelPercentage?: number;
  /** Object tree organization, scoped to this pane. */
  drawingGroups?: DrawingGroup[];
  /** Object tree view preference; independent of drawing undo/redo. */
  drawingsCollapsed?: boolean;
  paneLayout?: PaneLayoutState;
  renkoSizes?: Record<string, number>;
  renkoAtrLengths?: Record<string, number>;
  renkoSources?: Record<string, 'close' | 'high_low'>;
  kagiReversals?: Record<string, number>;
  pointFigureParameters?: Record<string, { boxSize: number; reversalBoxes: number }>;
  drawings: import('./DrawingToolbar').ChartDrawing[];
  comparisons?: Array<{ exchange: 'BINANCE' | 'OKX' | 'MOCK'; symbol: string; color: string; source?: 'udf'; sourceId?: string; priceSource?: import('./comparison-series').ComparisonPriceSource; priceScale?: 'main' | 'new-right' }>;
  canvas?: ChartCanvasSettings;
  legend?: ChartLegendSettings;
  viewport?: { from: number; to: number; priceMin?: number; priceMax?: number; autoScale?: boolean; inverted?: boolean; priceScaleMode?: 0 | 1 | 2 | 3 };
}

/** Change only the tree view preference, retaining unrecognized legacy pane fields. */
export function setDrawingsCollapsed(value: unknown, collapsed: boolean): Record<string, unknown> {
  return { ...(isRecord(value) ? value : {}), drawingsCollapsed: collapsed };
}

/** Store tree organization without touching drawing history or unknown pane fields. */
export function setDrawingGroups(value: unknown, groups: DrawingGroup[]): Record<string, unknown> {
  return { ...(isRecord(value) ? value : {}), drawingGroups: groups };
}

/** Ignore malformed or legacy pane payloads while keeping the workspace usable. */
export function parseRustPaneState(value: unknown): RustPaneState {
  if (!isRecord(value)) return { drawings: [] };
  // Keep the persistence boundary aligned with DrawingToolbar's complete TV tool
  // registry. Older snapshots only listed the first wave of tools, which caused
  // valid D03-D10 drawings to disappear after a reload even though they rendered
  // and could be edited in the active session.
  const types = new Set([
    'trendline', 'hline', 'horizontal_ray', 'extended', 'arrow', 'circle', 'vline', 'ray', 'rect', 'fib', 'measure', 'date_range', 'price_range', 'date_price_range', 'cross_line', 'arrow_up', 'arrow_down', 'arrow_left', 'arrow_right', 'flag', 'dot', 'ellipse', 'triangle', 'parallel_channel', 'rotated_rectangle', 'info_line', 'trend_angle', 'fib_trend_ext', 'fib_timezone', 'fib_circles', 'fib_speed_resist_fan', 'gannbox_fan', 'text_note', 'price_label', 'abcd_pattern',
    'disjoint_angle', 'flat_bottom', 'pitchfork', 'schiff_pitchfork', 'schiff_pitchfork_modified', 'inside_pitchfork', 'pitchfan', 'regression_trend',
    'fib_trend_time', 'fib_spiral', 'fib_speed_resist_arcs', 'fib_channel', 'fib_wedge', 'gannbox', 'gannbox_square', 'gannbox_fixed',
    'arc', 'curve', 'double_curve', 'polyline', 'path', 'brush', 'highlighter', 'text', 'anchored_text', 'note', 'anchored_note', 'callout', 'comment', 'balloon', 'price_note', 'signpost',
    'xabcd_pattern', 'cypher_pattern', 'head_and_shoulders', 'triangle_pattern', '3divers_pattern', 'elliott_impulse_wave', 'elliott_correction', 'elliott_triangle_wave', 'elliott_double_combo', 'elliott_triple_combo', 'cyclic_lines', 'time_cycles', 'sine_line',
    'long_position', 'short_position', 'forecast', 'bars_pattern', 'ghost_feed', 'projection', 'anchored_vwap', 'fixed_range_volume_profile',
  ]);
  const drawings = Array.isArray(value.drawings) ? value.drawings.filter((item): item is import('./DrawingToolbar').ChartDrawing => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || !types.has(String(item.type)) || typeof item.color !== 'string' || !Array.isArray(item.points)) return false;
    const drawingType = String(item.type) as import('./DrawingToolbar').ChartDrawing['type'];
    const count = getToolRequiredPoints(drawingType);
    return (item.type !== 'text_note' || (typeof item.text === 'string' && item.text.trim().length > 0 && item.text.length <= 160 && item.text.split('\n').length <= 4)) &&
      (item.type !== 'fib_speed_resist_fan' || item.reverse === undefined || typeof item.reverse === 'boolean') &&
      item.points.length === count && item.points.every((point: unknown) => isRecord(point) && typeof point.timeSec === 'number' && Number.isFinite(point.timeSec) && typeof point.price === 'number' && Number.isFinite(point.price)) &&
      ((item.type !== 'parallel_channel' && item.type !== 'rotated_rectangle') || item.points[0].timeSec !== item.points[1].timeSec || item.points[0].price !== item.points[1].price) &&
      (item.type !== 'fib_timezone' || item.points[0].timeSec !== item.points[1].timeSec) &&
      (item.type !== 'gannbox_fan' || (item.points[0].timeSec !== item.points[1].timeSec && item.points[0].price !== item.points[1].price));
  }).map(item => {
    const result = { ...item };
    if (result.lineWidth !== undefined && (![1, 1.6, 2, 3, 4].includes(result.lineWidth))) delete result.lineWidth;
    if (result.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(result.lineStyle)) delete result.lineStyle;
    return result;
  }) : [];
  const comparisons = Array.isArray(value.comparisons) ? value.comparisons.filter((item): item is NonNullable<RustPaneState['comparisons']>[number] => isRecord(item) && (item.exchange === 'BINANCE' || item.exchange === 'OKX' || item.exchange === 'MOCK') && typeof item.symbol === 'string' && !!item.symbol.trim() && typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color) && (item.source === undefined || (item.source === 'udf' && typeof item.sourceId === 'string' && /^udf-[0-9a-f]{64}$/.test(item.sourceId)))).map(item => { const result = { ...item, symbol: item.source === 'udf' ? item.symbol.trim() : item.symbol.trim().toUpperCase() }; if (result.priceSource && !['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'].includes(result.priceSource)) delete result.priceSource; if (result.priceScale !== 'new-right') delete result.priceScale; return result; }) : [];
  const renkoSizes = isRecord(value.renkoSizes) ? Object.fromEntries(Object.entries(value.renkoSizes).filter(([key, size]) => key && typeof size === 'number' && Number.isFinite(size) && size > 0)) as Record<string, number> : undefined;
  const renkoAtrLengths = isRecord(value.renkoAtrLengths) ? Object.fromEntries(Object.entries(value.renkoAtrLengths).filter(([key, length]) => key && typeof length === 'number' && Number.isInteger(length) && length >= 0 && length <= 0xffffffff)) as Record<string, number> : undefined;
  const renkoSources = isRecord(value.renkoSources) ? Object.fromEntries(Object.entries(value.renkoSources).filter(([key, src]) => key && (src === 'close' || src === 'high_low'))) as Record<string, 'close' | 'high_low'> : undefined;
  const kagiReversals = isRecord(value.kagiReversals) ? Object.fromEntries(Object.entries(value.kagiReversals).filter(([key, size]) => key && typeof size === 'number' && Number.isFinite(size) && size > 0)) as Record<string, number> : undefined;
  const pointFigureParameters = isRecord(value.pointFigureParameters) ? Object.fromEntries(Object.entries(value.pointFigureParameters).filter(([key, params]) => key && isRecord(params) && typeof params.boxSize === 'number' && Number.isFinite(params.boxSize) && params.boxSize > 0 && typeof params.reversalBoxes === 'number' && Number.isInteger(params.reversalBoxes) && params.reversalBoxes >= 1 && params.reversalBoxes <= 0xffffffff).map(([key, params]) => [key, { boxSize: (params as Record<string, number>).boxSize, reversalBoxes: (params as Record<string, number>).reversalBoxes }])) as NonNullable<RustPaneState['pointFigureParameters']> : undefined;
  const usedGroups = new Set<string>();
  const usedDrawings = new Set<string>();
  const drawingGroups: DrawingGroup[] | undefined = Array.isArray(value.drawingGroups)
    ? value.drawingGroups.flatMap((group: unknown) => {
      if (!isRecord(group) || typeof group.id !== 'string' || !group.id || usedGroups.has(group.id)
        || typeof group.name !== 'string' || !group.name.trim() || !Array.isArray(group.drawingIds)) return [];
      usedGroups.add(group.id);
      const drawingIds = group.drawingIds.filter((id: unknown): id is string => {
        if (typeof id !== 'string' || !id || usedDrawings.has(id)) return false;
        usedDrawings.add(id);
        return true;
      });
      return [{ id: group.id, name: group.name.trim(), collapsed: group.collapsed === true, drawingIds }];
    }) : undefined;
  const candleStyle = parseCandleStyle(value.candleStyle);
  const priceSourceValue = value.priceSource ?? value.linePriceSource;
  const priceSource = ['open', 'high', 'low', 'close'].includes(priceSourceValue as string) ? priceSourceValue as 'open' | 'high' | 'low' | 'close' : undefined;
  const baselinePriceSource = ['open', 'high', 'low', 'close'].includes(value.baselinePriceSource as string) ? value.baselinePriceSource as 'open' | 'high' | 'low' | 'close' : undefined;
  const steplinePriceSource = ['open', 'high', 'low', 'close'].includes(value.steplinePriceSource as string) ? value.steplinePriceSource as 'open' | 'high' | 'low' | 'close' : undefined;
  const areaPriceSource = ['open', 'high', 'low', 'close'].includes(value.areaPriceSource as string) ? value.areaPriceSource as 'open' | 'high' | 'low' | 'close' : undefined;
  const columnPriceSource = ['open', 'high', 'low', 'close'].includes(value.columnPriceSource as string) ? value.columnPriceSource as 'open' | 'high' | 'low' | 'close' : undefined;
  const lineWithMarkersPriceSource = ['open', 'high', 'low', 'close'].includes(value.lineWithMarkersPriceSource as string) ? value.lineWithMarkersPriceSource as 'open' | 'high' | 'low' | 'close' : undefined;
  const baselineBaseLevelPercentage = typeof value.baselineBaseLevelPercentage === 'number' && Number.isFinite(value.baselineBaseLevelPercentage) && value.baselineBaseLevelPercentage >= 0 && value.baselineBaseLevelPercentage <= 100 ? value.baselineBaseLevelPercentage : undefined;
  const canvas = isRecord(value.canvas) && typeof value.canvas.showGrid === 'boolean' && typeof value.canvas.showCrosshair === 'boolean'
    ? { showGrid: value.canvas.showGrid, showCrosshair: value.canvas.showCrosshair }
    : undefined;
  const legend = isRecord(value.legend) && typeof value.legend.showMainSeries === 'boolean' && typeof value.legend.showStudies === 'boolean' && typeof value.legend.showComparisons === 'boolean'
    ? { showMainSeries: value.legend.showMainSeries, showStudies: value.legend.showStudies, showComparisons: value.legend.showComparisons }
    : undefined;
  const extras = { ...(typeof value.showCountdown === 'boolean' ? { showCountdown: value.showCountdown } : {}), ...(isTimezoneSelection(value.timezone) ? { timezone: value.timezone } : {}), ...(candleStyle ? { candleStyle } : {}), ...(priceSource ? { priceSource } : {}), ...(baselinePriceSource ? { baselinePriceSource } : {}), ...(steplinePriceSource ? { steplinePriceSource } : {}), ...(areaPriceSource ? { areaPriceSource } : {}), ...(columnPriceSource ? { columnPriceSource } : {}), ...(lineWithMarkersPriceSource ? { lineWithMarkersPriceSource } : {}), ...(baselineBaseLevelPercentage !== undefined ? { baselineBaseLevelPercentage } : {}), ...(drawingGroups ? { drawingGroups } : {}), ...(typeof value.drawingsCollapsed === 'boolean' ? { drawingsCollapsed: value.drawingsCollapsed } : {}), ...(pointFigureParameters ? { pointFigureParameters } : {}), ...(renkoSizes ? { renkoSizes } : {}), ...(renkoAtrLengths ? { renkoAtrLengths } : {}), ...(renkoSources ? { renkoSources } : {}), ...(kagiReversals ? { kagiReversals } : {}), ...(canvas ? { canvas } : {}), ...(legend ? { legend } : {}), ...(value.paneLayout !== undefined ? { paneLayout: restorePaneLayout(value.paneLayout) } : {}) };
  const v = value.viewport;
  if (!isRecord(v) || typeof v.from !== 'number' || typeof v.to !== 'number' || !Number.isFinite(v.from) || !Number.isFinite(v.to) || v.from >= v.to) return { drawings, ...extras, ...(Array.isArray(value.comparisons) ? { comparisons } : {}) };
  return { drawings, ...extras, ...(Array.isArray(value.comparisons) ? { comparisons } : {}), viewport: { from: v.from, to: v.to,
    ...(typeof v.priceMin === 'number' && typeof v.priceMax === 'number' && Number.isFinite(v.priceMin) && Number.isFinite(v.priceMax) && v.priceMin < v.priceMax ? { priceMin: v.priceMin, priceMax: v.priceMax } : {}),
    ...(typeof v.autoScale === 'boolean' ? { autoScale: v.autoScale } : {}),
    ...(typeof v.inverted === 'boolean' ? { inverted: v.inverted } : {}),
    ...(v.priceScaleMode === 0 || v.priceScaleMode === 1 || v.priceScaleMode === 2 || v.priceScaleMode === 3 ? { priceScaleMode: v.priceScaleMode } : {}) } };
}
