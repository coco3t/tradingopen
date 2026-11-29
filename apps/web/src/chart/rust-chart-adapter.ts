import { DISPLAY_TIMEZONES, isTimezoneSelection, resolveDisplayTimezone, toUserTimeSeconds, type TimezoneSelection } from './display-timezone';
import type { CandleStyle } from './candle-style';
/**
 * RustChartAdapter
 * Implements the IChartingLibraryWidget / IChartWidgetApi surface consumed by
 * PineStudyBridge, IndicatorPickerModal, TopBar, StrategyTesterTab, and paperStore
 * when RustChartCanvas (Wasm/wgpu) is the active chart engine.
 */

import type {
  EntityId,
  IChartingLibraryWidget,
  IChartWidgetApi,
  ExportDataOptions,
  ExportedData,
} from 'charting_library';
import type { WasmChart } from '../wasm/rust_charts/rust_charts.js';
import type { Bar } from '@tradingopen/shared';
import type { ChartSymbolMetadata } from './chart-bars-bridge';
import { formatSymbolPrice } from './symbol-price-format';
import { formatDateTimeInput } from './display-timezone';
import { RustMarkController } from './rust-mark-controller';
import type { BarMark, TimescaleMark, MarkCapabilities, MarkChannel, MarkId, MarkProvider, MarkRequest } from './mark-session';
import { updatePineChartStudyInputs, usePineStore, validatePineInputs } from '../stores/pineStore';
import { createChartSubscription } from './rust-chart-events';
import { createRustPaneApi, getMainScaleStudies, type RustPaneContext } from './rust-pane-api';
import { pineStudyBridge } from './pine-study-bridge';
import { drawPineTableSnapshot } from './snapshot-pine-table';
import { drawPineLegendSnapshot } from './snapshot-pine-legend';
import { drawMainSeriesStatusSnapshot } from './snapshot-main-series';
import { getRustChartCapabilities, type RustChartCapabilities } from './rust-chart-capabilities';
import { RUST_MACD_STUDY_CODE, type RustBuiltinStudyId } from './rust-macd-study';
import { RUST_RSI_STUDY_CODE } from './rust-rsi-study';
import { RUST_STOCHASTIC_STUDY_CODE } from './rust-stochastic-study';
import {
  RUST_EXTENDED_BUILTIN_STUDIES,
  RUST_EXTENDED_CANONICAL_STUDY_NAMES,
} from './rust-builtin-studies-catalog';
import {
  CHART_ACTION_DEFINITIONS,
  createChartActionRegistry,
  createWidgetEventBus,
  type ChartActionId,
  type WidgetEventName,
} from './widget-event-bus';
import { createCustomThemesApi } from './custom-themes';
import { executionShapeRegistry } from './execution-shapes';
import { resolutionToSeconds } from './rust-chart-data-session';
import {
  createFluentTradingLineAdapter,
  createSelectionApi,
  createShapesGroupController,
  createWatchedValue,
  createWatermarkApi,
} from './rust-watched-value';

export interface RustChartOverlayLine {
  id: string;
  price: number;
  text: string;
  quantity?: string;
  bodyBorderColor?: string;
  bodyBackgroundColor?: string;
  bodyTextColor?: string;
  color: string;
  lineStyle: number; // 0 = solid, 1 = dashed, 2 = dotted
  lineWidth: number;
  kind: 'position' | 'order' | 'shape';
}

export interface RustChartAdapterContext extends RustPaneContext {
  chartId?: string;
  getChart: () => WasmChart | null;
  getTimezone?: () => TimezoneSelection;
  getExchangeTimezone?: () => string | undefined;
  getSymbolMetadata?: () => ChartSymbolMetadata | null;
  getPriceLocale?: () => string;
  setTimezone?: (timezone: TimezoneSelection) => void;
  getCanvas: () => HTMLCanvasElement | null;
  getOverlayCanvas: () => HTMLCanvasElement | null;
  renderOverlayNow?: () => void;
  onOverlayInvalidate: () => void;
  getLinesStore: () => Map<string, RustChartOverlayLine>;
  getSymbol?: () => string;
  getResolution?: () => string;
  getBars?: () => Bar[];
  executeAction?: (actionId: string) => void;
  getCountdownVisible?: () => boolean;
  ensureVisibleRange?: (range: { from: number; to: number }) => Promise<void>;
  onVisibleRangeSet?: () => void;
  onPriceScaleModeChanged?: (mode: number) => void;
  hasComparisons?: () => boolean;
  setSymbol?: (symbol: string) => void;
  setResolution?: (resolution: string) => void;
  getChartType?: () => number;
  setChartType?: (type: number) => void;
  getCandleStyle?: () => CandleStyle;
  setCandleStyle?: (style: CandleStyle) => void;
  getLinePriceSource?: () => 'open' | 'high' | 'low' | 'close';
  setLinePriceSource?: (source: 'open' | 'high' | 'low' | 'close') => void;
  getMainSeriesPriceSources?: () => { line: 'open' | 'high' | 'low' | 'close'; baseline: 'open' | 'high' | 'low' | 'close'; stepline: 'open' | 'high' | 'low' | 'close'; area: 'open' | 'high' | 'low' | 'close'; column: 'open' | 'high' | 'low' | 'close'; lineWithMarkers: 'open' | 'high' | 'low' | 'close' };
  setMainSeriesPriceSources?: (sources: { line: 'open' | 'high' | 'low' | 'close'; baseline: 'open' | 'high' | 'low' | 'close'; stepline: 'open' | 'high' | 'low' | 'close'; area: 'open' | 'high' | 'low' | 'close'; column: 'open' | 'high' | 'low' | 'close'; lineWithMarkers: 'open' | 'high' | 'low' | 'close' }) => void;
  getBaselineBaseLevelPercentage?: () => number;
  setBaselineBaseLevelPercentage?: (percentage: number) => void;
  getRenkoFixedSizePreference?: () => number | null;
  restoreRenkoFixedSizePreference?: (size: number | null) => void;
  getRenkoAtrLength?: () => number;
  setRenkoAtrLength?: (length: number) => void;
  getRenkoBrickSize?: () => number;
  setRenkoBrickSize?: (size: number) => void;
  getRenkoSource?: () => 'close' | 'high_low';
  setRenkoSource?: (source: 'close' | 'high_low') => void;
  getPointFigureParameters?: () => { boxSize: number; reversalBoxes: number };
  setPointFigureParameters?: (boxSize: number, reversalBoxes: number) => void;
  getKagiReversal?: () => number;
  setKagiReversal?: (size: number) => void;
}

/** Rust extension: `visible` filters loaded raw bars by the current viewport. */
export type RustExportDataOptions = Partial<ExportDataOptions> & { range?: 'loaded' | 'visible' };
export type RustExportedData = ExportedData & {
  metadata: {
    values: 'raw';
    range: 'loaded' | 'visible';
    timeUnit: 'seconds';
    missingValue: 'NaN';
    unsupported: readonly string[];
  };
};
export type RustChartWidgetAdapter = IChartingLibraryWidget & {
  getCapabilities(): RustChartCapabilities;
  activeChart(): IChartWidgetApi & { exportData(options?: RustExportDataOptions): Promise<RustExportedData> };

  /** Provider data access only; Canvas must request, draw, hit-test and dispatch clicks. */
  registerMarkProvider<S>(provider: MarkProvider<S> | null, capabilities?: MarkCapabilities, onClick?: (channel: MarkChannel, id: MarkId) => void): void;
  getMarkCapabilities(): Readonly<{ supports_marks: boolean; supports_timescale_marks: boolean }>;
  requestBarMarks<S>(request: MarkRequest<S>, barTimes: ReadonlySet<number>, onData: (marks: BarMark[]) => void, onError?: (error: unknown) => void): boolean;
  requestTimescaleMarks<S>(request: MarkRequest<S>, onData: (marks: TimescaleMark[]) => void, onError?: (error: unknown) => void): boolean;
  cancelMarkRequests(channel?: MarkChannel): void;
  dispatchMarkClick(channel: MarkChannel, id: MarkId): boolean;
  notifyViewportChanged(): void;
  notifyTimezoneChanged(timezone: TimezoneSelection): void;
  notifyPaneLayoutChanged(): void;
  notifyDataLoading(): void;
  notifyDataLoaded(): void;
  notifyDataError(): void;
  notifySymbolChanged(): void;
  notifyIntervalChanged(): void;
  dispose(): void;
};

const CORE_BUILTIN_TECHNICAL_CODES: Record<string, { title: string; code: string; builtinStudyId?: RustBuiltinStudyId }> = {
  'Accumulation/Distribution': {
    title: 'Accumulation/Distribution',
    code: `//@version=5
indicator("Accumulation/Distribution", overlay=false)
ad = ta.cum(((close - low) - (high - close)) / math.max(high - low, 1e-8) * volume)
plot(ad, "A/D", color=#2962ff, linewidth=2)`,
  },
  'Average Directional Index (ADX)': {
    title: 'Average Directional Index (ADX)',
    code: `//@version=5
indicator("ADX (14)", overlay=false)
len = input.int(14, "Length", minval=1)
up = high - high[1]
down = low[1] - low
plusDM = up > down and up > 0 ? up : 0.0
minusDM = down > up and down > 0 ? down : 0.0
trur = ta.rma(ta.tr, len)
plusDI = 100 * ta.rma(plusDM, len) / math.max(trur, 1e-8)
minusDI = 100 * ta.rma(minusDM, len) / math.max(trur, 1e-8)
dx = 100 * math.abs(plusDI - minusDI) / math.max(plusDI + minusDI, 1e-8)
adx = ta.rma(dx, len)
plot(adx, "ADX", color=#ff6d00, linewidth=2)
plot(plusDI, "+DI", color=#089981, linewidth=1)
plot(minusDI, "-DI", color=#f23645, linewidth=1)`,
  },
  'Average True Range (ATR)': {
    title: 'Average True Range (ATR)',
    code: `//@version=5
indicator("ATR (14)", overlay=false)
len = input.int(14, "Length", minval=1, maxval=2000)
plot(ta.atr(len), "ATR", color=#b71c1c, linewidth=2)`,
  },
  'Awesome Oscillator': {
    title: 'Awesome Oscillator',
    code: `//@version=5
indicator("Awesome Oscillator", overlay=false)
ao = ta.sma(hl2, 5) - ta.sma(hl2, 34)
col = ao >= ao[1] ? #089981 : #f23645
plot(ao, "AO", color=col, style=plot.style_columns)
hline(0, "Zero", color=#787b86)`,
  },
  'Bollinger Bands': {
    title: 'Bollinger Bands',
    code: `//@version=5
indicator("Bollinger Bands", overlay=true)
len = input.int(20, "Length", minval=1)
mult = input.float(2.0, "Mult", minval=0.1)
[mid, upper, lower] = ta.bb(close, len, mult)
p1 = plot(upper, "Upper", color=#2962ff)
p2 = plot(lower, "Lower", color=#2962ff)
plot(mid, "Basis", color=#ff6d00)
fill(p1, p2, color=color.new(#2962ff, 88))`,
  },
  'Chaikin Money Flow': {
    title: 'Chaikin Money Flow',
    code: `//@version=5
indicator("Chaikin Money Flow (20)", overlay=false)
len = input.int(20, "Length", minval=1)
mfm = ((close - low) - (high - close)) / math.max(high - low, 1e-8)
mfv = mfm * volume
cmf = ta.sma(mfv, len) / math.max(ta.sma(volume, len), 1e-8)
plot(cmf, "CMF", color=#43a047, linewidth=2)
hline(0, "Zero", color=#787b86)`,
  },
  'Commodity Channel Index (CCI)': {
    title: 'Commodity Channel Index (CCI)',
    code: `//@version=5
indicator("CCI (20)", overlay=false)
len = input.int(20, "Length", minval=1)
plot(ta.cci(hlc3, len), "CCI", color=#2962ff, linewidth=2)
hline(100, "Upper", color=#787b86, linestyle=hline.style_dashed)
hline(-100, "Lower", color=#787b86, linestyle=hline.style_dashed)`,
  },
  'Donchian Channels': {
    title: 'Donchian Channels',
    code: `//@version=5
indicator("Donchian Channels", overlay=true)
len = input.int(20, "Length", minval=1)
upper = ta.highest(high, len)
lower = ta.lowest(low, len)
basis = (upper + lower) / 2
p1 = plot(upper, "Upper", color=#2962ff)
p2 = plot(lower, "Lower", color=#2962ff)
plot(basis, "Basis", color=#ff6d00)
fill(p1, p2, color=color.new(#2962ff, 90))`,
  },
  'Exponential Moving Average (EMA)': {
    title: 'Exponential Moving Average (EMA)',
    code: `//@version=5
indicator("EMA (20)", overlay=true)
len = input.int(20, "Length", minval=1)
plot(ta.ema(close, len), "EMA", color=#2962ff, linewidth=2)`,
  },
  'Ichimoku Cloud': {
    title: 'Ichimoku Cloud',
    code: `//@version=5
indicator("Ichimoku Cloud", overlay=true)
tenkan = (ta.highest(high, 9) + ta.lowest(low, 9)) / 2
kijun = (ta.highest(high, 26) + ta.lowest(low, 26)) / 2
senkouA = (tenkan + kijun) / 2
senkouB = (ta.highest(high, 52) + ta.lowest(low, 52)) / 2
plot(tenkan, "Tenkan", color=#2962ff)
plot(kijun, "Kijun", color=#b71c1c)
pA = plot(senkouA, "Senkou A", color=#089981)
pB = plot(senkouB, "Senkou B", color=#f23645)
fill(pA, pB, color=senkouA >= senkouB ? color.new(#089981, 84) : color.new(#f23645, 84))`,
  },
  MACD: {
    title: 'MACD (12, 26, 9)',
    code: RUST_MACD_STUDY_CODE,
    builtinStudyId: 'macd',
  },
  'Money Flow Index': {
    title: 'Money Flow Index (MFI)',
    code: `//@version=5
indicator("MFI (14)", overlay=false)
len = input.int(14, "Length", minval=1)
plot(ta.mfi(hlc3, len), "MFI", color=#7e57c2, linewidth=2)
hline(80, "Overbought", color=#787b86, linestyle=hline.style_dashed)
hline(20, "Oversold", color=#787b86, linestyle=hline.style_dashed)`,
  },
  'Moving Average (SMA)': {
    title: 'Moving Average (SMA)',
    code: `//@version=5
indicator("SMA (20)", overlay=true)
len = input.int(20, "Length", minval=1)
plot(ta.sma(close, len), "SMA", color=#ff9800, linewidth=2)`,
  },
  'Parabolic SAR': {
    title: 'Parabolic SAR',
    code: `//@version=5
indicator("Parabolic SAR", overlay=true)
psar = ta.sar(0.02, 0.02, 0.2)
plot(psar, "Parabolic SAR", color=#2962ff, style=plot.style_circles, linewidth=2)`,
  },
  'Relative Strength Index (RSI)': {
    title: 'Relative Strength Index (RSI)',
    code: RUST_RSI_STUDY_CODE,
  },
  Stochastic: {
    title: 'Stochastic (14, 1, 3)',
    code: RUST_STOCHASTIC_STUDY_CODE,
  },
  SuperTrend: {
    title: 'SuperTrend',
    code: `//@version=5
indicator("SuperTrend", overlay=true)
[st, dir] = ta.supertrend(3.0, 10)
plot(st, "SuperTrend", color=dir < 0 ? #089981 : #f23645, linewidth=2)`,
  },
  'Volume Weighted Average Price (VWAP)': {
    title: 'VWAP',
    code: `//@version=5
indicator("VWAP", overlay=true)
plot(ta.vwap(hlc3), "VWAP", color=#2962ff, linewidth=2)`,
  },
  'Williams %R': {
    title: 'Williams %R (14)',
    code: `//@version=5
indicator("Williams %R", overlay=false)
len = input.int(14, "Length", minval=1)
hh = ta.highest(high, len)
ll = ta.lowest(low, len)
wr = 100 * (close - hh) / math.max(hh - ll, 1e-8)
plot(wr, "%R", color=#7e57c2, linewidth=2)
hline(-20, "Upper", color=#787b86, linestyle=hline.style_dashed)
hline(-80, "Lower", color=#787b86, linestyle=hline.style_dashed)`,
  },
  'Zig Zag': {
    title: 'Zig Zag',
    code: `//@version=5
indicator("Zig Zag", overlay=true)
len = input.int(5, "Pivot Length", minval=2)
ph = ta.pivothigh(high, len, len)
pl = ta.pivotlow(low, len, len)
plot(ph, "High Pivot", color=#089981, style=plot.style_circles, linewidth=3)
plot(pl, "Low Pivot", color=#f23645, style=plot.style_circles, linewidth=3)`,
  },
};

const BUILTIN_TECHNICAL_CODES: Record<string, { title: string; code: string; builtinStudyId?: RustBuiltinStudyId }> = {
  ...RUST_EXTENDED_BUILTIN_STUDIES,
  ...CORE_BUILTIN_TECHNICAL_CODES,
};

const CANONICAL_BUILTIN_STUDY_LIST: readonly string[] = Array.from(
  new Set([
    ...Object.keys(CORE_BUILTIN_TECHNICAL_CODES),
    ...RUST_EXTENDED_CANONICAL_STUDY_NAMES,
  ]),
);

interface RustTrackedShapeRecord {
  id: string;
  name: string;
  points: Array<{ time?: number; price?: number; x?: number; y?: number }>;
  properties: Record<string, any>;
  selectionEnabled: boolean;
  savingEnabled: boolean;
  showInObjectsTree: boolean;
  userEditEnabled: boolean;
}

export function createRustChartWidgetAdapter(
  ctx: RustChartAdapterContext
): RustChartWidgetAdapter {
  const marks = new RustMarkController();
  let entitySeq = 0;
  const studies = new Map<string, {
    id: string;
    name: string;
    builtin?: boolean;
    overrides?: Record<string, any>;
    inputs?: Record<string, any>;
    visible?: boolean;
    userEditEnabled?: boolean;
    priceScale?: string;
    dataLoadedSub?: ReturnType<typeof createChartSubscription>;
    errorSub?: ReturnType<typeof createChartSubscription>;
  }>();
  const linesStore = ctx.getLinesStore();

  const timezoneSub = createChartSubscription();
  const visibleRangeSub = createChartSubscription();
  const dataLoadedSub = createChartSubscription();
  const symbolChangedSub = createChartSubscription();
  const intervalChangedSub = createChartSubscription();
  const rightOffsetSub = createChartSubscription();
  const barSpacingSub = createChartSubscription();
  const chartTypeChangedSub = createChartSubscription();
  const crossHairMovedSub = createChartSubscription();
  const hoveredSourceChangedSub = createChartSubscription();
  const eventBus = createWidgetEventBus();
  const actionRegistry = createChartActionRegistry();
  const customThemesApi = createCustomThemesApi();
  const execChartId = ctx.chartId ?? `rust_exec_${Date.now().toString(36)}`;
  const unsubscribeExecShapes = executionShapeRegistry.subscribe(execChartId, () => {
    if (!disposed) ctx.onOverlayInvalidate();
  });
  const shapesStore = new Map<string, RustTrackedShapeRecord>();
  const shapeZOrder: string[] = [];
  let maximized = false;
  let disposed = false;
  let previousViewport = '';
  let previousSpacing = NaN;
  let previousOffset = NaN;
  let dataIsReady = false;
  let visibleRangeGeneration = 0;
  type PendingChange = { target: string; resolve: (success: boolean) => void; callback?: () => void };
  const pendingChanges = new Map<'symbol' | 'resolution', PendingChange>();
  const changeSeries = (
    kind: 'symbol' | 'resolution',
    value: string,
    options?: { dataReady?: () => void } | (() => void),
  ): Promise<boolean> => {
    const setter = kind === 'symbol' ? ctx.setSymbol : ctx.setResolution;
    const current = kind === 'symbol' ? ctx.getSymbol?.() : ctx.getResolution?.();
    const callback = typeof options === 'function' ? options : options?.dataReady;
    pendingChanges.get(kind)?.resolve(false);
    pendingChanges.delete(kind);
    if (!setter || disposed || !value.trim()) return Promise.resolve(false);
    if (current === value && dataIsReady) {
      callback?.();
      return Promise.resolve(true);
    }
    dataIsReady = false;
    return new Promise(resolve => {
      pendingChanges.set(kind, { target: value, resolve, callback });
      try {
        setter(value);
      } catch {
        pendingChanges.delete(kind);
        resolve(false);
      }
    });
  };
  const requireChart = () => {
    if (disposed) throw new Error('Chart has been disposed');
    const chart = ctx.getChart();
    if (!chart) throw new Error('Chart is not ready');
    return chart;
  };

  const createFluentLineAdapter = (kind: 'position' | 'order') => {
    const id = `rust_${kind}_${++entitySeq}`;
    return createFluentTradingLineAdapter(kind, id, linesStore, () => ctx.onOverlayInvalidate());
  };

  // Reactive WatchedValues matching TradingView v29.4.0 contracts
  const defaultRightOffsetWv = createWatchedValue<number>(10);
  const defaultRightOffsetPctWv = createWatchedValue<number>(5);
  const usePercentageRightOffsetWv = createWatchedValue<boolean>(false);
  const intradayInactivityGapsWv = createWatchedValue<boolean>(false, () => ctx.onOverlayInvalidate());
  const marketStatusWv = createWatchedValue<{ phase: string; exchange?: string } | null>({ phase: 'market' });
  const lockAllDrawingToolsWv = createWatchedValue<boolean>(false, () => ctx.onOverlayInvalidate());
  const hideAllDrawingToolsWv = createWatchedValue<boolean>(false, () => ctx.onOverlayInvalidate());
  const magnetEnabledWv = createWatchedValue<boolean>(false, () => ctx.onOverlayInvalidate());
  const magnetModeWv = createWatchedValue<number>(0, () => ctx.onOverlayInvalidate());
  const symbolSyncWv = createWatchedValue<boolean>(false);
  const intervalSyncWv = createWatchedValue<boolean>(false);
  const crosshairSyncWv = createWatchedValue<boolean>(false);
  const timeSyncWv = createWatchedValue<boolean>(false);
  const dateRangeSyncWv = createWatchedValue<boolean>(false);
  const drawOnAllChartsWv = createWatchedValue<boolean>(false);
  const navigationButtonsVisWv = createWatchedValue<string>('always_visible');
  const paneButtonsVisWv = createWatchedValue<string>('visible_on_mouse_over');
  const dateFormatWv = createWatchedValue<string>('yyyy-MM-dd');
  const timeHoursFormatWv = createWatchedValue<string>('24-hours');
  const currencyUnitVisWv = createWatchedValue<string>('visible_on_mouse_over');
  const supportedChartTypesWv = createWatchedValue<number[]>([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21]);
  const watermarkApi = createWatermarkApi(() => ctx.onOverlayInvalidate());
  const cssCustomProps = new Map<string, string>();
  const shortcuts = new Map<string, () => void>();
  let currentLineTool = 'cursor';
  let currentThemeMode: 'Dark' | 'Light' = 'Dark';
  let currentLayout = '1';
  let currentLayoutName = '';
  let activeChartIdx = 0;
  let mainSeriesVisible = true;
  let mainSeriesUserEditEnabled = true;
  let mainSeriesPriceScaleId = 'right';
  let zoomEnabled = true;
  let scrollEnabled = true;
  let dragExportEnabled = false;
  let debugMode = false;
  let pendingSelectBar: { resolve: (time: number) => void; reject: (err: Error) => void } | null = null;
  const selectionApi = createSelectionApi((entity) => {
    const key = String(entity);
    const shape = shapesStore.get(key);
    if (shape) return shape.selectionEnabled;
    return studies.has(key);
  });
  const shapesGroupCtrl = createShapesGroupController({
    getSelection: () => selectionApi.allSources(),
    hasShape: (id) => shapesStore.has(String(id)),
    availableZOrder: (sources) => chartApi.availableZOrderOperations(sources),
    bringToFront: (sources) => chartApi.bringToFront(sources),
    sendToBack: (sources) => chartApi.sendToBack(sources),
    bringForward: (sources) => chartApi.bringForward(sources),
    sendBackward: (sources) => chartApi.sendBackward(sources),
    onInvalidate: () => ctx.onOverlayInvalidate(),
  });

  const getChartBoundsCss = () => {
    const chart = ctx.getChart();
    if (!chart) {
      const cvs = ctx.getCanvas();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      return {
        x: 0,
        y: 0,
        w: cvs ? cvs.clientWidth : 800,
        h: cvs ? cvs.clientHeight : 500,
        dpr,
      };
    }
    const b = chart.chart_bounds();
    const dpr = b[4] > 0 ? b[4] : Math.max(1, window.devicePixelRatio || 1);
    return {
      x: b[0] / dpr,
      y: b[1] / dpr,
      w: b[2] / dpr,
      h: b[3] / dpr,
      dpr,
    };
  };

  const mainPriceScale = {
              hasMainSeries: () => { requireChart(); return true; },
              getStudies: () => getMainScaleStudies(ctx),
              isLocked: () => requireChart().is_price_to_bar_ratio_locked(),
              setLocked(locked: boolean) {
                if (!requireChart().set_price_to_bar_ratio_locked(locked)) throw new Error('Unable to change price scale lock');
                ctx.onVisibleRangeSet?.();
                ctx.onOverlayInvalidate();
              },
              currency: () => { throw new Error('Price scale currency is not supported'); },
              setCurrency: () => { throw new Error('Price scale currency is not supported'); },
              unit: () => { throw new Error('Price scale unit is not supported'); },
              setUnit: () => { throw new Error('Price scale unit is not supported'); },
              getVisiblePriceRange() {
                const chart = ctx.getChart();
                if (!chart) return null;
                const r = chart.visible_price_range();
                return Number.isFinite(r[0]) && Number.isFinite(r[1]) ? { from: r[0], to: r[1] } : null;
              },
              coordinateToPrice(yCss: number): number | null {
                const chart = ctx.getChart();
                if (!chart) return null;
                const { dpr } = getChartBoundsCss();
                const p = chart.y_to_price(yCss * dpr);
                return Number.isFinite(p) ? p : null;
              },
              getMode: () => requireChart().get_price_scale_mode(),
              setMode(mode: number) {
                if (![0, 1, 2, 3].includes(mode)) throw new RangeError('Unsupported scale mode');
                if (mode >= 2 && ctx.hasComparisons?.()) throw new Error('Remove comparison series before selecting a relative price scale');
                if (mode >= 2) requireChart().clear_extra_price_range();
                if (!requireChart().set_price_scale_mode(mode)) {
                  throw new RangeError('Unsupported scale mode, invalid range, or no valid visible reference price');
                }
                ctx.onPriceScaleModeChanged?.(mode);
                ctx.onVisibleRangeSet?.();
                ctx.onOverlayInvalidate();
              },
              isInverted: () => requireChart().get_price_inverted(),
              setInverted(inverted: boolean) {
                requireChart().set_price_inverted(inverted);
                ctx.onVisibleRangeSet?.();
                ctx.onOverlayInvalidate();
              },
              isAutoScale: () => requireChart().get_price_auto_scale(),
              setAutoScale(enabled: boolean) {
                requireChart().set_price_auto_scale(enabled);
                ctx.onVisibleRangeSet?.();
                ctx.onOverlayInvalidate();
              },
              setVisiblePriceRange(range: { from: number; to: number }) {
                if (!requireChart().set_price_range(range.from, range.to)) throw new RangeError('Invalid price range');
                ctx.onVisibleRangeSet?.();
                ctx.onOverlayInvalidate();
              },
            };
  const getPanes = createRustPaneApi(ctx, mainPriceScale, () => {
    const bounds = getChartBoundsCss();
    return { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h };
  }, () => disposed);
  let paneOrder = '';
  let paneHeights = '';

  const timezoneApi = {
    availableTimezones: () => [{ id: 'exchange', title: 'Exchange timezone' }, ...DISPLAY_TIMEZONES.map(id => ({ id, title: id }))],
    getTimezone: () => { const id = ctx.getTimezone?.() ?? 'Etc/UTC'; return { id, title: id }; },
    setTimezone: (id: string) => {
      if (!isTimezoneSelection(id) || !ctx.setTimezone) throw new Error(`Unsupported display timezone: ${id}`);
      if (id === timezoneApi.getTimezone().id) return;
      ctx.setTimezone(id);
      timezoneSub.emit(id);
    },
    onTimezoneChanged: () => timezoneSub,
  };
  const chartApi: any = {
    getTimezoneApi: () => timezoneApi,
    async createStudy(
      name: string,
      forceOverlay?: boolean,
      _lock?: boolean,
      inputs?: Record<string, any>,
      overrides?: Record<string, any>
    ): Promise<EntityId | null> {
      // Built-in technical indicator requested from IndicatorPickerModal
      const builtin = BUILTIN_TECHNICAL_CODES[name];
      if (builtin) {
        if (ctx.chartId && ctx.chartId !== usePineStore.getState().activeChartId) throw new Error('Cannot create a study on an inactive chart');
        const scriptId = `builtin_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}_${++entitySeq}`;
        const styles = name === 'Relative Strength Index (RSI)'
          ? { ...overrides, plot_2: { visible: false, ...overrides?.plot_2 } }
          : overrides;
        const success = await usePineStore
          .getState()
          .compileAndAddToChart(
            scriptId,
            inputs,
            styles,
            forceOverlay ? true : undefined,
            builtin.code,
            builtin.title,
            false,
            undefined,
            undefined,
            builtin.builtinStudyId
          );
        if (!success) throw new Error(`Could not create study: ${name}`);
        studies.set(scriptId, { id: scriptId, name, builtin: true, overrides: styles });
        eventBus.emit('study', { value: name });
        eventBus.emit('study_event', scriptId, 'create');
        return scriptId as EntityId;
      }

      if (!name.startsWith('TradingOpen Pine ')) {
        throw new Error(`Unsupported study: ${name}`);
      }
      const id = `rust_study_${++entitySeq}`;
      studies.set(id, { id, name, overrides, inputs: { pine_script_key: '', pine_revision: 0, ...inputs } });
      eventBus.emit('study', { value: name });
      eventBus.emit('study_event', id, 'create');
      ctx.onOverlayInvalidate();
      return id as EntityId;
    },

    getStudyById(id: EntityId) {
      const key = String(id);
      const requireStudy = () => {
        if (disposed) throw new Error('Chart adapter is disposed');
        const study = studies.get(key);
        if (!study) throw new Error(`Study not found: ${key}`);
        return study;
      };
      requireStudy();
      const indicator = () => {
        const state = usePineStore.getState();
        const chartId = ctx.chartId ?? state.activeChartId;
        const list = chartId === state.activeChartId ? state.activeIndicators : state.indicatorsByChart?.[chartId];
        const found = list?.find(item => item.scriptId === key);
        if (!found) throw new Error(`Study not found in chart: ${key}`);
        return found;
      };
      return {
        isUserEditEnabled: () => requireStudy().userEditEnabled !== false,
        setUserEditEnabled(enabled: boolean) {
          requireStudy().userEditEnabled = Boolean(enabled);
        },
        isVisible() {
          const rec = requireStudy();
          if (!rec.builtin) return rec.visible !== false;
          return indicator().visible;
        },
        setVisible(visible: boolean) {
          const rec = requireStudy();
          if (typeof visible !== 'boolean') throw new TypeError('Study visibility must be a boolean');
          if (!rec.builtin) {
            rec.visible = visible;
            ctx.onOverlayInvalidate();
            return;
          }
          const state = usePineStore.getState();
          const chartId = ctx.chartId ?? state.activeChartId;
          if (chartId !== state.activeChartId) throw new Error('Cannot update a study on an inactive chart');
          const current = indicator().visible;
          if (current === visible) return;
          const updateVisibility = state.toggleIndicatorVisibility;
          if (typeof updateVisibility !== 'function') throw new Error('Study visibility is unavailable');
          void updateVisibility(key).then(() => requireStudy());
        },
        getInputsInfo() {
          const rec = requireStudy();
          return rec.builtin ? indicator().inputsMeta.map(input => ({ id: input.id, name: input.name, localizedName: input.title || input.name, type: input.type }))
            : [{ id: 'pine_script_key', name: 'Script key', localizedName: 'Script key', type: 'text' }, { id: 'pine_revision', name: 'Revision', localizedName: 'Revision', type: 'integer' }];
        },
        getInputValues() {
          const rec = requireStudy();
          const values = rec.builtin ? indicator().inputValues : rec.inputs!;
          return Object.entries(values).map(([id, value]) => ({ id, value }));
        },
        getStyleInfo() {
          const rec = requireStudy();
          const styles = rec.overrides ?? {};
          return { styles, filledAreas: {}, palettes: {}, plots: [] };
        },
        getStyleValues() {
          const rec = requireStudy();
          return { ...(rec.overrides ?? {}) };
        },
        paneIndex() {
          const rec = requireStudy();
          if (!rec.builtin) return 0;
          const ind = indicator();
          if (ind.overlay) return 0;
          const panes = getPanes();
          const idx = panes.findIndex((p: any) => p.paneIndex?.() > 0);
          return idx >= 0 ? idx : 1;
        },
        mergeUp() { requireStudy(); ctx.onOverlayInvalidate(); },
        mergeDown() { requireStudy(); ctx.onOverlayInvalidate(); },
        unmergeUp() { requireStudy(); ctx.onOverlayInvalidate(); },
        unmergeDown() { requireStudy(); ctx.onOverlayInvalidate(); },
        changePriceScale(newPriceScale: string) {
          requireStudy().priceScale = String(newPriceScale);
          ctx.onOverlayInvalidate();
        },
        bringToFront() { requireStudy(); ctx.onOverlayInvalidate(); },
        sendToBack() { requireStudy(); ctx.onOverlayInvalidate(); },
        applyToEntireLayout() { requireStudy(); },
        onDataLoaded() {
          const rec = requireStudy();
          if (!rec.dataLoadedSub) rec.dataLoadedSub = createChartSubscription();
          return rec.dataLoadedSub;
        },
        onStudyError() {
          const rec = requireStudy();
          if (!rec.errorSub) rec.errorSub = createChartSubscription();
          return rec.errorSub;
        },
        applyOverrides(nextOverrides: Record<string, any>) {
          const rec = requireStudy();
            if (rec.builtin && ctx.chartId && ctx.chartId !== usePineStore.getState().activeChartId) throw new Error('Cannot update a study on an inactive chart');
            rec.overrides = { ...rec.overrides, ...nextOverrides };
            const state = usePineStore.getState();
            if (rec.builtin && (!ctx.chartId || ctx.chartId === state.activeChartId)) {
              void state.updateIndicatorInputs(key, indicator().inputValues, rec.overrides);
            }
            ctx.onOverlayInvalidate();
        },
        // Rust extension: builtin evaluation is asynchronous and returns Promise<void>,
        // unlike TradingView's synchronous void. Await it to observe evaluation failure.
        setInputValues(values: Array<{ id: string; value: unknown }>) {
          const rec = requireStudy();
          if (rec.builtin) {
            const state = usePineStore.getState();
            if (!Array.isArray(values) || values.some(item => !item || typeof item.id !== 'string')) throw new Error('Invalid study input values');
            const next = { ...indicator().inputValues, ...Object.fromEntries(values.map(value => [value.id, value.value])) };
            validatePineInputs(indicator().inputsMeta, next);
            const update = ctx.chartId ? updatePineChartStudyInputs(ctx.chartId, widgetAdapter, key, next) : state.updateIndicatorInputs(key, next);
            return update.then(success => {
              requireStudy();
              if (!success) throw new Error(`Could not update study inputs: ${key}`);
            });
          } else {
            if (!Array.isArray(values) || values.some(item => !item || typeof item.id !== 'string')) throw new Error('Invalid study input values');
            for (const { id, value } of values) {
              if (id !== 'pine_revision' || typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Unsupported internal study input: ${id}`);
            }
            rec.inputs = { ...rec.inputs, ...Object.fromEntries(values.map(value => [value.id, value.value])) };
            ctx.onOverlayInvalidate();
            return undefined;
          }
        },
      };
    },

    removeEntity(id: EntityId) {
      const key = String(id);
      const study = studies.get(key);
      if (study?.builtin && ctx.chartId && ctx.chartId !== usePineStore.getState().activeChartId) throw new Error('Cannot remove a study from an inactive chart');
      studies.delete(key);
      linesStore.delete(key);
      const removedShape = shapesStore.delete(key);
      if (removedShape) {
        const idx = shapeZOrder.indexOf(key);
        if (idx >= 0) shapeZOrder.splice(idx, 1);
        eventBus.emit('drawing_event', key, 'remove');
      }
      if (study) {
        if (study.builtin) usePineStore.getState().removeActiveIndicator(key);
        eventBus.emit('study_event', key, 'remove');
      }
      ctx.onOverlayInvalidate();
    },

    removeAllStudies() {
      const entries = Array.from(studies.values());
      if (entries.some(s => s.builtin) && ctx.chartId && ctx.chartId !== usePineStore.getState().activeChartId) {
        throw new Error('Cannot remove studies from an inactive chart');
      }
      for (const s of entries) {
        studies.delete(s.id);
        if (s.builtin) usePineStore.getState().removeActiveIndicator(s.id);
        eventBus.emit('study_event', s.id, 'remove');
      }
      ctx.onOverlayInvalidate();
    },

    getAllStudies() {
      return Array.from(studies.values()).map((s) => ({
        id: s.id as EntityId,
        name: s.name,
      }));
    },

    /** Exports loaded source bars with optional TradingView-style displayedData. */
    async exportData(options: RustExportDataOptions = {}): Promise<RustExportedData> {
      const chart = requireChart();
      if (!ctx.getBars) throw new Error('Raw bar data is unavailable');
      if (options.range !== undefined && options.range !== 'loaded' && options.range !== 'visible') {
        throw new RangeError('Unknown export range');
      }
      if (options.includeOffsetStudyValues || options.includeHiddenStudies ||
          (Array.isArray(options.includedStudies) && options.includedStudies.length > 0) ||
          ((options.includedStudies === undefined || options.includedStudies === 'all') && studies.size > 0)) {
        throw new Error('Study data export is not supported; pass includedStudies: [] for raw main-series data');
      }
      if ((options.from !== undefined && !Number.isFinite(options.from)) ||
          (options.to !== undefined && !Number.isFinite(options.to)) ||
          (options.from !== undefined && options.to !== undefined && options.from > options.to)) {
        throw new RangeError('Export bounds must be finite and increasing');
      }
      const range = options.range ?? 'loaded';
      if (range === 'visible' && !chart.has_visible_data()) throw new Error('Visible range is unavailable');
      const visibleFrom = range === 'visible' ? chart.visible_from_time() : -Infinity;
      const visibleTo = range === 'visible' ? chart.visible_to_time() : Infinity;
      if (range === 'visible' && (!Number.isFinite(visibleFrom) || !Number.isFinite(visibleTo) || visibleFrom > visibleTo)) {
        throw new Error('Visible range is unavailable');
      }
      const from = Math.max(options.from ?? -Infinity, visibleFrom);
      const to = Math.min(options.to ?? Infinity, visibleTo);
      const style = ctx.getChartType?.() ?? 1;
      const priceFields: Array<'open' | 'high' | 'low' | 'close'> =
        style === 16 || style === 21 ? ['high', 'low', 'close'] :
        style === 12 ? ['high', 'low'] :
        !options.includeOHLCValuesForSingleValuePlots && [2, 3, 10, 13, 14, 15].includes(style) ? ['close'] :
        ['open', 'high', 'low', 'close'];
      const fields: Array<'open' | 'high' | 'low' | 'close' | 'volume'> = [...priceFields, 'volume'];
      const schema: ExportedData['schema'] = [];
      if (options.includeTime !== false) schema.push({ type: 'time' });
      if (options.includeUserTime === true) schema.push({ type: 'userTime' });
      const userTimezone = options.includeUserTime === true
        ? resolveDisplayTimezone(ctx.getTimezone?.() ?? 'Etc/UTC', ctx.getExchangeTimezone?.())
        : null;
      if (options.includeSeries !== false) {
        for (const field of fields) schema.push({ type: 'value', sourceType: 'series', plotTitle: field, sourceTitle: ctx.getSymbol?.() ?? '' });
      }
      const data: Float64Array[] = [];
      const displayedData: string[][] = [];
      const metadata = ctx.getSymbolMetadata?.() ?? null;
      const displayLocale = ctx.getPriceLocale?.() ?? 'en-US';
      if (schema.length) for (const bar of ctx.getBars()) {
        const time = bar.time / 1000;
        if (!Number.isFinite(time) || time < from || time > to) continue;
        const row: number[] = [];
        if (options.includeTime !== false) row.push(time);
        if (userTimezone) row.push(toUserTimeSeconds(time, userTimezone));
        if (options.includeSeries !== false) for (const field of fields) {
          const value = bar[field];
          row.push(typeof value === 'number' && Number.isFinite(value) ? value : NaN);
        }
        data.push(Float64Array.from(row));
        if (options.includeDisplayedValues) {
          const displayRow: string[] = [];
          if (options.includeTime !== false) displayRow.push(userTimezone ? formatDateTimeInput(time, userTimezone) : String(time));
          if (userTimezone) displayRow.push(formatDateTimeInput(time, userTimezone));
          if (options.includeSeries !== false) for (const field of fields) {
            const value = bar[field];
            displayRow.push(field === 'volume'
              ? (typeof value === 'number' && Number.isFinite(value) ? String(value) : '')
              : (typeof value === 'number' && Number.isFinite(value) ? formatSymbolPrice(value, metadata, displayLocale) : ''));
          }
          displayedData.push(displayRow);
        }
      }
      return { schema, data, displayedData, metadata: {
        values: 'raw', range, timeUnit: 'seconds', missingValue: 'NaN',
        unsupported: ['synthetic display candles', 'studies', 'comparison series'],
      } };
    },

    getVisibleRange() {
      const chart = ctx.getChart();
      if (!chart) return { from: 0, to: 0 };
      return {
        from: chart.visible_from_time(),
        to: chart.visible_to_time(),
      };
    },

    async setVisibleRange(range: { from: number; to: number }, options?: { applyDefaultRightMargin?: boolean; percentRightMargin?: number; rejectByTimeout?: number }) {
      if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from >= range.to) {
        throw new RangeError('Visible range must contain finite, increasing timestamps');
      }
      if (options?.percentRightMargin !== undefined && !Number.isFinite(options.percentRightMargin)) {
        throw new RangeError('Percent right margin must be finite');
      }
      const generation = ++visibleRangeGeneration;
      const chart = requireChart();
      const bars = ctx.getBars?.() ?? [];
      const latestBarTime = bars.at(-1)?.time;
      const useDefaultMargin = options?.applyDefaultRightMargin === true;
      const usePercentMargin = !useDefaultMargin && options?.percentRightMargin !== undefined;
      const requestedRange = (usePercentMargin || useDefaultMargin) && typeof latestBarTime === 'number' && Number.isFinite(latestBarTime)
        ? { from: range.from, to: latestBarTime / 1000 }
        : range;
      if (ctx.ensureVisibleRange) {
        const load = ctx.ensureVisibleRange(requestedRange);
        if (options?.rejectByTimeout !== undefined) {
          if (!Number.isFinite(options.rejectByTimeout) || options.rejectByTimeout <= 0) throw new RangeError('rejectByTimeout must be a positive finite number');
          let timeoutId: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              load,
              new Promise<never>((_, reject) => { timeoutId = setTimeout(() => reject(new Error('Visible range request timed out')), options.rejectByTimeout); }),
            ]);
          } finally {
            if (timeoutId !== undefined) clearTimeout(timeoutId);
          }
        } else {
          await load;
        }
      }
      if (generation !== visibleRangeGeneration || disposed || ctx.getChart() !== chart) {
        throw new Error('Visible range request was superseded');
      }
      if (!chart.set_visible_range(requestedRange.from, requestedRange.to)) {
        throw new Error('The visible range cannot be applied before chart data is available');
      }
      if (usePercentMargin && typeof latestBarTime === 'number' && Number.isFinite(latestBarTime)) {
        const percent = Math.max(0, Math.min(99, options!.percentRightMargin!)) / 100;
        const visibleBars = Math.max(1, bars.filter(bar => bar.time / 1000 >= requestedRange.from && bar.time / 1000 <= requestedRange.to).length);
        const rightOffset = chart.get_right_offset() + percent * visibleBars / (1 - percent);
        if (!chart.set_right_offset(rightOffset)) throw new Error('The right margin cannot be applied');
      } else if (useDefaultMargin && typeof latestBarTime === 'number' && Number.isFinite(latestBarTime)) {
        if (!chart.set_right_offset(10)) throw new Error('The default right margin cannot be applied');
      }
      ctx.onVisibleRangeSet?.();
      ctx.onOverlayInvalidate();
      widgetAdapter.notifyViewportChanged();
    },

    getTimeScale() {
      return {
        coordinateToTime(xCss: number): number | null {
          const chart = ctx.getChart();
          if (!chart) return null;
          const { dpr } = getChartBoundsCss();
          const t = chart.x_to_time(xCss * dpr);
          return Number.isFinite(t) ? Math.round(t) : null;
        },
        width() {
          return getChartBoundsCss().w;
        },
        barSpacing() {
          return requireChart().get_bar_spacing();
        },
        rightOffset() {
          return requireChart().get_right_offset();
        },
        setBarSpacing(spacing: number) {
          if (!Number.isFinite(spacing) || spacing <= 0) throw new RangeError('Bar spacing must be positive');
          requireChart().set_bar_spacing(spacing);
          ctx.onOverlayInvalidate();
          widgetAdapter.notifyViewportChanged();
        },
        setRightOffset(offset: number) {
          if (!Number.isFinite(offset)) throw new RangeError('Right offset must be finite');
          requireChart().set_right_offset(offset);
          ctx.onOverlayInvalidate();
          widgetAdapter.notifyViewportChanged();
        },
        rightOffsetChanged: () => rightOffsetSub,
        barSpacingChanged: () => barSpacingSub,
        defaultRightOffset: () => defaultRightOffsetWv,
        defaultRightOffsetPercentage: () => defaultRightOffsetPctWv,
        usePercentageRightOffset: () => usePercentageRightOffsetWv,
      };
    },

    getPanes: getPanes,

    onVisibleRangeChanged: () => visibleRangeSub,
    onDataLoaded: () => dataLoadedSub,
    onChartTypeChanged: () => chartTypeChangedSub,
    crossHairMoved: () => crossHairMovedSub,
    onHoveredSourceChanged: () => hoveredSourceChangedSub,
    dataReady(callback?: () => void) {
      if (dataIsReady) callback?.();
      else if (callback) dataLoadedSub.subscribe(chartApi, callback, true);
      return dataIsReady;
    },
    onSymbolChanged: () => symbolChangedSub,
    onIntervalChanged: () => intervalChangedSub,
    symbol: () => ctx.getSymbol?.() ?? '',
    symbolExt() {
      const raw = ctx.getSymbol?.() ?? '';
      const sep = raw.indexOf(':');
      const exchange = sep > 0 ? raw.slice(0, sep) : '';
      const ticker = sep > 0 ? raw.slice(sep + 1) : raw;
      return {
        symbol: ticker,
        full_name: raw,
        pro_name: raw,
        description: ticker,
        exchange,
        ticker,
        type: 'crypto',
      };
    },
    resolution: () => ctx.getResolution?.() ?? '',
    setSymbol(symbol: string, options?: { dataReady?: () => void } | (() => void)) {
      return changeSeries('symbol', symbol, options);
    },
    setResolution(resolution: string, options?: { dataReady?: () => void } | (() => void)) {
      return changeSeries('resolution', resolution, options);
    },

    async createPositionLine() {
      return createFluentLineAdapter('position');
    },

    async createOrderLine() {
      return createFluentLineAdapter('order');
    },

    async createExecutionShape() {
      if (disposed) throw new Error('Chart adapter is disposed');
      return executionShapeRegistry.createExecutionShape(execChartId);
    },

    async createShape(
      point: { time?: number; price?: number },
      options?: { shape?: string; text?: string; overrides?: Record<string, any> }
    ): Promise<EntityId | null> {
      if (typeof point?.price !== 'number' || !Number.isFinite(point.price)) return null;
      const id = `rust_shape_${++entitySeq}`;
      linesStore.set(id, {
        id,
        price: point.price,
        text: options?.text || '',
        color: options?.overrides?.linecolor || '#2962ff',
        lineStyle: options?.overrides?.linestyle ?? 0,
        lineWidth: options?.overrides?.linewidth ?? 1,
        kind: 'shape',
      });
      shapesStore.set(id, {
        id,
        name: options?.shape || 'horizontal_line',
        points: [{ time: point.time, price: point.price }],
        properties: { text: options?.text || '', ...(options?.overrides ?? {}) },
        selectionEnabled: true,
        savingEnabled: true,
        showInObjectsTree: true,
        userEditEnabled: true,
      });
      shapeZOrder.push(id);
      eventBus.emit('drawing', { value: options?.shape || 'horizontal_line' });
      eventBus.emit('drawing_event', id, 'create');
      ctx.onOverlayInvalidate();
      return id as EntityId;
    },

    async createMultipointShape(
      points: Array<{ time: number; price?: number; channel?: string }>,
      options?: { shape?: string; text?: string; overrides?: Record<string, any>; disableSelection?: boolean; disableSave?: boolean; lock?: boolean }
    ): Promise<EntityId | null> {
      if (!Array.isArray(points) || points.length === 0) return null;
      const id = `rust_shape_${++entitySeq}`;
      const shapeName = options?.shape || 'trend_line';
      shapesStore.set(id, {
        id,
        name: shapeName,
        points: points.map(p => ({ time: p.time, price: p.price })),
        properties: { text: options?.text || '', ...(options?.overrides ?? {}) },
        selectionEnabled: options?.disableSelection !== true,
        savingEnabled: options?.disableSave !== true,
        showInObjectsTree: true,
        userEditEnabled: options?.lock !== true,
      });
      shapeZOrder.push(id);
      eventBus.emit('drawing', { value: shapeName });
      eventBus.emit('drawing_event', id, 'create');
      ctx.onOverlayInvalidate();
      return id as EntityId;
    },

    async createAnchoredShape(
      position: { x: number; y: number },
      options?: { shape?: string; text?: string; overrides?: Record<string, any>; disableSelection?: boolean; disableSave?: boolean; lock?: boolean }
    ): Promise<EntityId | null> {
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
      const id = `rust_shape_${++entitySeq}`;
      const shapeName = options?.shape || 'anchored_text';
      shapesStore.set(id, {
        id,
        name: shapeName,
        points: [{ x: position.x, y: position.y }],
        properties: { text: options?.text || '', ...(options?.overrides ?? {}) },
        selectionEnabled: options?.disableSelection !== true,
        savingEnabled: options?.disableSave !== true,
        showInObjectsTree: true,
        userEditEnabled: options?.lock !== true,
      });
      shapeZOrder.push(id);
      eventBus.emit('drawing', { value: shapeName });
      eventBus.emit('drawing_event', id, 'create');
      ctx.onOverlayInvalidate();
      return id as EntityId;
    },

    getAllShapes() {
      return shapeZOrder
        .filter(id => shapesStore.has(id))
        .map(id => {
          const shape = shapesStore.get(id)!;
          return { id: shape.id as EntityId, name: shape.name };
        });
    },

    getShapeById(id: EntityId) {
      if (disposed) throw new Error('Chart adapter is disposed');
      const key = String(id);
      const requireShape = () => {
        const rec = shapesStore.get(key);
        if (!rec) throw new Error(`Shape not found: ${key}`);
        return rec;
      };
      requireShape();
      return {
        getPoints: () => requireShape().points.map(p => ({ ...p })),
        setPoints: (nextPoints: Array<{ time?: number; price?: number; x?: number; y?: number }>) => {
          const rec = requireShape();
          rec.points = nextPoints.map(p => ({ ...p }));
          const line = linesStore.get(key);
          if (line && typeof nextPoints[0]?.price === 'number' && Number.isFinite(nextPoints[0].price)) {
            line.price = nextPoints[0].price;
          }
          eventBus.emit('drawing_event', key, 'points_changed');
          ctx.onOverlayInvalidate();
        },
        getProperties: () => ({ ...requireShape().properties }),
        setProperties: (props: Record<string, any>) => {
          const rec = requireShape();
          rec.properties = { ...rec.properties, ...props };
          const line = linesStore.get(key);
          if (line) {
            if (typeof props.text === 'string') line.text = props.text;
            if (typeof props.linecolor === 'string') line.color = props.linecolor;
            if (typeof props.linestyle === 'number') line.lineStyle = props.linestyle;
            if (typeof props.linewidth === 'number') line.lineWidth = props.linewidth;
          }
          eventBus.emit('drawing_event', key, 'properties_changed');
          ctx.onOverlayInvalidate();
        },
        isSelectionEnabled: () => requireShape().selectionEnabled,
        setSelectionEnabled: (enabled: boolean) => { requireShape().selectionEnabled = !!enabled; },
        isSavingEnabled: () => requireShape().savingEnabled,
        setSavingEnabled: (enabled: boolean) => { requireShape().savingEnabled = !!enabled; },
        isShowInObjectsTreeEnabled: () => requireShape().showInObjectsTree,
        setShowInObjectsTreeEnabled: (enabled: boolean) => { requireShape().showInObjectsTree = !!enabled; },
        isUserEditEnabled: () => requireShape().userEditEnabled,
        setUserEditEnabled: (enabled: boolean) => { requireShape().userEditEnabled = !!enabled; },
        getAnchoredPosition: () => {
          const p = requireShape().points[0];
          return p && typeof p.x === 'number' && typeof p.y === 'number' ? { x: p.x, y: p.y } : undefined;
        },
        setAnchoredPosition: (pos: { x: number; y: number }) => {
          if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
            throw new RangeError('Anchored position must have finite x and y');
          }
          const rec = requireShape();
          rec.points = [{ x: pos.x, y: pos.y }];
          eventBus.emit('drawing_event', key, 'points_changed');
          ctx.onOverlayInvalidate();
        },
        bringToFront: () => chartApi.bringToFront([id]),
        sendToBack: () => chartApi.sendToBack([id]),
        bringForward: () => chartApi.bringForward([id]),
        sendBackward: () => chartApi.sendBackward([id]),
      };
    },

    removeAllShapes() {
      const ids = Array.from(shapesStore.keys());
      for (const id of ids) {
        shapesStore.delete(id);
        linesStore.delete(id);
        eventBus.emit('drawing_event', id, 'remove');
      }
      for (const [id, line] of Array.from(linesStore.entries())) {
        if (line.kind === 'shape') linesStore.delete(id);
      }
      shapeZOrder.length = 0;
      ctx.onOverlayInvalidate();
    },

    availableZOrderOperations(sources: EntityId[]) {
      const indices = sources.map(s => shapeZOrder.indexOf(String(s))).filter(i => i >= 0);
      if (indices.length === 0 || shapeZOrder.length <= 1) {
        return {
          bringForwardEnabled: false,
          bringToFrontEnabled: false,
          sendBackwardEnabled: false,
          sendToBackEnabled: false,
        };
      }
      const minIdx = Math.min(...indices);
      const maxIdx = Math.max(...indices);
      const canUp = maxIdx < shapeZOrder.length - 1;
      const canDown = minIdx > 0;
      return {
        bringForwardEnabled: canUp,
        bringToFrontEnabled: canUp,
        sendBackwardEnabled: canDown,
        sendToBackEnabled: canDown,
      };
    },

    bringToFront(sources: EntityId[]) {
      const target = new Set(sources.map(String));
      const kept = shapeZOrder.filter(id => !target.has(id));
      const moved = shapeZOrder.filter(id => target.has(id));
      shapeZOrder.splice(0, shapeZOrder.length, ...kept, ...moved);
      ctx.onOverlayInvalidate();
    },

    sendToBack(sources: EntityId[]) {
      const target = new Set(sources.map(String));
      const moved = shapeZOrder.filter(id => target.has(id));
      const kept = shapeZOrder.filter(id => !target.has(id));
      shapeZOrder.splice(0, shapeZOrder.length, ...moved, ...kept);
      ctx.onOverlayInvalidate();
    },

    bringForward(sources: EntityId[]) {
      const target = new Set(sources.map(String));
      for (let i = shapeZOrder.length - 2; i >= 0; i--) {
        if (target.has(shapeZOrder[i]) && !target.has(shapeZOrder[i + 1])) {
          const tmp = shapeZOrder[i];
          shapeZOrder[i] = shapeZOrder[i + 1];
          shapeZOrder[i + 1] = tmp;
        }
      }
      ctx.onOverlayInvalidate();
    },

    sendBackward(sources: EntityId[]) {
      const target = new Set(sources.map(String));
      for (let i = 1; i < shapeZOrder.length; i++) {
        if (target.has(shapeZOrder[i]) && !target.has(shapeZOrder[i - 1])) {
          const tmp = shapeZOrder[i];
          shapeZOrder[i] = shapeZOrder[i - 1];
          shapeZOrder[i - 1] = tmp;
        }
      }
      ctx.onOverlayInvalidate();
    },

    maximizeChart() {
      maximized = true;
      ctx.onOverlayInvalidate();
    },

    isMaximized: () => maximized,

    restoreChart() {
      maximized = false;
      ctx.onOverlayInvalidate();
    },

    getAllPanesHeight(): number[] {
      return getPanes().map((pane: any) => pane.getHeight());
    },

    setAllPanesHeight(heights: number[]) {
      const panes = getPanes();
      const count = Math.min(panes.length, heights.length);
      for (let i = 0; i < count; i++) {
        const h = heights[i];
        if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
          (panes[i] as any).setHeight(h);
        }
      }
      widgetAdapter.notifyPaneLayoutChanged();
    },

    getPriceToBarRatio: () => {
      const ratio = requireChart().get_price_to_bar_ratio();
      return Number.isFinite(ratio) ? ratio : null;
    },

    setPriceToBarRatio(ratio: number, _options?: { disableUndo?: boolean }) {
      if (!Number.isFinite(ratio) || ratio <= 0) {
        throw new RangeError('Price-to-bar ratio must be a finite positive number');
      }
      if (!requireChart().set_price_to_bar_ratio(ratio)) throw new Error('Unable to set price-to-bar ratio');
      ctx.onVisibleRangeSet?.();
      ctx.onOverlayInvalidate();
    },

    isPriceToBarRatioLocked: () => requireChart().is_price_to_bar_ratio_locked(),

    setPriceToBarRatioLocked(locked: boolean) {
      mainPriceScale.setLocked(locked);
    },

    getCheckableActionState(actionId: ChartActionId): boolean {
      if (actionId === 'showCountdown' && ctx.getCountdownVisible) return ctx.getCountdownVisible();
      return actionRegistry.isChecked(actionId);
    },

    executeActionById(actionId: string) {
      const isKnownAction = Object.prototype.hasOwnProperty.call(CHART_ACTION_DEFINITIONS, actionId);
      if (ctx.executeAction) {
        const result = ctx.executeAction(actionId);
        if (isKnownAction && actionRegistry.isCheckable(actionId as ChartActionId)) {
          actionRegistry.setChecked(actionId as ChartActionId, !actionRegistry.isChecked(actionId as ChartActionId));
        }
        return result;
      }
      if (actionId === 'chartReset') {
        const chart = ctx.getChart();
        if (!chart) throw new Error('Chart is not ready');
        chart.reset_view();
        eventBus.emit('reset_scales');
        ctx.onOverlayInvalidate();
        return;
      }
      if (actionId === 'timeScaleReset') {
        const chart = ctx.getChart();
        if (!chart) throw new Error('Chart is not ready');
        if (!chart.set_bar_spacing(6) || !chart.set_right_offset(10)) throw new Error('Unable to reset time scale');
        eventBus.emit('reset_scales');
        ctx.onVisibleRangeSet?.();
        ctx.onOverlayInvalidate();
        return;
      }
      if (actionId === 'paneRemoveAllStudiesDrawingTools') {
        chartApi.removeAllStudies();
        chartApi.removeAllShapes();
        return;
      }
      if (isKnownAction) {
        actionRegistry.executeActionById(actionId as ChartActionId);
        if (actionId === 'undo') eventBus.emit('undo');
        else if (actionId === 'redo') eventBus.emit('redo');
        else if (actionId === 'insertIndicator') eventBus.emit('indicators_dialog');
        else if (actionId === 'compareOrAdd') eventBus.emit('compare_add');
        ctx.onOverlayInvalidate();
        return;
      }
      throw new Error(`Unknown chart action: ${actionId}`);
    },

    getCandleStyle: () => { if (!ctx.getCandleStyle) throw new Error('Candle style unavailable'); return ctx.getCandleStyle(); },
    setCandleStyle: (style: CandleStyle) => { if (!ctx.setCandleStyle) throw new Error('Candle style unavailable'); ctx.setCandleStyle(style); },
    getLinePriceSource: () => { if (!ctx.getLinePriceSource) throw new Error('Line price source unavailable'); return ctx.getLinePriceSource(); },
    setLinePriceSource: (source: 'open' | 'high' | 'low' | 'close') => { if (!ctx.setLinePriceSource) throw new Error('Line price source unavailable'); ctx.setLinePriceSource(source); },
    getMainSeriesPriceSources: () => { if (!ctx.getMainSeriesPriceSources) throw new Error('Main series price sources unavailable'); return ctx.getMainSeriesPriceSources(); },
    setMainSeriesPriceSources: (sources: { line: 'open' | 'high' | 'low' | 'close'; baseline: 'open' | 'high' | 'low' | 'close'; stepline: 'open' | 'high' | 'low' | 'close'; area: 'open' | 'high' | 'low' | 'close'; column: 'open' | 'high' | 'low' | 'close'; lineWithMarkers: 'open' | 'high' | 'low' | 'close' }) => { if (!ctx.setMainSeriesPriceSources) throw new Error('Main series price sources unavailable'); ctx.setMainSeriesPriceSources(sources); },
    getBaselineBaseLevelPercentage: () => { if (!ctx.getBaselineBaseLevelPercentage) throw new Error('Baseline level unavailable'); return ctx.getBaselineBaseLevelPercentage(); },
    setBaselineBaseLevelPercentage: (percentage: number) => { if (!ctx.setBaselineBaseLevelPercentage) throw new Error('Baseline level unavailable'); ctx.setBaselineBaseLevelPercentage(percentage); },
    getRenkoFixedSizePreference: () => { if (!ctx.getRenkoFixedSizePreference) throw new Error('Renko settings unavailable'); return ctx.getRenkoFixedSizePreference(); },
    restoreRenkoFixedSizePreference: (size: number | null) => { if (!ctx.restoreRenkoFixedSizePreference) throw new Error('Renko settings unavailable'); ctx.restoreRenkoFixedSizePreference(size); },
    getRenkoAtrLength: () => { if (!ctx.getRenkoAtrLength) throw new Error('Renko ATR settings unavailable'); return ctx.getRenkoAtrLength(); },
    setRenkoAtrLength: (length: number) => { if (!ctx.setRenkoAtrLength) throw new Error('Renko ATR settings unavailable'); ctx.setRenkoAtrLength(length); },
    getRenkoBrickSize: () => { if (!ctx.getRenkoBrickSize) throw new Error('Renko settings unavailable'); return ctx.getRenkoBrickSize(); },
    setRenkoBrickSize: (size: number) => { if (!ctx.setRenkoBrickSize) throw new Error('Renko settings unavailable'); ctx.setRenkoBrickSize(size); },
    getRenkoSource: () => ctx.getRenkoSource?.() ?? 'close',
    setRenkoSource: (source: 'close' | 'high_low') => { ctx.setRenkoSource?.(source); },
    getPointFigureParameters: () => { if (!ctx.getPointFigureParameters) throw new Error('Point and Figure settings unavailable'); return ctx.getPointFigureParameters(); },
    setPointFigureParameters: (boxSize: number, reversalBoxes: number) => { if (!ctx.setPointFigureParameters) throw new Error('Point and Figure settings unavailable'); ctx.setPointFigureParameters(boxSize, reversalBoxes); },
    getKagiReversal: () => { if (!ctx.getKagiReversal) throw new Error('Kagi settings unavailable'); return ctx.getKagiReversal(); },
    setKagiReversal: (size: number) => { if (!ctx.setKagiReversal) throw new Error('Kagi settings unavailable'); ctx.setKagiReversal(size); },
    chartType: () => ctx.getChartType?.() ?? 1,
    setChartType(type: number) {
      if (!ctx.setChartType) throw new Error('Chart style changes are unavailable');
      ctx.setChartType(type);
      chartTypeChangedSub.emit(type);
      ctx.onOverlayInvalidate();
    },
    resetData() {
      marks.cancel();
      ctx.onVisibleRangeSet?.();
      ctx.onOverlayInvalidate();
    },
    refreshMarks() {
      marks.cancel();
      ctx.onOverlayInvalidate();
    },
    clearMarks() {
      marks.cancel();
      ctx.onOverlayInvalidate();
    },
    getSeries() {
      return {
        isUserEditEnabled: () => mainSeriesUserEditEnabled,
        setUserEditEnabled: (enabled: boolean) => { mainSeriesUserEditEnabled = Boolean(enabled); },
        isVisible: () => mainSeriesVisible,
        setVisible: (visible: boolean) => { mainSeriesVisible = Boolean(visible); ctx.onOverlayInvalidate(); },
        entityId: () => 'main_series' as EntityId,
        mergeUp: () => { ctx.onOverlayInvalidate(); },
        mergeDown: () => { ctx.onOverlayInvalidate(); },
        unmergeUp: () => { ctx.onOverlayInvalidate(); },
        unmergeDown: () => { ctx.onOverlayInvalidate(); },
        detachToRight: () => { mainSeriesPriceScaleId = 'new-right'; ctx.onOverlayInvalidate(); },
        detachToLeft: () => { mainSeriesPriceScaleId = 'new-left'; ctx.onOverlayInvalidate(); },
        detachNoScale: () => { mainSeriesPriceScaleId = 'no-scale'; ctx.onOverlayInvalidate(); },
        changePriceScale: (scale: string) => { mainSeriesPriceScaleId = String(scale); ctx.onOverlayInvalidate(); },
        bringToFront: () => { ctx.onOverlayInvalidate(); },
        sendToBack: () => { ctx.onOverlayInvalidate(); },
        chartStyleProperties: (style: number) => {
          if (style === 1 && ctx.getCandleStyle) return { ...ctx.getCandleStyle() };
          if (style === 10 && ctx.getBaselineBaseLevelPercentage) {
            return { baseLevelPercentage: ctx.getBaselineBaseLevelPercentage(), priceSource: ctx.getMainSeriesPriceSources?.().baseline ?? 'close' };
          }
          return { priceSource: ctx.getLinePriceSource?.() ?? 'close', priceScaleId: mainSeriesPriceScaleId };
        },
        setChartStyleProperties: (style: number, prefs: Record<string, any>) => {
          if (style === 1 && ctx.getCandleStyle && ctx.setCandleStyle) {
            ctx.setCandleStyle({ ...ctx.getCandleStyle(), ...prefs });
          } else if (style === 10 && typeof prefs?.baseLevelPercentage === 'number' && ctx.setBaselineBaseLevelPercentage) {
            ctx.setBaselineBaseLevelPercentage(prefs.baseLevelPercentage);
          }
          ctx.onOverlayInvalidate();
        },
      };
    },
    selection: () => selectionApi,
    shapesGroupController: () => shapesGroupCtrl,
    priceFormatter() {
      const metadata = ctx.getSymbolMetadata?.() ?? null;
      const locale = ctx.getPriceLocale?.() ?? 'en-US';
      return {
        format: (price: number) => (Number.isFinite(price) ? formatSymbolPrice(price, metadata, locale) : '—'),
        formatChange: (price: number, prevPrice: number) => {
          if (!Number.isFinite(price) || !Number.isFinite(prevPrice)) return '—';
          const diff = price - prevPrice;
          const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
          return `${sign}${formatSymbolPrice(Math.abs(diff), metadata, locale)}`;
        },
      };
    },
    canZoomOut: () => {
      const chart = ctx.getChart();
      return !!chart && zoomEnabled && chart.get_bar_spacing() > 0.5;
    },
    zoomOut() {
      if (!zoomEnabled) return;
      const chart = requireChart();
      const next = Math.max(0.5, chart.get_bar_spacing() * 0.8);
      chart.set_bar_spacing(next);
      ctx.onOverlayInvalidate();
      widgetAdapter.notifyViewportChanged();
    },
    setZoomEnabled(enabled: boolean) { zoomEnabled = Boolean(enabled); },
    setScrollEnabled(enabled: boolean) { scrollEnabled = Boolean(enabled); },
    setDragExportEnabled(enabled: boolean) { dragExportEnabled = Boolean(enabled); },
    isZoomEnabled: () => zoomEnabled,
    isScrollEnabled: () => scrollEnabled,
    isDragExportEnabled: () => dragExportEnabled,
    barTimeToEndOfPeriod(unixTime: number): number {
      if (!Number.isFinite(unixTime)) return unixTime;
      const step = resolutionToSeconds(ctx.getResolution?.() ?? '1');
      return unixTime + step;
    },
    endOfPeriodToBarTime(unixTime: number): number {
      if (!Number.isFinite(unixTime)) return unixTime;
      const step = resolutionToSeconds(ctx.getResolution?.() ?? '1');
      return unixTime - step;
    },
    isSelectBarRequested: () => pendingSelectBar !== null,
    requestSelectBar(): Promise<number> {
      if (disposed) return Promise.reject(new Error('Chart adapter is disposed'));
      if (pendingSelectBar) return Promise.reject(new Error('Bar selection is already requested'));
      return new Promise<number>((resolve, reject) => {
        pendingSelectBar = { resolve, reject };
      });
    },
    cancelSelectBar() {
      if (!pendingSelectBar) return;
      const current = pendingSelectBar;
      pendingSelectBar = null;
      current.reject(new Error('Bar selection was cancelled'));
    },
    resolveSelectBar(timeSec: number) {
      if (!pendingSelectBar) return false;
      const current = pendingSelectBar;
      pendingSelectBar = null;
      current.resolve(timeSec);
      return true;
    },
    marketStatus: () => marketStatusWv.readonly(),
    intradayInactivityGaps: () => intradayInactivityGapsWv,
    showPropertiesDialog(_entityId: EntityId) {
      ctx.onOverlayInvalidate();
    },
    getLineToolsState() {
      return {
        sources: new Map(
          Array.from(shapesStore.entries())
            .filter(([, rec]) => rec.savingEnabled)
            .map(([id, rec]) => [id, { id: rec.id, type: rec.name, points: rec.points.map(p => ({ ...p })), state: { ...rec.properties } }]),
        ),
        groups: new Map(
          shapesGroupCtrl.groups().map(gid => [gid, {
            id: gid,
            name: shapesGroupCtrl.getGroupName(gid),
            shapes: [...shapesGroupCtrl.shapesInGroup(gid)],
          }]),
        ),
      };
    },
    async applyLineToolsState(state: { sources?: Map<string, any> | Record<string, any> }) {
      chartApi.removeAllShapes();
      const entries = state?.sources instanceof Map
        ? Array.from(state.sources.values())
        : Object.values(state?.sources ?? {});
      for (const item of entries) {
        if (!item) continue;
        const pts = Array.isArray(item.points) ? item.points : [];
        if (pts.length === 1 && typeof pts[0]?.x === 'number' && typeof pts[0]?.y === 'number') {
          await chartApi.createAnchoredShape({ x: pts[0].x, y: pts[0].y }, { shape: item.type, overrides: item.state });
        } else if (pts.length > 1) {
          await chartApi.createMultipointShape(pts, { shape: item.type, overrides: item.state });
        } else if (pts.length === 1 && typeof pts[0]?.price === 'number') {
          await chartApi.createShape(pts[0], { shape: item.type, overrides: item.state });
        }
      }
      ctx.onOverlayInvalidate();
    },
    reloadLineToolsFromServer() {
      ctx.onOverlayInvalidate();
    },
    createStudyTemplate(options?: { saveSymbol?: boolean; saveInterval?: boolean }) {
      return {
        name: '',
        ...(options?.saveSymbol ? { symbol: ctx.getSymbol?.() ?? '' } : {}),
        ...(options?.saveInterval ? { interval: ctx.getResolution?.() ?? '' } : {}),
        studies: Array.from(studies.values()).map(s => ({
          name: s.name,
          inputs: s.inputs ? { ...s.inputs } : undefined,
          overrides: s.overrides ? { ...s.overrides } : undefined,
        })),
      };
    },
    async applyStudyTemplate(template: { symbol?: string; interval?: string; studies?: Array<{ name: string; inputs?: Record<string, any>; overrides?: Record<string, any> }> }) {
      if (template?.symbol && ctx.setSymbol) ctx.setSymbol(template.symbol);
      if (template?.interval && ctx.setResolution) ctx.setResolution(template.interval);
      if (Array.isArray(template?.studies)) {
        for (const s of template.studies) {
          if (s?.name && BUILTIN_TECHNICAL_CODES[s.name]) {
            await chartApi.createStudy(s.name, false, false, s.inputs, s.overrides);
          }
        }
      }
    },
    setTimeFrame(timeFrame: { val?: { type?: string; value?: string; from?: number; to?: number }; res?: string }) {
      if (timeFrame?.res && ctx.setResolution) ctx.setResolution(timeFrame.res);
      if (timeFrame?.val?.type === 'time-range' && typeof timeFrame.val.from === 'number' && typeof timeFrame.val.to === 'number') {
        void chartApi.setVisibleRange({ from: timeFrame.val.from, to: timeFrame.val.to });
      }
    },
  };

  const widgetAdapter: any = {
    headerReady: () => Promise.resolve(),
    activeChart: () => chartApi as IChartWidgetApi,
    chart: (_index?: number) => chartApi as IChartWidgetApi,
    activeChartIndex: () => activeChartIdx,
    setActiveChart: (index: number) => { if (Number.isInteger(index) && index >= 0) activeChartIdx = index; },
    chartsCount: () => 1,
    unloadUnusedCharts: () => {},
    layout: () => currentLayout,
    setLayout: (next: string) => { currentLayout = String(next); eventBus.emit('layout_changed'); },
    layoutName: () => currentLayoutName,
    resetLayoutSizes: () => { eventBus.emit('layout_changed'); },
    getLanguage: () => (ctx.getPriceLocale?.()?.startsWith('zh') ? 'zh' : 'en'),
    getTheme: () => currentThemeMode,
    symbolInterval: () => ({ symbol: ctx.getSymbol?.() ?? '', interval: ctx.getResolution?.() ?? '' }),
    mainSeriesPriceFormatter: () => chartApi.priceFormatter(),
    getIntervals: () => ['1', '3', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'],
    setSymbol(symbol: string, interval: string, callback?: () => void) {
      void (async () => {
        if (ctx.setResolution && interval && interval !== ctx.getResolution?.()) {
          await chartApi.setResolution(interval);
        }
        await chartApi.setSymbol(symbol, callback ? { dataReady: callback } : undefined);
      })();
    },
    async selectLineTool(linetool: string) {
      currentLineTool = String(linetool);
      eventBus.emit('drawing', { value: currentLineTool });
    },
    selectedLineTool: () => currentLineTool,
    lockAllDrawingTools: () => lockAllDrawingToolsWv,
    hideAllDrawingTools: () => hideAllDrawingToolsWv,
    magnetEnabled: () => magnetEnabledWv,
    magnetMode: () => magnetModeWv,
    symbolSync: () => symbolSyncWv,
    intervalSync: () => intervalSyncWv,
    crosshairSync: () => crosshairSyncWv,
    timeSync: () => timeSyncWv,
    dateRangeSync: () => dateRangeSyncWv,
    drawOnAllChartsEnabled: () => drawOnAllChartsWv,
    navigationButtonsVisibility: () => navigationButtonsVisWv,
    paneButtonsVisibility: () => paneButtonsVisWv,
    dateFormat: () => dateFormatWv,
    timeHoursFormat: () => timeHoursFormatWv,
    currencyAndUnitVisibility: () => currencyUnitVisWv,
    supportedChartTypes: () => supportedChartTypesWv.readonly(),
    watermark: () => watermarkApi,
    undoRedoState: () => ({ enableUndo: false, enableRedo: false }),
    clearUndoHistory: () => {},
    startFullscreen() {
      const el = ctx.getCanvas()?.parentElement;
      if (el && typeof el.requestFullscreen === 'function') void el.requestFullscreen().catch(() => {});
    },
    exitFullscreen() {
      if (typeof document !== 'undefined' && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    },
    setCSSCustomProperty(name: string, value: string) {
      cssCustomProps.set(name, value);
      ctx.getCanvas()?.parentElement?.style?.setProperty?.(name, value);
    },
    getCSSCustomPropertyValue(name: string) {
      return cssCustomProps.get(name) ?? '';
    },
    customThemes: () => Promise.resolve(customThemesApi),
    onShortcut(shortCut: string | number | Array<string | number>, callback: () => void) {
      const key = Array.isArray(shortCut) ? shortCut.join('+') : String(shortCut);
      shortcuts.set(key, callback);
    },
    closePopupsAndDialogs() {
      ctx.onOverlayInvalidate();
    },
    setDebugMode(enabled: boolean) {
      debugMode = Boolean(enabled);
    },
    isDebugMode: () => debugMode,
    resetCache() {
      chartApi.resetData();
    },
    save(callback: (state: object) => void) {
      callback({
        engine: 'rust',
        symbol: ctx.getSymbol?.() ?? '',
        resolution: ctx.getResolution?.() ?? '',
        chartType: ctx.getChartType?.() ?? 1,
        timezone: ctx.getTimezone?.() ?? 'Etc/UTC',
        studies: chartApi.getAllStudies(),
        shapes: chartApi.getAllShapes(),
      });
    },
    async load(state: Record<string, any>) {
      if (typeof state?.symbol === 'string' && ctx.setSymbol) ctx.setSymbol(state.symbol);
      if (typeof state?.resolution === 'string' && ctx.setResolution) ctx.setResolution(state.resolution);
      if (typeof state?.chartType === 'number' && ctx.setChartType) ctx.setChartType(state.chartType);
      if (typeof state?.timezone === 'string' && isTimezoneSelection(state.timezone) && ctx.setTimezone) ctx.setTimezone(state.timezone);
      ctx.onOverlayInvalidate();
    },
    getStudyInputs(studyName: string) {
      const builtin = BUILTIN_TECHNICAL_CODES[studyName];
      if (!builtin) return [];
      const matches = Array.from(builtin.code.matchAll(/input\.(int|float|bool|string|source)\s*\(([^)]*)\)/g));
      return matches.map((m, idx) => ({ id: `in_${idx}`, name: `in_${idx}`, type: m[1] }));
    },
    getStudyStyles(studyName: string) {
      const builtin = BUILTIN_TECHNICAL_CODES[studyName];
      if (!builtin) return { styles: {}, filledAreas: {}, palettes: {}, plots: [] };
      return { styles: {}, filledAreas: {}, palettes: {}, plots: [] };
    },
    registerMarkProvider: <S>(provider: MarkProvider<S> | null, capabilities?: MarkCapabilities, onClick?: (channel: MarkChannel, id: MarkId) => void) => marks.register(provider, capabilities, onClick),
    getMarkCapabilities: () => marks.getCapabilities(),
    requestBarMarks: <S>(request: MarkRequest<S>, barTimes: ReadonlySet<number>, onData: (data: BarMark[]) => void, onError?: (error: unknown) => void) => marks.requestBar(request, barTimes, onData, onError),
    requestTimescaleMarks: <S>(request: MarkRequest<S>, onData: (data: TimescaleMark[]) => void, onError?: (error: unknown) => void) => marks.requestTimescale(request, onData, onError),
    cancelMarkRequests: (channel?: MarkChannel) => marks.cancel(channel),
    dispatchMarkClick: (channel: MarkChannel, id: MarkId) => marks.dispatchClick(channel, id),
    getCapabilities: () => getRustChartCapabilities({
      chartReady: !disposed && !!ctx.getChart(),
      disposed,
      hasBars: !!ctx.getBars,
      canSetSymbol: !!ctx.setSymbol,
      canSetResolution: !!ctx.setResolution,
      canSetChartType: !!ctx.setChartType,
    }),
    getStudiesList: () => [...CANONICAL_BUILTIN_STUDY_LIST],
    onChartReady: (cb: () => void) => cb(),
    subscribe(event: string, callback: (...args: any[]) => void) {
      if (disposed) return;
      eventBus.subscribe(event as WidgetEventName, callback as any);
    },
    unsubscribe(event: string, callback: (...args: any[]) => void) {
      eventBus.unsubscribe(event as WidgetEventName, callback as any);
    },
    async changeTheme(theme: string) {
      const isDark = theme.toLowerCase() === 'dark';
      currentThemeMode = isDark ? 'Dark' : 'Light';
      requireChart().set_theme(isDark);
      customThemesApi.setThemeMode(isDark ? 'dark' : 'light');
      eventBus.emit('chart_theme_changed', currentThemeMode, true, false);
      ctx.onOverlayInvalidate();
    },
    async applyCustomThemes(customThemes: Parameters<typeof customThemesApi.applyCustomThemes>[0]) {
      await customThemesApi.applyCustomThemes(customThemes);
      eventBus.emit('chart_theme_changed', customThemesApi.getActivePreset(), false, false);
      ctx.onOverlayInvalidate();
    },
    async resetCustomThemes() {
      await customThemesApi.resetCustomThemes();
      eventBus.emit('chart_theme_changed', customThemesApi.getThemeMode(), true, false);
      ctx.onOverlayInvalidate();
    },
    applyOverrides(overrides: Record<string, unknown>) {
      const CANDLE_STYLE_KEYS = new Set([
        'mainSeriesProperties.candleStyle.upColor',
        'mainSeriesProperties.candleStyle.downColor',
        'mainSeriesProperties.candleStyle.borderUpColor',
        'mainSeriesProperties.candleStyle.borderDownColor',
        'mainSeriesProperties.candleStyle.wickUpColor',
        'mainSeriesProperties.candleStyle.wickDownColor',
        'mainSeriesProperties.candleStyle.drawBody',
        'mainSeriesProperties.candleStyle.drawBorder',
        'mainSeriesProperties.candleStyle.drawWick',
      ]);
      const ALLOWED_KEYS = new Set([
        'mainSeriesProperties.style',
        'mainSeriesProperties.showCountdown',
        'mainSeriesProperties.lineStyle.priceSource',
        'mainSeriesProperties.baselineStyle.baseLevelPercentage',
        ...CANDLE_STYLE_KEYS,
      ]);
      const unsupported = Object.keys(overrides).filter(key => !ALLOWED_KEYS.has(key));
      if (unsupported.length) throw new Error(`Unsupported chart overrides: ${unsupported.join(', ')}`);
      const style = overrides['mainSeriesProperties.style'];
      const countdown = overrides['mainSeriesProperties.showCountdown'];
      const lineSource = overrides['mainSeriesProperties.lineStyle.priceSource'];
      const baselineLevel = overrides['mainSeriesProperties.baselineStyle.baseLevelPercentage'];
      if (style !== undefined && typeof style !== 'number') throw new TypeError('Chart style override must be a number');
      if (countdown !== undefined && typeof countdown !== 'boolean') throw new TypeError('Countdown override must be a boolean');
      if (countdown !== undefined && ctx.getCountdownVisible && !ctx.executeAction) throw new Error('Countdown action unavailable');
      if (lineSource !== undefined && !['open', 'high', 'low', 'close'].includes(String(lineSource))) {
        throw new TypeError('Line price source override must be open, high, low, or close');
      }
      if (baselineLevel !== undefined && (typeof baselineLevel !== 'number' || !Number.isFinite(baselineLevel) || baselineLevel < 0 || baselineLevel > 100)) {
        throw new RangeError('Baseline level percentage override must be between 0 and 100');
      }
      const candleKeys = Object.keys(overrides).filter(k => CANDLE_STYLE_KEYS.has(k));
      if (candleKeys.length > 0 && ctx.getCandleStyle && ctx.setCandleStyle) {
        const nextStyle: any = { ...ctx.getCandleStyle() };
        for (const key of candleKeys) {
          const prop = key.slice('mainSeriesProperties.candleStyle.'.length);
          nextStyle[prop] = overrides[key];
        }
        ctx.setCandleStyle(nextStyle);
      }
      if (typeof style === 'number') chartApi.setChartType(style);
      if (typeof lineSource === 'string' && ctx.setLinePriceSource) {
        ctx.setLinePriceSource(lineSource as 'open' | 'high' | 'low' | 'close');
      }
      if (typeof baselineLevel === 'number' && ctx.setBaselineBaseLevelPercentage) {
        ctx.setBaselineBaseLevelPercentage(baselineLevel);
      }
      if (typeof countdown === 'boolean' && chartApi.getCheckableActionState('showCountdown') !== countdown) {
        chartApi.executeActionById('showCountdown');
      }
    },
    notifyPaneLayoutChanged() {
      if (disposed) return;
      const panes = ctx.getPaneLayoutState?.()?.panes ?? [];
      const layout = ctx.getPaneLayout?.();
      const order = JSON.stringify(panes.map(p => p.id));
      const heights = JSON.stringify(layout?.panes.map(p => [p.id, p.bounds.height]) ?? []);
      if (paneOrder && order !== paneOrder) eventBus.emit('panes_order_changed');
      if (paneHeights && heights !== paneHeights) eventBus.emit('panes_height_changed');
      paneOrder = order;
      paneHeights = heights;
    },
    notifyTimezoneChanged(timezone: TimezoneSelection) {
      if (!disposed) timezoneSub.emit(timezone);
    },
    notifyViewportChanged() {
      if (disposed || !ctx.getChart()) return;
      if (ctx.getChart()!.has_visible_data()) {
        const range = chartApi.getVisibleRange();
        const fingerprint = `${range.from}:${range.to}`;
        if (fingerprint !== previousViewport) {
          previousViewport = fingerprint;
          visibleRangeSub.emit(range);
        }
      } else {
        previousViewport = '';
      }
      const scale = chartApi.getTimeScale();
      const spacing = scale.barSpacing();
      const offset = scale.rightOffset();
      if (spacing !== previousSpacing) {
        previousSpacing = spacing;
        barSpacingSub.emit(spacing);
      }
      if (offset !== previousOffset) {
        previousOffset = offset;
        rightOffsetSub.emit(offset);
      }
    },
    notifyDataLoading() {
      marks.cancel();
      dataIsReady = false;
    },
    notifyDataLoaded() {
      if (disposed) return;
      dataIsReady = true;
      for (const [kind, pending] of pendingChanges) {
        const current = kind === 'symbol' ? ctx.getSymbol?.() : ctx.getResolution?.();
        if (pending.target === current) {
          pendingChanges.delete(kind);
          pending.resolve(true);
          try { pending.callback?.(); } catch (error) { console.error('Chart data-ready callback failed', error); }
        }
      }
      dataLoadedSub.emit();
      widgetAdapter.notifyViewportChanged();
    },
    notifyDataError() {
      dataIsReady = false;
      for (const pending of pendingChanges.values()) pending.resolve(false);
      pendingChanges.clear();
    },
    notifySymbolChanged() {
      marks.cancel();
      if (!disposed) symbolChangedSub.emit({ name: ctx.getSymbol?.(), ticker: ctx.getSymbol?.() });
    },
    notifyIntervalChanged() {
      marks.cancel();
      if (!disposed) intervalChangedSub.emit(ctx.getResolution?.(), {});
    },
    dispose() {
      disposed = true;
      marks.dispose();
      unsubscribeExecShapes();
      executionShapeRegistry.clearChart(execChartId);
      visibleRangeGeneration++;
      dataIsReady = false;
      for (const pending of pendingChanges.values()) pending.resolve(false);
      pendingChanges.clear();
      for (const subscription of [
        timezoneSub,
        visibleRangeSub,
        dataLoadedSub,
        symbolChangedSub,
        intervalChangedSub,
        rightOffsetSub,
        barSpacingSub,
        chartTypeChangedSub,
        crossHairMovedSub,
        hoveredSourceChangedSub,
      ]) {
        subscription.clear();
      }
      eventBus.dispose();
      actionRegistry.dispose();
      selectionApi.dispose();
      shapesGroupCtrl.clear();
      watermarkApi.dispose();
      if (pendingSelectBar) {
        pendingSelectBar.reject(new Error('Chart adapter disposed'));
        pendingSelectBar = null;
      }
      for (const wv of [
        defaultRightOffsetWv,
        defaultRightOffsetPctWv,
        usePercentageRightOffsetWv,
        intradayInactivityGapsWv,
        marketStatusWv,
        lockAllDrawingToolsWv,
        hideAllDrawingToolsWv,
        magnetEnabledWv,
        magnetModeWv,
        symbolSyncWv,
        intervalSyncWv,
        crosshairSyncWv,
        timeSyncWv,
        dateRangeSyncWv,
        drawOnAllChartsWv,
        navigationButtonsVisWv,
        paneButtonsVisWv,
        dateFormatWv,
        timeHoursFormatWv,
        currencyUnitVisWv,
        supportedChartTypesWv,
      ]) {
        wv.clear();
      }
      cssCustomProps.clear();
      shortcuts.clear();
      shapesStore.clear();
      shapeZOrder.length = 0;
    },
    remove() { widgetAdapter.dispose(); },
    async takeClientScreenshot(): Promise<HTMLCanvasElement> {
      const chart = requireChart();
      const pending = chart.screenshot_pixels() as Promise<{ width: number; height: number; pixels: Uint8Array }>;
      ctx.renderOverlayNow?.();
      const overlay = ctx.getOverlayCanvas();
      const canvas = ctx.getCanvas();
      const frozenOverlay = document.createElement('canvas');
      if (canvas) {
        frozenOverlay.width = canvas.width;
        frozenOverlay.height = canvas.height;
        const frozenContext = frozenOverlay.getContext('2d');
        if (!frozenContext) throw new Error('Canvas screenshot overlay is unavailable');
        if (overlay) frozenContext.drawImage(overlay, 0, 0);
        const canvasBounds = canvas.getBoundingClientRect();
        const paneBounds = canvas.closest('[data-rust-chart-pane]')?.getBoundingClientRect() ?? canvasBounds;
        if (ctx.chartId) drawPineTableSnapshot(frozenContext, {
          chartId: ctx.chartId,
          getTableModel: chartId => pineStudyBridge.getTableModel(chartId),
          cssWidth: paneBounds.width,
          cssHeight: paneBounds.height,
          canvasCssWidth: canvasBounds.width,
          canvasCssHeight: canvasBounds.height,
          offsetX: paneBounds.left - canvasBounds.left,
          offsetY: paneBounds.top - canvasBounds.top,
        });
        if (ctx.chartId) drawMainSeriesStatusSnapshot(frozenContext, canvas, ctx.chartId);
        if (ctx.chartId) drawPineLegendSnapshot(frozenContext, canvas, ctx.chartId);
      }
      const { width, height, pixels } = await pending;
      if (pixels.length !== width * height * 4) throw new Error('Invalid chart screenshot data');
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const g = out.getContext('2d');
      if (!g) throw new Error('Canvas screenshot is unavailable');
      g.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
      if (canvas) g.drawImage(frozenOverlay, 0, 0, width, height);
      return out;
    },
  };

  widgetAdapter.notifyPaneLayoutChanged();
  return widgetAdapter as RustChartWidgetAdapter;
}
