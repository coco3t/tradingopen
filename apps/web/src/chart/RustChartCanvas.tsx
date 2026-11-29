import { historyRequestFrom } from './visible-data-range';
import { resolveDisplayTimezone, restoreDisplayTimezone, type DisplayTimezone, type TimezoneSelection } from './display-timezone';
import { resolveRenkoBrickSize } from './renko-settings';
import { registerComparisonCsvOwner } from './comparison-csv';
import { registerComparisonDataWindow } from './comparison-data-window';
import { DEFAULT_CANDLE_STYLE, parseCandleStyle } from './candle-style';
/**
 * RustChartCanvas Component
 * Renders rust-charts via WebAssembly (wgpu WebGPU/WebGL2) inside TradingOpen,
 * wired to ReplayDatafeed / CryptoDatafeed, PineStudyBridge overlay plots/drawings,
 * and a TradingView-style left DrawingToolbar.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { Bar, MarketUpstreamStatus } from '@tradingopen/shared';
import type { LibrarySymbolInfo } from 'datafeed-api';
import type { BarMark, TimescaleMark, MarkCapabilities, MarkChannel, MarkId, MarkProvider } from './mark-session';
import { layoutBarMarks, layoutTimescaleMarks, drawCanvasMarks, hitCanvasMark, type CanvasMark } from './canvas-marks';
import { barMarkCenterY } from './bar-mark-position';
import { createMarkTooltip, getKeyboardMarkTooltipTarget, type MarkTooltipController, type MarkTooltipTarget } from './mark-tooltip';
import { activateNavigableMarkByKey, MarkKeyboardNavigator, markFitsClip, type NavigableMark } from './mark-keyboard-navigation';
import { MarkImageCache } from './mark-image-cache';
import { MainSeriesStatusLine } from '../components/MainSeriesStatusLine';
import { useAlertStore } from '../stores/alertStore';
import { PineIndicatorLegend } from './PineIndicatorLegend';
import { formatSymbolPrice } from './symbol-price-format';
import init, { WasmChart } from '../wasm/rust_charts/rust_charts.js';
import { CryptoDatafeed } from './crypto-datafeed';
import { ReplayDatafeed, getReplayBars } from './replay-datafeed';
import {
  pineStudyBridge,
  type PineOverlayLabelPayload,
  type RustStudyPlotSnapshot,
} from './pine-study-bridge';
import {
  createRustChartWidgetAdapter,
  type RustChartOverlayLine,
} from './rust-chart-adapter';
import {
  DrawingToolbar,
  supportsDrawingProperties,
  supportsDrawingLineProperties,
  supportsDrawingFillProperties,
  type ChartDrawing,
  type DrawingPoint,
  type DrawingTool,
  type MagnetMode,
} from './DrawingToolbar';
import { getDrawingToolMeta } from './drawing-registry';
import {
  ChartContextMenu,
  nextMagnetMode,
  type ChartContextMenuAction,
  type ChartContextMenuState,
  type ChartContextMenuZone,
  type ChartPriceScaleMode,
} from '../components/ChartContextMenu';
import { customThemesManager, type CustomThemeSnapshot, type RgbaTuple } from './custom-themes';
import { drawingSyncHub } from './drawing-sync';
import { createLayoutAutoSaveController, type LayoutAutoSaveController } from './layout-autosave';
import { executionShapeRegistry } from './execution-shapes';
import { scanHarmonicPatterns, toXabcdDrawingSpec, type XabcdDrawingSpec } from './harmonic-scanner';
import { WORKSPACE_STORAGE_KEY } from './workspace-layout';
import { getStudyPaneScale, renderRustChartOverlay } from './rust-overlay-renderer';
import { ComparisonPriceAxis, COMPARISON_AXIS_WIDTH } from './ComparisonPriceAxis';
import { combinedIndependentComparisonScale } from './comparison-independent-scale';
import { RustChartDataSession, resolutionToSeconds, type RustChartSessionStatus } from './rust-chart-data-session';
import { registerPineChartSession, usePineStore } from '../stores/pineStore';
import { getDataWindowCrosshair, publishDataWindowCrosshair, subscribeDataWindowCrosshair } from './data-window-crosshair';
import { eligibleCrosshairTime, synchronizedBarTime, usesSourceBarTimes } from './crosshair-sync';
import { visiblePaneCount } from './workspace-layout';
import { applyDrawingObjectEdit, canAlignDrawingTo45, commitDrawingProperties, dispatchDrawingObjectCommand, publishDrawingObjectSelection, publishDrawingObjectsSelection, subscribeDrawingObjectCommands, subscribeDrawingObjectSelection, subscribeDrawingObjectsSelection } from './drawing-object-bridge';
import { useChartStore } from '../stores/chartStore';
import { parseMarketChartSymbol } from '../services/pineMarketData';
import { marketWs } from '../services/ws';
import { parseRustPaneState, type RustPaneState } from './workspace-layout';
import { createDrawingHistory, commitDrawings, cloneDrawing, undoDrawings, redoDrawings, deleteDrawings, drawingPointCount, hitTestDrawings, eraserClickTarget, moveDrawing, type DrawingHit, type DrawingProjection } from './drawing-interaction';
import { DrawingTemplateDialog } from './DrawingTemplateDialog';
import { SelectedDrawingToolbar } from './SelectedDrawingToolbar';
import { DrawingTemplateService, commitDrawingTemplate } from './drawing-template-service';
import { SaveLoadAdapter } from './save-load-adapter';
import { GoToDateControl } from './GoToDateControl';
import { registerChartBars } from './chart-bars-bridge';
import { registerDisplayCandles } from './display-candles-bridge';
import { decodeDisplayCandle } from './display-candle';
import { registerChartActions, executeChartAction } from './chart-action-bus';
import { createTimeAxisActionHandlers } from './time-axis-actions';
import { TimeAxisControls } from './TimeAxisControls';
import { ComparisonSeriesManager, alignComparisonSeries, comparisonMarketKey, comparisonVisibleRange, type ComparisonSeries } from './comparison-series';
import { createChartComparisonSource } from './udf-comparison-source';
import { createUdfPineSource } from './udf-pine-source';
import { registerPineMarketSource } from '../services/pineExecutionClient';
import { calculateCanvasPanes, canvasPlotAt, canvasStudyAxisAt, handlePaneEscape, moveCanvasPane, reconcileMaximizedPane, restoreCanvasPaneLayout, setCanvasPaneMaximized, syncIndicatorPanes, toggleCanvasPaneMaximized } from './pane-canvas-layout';
import { MAIN_PANE_ID, resizePaneDivider, setPaneHeight, setPaneCollapsed, type PaneLayout, type PaneLayoutState } from './pane-layout';
import { beginStudyScaleDrag, getStudyValueScaleState, pruneStudyValueScales, resetStudyValueScale, setStudyManualRange, updateStudyScaleDrag, type StudyScaleDragSession, type StudyValueScaleMap } from './study-value-scale';
import { UDF_COUNTDOWN_MAX_AGE_MS, computeUdfBarCountdown } from './udf-countdown';
import type { UdfClockState, UdfServerClock } from './udf-server-clock';
import type { UdfPollStatus } from './udf-bar-poller';

export interface RustChartCanvasProps {
  id?: string;
  symbol: string;
  interval: string;
  theme?: 'dark' | 'light';
  isActive?: boolean;
  onSelect?: () => void;
  replayDatafeed?: ReplayDatafeed;
  onSwitchToTradingView?: () => void;
  onReadyChange?: (ready: boolean) => void;
  containerRefOut?: React.RefObject<HTMLDivElement | null>;
  /** Optional per-chart source. No source means no mark requests or rendering. */
  markSource?: { provider: MarkProvider<LibrarySymbolInfo>; capabilities: MarkCapabilities; onClick?: (channel: MarkChannel, id: MarkId) => void };
}

let wasmInitPromise: Promise<unknown> | null = null;
let drawingSeq = 0;

function ensureWasmInitialized(): Promise<unknown> {
  if (!wasmInitPromise) {
    wasmInitPromise = init().catch((err) => {
      wasmInitPromise = null;
      throw err;
    });
  }
  return wasmInitPromise;
}

// Start fetching & streaming-compiling rust_charts_bg.wasm immediately in parallel with React mount & K-line fetch
if (typeof window !== 'undefined' && typeof WebAssembly !== 'undefined') {
  void ensureWasmInitialized().catch(() => {});
}

function toUnixSeconds(timestamp: number): number {
  return timestamp / 1000;
}

function rgbaTupleToRgb24(tuple: RgbaTuple): number {
  const r = Math.max(0, Math.min(255, Math.round(tuple[0] * 255)));
  const g = Math.max(0, Math.min(255, Math.round(tuple[1] * 255)));
  const b = Math.max(0, Math.min(255, Math.round(tuple[2] * 255)));
  return (r << 16) | (g << 8) | b;
}

function applyCustomThemeSnapshotToWasm(chart: WasmChart, snapshot: CustomThemeSnapshot): void {
  const rt = snapshot.rustTheme;
  if (typeof chart.set_custom_theme_colors === 'function') {
    chart.set_custom_theme_colors(
      new Uint32Array([
        rgbaTupleToRgb24(rt.background),
        rgbaTupleToRgb24(rt.grid),
        rgbaTupleToRgb24(rt.border),
        rgbaTupleToRgb24(rt.text_muted),
        rgbaTupleToRgb24(rt.up_candle),
        rgbaTupleToRgb24(rt.down_candle),
        rgbaTupleToRgb24(rt.crosshair_line),
        rgbaTupleToRgb24(rt.crosshair_badge_bg),
        rgbaTupleToRgb24(rt.crosshair_badge_text),
      ]),
    );
  } else {
    chart.set_theme(snapshot.mode === 'dark');
  }
}

function magnetModeToCode(mode: MagnetMode): number {
  if (mode === 'weak') return 1;
  if (mode === 'strong') return 2;
  return 0;
}

function codeToMagnetMode(code: number): MagnetMode {
  if (code === 1) return 'weak';
  if (code === 2) return 'strong';
  return 'off';
}

interface KeyboardMarkValue {
  target: MarkTooltipTarget;
  keyboardTarget: MarkTooltipTarget;
  anchor: { x: number; y: number };
  geometry: CanvasMark<BarMark | TimescaleMark>;
}

function findNearestBar(bars: Bar[], targetSec: number): Bar | null {
  if (!bars.length) return null;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (toUnixSeconds(bars[mid].time) < targetSec) lo = mid + 1;
    else hi = mid;
  }
  const cand = bars[lo];
  if (lo > 0) {
    const prev = bars[lo - 1];
    if (
      Math.abs(toUnixSeconds(prev.time) - targetSec) <
      Math.abs(toUnixSeconds(cand.time) - targetSec)
    ) {
      return prev;
    }
  }
  return cand;
}

function fractionalBarIndex(bars: Bar[], timeSec: number): number | null {
  if (!bars.length || !Number.isFinite(timeSec)) return null;
  if (bars.length === 1) return 0;
  const first = toUnixSeconds(bars[0].time), last = toUnixSeconds(bars[bars.length - 1].time);
  if (timeSec <= first) {
    const step = toUnixSeconds(bars[1].time) - first;
    return step > 0 ? (timeSec - first) / step : 0;
  }
  if (timeSec >= last) {
    const step = last - toUnixSeconds(bars[bars.length - 2].time);
    return step > 0 ? bars.length - 1 + (timeSec - last) / step : bars.length - 1;
  }
  let low = 0, high = bars.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (toUnixSeconds(bars[middle].time) <= timeSec) low = middle;
    else high = middle;
  }
  const lowTime = toUnixSeconds(bars[low].time), highTime = toUnixSeconds(bars[high].time);
  return highTime > lowTime ? low + (timeSec - lowTime) / (highTime - lowTime) : low;
}

function timeAtFractionalBarIndex(bars: Bar[], index: number): number | null {
  if (!bars.length || !Number.isFinite(index)) return null;
  const rounded = Math.floor(index + 0.5);
  if (rounded >= 0 && rounded < bars.length) return toUnixSeconds(bars[rounded].time);
  if (bars.length < 2) return null;
  const step = rounded < 0
    ? toUnixSeconds(bars[1].time) - toUnixSeconds(bars[0].time)
    : toUnixSeconds(bars[bars.length - 1].time) - toUnixSeconds(bars[bars.length - 2].time);
  return step > 0
    ? (rounded < 0
      ? toUnixSeconds(bars[0].time) + rounded * step
      : toUnixSeconds(bars[bars.length - 1].time) + (rounded - (bars.length - 1)) * step)
    : null;
}

function drawingProjection(chart: WasmChart, bars: Bar[]): DrawingProjection {
  return {
    timeToX: (timeSec: number) => chart.time_to_x(timeSec),
    priceToY: (price: number) => chart.price_to_y(price),
    xToTime: (x: number) => chart.x_to_time(x),
    yToPrice: (y: number) => chart.y_to_price(y),
    timeToBarIndex: timeSec => fractionalBarIndex(bars, timeSec),
    barIndexToX: index => {
      const timeSec = timeAtFractionalBarIndex(bars, index);
      return timeSec === null ? null : chart.time_to_x(timeSec);
    },
  };
}

function drawingViewportForHit(layout: { panes?: readonly { id: string; plotBounds: { x: number; y: number; width: number; height: number } }[] } | null | undefined, dpr: number) {
  const pane = layout?.panes?.find(item => item.id === MAIN_PANE_ID);
  if (!pane || !Number.isFinite(dpr) || dpr <= 0) return undefined;
  return { viewport: { left: pane.plotBounds.x * dpr, top: pane.plotBounds.y * dpr, right: (pane.plotBounds.x + pane.plotBounds.width) * dpr, bottom: (pane.plotBounds.y + pane.plotBounds.height) * dpr }, markerScale: dpr };
}

export const RustChartCanvas: React.FC<RustChartCanvasProps> = ({
  id = 'chart_main',
  symbol,
  interval,
  theme = 'dark',
  isActive = true,
  onSelect,
  replayDatafeed,
  onSwitchToTradingView,
  onReadyChange,
  containerRefOut,
  markSource,
}) => {
  const internalContainerRef = useRef<HTMLDivElement>(null);
  const containerRef = containerRefOut ?? internalContainerRef;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<WasmChart | null>(null);
  const adapterRef = useRef<ReturnType<typeof createRustChartWidgetAdapter> | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const dprRef = useRef<number>(
    typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1
  );
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const syncCrosshair = useChartStore(state => state.syncCrosshair);
  const chartLayout = useChartStore(state => state.layout);
  const syncCrosshairRef = useRef(syncCrosshair);
  syncCrosshairRef.current = syncCrosshair;
  const syncedTimeRef = useRef<number | null>(null);
  const chartType = useChartStore((state) => state.charts.find((pane) => pane.id === id)?.chartType ?? 1);
  const chartTypeRef = useRef(chartType);
  chartTypeRef.current = chartType;
  const displayRegistrationRef = useRef<ReturnType<typeof registerDisplayCandles> | null>(null);
  const locale = useChartStore((state) => state.locale);
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const barsRef = useRef<Bar[]>([]);
  const appliedReplayProvenanceRef = useRef<{ epoch: number; cutoff?: number }>({ epoch: 0 });
  const markInfoRef = useRef<LibrarySymbolInfo | null>(null);
  const markInfoSeriesRef = useRef<{ symbol: string; interval: string } | null>(null);
  const markRevisionRef = useRef(0);
  const markRequestKeyRef = useRef('');
  const markDataRef = useRef<{ bar: BarMark[]; timescale: TimescaleMark[] }>({ bar: [], timescale: [] });
  const markGeometryRef = useRef<{ bar: CanvasMark<BarMark>[]; timescale: CanvasMark<TimescaleMark>[] }>({ bar: [], timescale: [] });
  const markHoverRef = useRef<{ channel: MarkChannel; id: MarkId } | null>(null);
  const markKeyboardNavigatorRef = useRef(new MarkKeyboardNavigator<KeyboardMarkValue>());
  const markTooltipRef = useRef<MarkTooltipController | null>(null);
  const markImageCacheRef = useRef<MarkImageCache | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const tooltip = createMarkTooltip(container);
    markTooltipRef.current = tooltip;
    return () => { if (markTooltipRef.current === tooltip) markTooltipRef.current = null; tooltip.destroy(); };
  }, [containerRef]);
  const [comparisons, setComparisons] = useState<ComparisonSeries[]>([]);
  const [comparisonScaleZoom, setComparisonScaleZoom] = useState(1);
  const [comparisonRange, setComparisonRange] = useState({ from: Infinity, to: -Infinity });
  const replayCutoff = useChartStore(state => state.isReplayActive ? state.replayCutoffTime : undefined);
  const comparisonReplayEpoch = useChartStore(state => state.replayEpoch);
  const [comparisonReload, setComparisonReload] = useState(0);
  const comparisonManagerRef = useRef<ComparisonSeriesManager | null>(null);
  const comparisonRangeRef = useRef<{ from: number; to: number } | null>(null);
  const paneState = useChartStore((state) => state.chartStates[id]);
  const paneProperties = parseRustPaneState(paneState);
  const legendSettings = paneProperties.legend ?? { showMainSeries: true, showStudies: true, showComparisons: true };
  const comparisonConfigs = parseRustPaneState(paneState).comparisons ?? [];
  const comparisonKey = JSON.stringify(comparisonConfigs);
  const comparisonConfigsRef = useRef(comparisonConfigs);
  comparisonConfigsRef.current = comparisonConfigs;
  const independentComparisonCount = comparisons.filter(item => item.priceScale === 'new-right').length;
  const independentAxisWidth = independentComparisonCount > 0 ? COMPARISON_AXIS_WIDTH : 0;
  const dataSessionRef = useRef<RustChartDataSession | null>(null);
  const loadedSeriesRef = useRef<{ symbol: string; interval: string } | null>(null);
  const seriesRef = useRef({ symbol, interval });
  seriesRef.current = { symbol, interval };
  const studySnapshotsRef = useRef<RustStudyPlotSnapshot[]>([]);
  const pinePayloadRef = useRef<PineOverlayLabelPayload>({
    labels: [],
    shapes: [],
    lines: [],
    boxes: [],
    fills: [],
    bgColors: [],
    bars: [],
  });
  const adapterLinesRef = useRef<Map<string, RustChartOverlayLine>>(new Map());

  const initialPane = useRef(parseRustPaneState(useChartStore.getState().chartStates[id]));
  const timezoneSelectionRef = useRef<TimezoneSelection>(initialPane.current.timezone ?? 'Etc/UTC');
  const [timezone, setTimezone] = useState<DisplayTimezone>(() => resolveDisplayTimezone(timezoneSelectionRef.current));
  const timezoneRef = useRef(timezone);
  timezoneRef.current = timezone;
  const [priceScaleMode, setPriceScaleMode] = useState<0 | 1 | 2 | 3>(initialPane.current.viewport?.priceScaleMode ?? 0);
  const historyRef = useRef(createDrawingHistory<ChartDrawing>(initialPane.current.drawings));
  const [drawings, setDrawings] = useState<ChartDrawing[]>(initialPane.current.drawings);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [selectedDrawingIds, setSelectedDrawingIds] = useState<string[]>([]);
  const drawingsRef = useRef<ChartDrawing[]>(initialPane.current.drawings);
  const selectedRef = useRef<string | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const templateEpochRef = useRef(0);
  const [templateContext, setTemplateContext] = useState<{ tool: ChartDrawing['type']; id: string; epoch: number; revision: number } | null>(null);
  const [templateNotice, setTemplateNotice] = useState(false);
  const [propertyEditor, setPropertyEditor] = useState<ChartDrawing | null>(null);
  const propertyPreviewRef = useRef<ChartDrawing | null>(null);
  propertyPreviewRef.current = propertyEditor;
  const [noteEditor, setNoteEditor] = useState<{ drawing: ChartDrawing; isNew: boolean; text: string; color: string } | null>(null);
  const eraserRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const dragRef = useRef<{ hit: DrawingHit; drawing: ChartDrawing; x: number; y: number } | null>(null);
  const pendingViewportRef = useRef(initialPane.current.viewport);
  const revisionRef = useRef(useChartStore.getState().layoutRevision);
  const layoutRevision = useChartStore((state) => state.layoutRevision);
  drawingsRef.current = drawings;

  const [activeTool, setActiveTool] = useState<DrawingTool>('cursor');
  const activeToolRef = useRef<DrawingTool>('cursor');
  activeToolRef.current = activeTool;

  const pendingPointsRef = useRef<DrawingPoint[]>([]);
  const draftDrawingRef = useRef<ChartDrawing | null>(null);

  const indicators = usePineStore(state => state.activeChartId === id ? state.activeIndicators : state.indicatorsByChart[id]);
  const [paneLayoutState, setPaneLayoutState] = useState<PaneLayoutState>(() => restoreCanvasPaneLayout(initialPane.current.paneLayout));
  const paneLayoutStateRef = useRef(paneLayoutState);
  const paneGeometryRef = useRef<PaneLayout | undefined>(undefined);
  const studyCrosshairRef = useRef<{ paneId: string; timeSec: number; y: number } | null>(null);
  const [paneGeometry, setPaneGeometry] = useState<PaneLayout | undefined>();
  const mainHeightRef = useRef<number | null>(null);
  const dividerDragRef = useRef<{ id: string; y: number } | null>(null);
  const studyDragRef = useRef<{ pointerId: number; paneId: string } | null>(null);
  const studyValueScalesRef = useRef<StudyValueScaleMap>({});
  const studyScaleDragRef = useRef<{ pointerId: number; session: StudyScaleDragSession } | null>(null);
  const baselineLevelDragRef = useRef<number | null>(null);
  const udfClockRef = useRef<UdfServerClock | null>(null);
  const udfClockStateRef = useRef<UdfClockState>({ status: 'idle' });
  const udfPollingStatusRef = useRef<{ status: UdfPollStatus['status']; receivedAt: number } | undefined>(undefined);
  const lastCountdownRef = useRef<string | null>(null);
  const subPaneCollapsed = paneLayoutState.panes.slice(1).length > 0 && paneLayoutState.panes.slice(1).every(p => p.collapsed);
  const hasSubPane = paneLayoutState.panes.some(p => p.scriptId !== null);
  const commitPaneLayout = useCallback((next: PaneLayoutState) => {
    if (studyDragRef.current) {
      chartRef.current?.on_pointer_up(true);
      const canvas = canvasRef.current;
      try { if (canvas?.hasPointerCapture(studyDragRef.current.pointerId)) canvas.releasePointerCapture(studyDragRef.current.pointerId); } catch {}
      studyDragRef.current = null;
    }
    // The old pointer coordinate no longer describes the resized/reordered plot.
    if (next !== paneLayoutStateRef.current && studyCrosshairRef.current) {
      studyCrosshairRef.current = null;
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
    }
    paneLayoutStateRef.current = next;
    setPaneLayoutState(next);
    const state = useChartStore.getState();
    if (state.layoutRevision === revisionRef.current) {
      const previous = parseRustPaneState(state.chartStates[id]);
      state.setChartState(id, { ...previous, paneLayout: next });
    }
  }, [id]);

  const fallbackFeedRef = useRef<ReplayDatafeed | null>(null);
  const activeFeed =
    replayDatafeed ??
    (fallbackFeedRef.current ??= new ReplayDatafeed(new CryptoDatafeed()));

  const [isReady, setIsReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const chartDataErrorRef = useRef<string | null>(null);
  const [dataStatus, setDataStatus] = useState<RustChartSessionStatus | null>(null);
  const [upstreamStatus, setUpstreamStatus] = useState<MarketUpstreamStatus | null>(null);
  const [magnetMode, setMagnetMode] = useState<MagnetMode>('off');
  const magnetModeRef = useRef<MagnetMode>('off');
  magnetModeRef.current = magnetMode;
  const isMagnet = magnetMode !== 'off';
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const stayInDrawingModeRef = useRef(false);
  stayInDrawingModeRef.current = stayInDrawingMode;
  const [hideAllDrawings, setHideAllDrawings] = useState(false);
  const hideAllDrawingsRef = useRef(false);
  hideAllDrawingsRef.current = hideAllDrawings;
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [volumeVisible, setVolumeVisible] = useState(true);
  const [showCountdown, setShowCountdown] = useState(initialPane.current.showCountdown === true);
  const showCountdownRef = useRef(showCountdown);
  showCountdownRef.current = showCountdown;
  const volumeVisibleRef = useRef(true);
  volumeVisibleRef.current = volumeVisible;
  const [contextMenu, setContextMenu] = useState<{
    open: boolean;
    zone: ChartContextMenuZone;
    position: { x: number; y: number };
    state: ChartContextMenuState;
  }>({ open: false, zone: 'pane', position: { x: 0, y: 0 }, state: {} });
  const copiedDrawingRef = useRef<ChartDrawing | null>(null);
  const rightClickCancelledToolRef = useRef(false);
  const touchPointersRef = useRef<Set<number>>(new Set());
  const freehandRef = useRef<{
    pointerId: number;
    tool: Exclude<DrawingTool, 'cursor' | 'eraser'>;
    points: DrawingPoint[];
    lastX: number;
    lastY: number;
  } | null>(null);
  const autoSaveRef = useRef<LayoutAutoSaveController | null>(null);

  useEffect(() => {
    try {
      return marketWs.subscribeUpstreamStatus(parseMarketChartSymbol(symbol).exchange, setUpstreamStatus);
    } catch {
      setUpstreamStatus(null);
      return undefined;
    }
  }, [symbol]);

  const computeCountdownNow = useCallback(() => {
    const label = computeUdfBarCountdown({
      enabled: showCountdownRef.current && Boolean(activeFeed.udfComparisonFeed),
      replay: useChartStore.getState().isReplayActive,
      chartType: chartTypeRef.current,
      session: markInfoRef.current?.session,
      timezone: markInfoRef.current?.timezone,
      sessionHolidays: markInfoRef.current?.session_holidays,
      corrections: markInfoRef.current?.corrections,
      resolution: seriesRef.current.interval,
      barTimeMs: barsRef.current.at(-1)?.time,
      clock: udfClockStateRef.current,
      polling: udfPollingStatusRef.current,
      now: performance.now(),
      wallNow: Date.now(),
    });
    lastCountdownRef.current = label;
    return label;
  }, [activeFeed]);

  const lastSyncedRustRectsRef = useRef<{ hideAll: boolean; signature: string } | null>(null);
  const lastSyncedAxisBadgesSigRef = useRef<string | null>(null);

  const syncRustAxisPriceBadges = useCallback((chart: WasmChart, snapshots: RustStudyPlotSnapshot[]) => {
    const wasmChart = chart as WasmChart & {
      set_axis_price_badges?: (values: Float64Array, rgbColors: Uint32Array) => void;
    };
    if (typeof wasmChart.set_axis_price_badges !== 'function') return;

    const values: number[] = [];
    const colors: number[] = [];
    const palette = ['#2962ff', '#ff6d00', '#089981', '#f23645', '#9c27b0', '#00bcd4'];
    for (const study of snapshots) {
      if (study.kind !== 'overlay') continue;
      const overrides = study.overrides || {};
      for (let p = 0; p < study.lineSeries.length; p++) {
        const series = study.lineSeries[p];
        const plotKey = `plot ${p + 1}`;
        if (overrides[`${plotKey}.display`] === 0) continue;
        let lastVal: number | null = null;
        for (let i = series.values.length - 1; i >= 0; i--) {
          const v = series.values[i];
          if (v !== null && v !== undefined && Number.isFinite(v)) {
            lastVal = v;
            break;
          }
        }
        if (lastVal === null) continue;
        const rawColor = String(overrides[`${plotKey}.color`] || series.color || palette[p % palette.length]).trim();
        const hexMatch = /^#([0-9a-f]{6})/i.exec(rawColor);
        const rgb = hexMatch ? parseInt(hexMatch[1], 16) : 0x2962ff;
        values.push(lastVal);
        colors.push(rgb);
      }
    }

    const sig = values.map((v, i) => `${v}:${colors[i]}`).join('|');
    if (lastSyncedAxisBadgesSigRef.current === sig) return;
    lastSyncedAxisBadgesSigRef.current = sig;
    wasmChart.set_axis_price_badges(new Float64Array(values), new Uint32Array(colors));
  }, []);

  const syncRustRectDrawings = useCallback((chart: WasmChart, effectiveDrawings: ChartDrawing[], hideAll: boolean) => {
    const wasmChart = chart as WasmChart & {
      clear_drawings?: () => boolean;
      upsert_drawing?: (
        id: string,
        toolId: string,
        times: Float64Array,
        prices: Float64Array,
        colorHex: string,
        lineWidth: number,
        lineStyle: number,
        text: string,
        locked: boolean,
        hidden: boolean,
      ) => boolean;
      set_drawing_fill_color?: (id: string, fillColorHex: string, fillOpacity: number) => boolean;
    };
    if (typeof wasmChart.clear_drawings !== 'function' || typeof wasmChart.upsert_drawing !== 'function') return;

    const rects = hideAll ? [] : effectiveDrawings.filter(d => d.type === 'rect' && !d.hidden && d.points.length >= 2);
    const signature = rects.map(d =>
      `${d.id}:${d.color}:${d.backgroundColor ?? ''}:${d.backgroundOpacity ?? ''}:${d.lineWidth ?? ''}:${d.lineStyle ?? ''}:${d.locked ? 1 : 0}:${d.points.map(p => `${p.timeSec},${p.price}`).join(';')}`
    ).join('|');
    if (lastSyncedRustRectsRef.current && lastSyncedRustRectsRef.current.hideAll === hideAll && lastSyncedRustRectsRef.current.signature === signature) {
      return;
    }
    lastSyncedRustRectsRef.current = { hideAll, signature };

    wasmChart.clear_drawings();
    for (const d of rects) {
      const times = new Float64Array(d.points.map(p => p.timeSec));
      const prices = new Float64Array(d.points.map(p => p.price));
      const lineStyleCode = d.lineStyle === 'dashed' ? 1 : d.lineStyle === 'dotted' ? 2 : 0;
      wasmChart.upsert_drawing(
        d.id,
        'rectangle',
        times,
        prices,
        d.color,
        d.lineWidth ?? 1.6,
        lineStyleCode,
        d.text ?? '',
        Boolean(d.locked),
        Boolean(d.hidden),
      );
      if (typeof wasmChart.set_drawing_fill_color === 'function') {
        const fillHex = d.backgroundColor ?? d.color;
        const fillOpacity = typeof d.backgroundOpacity === 'number' && Number.isFinite(d.backgroundOpacity)
          ? d.backgroundOpacity
          : 0.14;
        wasmChart.set_drawing_fill_color(d.id, fillHex, fillOpacity);
      }
    }
  }, []);

  const renderOverlayNow = useCallback(() => {
    const chart = chartRef.current;
    const overlay = overlayCanvasRef.current;
    if (!chart || !overlay) return;
    const countdownLabel = computeCountdownNow();
    const effectiveDrawings = hideAllDrawingsRef.current
      ? []
      : drawingsRef.current.map(d => propertyPreviewRef.current?.id === d.id && !d.locked ? propertyPreviewRef.current : d);
    syncRustRectDrawings(chart, effectiveDrawings, hideAllDrawingsRef.current);
    syncRustAxisPriceBadges(chart, studySnapshotsRef.current);
    renderRustChartOverlay({
      chart, canvas: overlay, theme: themeRef.current, bars: barsRef.current,
      comparisons: comparisonManagerRef.current?.getSeries() ?? [],
      comparisonScaleZoom,
      studySnapshots: studySnapshotsRef.current, pinePayload: pinePayloadRef.current,
      adapterLines: Array.from(adapterLinesRef.current.values()),
      drawings: effectiveDrawings,
      draftDrawing: draftDrawingRef.current, selectedDrawingId: selectedRef.current, selectedDrawingIds: selectedIdsRef.current,
      subPaneCollapsed: false, paneLayout: paneGeometryRef.current,
      studyCrosshair: studyCrosshairRef.current, timezone: timezoneRef.current,
      symbolMetadata: markInfoRef.current, priceLocale: localeRef.current === 'zh' ? 'zh-CN' : 'en-US',
      countdownLabel,
      studyValueScales: studyValueScalesRef.current,
      executions: executionShapeRegistry.getShapes(id),
    });
    const ctx = overlay.getContext('2d');
    const adapter = adapterRef.current;
    if (!ctx || !adapter) return;
    const bounds = chart.chart_bounds(), dpr = bounds[4] || 1;
    const main = paneGeometryRef.current?.panes.find(p => p.id === MAIN_PANE_ID)?.plotBounds;
    const axis = { x: bounds[0] / dpr, y: (overlay.height / dpr) - 28, width: bounds[2] / dpr, height: 28 };
    const current = seriesRef.current, loaded = loadedSeriesRef.current;
    const syncedTime = syncedTimeRef.current;
    if (syncCrosshairRef.current && syncedTime !== null && usesSourceBarTimes(chartTypeRef.current) && loaded?.symbol === current.symbol && loaded.interval === current.interval) {
      const barTime = synchronizedBarTime(barsRef.current, syncedTime, current.interval);
      const x = barTime === null ? NaN : chart.time_to_x(barTime / 1000) / dpr;
      if (Number.isFinite(x)) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.strokeStyle = '#758696';
        ctx.lineWidth = 1 / dpr;
        ctx.setLineDash([3, 3]);
        for (const pane of paneGeometryRef.current?.panes ?? []) {
          const plot = pane.plotBounds;
          if (x < plot.x || x >= plot.x + plot.width || plot.height <= 0) continue;
          ctx.beginPath(); ctx.moveTo(x, plot.y); ctx.lineTo(x, plot.y + plot.height); ctx.stroke();
        }
        ctx.restore();
      }
    }
    const caps = adapter.getMarkCapabilities();
    if (!loaded || loaded.symbol !== current.symbol || loaded.interval !== current.interval) {
      const activeKeyboardMark = markKeyboardNavigatorRef.current.getActive();
      markGeometryRef.current = { bar: [], timescale: [] };
      markKeyboardNavigatorRef.current.setItems([]);
      if (activeKeyboardMark) {
        if (markHoverRef.current?.channel === activeKeyboardMark.channel && markHoverRef.current.id === activeKeyboardMark.id) markHoverRef.current = null;
        markTooltipRef.current?.hide();
      }
      return;
    }
    const projectX = (time: number) => chart.time_to_x(time) / dpr;
    const bar = main ? layoutBarMarks(markDataRef.current.bar, {
      enabled: caps.supports_marks,
      clip: main,
      project: m => {
        const radius = Math.max(8, typeof m.minSize === 'number' && Number.isFinite(m.minSize) && m.minSize > 0 ? m.minSize / 2 : 0);
        const y = barMarkCenterY(main, radius);
        return y === null ? null : { x: projectX(m.time), y };
      },
    }) : [];
    const timescale = layoutTimescaleMarks(markDataRef.current.timescale, { enabled: caps.supports_timescale_marks, clip: axis, project: m => ({ x: projectX(m.time), y: axis.y + axis.height / 2 }) });
    markGeometryRef.current = { bar, timescale };

    // Build keyboard stops from the normalized provider data, not the painted
    // geometry: overlap suppression should not make a mark unreachable.
    const keyboardMarks: NavigableMark<KeyboardMarkValue>[] = [];
    if (caps.supports_marks && main) {
      for (const mark of markDataRef.current.bar) {
        const radius = Math.max(8, typeof mark.minSize === 'number' && Number.isFinite(mark.minSize) && mark.minSize > 0 ? mark.minSize / 2 : 0);
        const x = projectX(mark.time), y = barMarkCenterY(main, radius);
        if (y === null) continue;
        if (!markFitsClip(x, y, radius, main)) continue;
        const target = { channel: 'bar' as const, mark };
        keyboardMarks.push({ channel: 'bar', id: mark.id, time: mark.time, value: {
          target,
          keyboardTarget: getKeyboardMarkTooltipTarget(target, mark.label, mark.id, localeRef.current),
          anchor: { x, y },
          geometry: { channel: 'bar', mark, x, y, radius, priority: 0 },
        } });
      }
    }
    if (caps.supports_timescale_marks) {
      const y = axis.y + axis.height / 2;
      for (const mark of markDataRef.current.timescale) {
        const x = projectX(mark.time);
        if (!markFitsClip(x, y, 7, axis)) continue;
        const target = { channel: 'timescale' as const, mark };
        keyboardMarks.push({ channel: 'timescale', id: mark.id, time: mark.time, value: {
          target,
          keyboardTarget: getKeyboardMarkTooltipTarget(target, mark.label, mark.id, localeRef.current),
          anchor: { x, y },
          geometry: { channel: 'timescale', mark, x, y, radius: 7, priority: 0 },
        } });
      }
    }
    const previousKeyboardMark = markKeyboardNavigatorRef.current.getActive();
    markKeyboardNavigatorRef.current.setItems(keyboardMarks);
    const activeKeyboardMark = markKeyboardNavigatorRef.current.getActive();
    if (previousKeyboardMark && !activeKeyboardMark) {
      if (markHoverRef.current?.channel === previousKeyboardMark.channel && markHoverRef.current.id === previousKeyboardMark.id) markHoverRef.current = null;
      markTooltipRef.current?.hide();
    } else if (previousKeyboardMark && activeKeyboardMark &&
      (previousKeyboardMark.value.anchor.x !== activeKeyboardMark.value.anchor.x ||
        previousKeyboardMark.value.anchor.y !== activeKeyboardMark.value.anchor.y ||
        previousKeyboardMark.value.target.mark !== activeKeyboardMark.value.target.mark)) {
      const container = containerRef.current;
      if (container) markTooltipRef.current?.showFromKeyboard(activeKeyboardMark.value.keyboardTarget, activeKeyboardMark.value.anchor,
        { x: 0, y: 0, width: container.clientWidth, height: container.clientHeight });
    }
    if (main) drawCanvasMarks(ctx, bar, main, dpr, markHoverRef.current?.channel === 'bar' ? markHoverRef.current.id : undefined, markImageCacheRef.current ?? undefined);
    drawCanvasMarks(ctx, timescale, axis, dpr, markHoverRef.current?.channel === 'timescale' ? markHoverRef.current.id : undefined, markImageCacheRef.current ?? undefined);
    const keyboardPaintedMark = markKeyboardNavigatorRef.current.getActive();
    if (keyboardPaintedMark) {
      const { channel, id, value } = keyboardPaintedMark;
      const isPainted = channel === 'bar'
        ? bar.some(item => item.mark.id === id)
        : timescale.some(item => item.mark.id === id);
      const clip = channel === 'bar' ? main : axis;
      if (!isPainted && clip) drawCanvasMarks(ctx, [value.geometry], clip, dpr, id, markImageCacheRef.current ?? undefined);
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      const chart = chartRef.current;
      if (!chart) return;
      try {
        const canvas = canvasRef.current;
        if (canvas) {
          const bounds = chart.chart_bounds();
          const dpr = bounds[4] > 0 ? bounds[4] : 1;
          const layout = calculateCanvasPanes(paneLayoutStateRef.current, canvas.width, canvas.height, bounds[2], dpr);
          const prevLayout = paneGeometryRef.current;
          const layoutChanged =
            !prevLayout ||
            prevLayout.panes.length !== layout.panes.length ||
            prevLayout.panes.some((p, i) => {
              const q = layout.panes[i];
              return !q || p.id !== q.id || p.bounds.x !== q.bounds.x || p.bounds.y !== q.bounds.y || p.bounds.height !== q.bounds.height || p.bounds.width !== q.bounds.width;
            });
          if (layoutChanged) {
            paneGeometryRef.current = layout;
            adapterRef.current?.notifyPaneLayoutChanged();
            setPaneGeometry(layout);
          }
          const main = layout.panes.find(p => p.id === 'main');
          const height = main?.bounds.height ?? 0;
          if (mainHeightRef.current !== height) {
            chart.set_main_pane_height(height);
            mainHeightRef.current = height;
          }
        }
        const hasVisibleData = chart.has_visible_data();
        const from = hasVisibleData ? chart.visible_from_time() : NaN;
        const to = hasVisibleData ? chart.visible_to_time() : NaN;
        const visibleComparisonRange = comparisonVisibleRange(chart);
        setComparisonRange(previous => previous.from === visibleComparisonRange.from && previous.to === visibleComparisonRange.to ? previous : visibleComparisonRange);
        let comparisonMin = Infinity;
        let comparisonMax = -Infinity;
        const allComparisons = comparisonManagerRef.current?.getSeries() ?? [];
        for (const series of alignComparisonSeries(barsRef.current, chart.get_price_scale_mode() >= 2 ? [] : allComparisons.filter(item => item.priceScale !== 'new-right'), visibleComparisonRange, [2, 3, 10, 13, 14, 15].includes(chart.chart_type()) ? chart.price_source() as 'open' | 'high' | 'low' | 'close' : 'close')) {
          for (const point of series.points) {
            if (point.time >= from && point.time <= to && point.price !== null && Number.isFinite(point.price)) {
              comparisonMin = Math.min(comparisonMin, point.price);
              comparisonMax = Math.max(comparisonMax, point.price);
            }
          }
        }
        if (Number.isFinite(comparisonMin)) chart.set_extra_price_range(comparisonMin, comparisonMax);
        else chart.clear_extra_price_range();
        chart.render();
        if (chart.chart_type() === chartTypeRef.current) {
          displayRegistrationRef.current?.publish(decodeDisplayCandle(chart.last_display_candle()), appliedReplayProvenanceRef.current);
        }
        adapterRef.current?.notifyViewportChanged?.();
        const adapter = adapterRef.current, info = markInfoRef.current;
        const current = seriesRef.current, loaded = loadedSeriesRef.current;
        if (adapter && info && canvas && loaded?.symbol === current.symbol && loaded.interval === current.interval && Number.isFinite(from) && Number.isFinite(to) && from <= to) {
          const caps = adapter.getMarkCapabilities();
          const key = JSON.stringify([current.symbol, current.interval, from, to, canvas.width, canvas.height, dprRef.current, markRevisionRef.current, caps.supports_marks, caps.supports_timescale_marks]);
          if (key !== markRequestKeyRef.current) {
            markRequestKeyRef.current = key;
            markDataRef.current = { bar: [], timescale: [] };
            const request = { symbolInfo: info, from, to, resolution: current.interval };
            const onError = () => { /* A failed source leaves the corresponding channel empty. */ };
            if (caps.supports_marks) adapter.requestBarMarks(request, new Set(barsRef.current.map(b => toUnixSeconds(b.time))), data => { markDataRef.current.bar = data; scheduleRender(); }, onError);
            if (caps.supports_timescale_marks) adapter.requestTimescaleMarks(request, data => { markDataRef.current.timescale = data; scheduleRender(); }, onError);
          }
        }
        dataSessionRef.current?.requestEarlier(historyRequestFrom(chart));
      } catch (err) {
        console.error('[RustChartCanvas] Render error:', err);
      }
      try { renderOverlayNow(); } catch (err) { console.error('[RustChartCanvas] Overlay render error:', err); }
    });
  }, [renderOverlayNow, computeCountdownNow, comparisonScaleZoom]);

  useEffect(() => {
    const udfFeed = activeFeed.udfComparisonFeed;
    if (!udfFeed || !isReady) {
      udfClockRef.current = null;
      udfClockStateRef.current = { status: 'idle' };
      udfPollingStatusRef.current = undefined;
      lastCountdownRef.current = null;
      scheduleRender();
      return;
    }
    const clock = udfFeed.createServerClock(UDF_COUNTDOWN_MAX_AGE_MS);
    udfClockRef.current = clock;
    const unsub = clock.subscribe((next) => {
      udfClockStateRef.current = next;
      scheduleRender();
    });
    clock.refresh();
    const refreshTimer = window.setInterval(() => clock.refresh(), 20_000);
    const tickTimer = window.setInterval(() => {
      const prev = lastCountdownRef.current;
      const next = computeCountdownNow();
      if (next !== prev) scheduleRender();
    }, 1_000);
    return () => {
      window.clearInterval(refreshTimer);
      window.clearInterval(tickTimer);
      unsub();
      clock.dispose();
      if (udfClockRef.current === clock) udfClockRef.current = null;
    };
  }, [activeFeed, isReady, computeCountdownNow, scheduleRender]);

  useEffect(() => {
    const next = parseRustPaneState(paneState).showCountdown === true;
    if (next !== showCountdownRef.current) {
      showCountdownRef.current = next;
      setShowCountdown(next);
      lastCountdownRef.current = null;
      scheduleRender();
    }
  }, [paneState, scheduleRender]);

  useEffect(() => {
    udfClockRef.current?.refresh();
  }, [symbol, interval]);

  useEffect(() => {
    const unsubscribe = subscribeDataWindowCrosshair(value => {
      const state = useChartStore.getState();
      const visible = state.charts.slice(0, visiblePaneCount(state.layout));
      const next = eligibleCrosshairTime(value, id, state.layoutRevision, syncCrosshair, visible);
      if (syncedTimeRef.current !== next) { syncedTimeRef.current = next; scheduleRender(); }
    });
    return unsubscribe;
  }, [id, syncCrosshair, chartLayout, layoutRevision, scheduleRender]);

  useEffect(() => {
    const cache = new MarkImageCache({ onChange: scheduleRender });
    markImageCacheRef.current = cache;
    return () => { if (markImageCacheRef.current === cache) markImageCacheRef.current = null; cache.dispose(); };
  }, [scheduleRender]);
  useEffect(() => { markImageCacheRef.current?.invalidate(); }, [markSource, symbol, interval]);
  useEffect(() => {
    if (studyDragRef.current) {
      chartRef.current?.on_pointer_up(true);
      const canvas = canvasRef.current;
      try { if (canvas?.hasPointerCapture(studyDragRef.current.pointerId)) canvas.releasePointerCapture(studyDragRef.current.pointerId); } catch {}
      studyDragRef.current = null;
    }
    if (!studyCrosshairRef.current) return;
    studyCrosshairRef.current = null;
    if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
    scheduleRender();
  }, [id, symbol, interval, chartType, layoutRevision, scheduleRender]);
  useEffect(() => {
    const hover = studyCrosshairRef.current;
    if (!hover || paneLayoutState.panes.some(p => p.id === hover.paneId && !p.collapsed)) return;
    studyCrosshairRef.current = null;
    if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
    scheduleRender();
  }, [id, paneLayoutState, scheduleRender]);

  const persistPane = useCallback((nextDrawings: ChartDrawing[], viewport?: RustPaneState['viewport']) => {
    const state = useChartStore.getState();
    if (state.layoutRevision !== revisionRef.current) return;
    const previous = parseRustPaneState(state.chartStates[id]);
    state.setChartState(id, { ...previous, drawings: nextDrawings, viewport: viewport ?? previous.viewport });
    autoSaveRef.current?.markDirty();
  }, [id]);

  const saveViewport = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || !barsRef.current.length || pendingViewportRef.current || !chart.has_visible_data()) return;
    const from = chart.visible_from_time(), to = chart.visible_to_time();
    const prices = chart.visible_price_range();
    if (Number.isFinite(from) && Number.isFinite(to) && from < to) {
      persistPane(drawingsRef.current, { from, to, priceMin: prices[0], priceMax: prices[1], autoScale: chart.get_price_auto_scale(), inverted: chart.get_price_inverted(), priceScaleMode: chart.get_price_scale_mode() as 0 | 1 | 2 | 3 });
    }
  }, [persistPane]);

  useEffect(() => {
    if (revisionRef.current === layoutRevision) return;
    revisionRef.current = layoutRevision;
    const pane = parseRustPaneState(useChartStore.getState().chartStates[id]);
    const restored = restoreCanvasPaneLayout(pane.paneLayout);
    paneLayoutStateRef.current = restored;
    setPaneLayoutState(restored);
    historyRef.current = createDrawingHistory(pane.drawings);
    const state = useChartStore.getState();
    if (state.charts[state.activeChartIndex]?.id === id) state.setUndoRedoState(false, false);
    drawingsRef.current = pane.drawings;
    setDrawings(pane.drawings);
    selectedRef.current = null;
    setNoteEditor(null);
    propertyPreviewRef.current = null;
    setPropertyEditor(null);
    publishDrawingObjectSelection(id, null);
    dragRef.current = null;
    eraserRef.current = null;
    pendingPointsRef.current = [];
    draftDrawingRef.current = null;
    pendingViewportRef.current = pane.viewport;
    const chart = chartRef.current;
    const restoredSelection = pane.timezone ?? 'Etc/UTC';
    const previousSelection = timezoneSelectionRef.current;
    const infoMatchesSeries = markInfoSeriesRef.current?.symbol === seriesRef.current.symbol && markInfoSeriesRef.current?.interval === seriesRef.current.interval;
    const restoredTimezone = resolveDisplayTimezone(restoredSelection, infoMatchesSeries ? markInfoRef.current?.timezone : undefined);
    const previousTimezone = timezoneRef.current;
    let appliedTimezone = restoredTimezone;
    if (chart) {
      const result = restoreDisplayTimezone(chart, restoredTimezone, previousTimezone);
      appliedTimezone = result.timezone;
      if (result.error) {
        state.setChartState(id, { ...pane, timezone: previousSelection });
        setDataError(result.error);
      }
    }
    timezoneRef.current = appliedTimezone;
    setTimezone(appliedTimezone);
    timezoneSelectionRef.current = appliedTimezone === restoredTimezone ? restoredSelection : previousSelection;
    if (chart && timezoneSelectionRef.current !== previousSelection) adapterRef.current?.notifyTimezoneChanged(timezoneSelectionRef.current);
    if (chart) {
      const style = pane.candleStyle ?? DEFAULT_CANDLE_STYLE;
      if (!chart.set_candle_style(new Uint32Array([style.upBody, style.downBody, style.upBorder, style.downBorder, style.upWick, style.downWick].map(color => parseInt(color.slice(1), 16))), style.drawBody, style.drawBorder, style.drawWick)) console.error('[RustChartCanvas] Could not restore candle style');
      const restoredSource = chart.chart_type() === 10 ? pane.baselinePriceSource : chart.chart_type() === 15 ? pane.steplinePriceSource : chart.chart_type() === 3 ? pane.areaPriceSource : chart.chart_type() === 13 ? pane.columnPriceSource : chart.chart_type() === 14 ? pane.lineWithMarkersPriceSource : pane.priceSource;
      if ([2, 3, 10, 13, 14, 15].includes(chart.chart_type())) chart.set_price_source(restoredSource ?? 'close');
      if (chart.chart_type() === 10 && pane.baselineBaseLevelPercentage !== undefined) chart.set_baseline_base_level_percentage(pane.baselineBaseLevelPercentage);
      scheduleRender();
    }
    if (chart && barsRef.current.length && loadedSeriesRef.current?.symbol === seriesRef.current.symbol && loadedSeriesRef.current?.interval === seriesRef.current.interval) {
      if (!pane.viewport) { chart.reset_view(); scheduleRender(); return; }
      chart.set_visible_range(pane.viewport.from, pane.viewport.to);
      chart.set_price_auto_scale(true);
      if (!pane.comparisons?.length) chart.clear_extra_price_range();
      chart.set_price_scale_mode((pane.comparisons?.length && (pane.viewport.priceScaleMode ?? 0) >= 2) ? 0 : (pane.viewport.priceScaleMode ?? 0));
      setPriceScaleMode(chart.get_price_scale_mode() as 0 | 1 | 2 | 3);
      if (pane.viewport.inverted !== undefined) chart.set_price_inverted(pane.viewport.inverted);
      if (pane.viewport.autoScale !== undefined) chart.set_price_auto_scale(pane.viewport.autoScale);
      if (pane.viewport.autoScale === false && pane.viewport.priceMin !== undefined && pane.viewport.priceMax !== undefined) chart.set_price_range(pane.viewport.priceMin, pane.viewport.priceMax);
      pendingViewportRef.current = undefined;
    }
    scheduleRender();
  }, [id, layoutRevision, scheduleRender]);

  const applyHistory = useCallback((history: typeof historyRef.current, publishSync = true) => {
    propertyPreviewRef.current = null;
    setPropertyEditor(null);
    historyRef.current = history;
    drawingsRef.current = history.present;
    setDrawings(history.present);
    const state = useChartStore.getState();
    if (state.charts[state.activeChartIndex]?.id === id) {
      state.setUndoRedoState(history.past.length > 0, history.future.length > 0);
    }
    persistPane(history.present);
    if (publishSync) {
      drawingSyncHub.publish(id, seriesRef.current.symbol, 'replace-all', history.present);
    }
    scheduleRender();
  }, [id, persistPane, scheduleRender]);

  // Layout Auto-Save (SAVE10): coalesces rapid drawing/viewport edits into a debounced local save
  useEffect(() => {
    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 5,
      save: () => {
        try {
          if (typeof localStorage !== 'undefined') {
            const payload = useChartStore.getState().exportLayout();
            localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
          }
        } catch {
          // Ignore restricted storage environments
        }
      },
    });
    autoSaveRef.current = controller;
    return () => {
      if (autoSaveRef.current === controller) autoSaveRef.current = null;
      controller.dispose();
    };
  }, [id]);

  // Subscribe to execution shapes (PLAT03) so updates immediately repaint the overlay
  useEffect(() => executionShapeRegistry.subscribe(id, scheduleRender), [id, scheduleRender]);

  // Cross-chart Drawing Sync (PANE06): register this pane and apply incoming remote drawing mutations
  useEffect(() => {
    const unsub = drawingSyncHub.registerChart(id, seriesRef.current.symbol, (event) => {
      const next = commitDrawings(historyRef.current, event.drawings);
      applyHistory(next, false);
    });
    return unsub;
  }, [id, applyHistory]);

  useEffect(() => {
    drawingSyncHub.updateChartSymbol(id, symbol);
  }, [id, symbol]);

  // Harmonic Pattern Scanner (DEMO04): apply detected XABCD drawings from TopBar or chart action
  const applyHarmonicSpecs = useCallback((specs: readonly XabcdDrawingSpec[]) => {
    const base = historyRef.current.present.filter((d) => !d.id.startsWith('harmonic_'));
    if (!specs.length) {
      if (base.length !== historyRef.current.present.length) {
        applyHistory(commitDrawings(historyRef.current, base));
      }
      return;
    }
    const added: ChartDrawing[] = specs.map((spec, idx) => ({
      id: `harmonic_${Date.now()}_${++drawingSeq}_${idx}`,
      type: 'xabcd_pattern',
      points: spec.points.map((pt) => ({ timeSec: pt.timeSec, price: pt.price })),
      color: spec.color,
      text: spec.label,
    }));
    applyHistory(commitDrawings(historyRef.current, [...base, ...added]));
  }, [applyHistory]);

  useEffect(() => {
    const onHarmonicEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ chartId?: string; specs?: XabcdDrawingSpec[] }>).detail;
      if (!detail || detail.chartId !== id || !Array.isArray(detail.specs)) return;
      applyHarmonicSpecs(detail.specs);
    };
    window.addEventListener('tradingopen:harmonic-scan', onHarmonicEvent);
    return () => window.removeEventListener('tradingopen:harmonic-scan', onHarmonicEvent);
  }, [id, applyHarmonicSpecs]);

  const templateService = useMemo(() => new DrawingTemplateService(new SaveLoadAdapter(), () => {
    const state = useChartStore.getState();
    const active = state.charts[state.activeChartIndex]?.id === id;
    return {
      chartId: `${id}:${state.layoutRevision}:${templateEpochRef.current}:${active}`,
      drawing: active ? historyRef.current.present.find(d => d.id === selectedRef.current) ?? null : null,
      commit: (drawingId, tool, style) => {
        const stateNow = useChartStore.getState();
        const current = historyRef.current.present.find(d => d.id === drawingId);
        if (stateNow.charts[stateNow.activeChartIndex]?.id !== id || stateNow.layoutRevision !== revisionRef.current || selectedRef.current !== drawingId || !current || current.locked || current.type !== tool) return false;
        const next = commitDrawingTemplate(historyRef.current, drawingId, tool, style);
        if (next !== historyRef.current) applyHistory(next);
        return true;
      },
    };
  }), [id, applyHistory]);
  useEffect(() => subscribeDrawingObjectSelection(id, drawingId => {
    templateEpochRef.current++;
    setSelectedDrawingId(drawingId);
  }), [id]);
  useEffect(() => subscribeDrawingObjectsSelection(id, drawingIds => {
    selectedIdsRef.current = drawingIds;
    setSelectedDrawingIds(drawingIds);
  }), [id]);
  const templateIsCurrent = useCallback(() => {
    if (!templateContext) return false;
    const state = useChartStore.getState();
    return state.layoutRevision === templateContext.revision && state.charts[state.activeChartIndex]?.id === id &&
      templateEpochRef.current === templateContext.epoch && selectedRef.current === templateContext.id &&
      historyRef.current.present.some(d => d.id === templateContext.id && d.type === templateContext.tool);
  }, [id, templateContext]);
  const openDrawingTemplates = () => {
    const drawing = historyRef.current.present.find(d => d.id === selectedRef.current);
    if (!drawing || useChartStore.getState().charts[useChartStore.getState().activeChartIndex]?.id !== id) { setTemplateNotice(true); return; }
    setTemplateNotice(false);
    setTemplateContext({ tool: drawing.type, id: drawing.id, epoch: templateEpochRef.current, revision: useChartStore.getState().layoutRevision });
  };

  useEffect(() => subscribeDrawingObjectCommands(id, (command) => {
    if (command.type === 'edit-properties') {
      const drawing = historyRef.current.present.find(item => item.id === command.drawingId);
      if (drawing && !drawing.locked && supportsDrawingProperties(drawing)) {
        selectedRef.current = drawing.id;
        publishDrawingObjectSelection(id, drawing.id);
        setPropertyEditor({ ...drawing });
      }
      return;
    }
    if (command.type === 'select') {
      if (propertyPreviewRef.current && propertyPreviewRef.current.id !== command.drawingId) { propertyPreviewRef.current = null; setPropertyEditor(null); }
      const drawing = historyRef.current.present.find(item => item.id === command.drawingId);
      selectedRef.current = drawing?.id ?? null;
      publishDrawingObjectSelection(id, selectedRef.current);
      scheduleRender();
      return;
    }
    propertyPreviewRef.current = null;
    setPropertyEditor(null);
    const next = applyDrawingObjectEdit(historyRef.current, command);
    if (next !== historyRef.current) applyHistory(next);
    if (selectedRef.current && !next.present.some(item => item.id === selectedRef.current)) selectedRef.current = null;
    publishDrawingObjectSelection(id, selectedRef.current);
    scheduleRender();
  }), [id, applyHistory, scheduleRender]);

  useEffect(() => { scheduleRender(); }, [propertyEditor, scheduleRender]);
  useEffect(() => useChartStore.subscribe((state, previous) => {
    const active = state.charts[state.activeChartIndex]?.id;
    const wasActive = previous.charts[previous.activeChartIndex]?.id;
    if (active !== wasActive) templateEpochRef.current++;
    if (wasActive === id && active !== id) {
      propertyPreviewRef.current = null;
      setPropertyEditor(null);
      scheduleRender();
    }
  }), [id, scheduleRender]);

  // Subscribe to PineStudyBridge plot & drawing changes
  useEffect(() => {
    const unsubPlots = pineStudyBridge.subscribePlotChanges((snapshots) => {
      studySnapshotsRef.current = snapshots;
      scheduleRender();
    }, id);
    const unsubLabels = pineStudyBridge.subscribeLabelChanges((payload) => {
      pinePayloadRef.current = payload;
      scheduleRender();
    }, id);
    return () => {
      unsubPlots();
      unsubLabels();
    };
  }, [id, scheduleRender]);

  // Plot snapshots may initially be empty; indicator metadata is authoritative.
  useEffect(() => {
    const hiddenScriptIds = new Set((indicators ?? []).filter(i => !i.visible).map(i => i.scriptId));
    const synced = syncIndicatorPanes(paneLayoutStateRef.current, indicators ?? []);
    const next = reconcileMaximizedPane(synced, hiddenScriptIds);
    studyValueScalesRef.current = pruneStudyValueScales(studyValueScalesRef.current, new Set(next.panes.map(p => p.id)));
    if (JSON.stringify(next) !== JSON.stringify(paneLayoutStateRef.current)) commitPaneLayout(next);
    scheduleRender();
  }, [indicators, id, layoutRevision, commitPaneLayout, scheduleRender]);

  // Re-render overlay when drawings or subPaneCollapsed state changes
  useEffect(() => {
    scheduleRender();
  }, [drawings, subPaneCollapsed, scheduleRender]);

  // Initialize WasmChart and handle ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayCanvasRef.current;
    if (!container || !canvas) return;

    let disposed = false;
    let observer: ResizeObserver | null = null;

    const getPhysicalDimensions = () => {
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      dprRef.current = dpr;
      const rect = canvas.getBoundingClientRect();
      const logicalW = Math.max(0, rect.width);
      const logicalH = Math.max(0, rect.height);
      return {
        dpr,
        physW: Math.max(1, Math.round(logicalW * dpr)),
        physH: Math.max(1, Math.round(logicalH * dpr)),
      };
    };

    let lastPhysW = 0;
    let lastPhysH = 0;
    let lastDpr = 0;

    const syncResize = () => {
      const chart = chartRef.current;
      if (!chart || disposed) return;
      const { dpr, physW, physH } = getPhysicalDimensions();
      if (physW === lastPhysW && physH === lastPhysH && dpr === lastDpr) {
        return;
      }
      lastPhysW = physW;
      lastPhysH = physH;
      lastDpr = dpr;
      if (canvas.width !== physW) canvas.width = physW;
      if (canvas.height !== physH) canvas.height = physH;
      if (overlay) {
        if (overlay.width !== physW) overlay.width = physW;
        if (overlay.height !== physH) overlay.height = physH;
      }
      chart.resize(physW, physH, dpr);
      mainHeightRef.current = null;
      scheduleRender();
    };

    observer = new ResizeObserver(() => {
      syncResize();
    });
    observer.observe(container);
    observer.observe(canvas);
    window.addEventListener('resize', syncResize);

    const setup = async () => {
      try {
        setInitError(null);
        await ensureWasmInitialized();
        if (disposed) return;

        const { dpr, physW, physH } = getPhysicalDimensions();
        lastPhysW = physW;
        lastPhysH = physH;
        lastDpr = dpr;
        canvas.width = physW;
        canvas.height = physH;
        if (overlay) {
          overlay.width = physW;
          overlay.height = physH;
        }

        const chart = await WasmChart.create(canvas, physW, physH, dpr);
        if (disposed) {
          chart.free();
          return;
        }

        chartRef.current = chart;
        if (!chart.set_timezone(timezoneRef.current)) throw new Error('Could not restore display timezone');
        chart.set_theme(themeRef.current === 'dark');
        const activeThemeSnap = customThemesManager.getSnapshot();
        if (activeThemeSnap.preset === 'high-contrast' || activeThemeSnap.customThemes) {
          applyCustomThemeSnapshotToWasm(chart, activeThemeSnap);
        }
        if (typeof chart.set_volume_visible === 'function') {
          chart.set_volume_visible(volumeVisibleRef.current);
        }
        if (typeof chart.set_magnet_mode === 'function') {
          chart.set_magnet_mode(magnetModeToCode(magnetModeRef.current));
        }
        const restoredStyle = initialPane.current.candleStyle ?? DEFAULT_CANDLE_STYLE;
        if (!chart.set_candle_style(new Uint32Array([restoredStyle.upBody, restoredStyle.downBody, restoredStyle.upBorder, restoredStyle.downBorder, restoredStyle.upWick, restoredStyle.downWick].map(color => parseInt(color.slice(1), 16))), restoredStyle.drawBody, restoredStyle.drawBorder, restoredStyle.drawWick)) throw new Error('Could not restore candle style');

        const adapter = createRustChartWidgetAdapter({
          chartId: id,
          getPaneLayout: () => paneGeometryRef.current,
          getPaneLayoutState: () => paneLayoutStateRef.current,
          getStudyEntityId: scriptId => pineStudyBridge.getStudyEntityId(id, scriptId),
          getMainScaleStudies: () => studySnapshotsRef.current
            .filter(study => study.kind === 'overlay')
            .map(study => {
              const entityId = pineStudyBridge.getStudyEntityId(id, study.scriptId);
              return entityId === null ? null : String(entityId);
            })
            .filter((entityId): entityId is string => entityId !== null),
          getStudyPriceRange: paneId => {
            const pane = paneGeometryRef.current?.panes.find(item => item.id === paneId);
            const study = studySnapshotsRef.current.find(item => item.scriptId === pane?.scriptId);
            if (!pane || pane.collapsed || !study) return null;
            const dpr = chart.chart_bounds()[4] || 1;
            const timeToX = (time: number) => {
              const value = chart.time_to_x(time);
              return Number.isFinite(value) ? value / dpr : null;
            };
            const activeBars = barsRef.current.length ? barsRef.current : pinePayloadRef.current.bars as Bar[];
            let spacing = 8;
            if (activeBars.length >= 2) {
              const previous = timeToX(toUnixSeconds(activeBars[activeBars.length - 2].time));
              const last = timeToX(toUnixSeconds(activeBars[activeBars.length - 1].time));
              if (previous !== null && last !== null && Math.abs(last - previous) > 0.2) spacing = Math.abs(last - previous);
            }
            const scale = getStudyPaneScale(study, pane.plotBounds, timeToX, spacing, studyValueScalesRef.current[paneId]);
            return scale ? { from: scale.min, to: scale.max } : null;
          },
          isStudyAutoScale: paneId => getStudyValueScaleState(studyValueScalesRef.current, paneId).autoScale,
          setStudyAutoScale: (paneId, auto) => {
            if (auto) {
              studyValueScalesRef.current = resetStudyValueScale(studyValueScalesRef.current, paneId);
            } else {
              const pane = paneGeometryRef.current?.panes.find(item => item.id === paneId);
              const study = studySnapshotsRef.current.find(item => item.scriptId === pane?.scriptId);
              if (pane && study) {
                const dpr = chart.chart_bounds()[4] || 1;
                const timeToX = (time: number) => {
                  const value = chart.time_to_x(time);
                  return Number.isFinite(value) ? value / dpr : null;
                };
                const activeBars = barsRef.current.length ? barsRef.current : pinePayloadRef.current.bars as Bar[];
                let spacing = 8;
                if (activeBars.length >= 2) {
                  const previous = timeToX(toUnixSeconds(activeBars[activeBars.length - 2].time));
                  const last = timeToX(toUnixSeconds(activeBars[activeBars.length - 1].time));
                  if (previous !== null && last !== null && Math.abs(last - previous) > 0.2) spacing = Math.abs(last - previous);
                }
                const scale = getStudyPaneScale(study, pane.plotBounds, timeToX, spacing, studyValueScalesRef.current[paneId]);
                if (scale) studyValueScalesRef.current = setStudyManualRange(studyValueScalesRef.current, paneId, scale.min, scale.max);
              }
            }
            scheduleRender();
          },
          setStudyPriceRange: (paneId, range) => {
            studyValueScalesRef.current = setStudyManualRange(studyValueScalesRef.current, paneId, range.from, range.to);
            scheduleRender();
          },
          setPaneHeight: (paneId, height) => {
            const current = paneLayoutStateRef.current;
            const geometry = paneGeometryRef.current?.panes.find(p => p.id === paneId);
            const bounds = chart.chart_bounds();
            const dpr = bounds[4] || 1;
            if (!geometry || current.maximizedId || geometry.collapsed || canvas.height <= Math.round(28 * dpr)) throw new Error('Pane cannot be resized in its current state');
            const rect = { x: 0, y: 0, width: canvas.width / dpr, height: Math.max(0, canvas.height - Math.round(28 * dpr)) / dpr };
            const next = setPaneHeight(current, rect, paneId, height, { axisWidth: (canvas.width - bounds[2]) / dpr });
            if (next === current && Math.abs(geometry.bounds.height - height) > 1 / dpr) throw new Error('Pane cannot be resized in its current state');
            if (next !== current) { commitPaneLayout(next); scheduleRender(); }
          },
          setPaneCollapsed: (paneId, collapsed) => {
            if (paneId === MAIN_PANE_ID && collapsed) throw new Error('Main pane cannot be collapsed');
            const next = setPaneCollapsed(paneLayoutStateRef.current, paneId, collapsed);
            if (next !== paneLayoutStateRef.current) { commitPaneLayout(next); scheduleRender(); }
          },
          movePane: (paneId, index) => {
            const current = paneLayoutStateRef.current;
            const next = moveCanvasPane(current, paneId, index);
            if (next !== current) { commitPaneLayout(next); scheduleRender(); }
          },
          setPaneMaximized: (paneId, maximized) => {
            const current = paneLayoutStateRef.current;
            const next = setCanvasPaneMaximized(current, paneId, maximized);
            if (next.maximizedId !== current.maximizedId) { commitPaneLayout(next); scheduleRender(); }
          },
          getChart: () => chartRef.current,
          getTimezone: () => timezoneSelectionRef.current,
          getExchangeTimezone: () => {
            const infoMatchesSeries = markInfoSeriesRef.current?.symbol === seriesRef.current.symbol && markInfoSeriesRef.current?.interval === seriesRef.current.interval;
            return infoMatchesSeries ? markInfoRef.current?.timezone : undefined;
          },
          getSymbolMetadata: () => markInfoRef.current,
          getPriceLocale: () => localeRef.current === 'zh' ? 'zh-CN' : 'en-US',
          setTimezone: zone => {
            const state = useChartStore.getState();
            const infoMatchesSeries = markInfoSeriesRef.current?.symbol === seriesRef.current.symbol && markInfoSeriesRef.current?.interval === seriesRef.current.interval;
            const resolved = resolveDisplayTimezone(zone, infoMatchesSeries ? markInfoRef.current?.timezone : undefined);
            if (state.layoutRevision !== revisionRef.current || !chart.set_timezone(resolved)) throw new Error('Could not set display timezone');
            timezoneSelectionRef.current = zone;
            timezoneRef.current = resolved;
            setTimezone(resolved);
            state.setChartState(id, { ...parseRustPaneState(state.chartStates[id]), timezone: zone });
            scheduleRender();
          },
          getCanvas: () => canvasRef.current,
          getOverlayCanvas: () => overlayCanvasRef.current,
          renderOverlayNow,
          onOverlayInvalidate: scheduleRender,
          getLinesStore: () => adapterLinesRef.current,
          getSymbol: () => seriesRef.current.symbol,
          getResolution: () => seriesRef.current.interval,
          setSymbol: (value) => {
            const state = useChartStore.getState();
            const index = state.charts.findIndex((pane) => pane.id === id);
            if (index < 0) throw new Error('Chart pane is unavailable');
            if (index === state.activeChartIndex) state.setSymbol(value);
            else state.updateChartConfig(index, { symbol: value });
          },
          setResolution: (value) => {
            const state = useChartStore.getState();
            const index = state.charts.findIndex((pane) => pane.id === id);
            if (index < 0) throw new Error('Chart pane is unavailable');
            if (index === state.activeChartIndex) state.setInterval(value);
            else state.updateChartConfig(index, { interval: value });
          },
          getCandleStyle: () => ({ ...(parseRustPaneState(useChartStore.getState().chartStates[id]).candleStyle ?? DEFAULT_CANDLE_STYLE) }),
          getLinePriceSource: () => {
            const pane = parseRustPaneState(useChartStore.getState().chartStates[id]);
            return chart.chart_type() === 10 ? pane.baselinePriceSource ?? 'close' : chart.chart_type() === 15 ? pane.steplinePriceSource ?? 'close' : chart.chart_type() === 3 ? pane.areaPriceSource ?? 'close' : chart.chart_type() === 13 ? pane.columnPriceSource ?? 'close' : chart.chart_type() === 14 ? pane.lineWithMarkersPriceSource ?? 'close' : pane.priceSource ?? 'close';
          },
          setLinePriceSource: source => {
            const state = useChartStore.getState();
            if (state.layoutRevision !== revisionRef.current || !['open', 'high', 'low', 'close'].includes(source)) throw new Error('Invalid line price source');
            if ([2, 3, 10, 13, 14, 15].includes(chart.chart_type()) && !chart.set_price_source(source)) throw new Error('Could not set main series price source');
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, ...(chart.chart_type() === 10 ? { baselinePriceSource: source } : chart.chart_type() === 15 ? { steplinePriceSource: source } : chart.chart_type() === 3 ? { areaPriceSource: source } : chart.chart_type() === 13 ? { columnPriceSource: source } : chart.chart_type() === 14 ? { lineWithMarkersPriceSource: source } : { priceSource: source, linePriceSource: source }) });
            scheduleRender();
          },
          getMainSeriesPriceSources: () => {
            const pane = parseRustPaneState(useChartStore.getState().chartStates[id]);
            return { line: pane.priceSource ?? 'close', baseline: pane.baselinePriceSource ?? 'close', stepline: pane.steplinePriceSource ?? 'close', area: pane.areaPriceSource ?? 'close', column: pane.columnPriceSource ?? 'close', lineWithMarkers: pane.lineWithMarkersPriceSource ?? 'close' };
          },
          setMainSeriesPriceSources: sources => {
            const state = useChartStore.getState();
            if (state.layoutRevision !== revisionRef.current) throw new Error('Chart layout changed');
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, priceSource: sources.line, linePriceSource: sources.line, baselinePriceSource: sources.baseline, steplinePriceSource: sources.stepline, areaPriceSource: sources.area, columnPriceSource: sources.column, lineWithMarkersPriceSource: sources.lineWithMarkers });
            const activeSource = chart.chart_type() === 10 ? sources.baseline : chart.chart_type() === 15 ? sources.stepline : chart.chart_type() === 3 ? sources.area : chart.chart_type() === 13 ? sources.column : chart.chart_type() === 14 ? sources.lineWithMarkers : sources.line;
            if ([2, 3, 10, 13, 14, 15].includes(chart.chart_type()) && !chart.set_price_source(activeSource)) throw new Error('Could not apply main series price sources');
            scheduleRender();
          },
          getBaselineBaseLevelPercentage: () => {
            const pane = parseRustPaneState(useChartStore.getState().chartStates[id]);
            return chart.baseline_base_level_percentage?.() ?? pane.baselineBaseLevelPercentage ?? 50;
          },
          setBaselineBaseLevelPercentage: percentage => {
            const state = useChartStore.getState();
            if (state.layoutRevision !== revisionRef.current || !Number.isFinite(percentage) || percentage < 0 || percentage > 100) throw new Error('Invalid Baseline level');
            if (chart.chart_type() === 10 && !chart.set_baseline_base_level_percentage(percentage)) throw new Error('Could not set Baseline level');
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, baselineBaseLevelPercentage: percentage });
            scheduleRender();
          },
          setCandleStyle: (input) => {
            const style = parseCandleStyle(input);
            if (!style) throw new Error('Invalid candle style');
            if (!chart.set_candle_style(new Uint32Array([style.upBody, style.downBody, style.upBorder, style.downBorder, style.upWick, style.downWick].map(color => parseInt(color.slice(1), 16))), style.drawBody, style.drawBorder, style.drawWick)) throw new Error('Could not apply candle style');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, candleStyle: style });
            scheduleRender();
          },
          getRenkoFixedSizePreference: () => parseRustPaneState(useChartStore.getState().chartStates[id]).renkoSizes?.[seriesRef.current.symbol] ?? null,
          restoreRenkoFixedSizePreference: (size) => {
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            const sizes = { ...pane.renkoSizes };
            if (size === null) delete sizes[seriesRef.current.symbol];
            else sizes[seriesRef.current.symbol] = size;
            state.setChartState(id, { ...pane, renkoSizes: sizes });
          },
          getRenkoAtrLength: () => chart.chart_type() === 4 ? chart.renko_atr_length() : (parseRustPaneState(useChartStore.getState().chartStates[id]).renkoAtrLengths?.[seriesRef.current.symbol] ?? 0),
          setRenkoAtrLength: (length) => {
            if (!Number.isInteger(length) || length < 0 || length > 0xffffffff || !chart.set_renko_atr_length(length)) throw new Error('Invalid ATR length or too many Renko bricks.');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, renkoAtrLengths: { ...pane.renkoAtrLengths, [seriesRef.current.symbol]: length } });
            scheduleRender();
          },
          getRenkoBrickSize: () => {
            const saved = parseRustPaneState(useChartStore.getState().chartStates[id]).renkoSizes?.[seriesRef.current.symbol];
            if (chart.chart_type() === 4) return chart.renko_brick_size();
            const price = barsRef.current.at(-1)?.close;
            return saved ?? (price && Number.isFinite(price) && price > 0 ? Number((price * 0.01).toPrecision(2)) : chart.renko_brick_size());
          },
          setRenkoBrickSize: (size) => {
            if (!chart.set_renko_brick_size(size)) throw new Error('Invalid brick size or too many Renko bricks; use a larger positive size.');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, renkoSizes: { ...pane.renkoSizes, [seriesRef.current.symbol]: size } });
            scheduleRender();
          },
          getRenkoSource: () => (chart.chart_type() === 4 ? (chart.renko_source() === 'high_low' ? 'high_low' : 'close') : (parseRustPaneState(useChartStore.getState().chartStates[id]).renkoSources?.[seriesRef.current.symbol] ?? 'close')),
          setRenkoSource: (source) => {
            if (!chart.set_renko_source(source)) throw new Error('Invalid Renko price source or too many Renko bricks.');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, renkoSources: { ...pane.renkoSources, [seriesRef.current.symbol]: source } });
            scheduleRender();
          },
          getKagiReversal: () => parseRustPaneState(useChartStore.getState().chartStates[id]).kagiReversals?.[seriesRef.current.symbol] ?? 1,
          setKagiReversal: (size) => {
            if (!chart.set_kagi_reversal(size)) throw new Error('Invalid Kagi reversal; use a finite positive size.');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, kagiReversals: { ...pane.kagiReversals, [seriesRef.current.symbol]: size } });
            scheduleRender();
          },
          getPointFigureParameters: () => {
            if (chart.chart_type() === 6) return { boxSize: chart.point_figure_box_size(), reversalBoxes: chart.point_figure_reversal() };
            return parseRustPaneState(useChartStore.getState().chartStates[id]).pointFigureParameters?.[seriesRef.current.symbol] ?? { boxSize: 1, reversalBoxes: 3 };
          },
          setPointFigureParameters: (boxSize, reversalBoxes) => {
            if (!chart.set_point_figure_parameters(boxSize, reversalBoxes)) throw new Error('Invalid Point and Figure parameters or too many boxes; increase the box size.');
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, pointFigureParameters: { ...pane.pointFigureParameters, [seriesRef.current.symbol]: { boxSize, reversalBoxes } } });
            scheduleRender();
          },
          getChartType: () => chart.chart_type(),
          setChartType: (value) => {
            const state = useChartStore.getState();
            const index = state.charts.findIndex((pane) => pane.id === id);
            if (index < 0) throw new Error('Chart pane is unavailable');
            const oldSize = chart.renko_brick_size();
            const oldAtrLength = chart.renko_atr_length();
            const oldRenkoSource = chart.renko_source();
            const oldReversal = chart.kagi_reversal();
            const oldPointFigure = { boxSize: chart.point_figure_box_size(), reversalBoxes: chart.point_figure_reversal() };
            const oldPriceSource = chart.price_source();
            if (value === 4) {
              const pane = parseRustPaneState(state.chartStates[id]);
              const atrLength = pane.renkoAtrLengths?.[seriesRef.current.symbol] ?? 0;
              const renkoSrc = pane.renkoSources?.[seriesRef.current.symbol] ?? 'close';
              const { size } = resolveRenkoBrickSize(pane.renkoSizes?.[seriesRef.current.symbol], barsRef.current.at(-1)?.close, atrLength);
              if (!chart.set_renko_source(renkoSrc)) throw new Error('Invalid Renko price source.');
              if (!chart.set_renko_brick_size(size)) { chart.set_renko_source(oldRenkoSource); throw new Error('Invalid Renko brick size.'); }
              if (!chart.set_renko_atr_length(atrLength)) { chart.set_renko_source(oldRenkoSource); chart.set_renko_brick_size(oldSize); throw new Error('Invalid Renko ATR length.'); }
            }
            if (value === 5) {
              const saved = parseRustPaneState(state.chartStates[id]).kagiReversals?.[seriesRef.current.symbol] ?? 1;
              if (!chart.set_kagi_reversal(saved)) throw new Error('Invalid Kagi reversal.');
            }
            if (value === 6) {
              const params = parseRustPaneState(state.chartStates[id]).pointFigureParameters?.[seriesRef.current.symbol] ?? { boxSize: 1, reversalBoxes: 3 };
              if (!chart.set_point_figure_parameters(params.boxSize, params.reversalBoxes)) throw new Error('Invalid Point and Figure parameters or too many boxes.');
            }
            if ((value === 5 || value === 7) && !chart.set_price_source('close')) throw new Error('Could not reset aggregate price source');
            if (!chart.set_chart_type(value)) {
              chart.set_renko_source(oldRenkoSource);
              chart.set_renko_atr_length(oldAtrLength);
              chart.set_renko_brick_size(oldSize);
              chart.set_kagi_reversal(oldReversal);
              chart.set_point_figure_parameters(oldPointFigure.boxSize, oldPointFigure.reversalBoxes);
              chart.set_price_source(oldPriceSource);
              throw new Error(value === 4 ? 'Too many Renko bricks; increase the brick size in chart settings.' : value === 6 ? 'Too many Point and Figure boxes; increase the box size in chart settings.' : `Unsupported chart style: ${value}`);
            }
            if (value === 4) {
              const pane = parseRustPaneState(state.chartStates[id]);
              const selection = resolveRenkoBrickSize(pane.renkoSizes?.[seriesRef.current.symbol], barsRef.current.at(-1)?.close, chart.renko_atr_length());
              if (selection.persistSize) state.setChartState(id, { ...pane, renkoSizes: { ...pane.renkoSizes, [seriesRef.current.symbol]: selection.size } });
            }
            if (value === 5) {
              const pane = parseRustPaneState(state.chartStates[id]);
              state.setChartState(id, { ...pane, kagiReversals: { ...pane.kagiReversals, [seriesRef.current.symbol]: chart.kagi_reversal() } });
            }
            if (value === 6) {
              const pane = parseRustPaneState(state.chartStates[id]);
              state.setChartState(id, { ...pane, pointFigureParameters: { ...pane.pointFigureParameters, [seriesRef.current.symbol]: { boxSize: chart.point_figure_box_size(), reversalBoxes: chart.point_figure_reversal() } } });
            }
            if ([2, 3, 10, 13, 14, 15].includes(value)) {
              const pane = parseRustPaneState(state.chartStates[id]);
              const source = value === 10 ? pane.baselinePriceSource : value === 15 ? pane.steplinePriceSource : value === 3 ? pane.areaPriceSource : value === 13 ? pane.columnPriceSource : value === 14 ? pane.lineWithMarkersPriceSource : pane.priceSource;
              if (!chart.set_price_source(source ?? 'close')) throw new Error('Invalid main series price source');
              if (value === 10 && pane.baselineBaseLevelPercentage !== undefined && !chart.set_baseline_base_level_percentage(pane.baselineBaseLevelPercentage)) throw new Error('Invalid Baseline level');
            }
            state.updateChartConfig(index, { chartType: value });
            scheduleRender();
          },
          executeAction: (action) => executeChartAction(id, action),
          getCountdownVisible: () => showCountdownRef.current,
          getBars: () => barsRef.current,
          ensureVisibleRange: async (range) => {
            const session = dataSessionRef.current;
            if (!session) throw new Error('Chart history is not ready');
            await session.ensureVisibleRange(range);
            if (dataSessionRef.current !== session || chartRef.current !== chart) {
              throw new Error('Visible range request was cancelled');
            }
            if (chartDataErrorRef.current) throw new Error(chartDataErrorRef.current);
          },
          onVisibleRangeSet: saveViewport,
          onPriceScaleModeChanged: mode => setPriceScaleMode(mode as 0 | 1 | 2 | 3),
          hasComparisons: () => comparisonConfigsRef.current.length > 0,
        });
        adapterRef.current = adapter;

        setIsReady(true);
        onReadyChange?.(true);
        scheduleRender();
      } catch (err) {
        if (disposed) return;
        const message =
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'Failed to initialize WebGPU/WebGL2 chart renderer.';
        console.error('[RustChartCanvas] Initialization failed:', err);
        setInitError(message);
        setIsReady(false);
        onReadyChange?.(false);
      }
    };

    void setup();

    return () => {
      disposed = true;
      window.removeEventListener('resize', syncResize);
      mainHeightRef.current = null;
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      publishDrawingObjectSelection(id, null);
      onReadyChange?.(false);
      setIsReady(false);
      if (adapterRef.current) pineStudyBridge.releaseChart(id, adapterRef.current);
      adapterRef.current?.dispose();
      adapterRef.current = null;
      if (observer) {
        observer.disconnect();
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (chartRef.current) {
        try {
          chartRef.current.free();
        } catch {}
        chartRef.current = null;
      }
    };
  }, [containerRef, id, onReadyChange, renderOverlayNow, saveViewport, scheduleRender, commitPaneLayout]);

  // Registration is per chart and may be supplied by an embedding application.
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!isReady || !adapter) return;
    adapter.registerMarkProvider(markSource?.provider ?? null, markSource?.capabilities, markSource?.onClick);
    markRequestKeyRef.current = '';
    markDataRef.current = { bar: [], timescale: [] };
    markGeometryRef.current = { bar: [], timescale: [] };
    markHoverRef.current = null;
    markKeyboardNavigatorRef.current.setItems([]);
    markTooltipRef.current?.hide();
    scheduleRender();
    return () => { if (adapterRef.current === adapter) adapter.registerMarkProvider(null); };
  }, [isReady, markSource, scheduleRender]);

  // Register widget adapter on PineStudyBridge whenever this pane is active & ready
  useEffect(() => {
    if (!isReady || !adapterRef.current) return;
    if (isActive) {
      useChartStore.getState().setUndoRedoState(historyRef.current.past.length > 0, historyRef.current.future.length > 0);
      pineStudyBridge.setWidget(adapterRef.current, id);
      const { activeIndicators } = usePineStore.getState();
      if (activeIndicators.some((ind) => ind.visible)) {
        void usePineStore.getState().recalculateAllActiveIndicators();
      }
    }
  }, [id, isActive, isReady]);

  // Sync theme changes
  useEffect(() => {
    if (!isReady || (chartType !== 4 && chartType !== 5 && chartType !== 6 && chartType !== 7)) return;
    const registration = registerDisplayCandles(id, symbol, interval, chartType);
    displayRegistrationRef.current = registration;
    scheduleRender();
    return () => {
      registration.dispose();
      if (displayRegistrationRef.current === registration) displayRegistrationRef.current = null;
    };
  }, [chartType, id, interval, isReady, scheduleRender, symbol]);

  // Sync theme changes & custom theme palettes (SET02)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isReady) return;
    chart.set_theme(theme === 'dark');
    const snap = customThemesManager.getSnapshot();
    if (snap.preset === 'high-contrast' || snap.customThemes) {
      applyCustomThemeSnapshotToWasm(chart, snap);
    }
    scheduleRender();
  }, [theme, isReady, scheduleRender]);

  useEffect(() => {
    if (!isReady) return;
    return customThemesManager.subscribe((snapshot) => {
      const chart = chartRef.current;
      if (!chart) return;
      applyCustomThemeSnapshotToWasm(chart, snapshot);
      scheduleRender();
    });
  }, [isReady, scheduleRender]);

  // Sync GPU volume overlay visibility
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isReady || typeof chart.set_volume_visible !== 'function') return;
    chart.set_volume_visible(volumeVisible);
    scheduleRender();
  }, [volumeVisible, isReady, scheduleRender]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isReady) return;
    if (chartType === 4 || chartType === 5 || chartType === 6) {
      if (barsRef.current.length && loadedSeriesRef.current?.symbol === symbol && loadedSeriesRef.current?.interval === interval) {
        try { adapterRef.current?.activeChart().setChartType(chartType as any); }
        catch (error) {
          chart.set_chart_type(1);
          const state = useChartStore.getState();
          const index = state.charts.findIndex(pane => pane.id === id);
          if (index >= 0) state.updateChartConfig(index, { chartType: chart.chart_type() });
          setDataError(error instanceof Error ? error.message : String(error));
        }
      }
      return;
    }
    if (chart.set_chart_type(chartType)) scheduleRender();
  }, [chartType, isReady, scheduleRender, id, symbol, interval, layoutRevision]);

  const previousSeriesRef = useRef({ symbol, interval });
  useEffect(() => {
    const previous = previousSeriesRef.current;
    if (previous.symbol !== symbol) adapterRef.current?.notifySymbolChanged();
    if (previous.interval !== interval) adapterRef.current?.notifyIntervalChanged();
    previousSeriesRef.current = { symbol, interval };
  }, [symbol, interval]);

  // Each pane owns its own subscriptions. Recreate them when its configuration or series changes.
  useEffect(() => {
    if (!isReady) return;
    const dataWindow = registerComparisonDataWindow(id, symbol, interval, comparisonReplayEpoch, replayCutoff);
    const manager = new ComparisonSeriesManager(() => {
      const series = manager.getSeries();
      setComparisons(series);
      dataWindow.publish(series);
      scheduleRender();
    }, createChartComparisonSource(activeFeed.udfComparisonFeed, activeFeed.supportsExchangeComparisons, {
      replayCutoff: () => { const state = useChartStore.getState(); return state.isReplayActive ? state.replayCutoffTime / 1000 : undefined; },
      onReset: () => setComparisonReload(value => value + 1),
    }), bars => { const state = useChartStore.getState(); return state.isReplayActive ? getReplayBars(bars, interval, state.replayCutoffTime) : bars; });
    comparisonManagerRef.current = manager;
    const widget = adapterRef.current;
    const releaseCsv = widget ? registerComparisonCsvOwner(id, { widget, symbol, interval, config: comparisonKey, manager }) : () => {};
    setComparisons([]);
    scheduleRender();
    comparisonRangeRef.current = null;
    const bars = barsRef.current;
    if (bars.length) {
      const from = toUnixSeconds(bars[0].time);
      const to = toUnixSeconds(bars[bars.length - 1].time) + resolutionToSeconds(interval);
      comparisonRangeRef.current = { from, to };
      for (const item of comparisonConfigsRef.current) manager.add(item, { resolution: interval, from, to, countBack: bars.length }, item.color, item.priceSource, item.priceScale);
    }
    return () => { releaseCsv(); dataWindow.dispose(); manager.dispose(); if (comparisonManagerRef.current === manager) comparisonManagerRef.current = null; };
  }, [isReady, id, symbol, interval, comparisonKey, scheduleRender, activeFeed, replayCutoff, comparisonReplayEpoch, comparisonReload]);

  // Wire historical data and live WebSocket ticks from ReplayDatafeed / CryptoDatafeed
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isReady) return;

    adapterRef.current?.notifyDataLoading();
    markInfoRef.current = null; markInfoSeriesRef.current = null; markRequestKeyRef.current = '';
    udfPollingStatusRef.current = undefined;
    lastCountdownRef.current = null;
    if (timezoneSelectionRef.current === 'exchange' && chart.set_timezone('Etc/UTC')) {
      timezoneRef.current = 'Etc/UTC';
      setTimezone('Etc/UTC');
    }
    markDataRef.current = { bar: [], timescale: [] };
    markGeometryRef.current = { bar: [], timescale: [] };
    markHoverRef.current = null;
    markKeyboardNavigatorRef.current.setItems([]);
    markTooltipRef.current?.hide();
    loadedSeriesRef.current = null;
    barsRef.current = [];
    appliedReplayProvenanceRef.current = { epoch: -1 };
    if (chart.chart_type() === 4 || chart.chart_type() === 6) chart.set_chart_type(1);
    chart.set_bars([], [], [], [], [], []);
    if (chartType === 5) chart.set_kagi_reversal(parseRustPaneState(useChartStore.getState().chartStates[id]).kagiReversals?.[symbol] ?? 1);
    chart.set_interval_seconds(resolutionToSeconds(interval));
    chart.set_symbol_price_format(0, 0, false);
    setDataError(null);
    chartDataErrorRef.current = null;
    scheduleRender();

    const barsRegistration = registerChartBars(id, symbol, interval, []);
    const widget = adapterRef.current;
    if (!widget) { barsRegistration.dispose(); return; }
    const udfFeed = activeFeed.udfComparisonFeed;
    const releaseMarketSource = udfFeed ? registerPineMarketSource(id, createUdfPineSource(udfFeed)) : undefined;
    const replayBoundary = () => {
      const state = useChartStore.getState();
      return state.isReplayActive ? state.replayCutoffTime : undefined;
    };
    let cutoff = replayBoundary();
    let provenance = { epoch: useChartStore.getState().replayEpoch, cutoff };
    let pineRegistration = registerPineChartSession({ chartId: id, widget, symbol, interval, replayCutoff: cutoff, replayEpoch: provenance.epoch,
      externalMarket: !activeFeed.supportsExchangeComparisons });
    let disposed = false;
    const session = new RustChartDataSession({
      id, symbol, resolution: interval, feed: activeFeed,
      getReplayProvenance: () => {
        const state = useChartStore.getState();
        const cutoff = state.isReplayActive ? state.replayCutoffTime : undefined;
        const feedCutoff = activeFeed.getIsReplayActive() ? activeFeed.getReplayCutoffTime() : undefined;
        return { epoch: cutoff === feedCutoff ? state.replayEpoch : -1, cutoff };
      },
      onStatus: setDataStatus,
      onPollingStatus: (status) => {
        udfPollingStatusRef.current = { status: status.status, receivedAt: performance.now() };
        scheduleRender();
      },
      onSymbolResolved: (info) => {
        const pane = useChartStore.getState().charts.find(item => item.id === id);
        if (disposed || chartRef.current !== chart || !pane || pane.symbol !== symbol || pane.interval !== interval) return;
        markInfoRef.current = info;
        markInfoSeriesRef.current = { symbol, interval };
        if (timezoneSelectionRef.current === 'exchange') {
          const resolved = resolveDisplayTimezone('exchange', info.timezone);
          if (chart.set_timezone(resolved)) {
            timezoneRef.current = resolved;
            setTimezone(resolved);
          } else {
            setDataError('Could not set exchange timezone');
          }
        }
        pineRegistration.setSymbolInfo(info);
        barsRegistration.publishMetadata(info);
        if (info.fractional === true) {
          chart.set_symbol_fractional_format(info.minmov, info.pricescale, info.minmove2 ?? 0);
        } else {
          chart.set_symbol_price_format(info.minmov, info.pricescale, !info.fractional && !info.minmove2);
        }
        if (info.variable_tick_size) chart.set_variable_tick_size(info.variable_tick_size);
        scheduleRender();
      },
      onError: (error) => { setDataError(error); if (error) adapterRef.current?.notifyDataError(); },
      onUpdate: (update) => {
        const { bars, tail, preserveViewport, historyLoaded } = update;
        if (disposed || chartRef.current !== chart || adapterRef.current !== widget) return;
        const currentReplay = useChartStore.getState();
        // A history response belongs to the replay state captured when its
        // request started. Ignore it after the cursor moves, even before the
        // feed reset callback has reached this session.
        if (update.replayEpoch !== currentReplay.replayEpoch || update.replayCutoff !== (currentReplay.isReplayActive ? currentReplay.replayCutoffTime : undefined)) return;
        const pane = useChartStore.getState().charts.find(item => item.id === id);
        if (!pane || pane.symbol !== symbol || pane.interval !== interval) return;
        const nextCutoff = replayBoundary();
        if (nextCutoff !== cutoff || provenance.epoch !== currentReplay.replayEpoch) {
          const old = pineRegistration;
          cutoff = nextCutoff;
          provenance = { epoch: currentReplay.replayEpoch, cutoff: update.replayCutoff };
          pineRegistration = registerPineChartSession({ chartId: id, widget, symbol, interval, replayCutoff: cutoff, replayEpoch: provenance.epoch,
            externalMarket: !activeFeed.supportsExchangeComparisons });
          if (markInfoRef.current) pineRegistration.setSymbolInfo(markInfoRef.current);
          old.dispose();
        }
        try {
          if (tail && !chartDataErrorRef.current) {
            chart.update_bar(toUnixSeconds(tail.time), tail.open, tail.high, tail.low, tail.close, tail.volume);
          } else {
            const times = new Float64Array(bars.length);
            const opens = new Float64Array(bars.length);
            const highs = new Float64Array(bars.length);
            const lows = new Float64Array(bars.length);
            const closes = new Float64Array(bars.length);
            const volumes = new Float64Array(bars.length);
            for (let index = 0; index < bars.length; index++) {
              const bar = bars[index];
              times[index] = toUnixSeconds(bar.time);
              opens[index] = bar.open;
              highs[index] = bar.high;
              lows[index] = bar.low;
              closes[index] = bar.close;
              volumes[index] = bar.volume;
            }
            if (preserveViewport) chart.set_bars_preserving_view(times, opens, highs, lows, closes, volumes);
            else chart.set_bars(times, opens, highs, lows, closes, volumes);
          }
          const desiredType = useChartStore.getState().charts.find(pane => pane.id === id)?.chartType;
          if (desiredType === 4 && chart.chart_type() !== 4 && bars.length) {
            const paneCfg = parseRustPaneState(useChartStore.getState().chartStates[id]);
            const saved = paneCfg.renkoSizes?.[symbol];
            const atrLength = paneCfg.renkoAtrLengths?.[symbol] ?? 0;
            const renkoSrc = paneCfg.renkoSources?.[symbol] ?? 'close';
            const oldSize = chart.renko_brick_size();
            const oldAtrLength = chart.renko_atr_length();
            const oldRenkoSource = chart.renko_source();
            let selection: ReturnType<typeof resolveRenkoBrickSize>;
            try {
              selection = resolveRenkoBrickSize(saved, bars.at(-1)?.close, atrLength);
              if (!chart.set_renko_source(renkoSrc) || !chart.set_renko_brick_size(selection.size) || !chart.set_renko_atr_length(atrLength) || !chart.set_chart_type(4)) throw new Error('Too many Renko bricks or invalid size; increase the brick size in chart settings.');
            } catch (error) {
              chart.set_renko_source(oldRenkoSource);
              chart.set_renko_atr_length(oldAtrLength);
              chart.set_renko_brick_size(oldSize);
              const state = useChartStore.getState();
              const index = state.charts.findIndex(pane => pane.id === id);
              if (index >= 0) state.updateChartConfig(index, { chartType: chart.chart_type() });
              throw error;
            }
            const { size, persistSize } = selection;
            const state = useChartStore.getState();
            const pane = parseRustPaneState(state.chartStates[id]);
            if (persistSize) state.setChartState(id, { ...pane, renkoSizes: { ...pane.renkoSizes, [symbol]: size } });
          }
          if (desiredType === 5 && chart.chart_type() !== 5 && bars.length) {
            const reversal = parseRustPaneState(useChartStore.getState().chartStates[id]).kagiReversals?.[symbol] ?? 1;
            if (!chart.set_kagi_reversal(reversal) || !chart.set_chart_type(5)) {
              const state = useChartStore.getState();
              const index = state.charts.findIndex(pane => pane.id === id);
              if (index >= 0) state.updateChartConfig(index, { chartType: chart.chart_type() });
              throw new Error('Could not apply Kagi reversal.');
            }
          }
          if (desiredType === 6 && chart.chart_type() !== 6 && bars.length) {
            const params = parseRustPaneState(useChartStore.getState().chartStates[id]).pointFigureParameters?.[symbol] ?? { boxSize: 1, reversalBoxes: 3 };
            if (!chart.set_point_figure_parameters(params.boxSize, params.reversalBoxes) || !chart.set_chart_type(6)) {
              const state = useChartStore.getState();
              const index = state.charts.findIndex(pane => pane.id === id);
              if (index >= 0) state.updateChartConfig(index, { chartType: chart.chart_type() });
              throw new Error('Could not apply Point and Figure parameters; increase the box size.');
            }
          }
          if (chartDataErrorRef.current) setDataError(null);
          chartDataErrorRef.current = null;
          barsRef.current = bars.slice();
          appliedReplayProvenanceRef.current = { epoch: update.replayEpoch ?? currentReplay.replayEpoch, cutoff: update.replayCutoff };
          markRevisionRef.current++;
          barsRegistration.publish(bars);
          // Only data successfully applied to this chart belongs to its Pine session.
          pineRegistration.publish(bars);
          const manager = comparisonManagerRef.current;
          if (manager && comparisonConfigsRef.current.length) setComparisons(manager.getSeries());
          if (manager && bars.length) {
            const from = toUnixSeconds(bars[0].time);
            const to = toUnixSeconds(bars[bars.length - 1].time) + resolutionToSeconds(interval);
            const covered = comparisonRangeRef.current;
            if (!covered || from < covered.from || (replayBoundary() !== undefined ? to > covered.to : to > covered.to + resolutionToSeconds(interval) * 2)) {
              comparisonRangeRef.current = { from, to };
              for (const item of comparisonConfigsRef.current) manager.add(item, { resolution: interval, from, to, countBack: bars.length }, item.color, item.priceSource, item.priceScale);
            }
          }
          if (historyLoaded) {
            loadedSeriesRef.current = { symbol, interval };
            const viewport = pendingViewportRef.current;
            if (viewport) {
              chart.set_visible_range(viewport.from, viewport.to);
              chart.set_price_auto_scale(true);
              if (!comparisonConfigsRef.current.length) chart.clear_extra_price_range();
              chart.set_price_scale_mode((comparisonConfigsRef.current.length && (viewport.priceScaleMode ?? 0) >= 2) ? 0 : (viewport.priceScaleMode ?? 0));
              setPriceScaleMode(chart.get_price_scale_mode() as 0 | 1 | 2 | 3);
              if (viewport.inverted !== undefined) chart.set_price_inverted(viewport.inverted);
              if (viewport.autoScale !== undefined) chart.set_price_auto_scale(viewport.autoScale);
              if (viewport.autoScale === false && viewport.priceMin !== undefined && viewport.priceMax !== undefined) chart.set_price_range(viewport.priceMin, viewport.priceMax);
              pendingViewportRef.current = undefined;
            }
            adapterRef.current?.notifyDataLoaded();
          }
          scheduleRender();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          chartDataErrorRef.current = message;
          setDataError(message);
          adapterRef.current?.notifyDataError();
        }
      },
    });
    dataSessionRef.current = session;
    session.start();
    return () => {
      disposed = true;
      session.dispose();
      widget.cancelMarkRequests();
      pineRegistration.dispose();
      releaseMarketSource?.();
      barsRegistration.dispose();
      if (dataSessionRef.current === session) dataSessionRef.current = null;
    };
  }, [id, symbol, interval, activeFeed, isReady, scheduleRender]);

  // Attach non-passive wheel listener to canvas for zoom/pan
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      markTooltipRef.current?.hide();
      if (studyCrosshairRef.current) {
        studyCrosshairRef.current = null;
        if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
        scheduleRender();
      }
      const chart = chartRef.current;
      if (!chart) return;
      if (studyDragRef.current) return;

      const rect = canvas.getBoundingClientRect();
      const dpr = dprRef.current;
      const x = (e.clientX - rect.left) * dpr;
      const y = (e.clientY - rect.top) * dpr;
      const plot = canvasPlotAt(paneGeometryRef.current, x / dpr, y / dpr);
      if (canvasStudyAxisAt(paneGeometryRef.current, x / dpr, y / dpr)) return;
      const study = plot && plot.id !== MAIN_PANE_ID;
      if (study && (!usesSourceBarTimes(chartTypeRef.current) || studyDragRef.current)) return;

      let normX: number;
      let normY: number;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        normX = -e.deltaX * 0.32;
        normY = -e.deltaY * 0.32;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        normX = -e.deltaX * 3.2;
        normY = -e.deltaY * 3.2;
      } else {
        normX = -e.deltaX / 100.0;
        normY = -e.deltaY / 100.0;
      }

      let changed = study ? chart.on_study_wheel(x, normX, normY) : chart.on_pointer_move(x, y);
      if (!study && chart.on_wheel(normX, normY)) {
        changed = true;
      }
      if (changed) {
        saveViewport();
        scheduleRender();
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [id, scheduleRender, saveViewport]);

  const toPhysicalCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const dpr = dprRef.current;
    return {
      x: (clientX - rect.left) * dpr,
      y: (clientY - rect.top) * dpr,
    };
  };

  const resolveDrawingPoint = (xPhys: number, yPhys: number): DrawingPoint | null => {
    const chart = chartRef.current;
    if (!chart) return null;
    let timeSec = chart.x_to_time(xPhys);
    let price = chart.y_to_price(yPhys);
    if (!Number.isFinite(timeSec) || !Number.isFinite(price)) return null;

    if (magnetModeRef.current !== 'off' && barsRef.current.length > 0) {
      const nearest = findNearestBar(barsRef.current, timeSec);
      if (nearest) {
        const candidates = [nearest.open, nearest.high, nearest.low, nearest.close];
        let bestPrice = price;
        let bestDist = Infinity;
        for (const p of candidates) {
          const py = chart.price_to_y(p);
          if (Number.isFinite(py)) {
            const dist = Math.abs(py - yPhys);
            if (dist < bestDist) {
              bestDist = dist;
              bestPrice = p;
            }
          }
        }
        if (magnetModeRef.current === 'strong' || bestDist / dprRef.current < 50) {
          timeSec = toUnixSeconds(nearest.time);
          price = bestPrice;
        }
      }
    }
    return { timeSec, price };
  };

  const handleToggleMagnet = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const mode = typeof chart.cycle_magnet_mode === 'function'
      ? chart.cycle_magnet_mode()
      : (chart.toggle_magnet() ? 1 : 0);
    const nextMode = codeToMagnetMode(mode);
    setMagnetMode(nextMode);
    magnetModeRef.current = nextMode;
    scheduleRender();
  }, [scheduleRender]);

  const handleMagnetModeChange = useCallback((mode: MagnetMode) => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.set_magnet_mode(magnetModeToCode(mode));
    magnetModeRef.current = mode;
    setMagnetMode(mode);
    scheduleRender();
  }, [scheduleRender]);

  const handleUndoDrawing = useCallback(() => { selectedRef.current = null; publishDrawingObjectSelection(id, null); applyHistory(undoDrawings(historyRef.current)); }, [applyHistory, id]);
  const handleRedoDrawing = useCallback(() => { selectedRef.current = null; publishDrawingObjectSelection(id, null); applyHistory(redoDrawings(historyRef.current)); }, [applyHistory, id]);

  useEffect(() => registerChartActions(id, {
    undo: handleUndoDrawing,
    redo: handleRedoDrawing,
    chartReset: () => { const chart = chartRef.current; if (!chart) throw new Error('Chart is not ready'); chart.reset_view(); saveViewport(); scheduleRender(); },
    showCountdown: () => {
      const next = !showCountdownRef.current;
      showCountdownRef.current = next;
      setShowCountdown(next);
      const state = useChartStore.getState();
      const current = parseRustPaneState(state.chartStates[id]);
      state.setChartState(id, { ...current, showCountdown: next });
      lastCountdownRef.current = null;
      scheduleRender();
    },
    ...createTimeAxisActionHandlers(() => chartRef.current, saveViewport, scheduleRender),
  }), [id, handleUndoDrawing, handleRedoDrawing, saveViewport, scheduleRender]);

  const handleClearDrawings = useCallback(() => {
    pendingPointsRef.current = [];
    draftDrawingRef.current = null;
    selectedRef.current = null;
    publishDrawingObjectSelection(id, null);
    applyHistory(deleteDrawings(historyRef.current, new Set(historyRef.current.present.map((d) => d.id))));
  }, [applyHistory, id]);

  const selectedDrawing = drawings.find(drawing => drawing.id === selectedDrawingId) ?? null;
  const mainPlotBounds = paneGeometryRef.current?.panes.find(pane => pane.id === MAIN_PANE_ID)?.plotBounds ?? null;
  const drawingViewport = mainPlotBounds ? (() => {
    const dpr = dprRef.current;
    return { left: mainPlotBounds.x * dpr, top: mainPlotBounds.y * dpr, right: (mainPlotBounds.x + mainPlotBounds.width) * dpr, bottom: (mainPlotBounds.y + mainPlotBounds.height) * dpr };
  })() : null;
  const selectedDrawingAnchor = selectedDrawing && drawingViewport ? (() => {
    if (Number.isFinite(selectedDrawing.anchorXPercent) && Number.isFinite(selectedDrawing.anchorYPercent)) {
      return { x: selectedDrawing.anchorXPercent as number, y: selectedDrawing.anchorYPercent as number };
    }
    const point = selectedDrawing.points[0];
    const chart = chartRef.current;
    if (!point || !chart || drawingViewport.right <= drawingViewport.left || drawingViewport.bottom <= drawingViewport.top) return null;
    const x = chart.time_to_x(point.timeSec), y = chart.price_to_y(point.price);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const xPercent = (x - drawingViewport.left) / (drawingViewport.right - drawingViewport.left);
    const yPercent = (y - drawingViewport.top) / (drawingViewport.bottom - drawingViewport.top);
    return Number.isFinite(xPercent) && Number.isFinite(yPercent) && xPercent >= 0 && xPercent <= 1 && yPercent >= 0 && yPercent <= 1
      ? { x: xPercent, y: yPercent } : null;
  })() : null;
  const selectedDrawingToolbarPosition = (() => {
    const chart = chartRef.current;
    const canvas = canvasRef.current;
    if (!chart || !canvas || !selectedDrawing || activeTool !== 'cursor') return null;
    const dpr = chart.chart_bounds()[4] || 1;
    const anchoredScreenPoint = drawingViewport && Number.isFinite(selectedDrawing.anchorXPercent) && Number.isFinite(selectedDrawing.anchorYPercent)
      ? { x: drawingViewport.left / dpr + (selectedDrawing.anchorXPercent as number) * (drawingViewport.right - drawingViewport.left) / dpr, y: drawingViewport.top / dpr + (selectedDrawing.anchorYPercent as number) * (drawingViewport.bottom - drawingViewport.top) / dpr }
      : null;
    const anchors = anchoredScreenPoint ? [anchoredScreenPoint] : selectedDrawing.points.map(point => ({ x: chart.time_to_x(point.timeSec) / dpr, y: chart.price_to_y(point.price) / dpr }))
      .filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
    if (!anchors.length) return null;
    const bounds = chart.chart_bounds();
    const left = Math.max(8, Math.min(canvas.clientWidth - 360, anchors.reduce((sum, point) => sum + point.x, 0) / anchors.length - 150));
    const top = Math.max(8, Math.min(canvas.clientHeight - 48, Math.min(...anchors.map(point => point.y)) - 48));
    if (bounds[3] <= 0) return null;
    return { left, top };
  })();

  const handleSelectTool = useCallback(
    (tool: DrawingTool) => {
      if (studyDragRef.current) {
        chartRef.current?.on_pointer_up(true);
        const canvas = canvasRef.current;
        try { if (canvas?.hasPointerCapture(studyDragRef.current.pointerId)) canvas.releasePointerCapture(studyDragRef.current.pointerId); } catch {}
        studyDragRef.current = null;
      }
      eraserRef.current = null;
      pendingPointsRef.current = [];
      draftDrawingRef.current = null;
      setActiveTool(tool);
      scheduleRender();
    },
    [scheduleRender]
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Pointer hover takes over the tooltip from keyboard browsing.
    markKeyboardNavigatorRef.current.clear();
    const chart = chartRef.current;
    if (!chart) return;
    const { x, y } = toPhysicalCoords(e.clientX, e.clientY);
    if (e.pointerType === 'touch' && chart.on_pinch_pointer_move?.(e.pointerId, x, y)) {
      saveViewport();
      adapterRef.current?.notifyViewportChanged();
      scheduleRender();
      return;
    }
    if (chart.is_pinching?.()) return;
    if (studyScaleDragRef.current) {
      if (studyScaleDragRef.current.pointerId === e.pointerId) {
        const session = studyScaleDragRef.current.session;
        const pane = paneGeometryRef.current?.panes.find(item => item.id === session.paneId);
        if (pane) {
          studyValueScalesRef.current = updateStudyScaleDrag(studyValueScalesRef.current, session, (y / dprRef.current) - pane.plotBounds.y);
          scheduleRender();
        }
      }
      return;
    }
    if (baselineLevelDragRef.current === e.pointerId) {
      const bounds = chart.chart_bounds();
      const height = bounds[3];
      if (height > 0) {
        const percentage = Math.max(0, Math.min(100, 100 - ((y - bounds[1]) / height) * 100));
        if (chart.set_baseline_base_level_percentage(percentage)) {
          const state = useChartStore.getState();
          if (state.layoutRevision === revisionRef.current) {
            const pane = parseRustPaneState(state.chartStates[id]);
            state.setChartState(id, { ...pane, baselineBaseLevelPercentage: percentage });
          }
          scheduleRender();
        }
      }
      return;
    }
    if (studyDragRef.current) {
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      if (studyDragRef.current.pointerId === e.pointerId && chart.on_study_pan_move(x)) { saveViewport(); scheduleRender(); }
      return;
    }
    const plot = canvasPlotAt(paneGeometryRef.current, x / dprRef.current, y / dprRef.current);

    const cssX = x / dprRef.current, cssY = y / dprRef.current;
    const markHit = hitCanvasMark(markGeometryRef.current.timescale, cssX, cssY) ?? hitCanvasMark(markGeometryRef.current.bar, cssX, cssY);
    const container = containerRef.current;
    if (markHit && container && !e.buttons && activeToolRef.current === 'cursor') {
      const target = markHit.channel === 'bar'
        ? { channel: 'bar' as const, mark: markHit.mark as BarMark }
        : { channel: 'timescale' as const, mark: markHit.mark as TimescaleMark };
      markTooltipRef.current?.showFromPointer(target, { x: markHit.x, y: markHit.y },
        { x: 0, y: 0, width: container.clientWidth, height: container.clientHeight });
    } else markTooltipRef.current?.hide();
    const previousMark = markHoverRef.current;
    if (previousMark?.channel !== markHit?.channel || previousMark?.id !== markHit?.mark.id) {
      markHoverRef.current = markHit ? { channel: markHit.channel, id: markHit.mark.id } : null;
      if (canvasRef.current) canvasRef.current.style.cursor = markHit && activeToolRef.current === 'cursor' ? 'pointer' : '';
      scheduleRender();
    }
    if (activeToolRef.current === 'eraser') {
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      return;
    }
    const drag = dragRef.current;
    if (drag) {
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      if (plot?.id !== MAIN_PANE_ID) return;
      const projection = drawingProjection(chart, barsRef.current);
      const moved = moveDrawing(drag.drawing, drag.hit, { x: x - drag.x, y: y - drag.y }, projection);
      drawingsRef.current = historyRef.current.present.map((d) => d.id === moved.id ? moved : d);
      setDrawings(drawingsRef.current);
      scheduleRender();
      return;
    }
    let needsRender = chart.on_pointer_move(x, y);
    const bounds = chart.chart_bounds();
    const studyPlot = plot && plot.id !== MAIN_PANE_ID && usesSourceBarTimes(chartType);
    if (studyPlot && !e.buttons) {
      const time = chart.x_to_time(x);
      const nearest = Number.isFinite(time) ? findNearestBar(barsRef.current, time) : null;
      const timeSec = nearest ? toUnixSeconds(nearest.time) : NaN;
      const nearestX = nearest ? chart.time_to_x(timeSec) : NaN;
      if (nearest && Number.isFinite(nearestX) && nearestX / dprRef.current >= plot.plotBounds.x && nearestX / dprRef.current < plot.plotBounds.x + plot.plotBounds.width && Math.abs(nearestX - x) <= chart.get_bar_spacing() * dprRef.current / 2) {
        studyCrosshairRef.current = { paneId: plot.id, timeSec, y: cssY };
        publishDataWindowCrosshair({ chartId: id, symbol, interval, chartType, time: nearest.time, syncTime: nearest.time, layoutRevision: revisionRef.current });
      } else {
        studyCrosshairRef.current = null;
        if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      }
      needsRender = true;
    } else if (x >= bounds[0] && x < bounds[0] + bounds[2] && y >= bounds[1] && y < bounds[1] + bounds[3]) {
      if (studyCrosshairRef.current) { studyCrosshairRef.current = null; needsRender = true; }
      if (chartType === 4 || chartType === 5 || chartType === 6 || chartType === 7) {
        const candle = decodeDisplayCandle(chart.display_candle_at_x(x));
        publishDataWindowCrosshair({ chartId: id, symbol, interval, chartType, time: candle?.time ?? null, displayCandle: candle,
          replayEpoch: appliedReplayProvenanceRef.current.epoch, replayCutoff: appliedReplayProvenanceRef.current.cutoff });
      } else {
        const time = chart.x_to_time(x);
        const nearest = Number.isFinite(time) ? findNearestBar(barsRef.current, time) : null;
        const nearestX = nearest ? chart.time_to_x(toUnixSeconds(nearest.time)) : NaN;
        const withinBar = nearest && Number.isFinite(nearestX)
          && Math.abs(nearestX - x) <= chart.get_bar_spacing() * dprRef.current / 2;
        if (withinBar && usesSourceBarTimes(chartType)) publishDataWindowCrosshair({ chartId: id, symbol, interval, chartType, time: nearest.time, syncTime: nearest.time, layoutRevision: revisionRef.current });
        else if (withinBar) publishDataWindowCrosshair({ chartId: id, symbol, interval, chartType, time: nearest.time, layoutRevision: revisionRef.current });
        else if (Number.isFinite(time)) publishDataWindowCrosshair({ chartId: id, symbol, interval, chartType, time: Math.round(time * 1000) });
        else if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      }
    } else if (getDataWindowCrosshair()?.chartId === id) {
      publishDataWindowCrosshair(null);
    }
    if ((!studyPlot || e.buttons) && studyCrosshairRef.current) { studyCrosshairRef.current = null; needsRender = true; }

    if (activeToolRef.current !== 'cursor' && pendingPointsRef.current.length && plot?.id === MAIN_PANE_ID) {
      const pt = resolveDrawingPoint(x, y);
      if (pt) {
        draftDrawingRef.current = {
          id: '__draft__',
          type: activeToolRef.current,
          points: drawingPointCount(activeToolRef.current) === 3 && pendingPointsRef.current.length === 1
            ? [pendingPointsRef.current[0], pt, pt]
            : [...pendingPointsRef.current, pt],
          color: '#2962ff',
          ...(activeToolRef.current === 'fib_speed_resist_fan' ? { reverse: false } : {}),
        };
        needsRender = true;
      }
    } else if (draftDrawingRef.current && plot?.id !== MAIN_PANE_ID) {
      draftDrawingRef.current = null;
      needsRender = true;
    }

    if (needsRender) {
      if (e.buttons) saveViewport();
      scheduleRender();
    }
  };

  const handlePointerLeave = () => {
    markKeyboardNavigatorRef.current.clear();
    markTooltipRef.current?.handlePointerLeave();
    if (markHoverRef.current) { markHoverRef.current = null; if (canvasRef.current) canvasRef.current.style.cursor = ''; scheduleRender(); }
    if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
    if (studyCrosshairRef.current) { studyCrosshairRef.current = null; scheduleRender(); }
    const chart = chartRef.current;
    if (!chart) return;
    if (chart.on_pointer_leave()) {
      scheduleRender();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    markKeyboardNavigatorRef.current.clear();
    markTooltipRef.current?.hide();
    onSelect?.();
    const canvas = canvasRef.current;
    const chart = chartRef.current;
    if (!canvas || !chart) return;
    if (studyDragRef.current) return;

    canvas.focus({ preventScroll: true });
    const { x, y } = toPhysicalCoords(e.clientX, e.clientY);
    if (e.pointerType === 'touch') {
      const pinchChanged = chart.on_pinch_pointer_down?.(e.pointerId, x, y);
      if (chart.is_pinching?.()) {
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        chart.on_pointer_up(true);
        if (pinchChanged) scheduleRender();
        return;
      }
    }
    const activeChart = adapterRef.current?.activeChart() as any;
    if (e.button === 0 && activeChart?.isSelectBarRequested?.()) {
      const t = chart.x_to_time(x);
      if (Number.isFinite(t)) {
        activeChart.resolveSelectBar?.(Math.round(t));
        return;
      }
    }
    const plot = canvasPlotAt(paneGeometryRef.current, x / dprRef.current, y / dprRef.current);

    if (e.button === 0 && activeToolRef.current === 'cursor' && chart.chart_type() === 10 && plot?.id === MAIN_PANE_ID) {
      const bounds = chart.chart_bounds();
      const height = bounds[3];
      const percentage = chart.baseline_base_level_percentage?.() ?? 50;
      const baselineY = bounds[1] + height * (1 - percentage / 100);
      if (height > 0 && Math.abs(y - baselineY) <= 8 * dprRef.current) {
        baselineLevelDragRef.current = e.pointerId;
        try { canvas.setPointerCapture(e.pointerId); } catch { baselineLevelDragRef.current = null; }
        return;
      }
    }

    if (studyCrosshairRef.current) {
      studyCrosshairRef.current = null;
      if (getDataWindowCrosshair()?.chartId === id) publishDataWindowCrosshair(null);
      scheduleRender();
    }

    const studyAxisPane = canvasStudyAxisAt(paneGeometryRef.current, x / dprRef.current, y / dprRef.current);
    if (studyAxisPane) {
      if (e.button === 0) {
        const study = studySnapshotsRef.current.find(item => item.scriptId === studyAxisPane.scriptId);
        if (study) {
          const dpr = dprRef.current;
          const timeToX = (time: number) => {
            const value = chart.time_to_x(time);
            return Number.isFinite(value) ? value / dpr : null;
          };
          const activeBars = barsRef.current.length ? barsRef.current : pinePayloadRef.current.bars as Bar[];
          let spacing = 8;
          if (activeBars.length >= 2) {
            const previous = timeToX(toUnixSeconds(activeBars[activeBars.length - 2].time));
            const last = timeToX(toUnixSeconds(activeBars[activeBars.length - 1].time));
            if (previous !== null && last !== null && Math.abs(last - previous) > 0.2) spacing = Math.abs(last - previous);
          }
          const currentScale = getStudyPaneScale(study, studyAxisPane.plotBounds, timeToX, spacing, studyValueScalesRef.current[studyAxisPane.id]);
          const session = beginStudyScaleDrag(
            studyAxisPane.id,
            (y / dpr) - studyAxisPane.plotBounds.y,
            currentScale ? { min: currentScale.min, max: currentScale.max } : null,
            studyAxisPane.plotBounds.height,
          );
          if (session) {
            studyScaleDragRef.current = { pointerId: e.pointerId, session };
            try { canvas.setPointerCapture(e.pointerId); } catch {}
          }
        }
      }
      return;
    }
    if (plot && plot.id !== MAIN_PANE_ID && activeToolRef.current === 'cursor') {
      if (e.button === 0 && usesSourceBarTimes(chartTypeRef.current) && chart.on_study_pan_start(x)) {
        selectedRef.current = null;
        publishDrawingObjectSelection(id, null);
        studyDragRef.current = { pointerId: e.pointerId, paneId: plot.id };
        try { canvas.setPointerCapture(e.pointerId); } catch { chart.on_pointer_up(true); studyDragRef.current = null; }
        scheduleRender();
      }
      return;
    }

    if (e.button === 0 && activeToolRef.current === 'cursor') {
      const cssX = x / dprRef.current, cssY = y / dprRef.current;
      const hit = hitCanvasMark(markGeometryRef.current.timescale, cssX, cssY) ?? hitCanvasMark(markGeometryRef.current.bar, cssX, cssY);
      if (hit && adapterRef.current?.dispatchMarkClick(hit.channel, hit.mark.id)) return;
    }

    // Right-click cancels active drawing tool
    if (e.button === 2 && activeToolRef.current !== 'cursor') {
      eraserRef.current = null;
      pendingPointsRef.current = [];
      draftDrawingRef.current = null;
      setActiveTool('cursor');
      scheduleRender();
      return;
    }

    if (activeToolRef.current === 'eraser') {
      if (e.button === 0 && plot?.id === MAIN_PANE_ID && eraserRef.current === null) {
        eraserRef.current = { pointerId: e.pointerId, x, y };
        try { canvas.setPointerCapture(e.pointerId); } catch {}
      }
      return;
    }

    // Active Drawing Tool Placement
    if (e.button === 0 && activeToolRef.current !== 'cursor') {
      if (plot?.id !== MAIN_PANE_ID) return;
      const tool = activeToolRef.current;
      const pt = resolveDrawingPoint(x, y);
      if (!pt) return;

      if (drawingPointCount(tool) === 1) {
        const next: ChartDrawing = {
          id: `draw_${Date.now()}_${++drawingSeq}`,
          type: tool,
          points: [pt],
          color: '#2962ff',
        };
        if (tool === 'text_note') {
          setNoteEditor({ drawing: next, isNew: true, text: '', color: next.color });
        } else {
          applyHistory(commitDrawings(historyRef.current, [...historyRef.current.present, next]));
        }
        pendingPointsRef.current = [];
        draftDrawingRef.current = null;
        setActiveTool('cursor');
        scheduleRender();
        return;
      }

      // Equal time anchors have no base interval for a time zone.
      if (tool === 'fib_timezone' && pendingPointsRef.current.length === 1 && pt.timeSec === pendingPointsRef.current[0].timeSec) return;
      // Both dimensions are needed to define the screen-projected fan.
      if (tool === 'gannbox_fan' && pendingPointsRef.current.length === 1 &&
          (pt.timeSec === pendingPointsRef.current[0].timeSec || pt.price === pendingPointsRef.current[0].price)) return;
      // A zero-length baseline has no direction and cannot define these shapes.
      if ((tool === 'parallel_channel' || tool === 'rotated_rectangle') && pendingPointsRef.current.length === 1 &&
          pt.timeSec === pendingPointsRef.current[0].timeSec && pt.price === pendingPointsRef.current[0].price) return;
      const points = [...pendingPointsRef.current, pt];
      const requiredPoints = drawingPointCount(tool);
      if (points.length < requiredPoints) {
        pendingPointsRef.current = points;
        draftDrawingRef.current = {
          id: '__draft__',
          type: tool,
          points: tool === 'abcd_pattern' ? points : requiredPoints === 3 ? [...points, ...Array(requiredPoints - points.length).fill(pt)] : [pt, pt],
          color: '#2962ff',
          ...(tool === 'fib_speed_resist_fan' ? { reverse: false } : {}),
        };
        scheduleRender();
      } else {
        const next: ChartDrawing = {
          id: `draw_${Date.now()}_${++drawingSeq}`,
          type: tool,
          points,
          color: '#2962ff',
          ...(tool === 'fib_speed_resist_fan' ? { reverse: false } : {}),
        };
        pendingPointsRef.current = [];
        draftDrawingRef.current = null;
        applyHistory(commitDrawings(historyRef.current, [...historyRef.current.present, next]));
        setActiveTool('cursor');
        scheduleRender();
      }
      return;
    }

    if (e.button === 0) {
      const projection = drawingProjection(chart, barsRef.current);
      const hit = plot?.id === MAIN_PANE_ID ? hitTestDrawings(drawingsRef.current, { x, y }, projection, 8 * dprRef.current, dprRef.current, drawingViewportForHit(paneGeometryRef.current, dprRef.current)) : null;
      const additiveSelection = e.shiftKey || e.metaKey || e.ctrlKey;
      if (additiveSelection && hit) {
        const nextIds = selectedIdsRef.current.includes(hit.id)
          ? selectedIdsRef.current.filter(drawingId => drawingId !== hit.id)
          : [...selectedIdsRef.current, hit.id];
        selectedRef.current = nextIds.at(-1) ?? null;
        publishDrawingObjectsSelection(id, nextIds);
        scheduleRender();
        return;
      }
      selectedRef.current = hit?.id ?? null;
      publishDrawingObjectSelection(id, selectedRef.current);
      const drawing = hit && drawingsRef.current.find((d) => d.id === hit.id);
      if (hit && drawing && !drawing.locked) {
        dragRef.current = { hit, drawing, x, y };
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        scheduleRender();
        return;
      }
      scheduleRender();
      if (hit) return;
    }
    const isLeft = e.button === 0;
    if (isLeft) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    }
    if (chart.on_pointer_down(x, y, isLeft)) {
      scheduleRender();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const chart = chartRef.current;
    if (studyScaleDragRef.current) {
      if (studyScaleDragRef.current.pointerId !== e.pointerId) return;
      studyScaleDragRef.current = null;
      try { if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch {}
      scheduleRender();
      return;
    }
    if (baselineLevelDragRef.current === e.pointerId) {
      baselineLevelDragRef.current = null;
      try { if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch {}
      scheduleRender();
      return;
    }
    if (studyDragRef.current) {
      if (studyDragRef.current.pointerId !== e.pointerId) return;
      studyDragRef.current = null;
      try { if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch {}
      chart?.on_pointer_up(true);
      saveViewport();
      scheduleRender();
      return;
    }
    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }
    if (!chart) return;
    if (e.pointerType === 'touch') {
      const pinchEnded = e.type === 'pointercancel'
        ? chart.on_pinch_pointer_cancel?.(e.pointerId)
        : chart.on_pinch_pointer_up?.(e.pointerId);
      if (pinchEnded) {
        saveViewport();
        adapterRef.current?.notifyViewportChanged();
        scheduleRender();
        return;
      }
    }
    const eraser = eraserRef.current;
    if (eraser && eraser.pointerId === e.pointerId) {
      eraserRef.current = null;
      if (e.type !== 'pointercancel' && activeToolRef.current === 'eraser') {
        const end = toPhysicalCoords(e.clientX, e.clientY);
        const plot = canvasPlotAt(paneGeometryRef.current, end.x / dprRef.current, end.y / dprRef.current);
      const target = plot?.id === MAIN_PANE_ID ? eraserClickTarget(historyRef.current.present, eraser, end, drawingProjection(chart, barsRef.current), dprRef.current) : null;
        if (target) {
          selectedRef.current = null;
          publishDrawingObjectSelection(id, null);
          applyHistory(deleteDrawings(historyRef.current, new Set([target])));
        }
      }
      return;
    }
    if (activeToolRef.current === 'eraser') return;
    if (dragRef.current) {
      dragRef.current = null;
      if (e.type === 'pointercancel') { drawingsRef.current = historyRef.current.present; setDrawings(historyRef.current.present); scheduleRender(); }
      else applyHistory(commitDrawings(historyRef.current, drawingsRef.current));
      return;
    }
    saveViewport();
    if (chart.on_pointer_up(e.button === 0)) {
      scheduleRender();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const chart = chartRef.current;
    if (!chart) return;
    const activeKeyboardMark = markKeyboardNavigatorRef.current.getActive();
    const activation = activateNavigableMarkByKey(e.key, activeKeyboardMark,
      (channel, id) => adapterRef.current?.dispatchMarkClick(channel, id) ?? false);
    if (activation.handled) {
      e.preventDefault();
      return;
    }
    const markNavigation = markKeyboardNavigatorRef.current.handleKey(e.key);
    if (markNavigation.handled) {
      e.preventDefault();
      if (markNavigation.item) {
        const { channel, id, value } = markNavigation.item;
        markHoverRef.current = { channel, id };
        const container = containerRef.current;
        if (container) markTooltipRef.current?.showFromKeyboard(value.keyboardTarget, value.anchor,
          { x: 0, y: 0, width: container.clientWidth, height: container.clientHeight });
        scheduleRender();
      } else {
        markHoverRef.current = null;
        markTooltipRef.current?.hide();
        scheduleRender();
      }
      return;
    }
    if (e.key === 'Escape') {
      markTooltipRef.current?.handleKeyDown(e.key);
      if (studyDragRef.current) {
        e.preventDefault();
        const pointerId = studyDragRef.current.pointerId;
        studyDragRef.current = null;
        chart.on_pointer_up(true);
        try { if (canvasRef.current?.hasPointerCapture(pointerId)) canvasRef.current.releasePointerCapture(pointerId); } catch {}
        saveViewport();
        scheduleRender();
      } else if (activeToolRef.current !== 'cursor' || pendingPointsRef.current.length) {
        e.preventDefault();
        eraserRef.current = null;
        pendingPointsRef.current = [];
        draftDrawingRef.current = null;
        setActiveTool('cursor');
        scheduleRender();
      } else if (paneLayoutStateRef.current.maximizedId) {
        e.preventDefault();
        const next = handlePaneEscape(paneLayoutStateRef.current);
        if (next !== paneLayoutStateRef.current) {
          commitPaneLayout(next);
          scheduleRender();
        }
      }
    } else if (e.key === 'Enter' && selectedRef.current) {
      const drawing = drawingsRef.current.find(item => item.id === selectedRef.current);
      if (drawing && !drawing.locked && supportsDrawingProperties(drawing)) {
        e.preventDefault();
        setPropertyEditor({ ...drawing });
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRef.current) {
      e.preventDefault();
      applyHistory(deleteDrawings(historyRef.current, new Set([selectedRef.current])));
      selectedRef.current = null;
      publishDrawingObjectSelection(id, null);
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      handleToggleMagnet();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      chart.reset_view();
      saveViewport();
      scheduleRender();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) handleRedoDrawing(); else handleUndoDrawing();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault(); handleRedoDrawing();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (rightClickCancelledToolRef.current) {
      rightClickCancelledToolRef.current = false;
      return;
    }
    onSelect?.();
    const chart = chartRef.current;
    if (!chart) return;
    const { x, y } = toPhysicalCoords(e.clientX, e.clientY);
    const bounds = chart.chart_bounds();
    const bx = bounds[0];
    const by = bounds[1];
    const bw = bounds[2];
    const bh = bounds[3];
    const dpr = bounds[4] > 0 ? bounds[4] : dprRef.current;

    // Query rust-charts Wasm engine for native 4-zone hit-testing + price/scale state
    const rustHit = typeof chart.hit_test_context_menu === 'function'
      ? (chart.hit_test_context_menu(x, y, 8) as {
          zone?: ChartContextMenuZone;
          price?: number | null;
          drawingId?: string | null;
          drawingLocked?: boolean;
          drawingHidden?: boolean;
          priceScaleMode?: number;
          invertedScale?: boolean;
          autoScale?: boolean;
          lockPriceToBarRatio?: boolean;
        })
      : null;

    let zone: ChartContextMenuZone = rustHit?.zone ?? 'pane';
    if (!rustHit) {
      if (x > bx + bw && y <= by + bh) {
        zone = 'price-axis';
      } else if (y > by + bh) {
        zone = 'time-axis';
      }
    }

    let hitDrawing: ChartDrawing | null = null;
    if (rustHit?.drawingId) {
      hitDrawing = historyRef.current.present.find(item => item.id === rustHit.drawingId) ?? null;
    }
    if (zone === 'pane' && !hitDrawing) {
      const hit = hitTestDrawings(
        historyRef.current.present,
        { x, y },
        drawingProjection(chart, barsRef.current),
        8,
        dpr,
      );
      if (hit) {
        hitDrawing = historyRef.current.present.find(item => item.id === hit.id) ?? null;
      }
    }
    if (hitDrawing) {
      zone = 'drawing';
      selectedRef.current = hitDrawing.id;
      publishDrawingObjectSelection(id, hitDrawing.id);
      scheduleRender();
    }

    const rawPrice = rustHit?.price ?? chart.y_to_price(y);
    const contextPrice = typeof rawPrice === 'number' && Number.isFinite(rawPrice) ? rawPrice : null;
    const mode = rustHit?.priceScaleMode ?? chart.get_price_scale_mode();
    const validMode = (mode === 0 || mode === 1 || mode === 2 || mode === 3 ? mode : 0) as 0 | 1 | 2 | 3;

    setContextMenu({
      open: true,
      zone,
      position: { x: e.clientX, y: e.clientY },
      state: {
        contextPrice,
        formatPrice: (p) => formatSymbolPrice(p, markInfoRef.current, locale === 'zh' ? 'zh-CN' : 'en-US'),
        magnetMode,
        canPasteDrawings: copiedDrawingRef.current !== null,
        hasDrawings: historyRef.current.present.length > 0,
        hasIndicators: (adapterRef.current?.activeChart().getAllStudies().length ?? 0) > 0,
        priceScaleMode: validMode,
        invertedScale: rustHit?.invertedScale ?? chart.get_price_inverted(),
        autoScale: rustHit?.autoScale ?? chart.get_price_auto_scale(),
        lockPriceToBarRatio: rustHit?.lockPriceToBarRatio ?? chart.is_price_to_bar_ratio_locked(),
        timezone,
        drawingId: hitDrawing?.id ?? rustHit?.drawingId ?? null,
        drawingLocked: hitDrawing?.locked ?? rustHit?.drawingLocked ?? false,
        drawingHidden: hitDrawing?.hidden ?? rustHit?.drawingHidden ?? false,
      },
    });
  };

  const handleContextMenuAction = (
    action: ChartContextMenuAction,
    context: { zone: ChartContextMenuZone; state: ChartContextMenuState },
  ) => {
    const chart = chartRef.current;
    const activeChart = adapterRef.current?.activeChart();
    const mainScale = activeChart?.getPanes()[0]?.getMainSourcePriceScale();
    const drawingId = context.state.drawingId ?? selectedRef.current;
    const targetDrawing = drawingId
      ? historyRef.current.present.find(item => item.id === drawingId) ?? null
      : null;

    switch (action) {
      case 'reset-chart-view':
        executeChartAction(id, 'chartReset');
        break;
      case 'add-alert-at-price':
        useAlertStore.getState().openCreateModal();
        break;
      case 'copy-price':
        if (typeof context.state.contextPrice === 'number' && Number.isFinite(context.state.contextPrice)) {
          const formatted = formatSymbolPrice(context.state.contextPrice, markInfoRef.current, locale === 'zh' ? 'zh-CN' : 'en-US');
          void navigator.clipboard?.writeText(formatted).catch(() => {});
        }
        break;
      case 'toggle-magnet':
        handleMagnetModeChange(nextMagnetMode(magnetMode));
        break;
      case 'paste-drawings':
        if (copiedDrawingRef.current) {
          const newId = `draw_${Date.now()}_${++drawingSeq}`;
          const cloned: ChartDrawing = {
            ...copiedDrawingRef.current,
            id: newId,
            points: copiedDrawingRef.current.points.map(p => ({ ...p })),
          };
          applyHistory(commitDrawings(historyRef.current, [...historyRef.current.present, cloned]));
          selectedRef.current = newId;
          publishDrawingObjectSelection(id, newId);
          scheduleRender();
        }
        break;
      case 'remove-all-drawings':
        handleClearDrawings();
        break;
      case 'remove-all-indicators':
        activeChart?.removeAllStudies();
        scheduleRender();
        break;
      case 'open-settings':
      case 'open-timezone-selector':
        window.dispatchEvent(new CustomEvent('tradingopen:open-chart-settings'));
        break;
      case 'price-scale-regular':
      case 'price-scale-log':
      case 'price-scale-percentage':
      case 'price-scale-indexed-100':
      case 'invert-scale':
      case 'auto-scale':
      case 'lock-price-to-bar-ratio':
      case 'reset-price-scale':
        if (chart && typeof chart.execute_context_action === 'function') {
          chart.execute_context_action(action, drawingId ?? undefined);
          scheduleRender();
        } else if (action === 'price-scale-regular') {
          try { mainScale?.setMode(0); } catch {}
        } else if (action === 'price-scale-log') {
          try { mainScale?.setMode(1); } catch {}
        } else if (action === 'price-scale-percentage') {
          try { mainScale?.setMode(2); } catch {}
        } else if (action === 'price-scale-indexed-100') {
          try { mainScale?.setMode(3); } catch {}
        } else if (action === 'invert-scale' && chart) {
          mainScale?.setInverted(!chart.get_price_inverted());
        } else if (action === 'auto-scale' && chart) {
          mainScale?.setAutoScale(!chart.get_price_auto_scale());
        } else if (action === 'lock-price-to-bar-ratio' && chart) {
          activeChart?.setPriceToBarRatioLocked(!chart.is_price_to_bar_ratio_locked());
        } else if (action === 'reset-price-scale') {
          mainScale?.setInverted(false);
          mainScale?.setAutoScale(true);
        }
        break;
      case 'reset-time-scale':
        executeChartAction(id, 'timeScaleReset');
        break;
      case 'go-to-date': {
        const goToBtn = containerRef.current?.querySelector('button[aria-label*="date" i], button[aria-label*="日期"]') as HTMLButtonElement | null;
        goToBtn?.click();
        break;
      }
      case 'drawing-settings':
        if (targetDrawing && !targetDrawing.locked && supportsDrawingProperties(targetDrawing)) {
          setPropertyEditor({ ...targetDrawing });
        }
        break;
      case 'drawing-clone':
        if (targetDrawing) {
          copiedDrawingRef.current = { ...targetDrawing, points: targetDrawing.points.map(p => ({ ...p })) };
          const newId = `draw_${Date.now()}_${++drawingSeq}`;
          const next = cloneDrawing(historyRef.current, targetDrawing.id, newId);
          if (next !== historyRef.current) {
            applyHistory(next);
            selectedRef.current = newId;
            publishDrawingObjectSelection(id, newId);
            scheduleRender();
          }
        }
        break;
      case 'drawing-bring-to-front':
        if (drawingId) dispatchDrawingObjectCommand(id, { type: 'bring-to-front', drawingId });
        break;
      case 'drawing-send-to-back':
        if (drawingId) dispatchDrawingObjectCommand(id, { type: 'send-to-back', drawingId });
        break;
      case 'drawing-toggle-lock':
        if (drawingId) dispatchDrawingObjectCommand(id, { type: 'toggle-lock', drawingId });
        break;
      case 'drawing-hide':
        if (drawingId) dispatchDrawingObjectCommand(id, { type: 'toggle-visibility', drawingId });
        break;
      case 'drawing-delete':
        if (drawingId) {
          selectedRef.current = null;
          publishDrawingObjectSelection(id, null);
          applyHistory(deleteDrawings(historyRef.current, new Set([drawingId])));
          scheduleRender();
        }
        break;
    }
  };

  return (
    <div className="flex w-full h-full overflow-hidden">
      <DrawingToolbar
        activeTool={activeTool}
        onSelectTool={handleSelectTool}
        isMagnet={isMagnet}
        magnetMode={magnetMode}
        onMagnetModeChange={handleMagnetModeChange}
        onToggleMagnet={handleToggleMagnet}
        canUndo={historyRef.current.past.length > 0}
        canRedo={historyRef.current.future.length > 0}
        onRedo={handleRedoDrawing}
        hasDrawings={drawings.length > 0}
        onUndo={handleUndoDrawing}
        onClearAll={handleClearDrawings}
        onDrawingTemplates={openDrawingTemplates}
        theme={theme}
      />

      <div ref={containerRef} className="relative flex-1 h-full overflow-hidden">
        {(hasSubPane || paneLayoutState.maximizedId === MAIN_PANE_ID) && <button
          type="button"
          aria-label={paneLayoutState.maximizedId === MAIN_PANE_ID ? (locale === 'zh' ? '恢复主窗格' : 'Restore main pane') : (locale === 'zh' ? '最大化主窗格' : 'Maximize main pane')}
          title={paneLayoutState.maximizedId === MAIN_PANE_ID ? (locale === 'zh' ? '恢复主窗格' : 'Restore main pane') : (locale === 'zh' ? '最大化主窗格' : 'Maximize main pane')}
          aria-pressed={paneLayoutState.maximizedId === MAIN_PANE_ID}
          className="absolute right-28 top-2 z-30 rounded border border-slate-400 bg-white p-1.5 text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-slate-800 dark:text-slate-100"
          onClick={() => {
            onSelect?.();
            commitPaneLayout(toggleCanvasPaneMaximized(paneLayoutStateRef.current, MAIN_PANE_ID));
            scheduleRender();
            if (paneLayoutStateRef.current.maximizedId === null && !hasSubPane) canvasRef.current?.focus({ preventScroll: true });
          }}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !paneLayoutStateRef.current.maximizedId) return;
            event.preventDefault();
            event.stopPropagation();
            commitPaneLayout(handlePaneEscape(paneLayoutStateRef.current));
            scheduleRender();
            if (!hasSubPane) canvasRef.current?.focus({ preventScroll: true });
          }}
        >{paneLayoutState.maximizedId === MAIN_PANE_ID ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}</button>}
        {paneGeometry?.panes.filter(p => p.scriptId !== null && !p.collapsed && p.bounds.height > 0).map(pane => {
          const isMaximized = paneLayoutState.maximizedId === pane.id;
          return (
            <button
              key={`max_${pane.id}`}
              type="button"
              aria-label={isMaximized ? (locale === 'zh' ? '恢复指标窗格' : 'Restore study pane') : (locale === 'zh' ? '最大化指标窗格' : 'Maximize study pane')}
              title={isMaximized ? (locale === 'zh' ? '恢复指标窗格' : 'Restore study pane') : (locale === 'zh' ? '最大化指标窗格' : 'Maximize study pane')}
              aria-pressed={isMaximized}
              style={{ top: pane.bounds.y + 4, left: Math.max(4, pane.plotBounds.x + pane.plotBounds.width - 28) }}
              className="absolute z-30 rounded border border-slate-400/70 bg-white/90 p-1 text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-600 dark:bg-slate-800/90 dark:text-slate-100"
              onClick={() => {
                onSelect?.();
                commitPaneLayout(toggleCanvasPaneMaximized(paneLayoutStateRef.current, pane.id));
                scheduleRender();
              }}
              onKeyDown={event => {
                if (event.key !== 'Escape' || !paneLayoutStateRef.current.maximizedId) return;
                event.preventDefault();
                event.stopPropagation();
                commitPaneLayout(handlePaneEscape(paneLayoutStateRef.current));
                scheduleRender();
              }}
            >{isMaximized ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}</button>
          );
        })}
        {isActive && legendSettings.showStudies && (() => {
          const subPanes = paneGeometry?.panes.filter(p => p.scriptId !== null) ?? [];
          if (subPanes.length === 0) return null;
          const wasmChart = chartRef.current as (WasmChart & {
            compute_sub_pane_legend_anchors?: (
              paneIds: string[],
              scriptIds: string[],
              ys: Float32Array,
              heights: Float32Array,
              collapsed: Uint8Array,
            ) => Array<{ paneId: string; scriptId: string; x: number; y: number; maxWidth: number }>;
          }) | null;
          const anchors = wasmChart && typeof wasmChart.compute_sub_pane_legend_anchors === 'function'
            ? wasmChart.compute_sub_pane_legend_anchors(
                subPanes.map(p => p.id),
                subPanes.map(p => p.scriptId ?? ''),
                new Float32Array(subPanes.map(p => p.bounds.y)),
                new Float32Array(subPanes.map(p => p.bounds.height)),
                new Uint8Array(subPanes.map(p => (p.collapsed ? 1 : 0))),
              )
            : subPanes
                .filter(p => !p.collapsed && p.bounds.height > 0 && p.scriptId)
                .map(p => ({
                  paneId: p.id,
                  scriptId: p.scriptId!,
                  x: p.plotBounds.x + 8,
                  y: p.bounds.y + 4,
                  maxWidth: Math.max(120, p.plotBounds.width - 44),
                }));
          return anchors.map(anchor => (
            <div
              key={`legend_${anchor.paneId}`}
              className="absolute z-30 pointer-events-none"
              style={{ left: anchor.x, top: anchor.y, maxWidth: anchor.maxWidth }}
            >
              <PineIndicatorLegend containerRef={containerRef} isReady={isReady} embedded scriptId={anchor.scriptId} />
            </div>
          ));
        })()}
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label={locale === 'zh'
            ? '交互式图表。使用方向键逐个浏览标记，Home 和 End 跳到首尾标记，Enter 或空格执行当前标记操作，Escape 关闭提示。'
            : 'Interactive chart. Use arrow keys to browse markers, Home and End to jump to the first or last marker, Enter or Space to activate the current marker, and Escape to close a tooltip.'}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End Enter Space Escape"
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onBlur={() => {
            markKeyboardNavigatorRef.current.clear();
            markHoverRef.current = null;
            markTooltipRef.current?.handleBlur();
            chartRef.current?.on_blur?.();
            scheduleRender();
          }}
          onPointerDown={handlePointerDown}
          onDoubleClick={event => {
            const { x, y } = toPhysicalCoords(event.clientX, event.clientY);
            const studyAxisPane = canvasStudyAxisAt(paneGeometryRef.current, x / dprRef.current, y / dprRef.current);
            if (studyAxisPane) {
              studyValueScalesRef.current = resetStudyValueScale(studyValueScalesRef.current, studyAxisPane.id);
              scheduleRender();
              return;
            }
            if (canvasPlotAt(paneGeometryRef.current, x / dprRef.current, y / dprRef.current)?.id !== MAIN_PANE_ID) return;
            const drawing = drawingsRef.current.find(item => item.id === selectedRef.current);
            if (drawing && !drawing.locked && supportsDrawingProperties(drawing)) setPropertyEditor({ ...drawing });
          }}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={event => {
            if (studyScaleDragRef.current?.pointerId === event.pointerId) {
              studyScaleDragRef.current = null;
              scheduleRender();
              return;
            }
            if (studyDragRef.current?.pointerId !== event.pointerId) return;
            studyDragRef.current = null;
            chartRef.current?.on_pointer_up(true);
            saveViewport();
            scheduleRender();
          }}
          onKeyDown={handleKeyDown}
          onContextMenu={handleContextMenu}
          style={{ touchAction: 'none', width: `calc(100% - ${independentAxisWidth}px)`, ...(activeTool === 'eraser' ? { cursor: 'cell' } : {}) }}
          className="block h-full outline-none select-none cursor-crosshair"
        />

        <canvas
          ref={overlayCanvasRef}
          style={{ width: `calc(100% - ${independentAxisWidth}px)` }}
          className="pointer-events-none absolute left-0 top-0 h-full z-10 select-none"
        />
        {selectedDrawing && selectedDrawingToolbarPosition && <SelectedDrawingToolbar
          drawing={selectedDrawing}
          chartId={id}
          position={selectedDrawingToolbarPosition}
          onApplyStyle={draft => applyHistory(commitDrawingProperties(historyRef.current, draft))}
          onEditProperties={() => {
            if (supportsDrawingProperties(selectedDrawing) && !selectedDrawing.locked) setPropertyEditor({ ...selectedDrawing });
          }}
          onToggleLock={() => dispatchDrawingObjectCommand(id, { type: 'toggle-lock', drawingId: selectedDrawing.id })}
          onToggleVisibility={() => dispatchDrawingObjectCommand(id, { type: 'toggle-visibility', drawingId: selectedDrawing.id })}
          onClone={() => {
            const sourceId = selectedDrawing.id;
            const newId = `draw_${Date.now()}_${++drawingSeq}`;
            const next = cloneDrawing(historyRef.current, sourceId, newId);
            if (next === historyRef.current) return;
            applyHistory(next);
            selectedRef.current = newId;
            publishDrawingObjectSelection(id, newId);
            scheduleRender();
          }}
          onBringToFront={() => dispatchDrawingObjectCommand(id, { type: 'bring-to-front', drawingId: selectedDrawing.id })}
          onSendToBack={() => dispatchDrawingObjectCommand(id, { type: 'send-to-back', drawingId: selectedDrawing.id })}
          onBringForward={() => dispatchDrawingObjectCommand(id, { type: 'bring-forward', drawingId: selectedDrawing.id })}
          onSendBackward={() => dispatchDrawingObjectCommand(id, { type: 'send-backward', drawingId: selectedDrawing.id })}
          canAlign45={canAlignDrawingTo45(selectedDrawing)}
          onAlign45={() => dispatchDrawingObjectCommand(id, { type: 'align-to-45', drawingId: selectedDrawing.id })}
          onToggleAnchor={selectedDrawing.type === 'anchored_text' || selectedDrawing.type === 'anchored_note'
            ? () => dispatchDrawingObjectCommand(id, { type: 'toggle-anchor', drawingId: selectedDrawing.id, anchor: selectedDrawingAnchor ?? undefined })
            : undefined}
          onDelete={() => {
            applyHistory(deleteDrawings(historyRef.current, new Set([selectedDrawing.id])));
            selectedRef.current = null;
            publishDrawingObjectSelection(id, null);
            scheduleRender();
          }}
          onSaveTemplate={openDrawingTemplates}
        />}
        {independentAxisWidth > 0 && (() => {
          const chart = chartRef.current;
          if (!chart) return null;
          const bounds = chart.chart_bounds(), dpr = bounds[4] || 1;
          const range = comparisonVisibleRange(chart);
          return <ComparisonPriceAxis bars={barsRef.current} series={comparisons.filter(item => item.priceScale === 'new-right')} range={range}
            top={bounds[1] / dpr} height={bounds[3] / dpr} zoom={comparisonScaleZoom} onZoomChange={value => { setComparisonScaleZoom(value); scheduleRender(); }} locale={locale === 'zh' ? 'zh-CN' : 'en-US'} />;
        })()}



        {templateNotice && <div role="alert" className="absolute left-2 top-2 z-30 rounded bg-white p-2 text-sm text-slate-900 shadow">{locale === 'zh' ? '请先选择一条画线。' : 'Select a drawing first.'} <button type="button" onClick={() => setTemplateNotice(false)} aria-label={locale === 'zh' ? '关闭' : 'Close'}>×</button></div>}
        {templateContext && <DrawingTemplateDialog service={templateService} tool={templateContext.tool} locale={locale} isCurrent={templateIsCurrent} onClose={() => { setTemplateContext(null); canvasRef.current?.focus(); }} />}
        {propertyEditor && <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40" onPointerDown={event => event.stopPropagation()}>
          <form role="dialog" aria-modal="true" aria-label={locale === 'zh' ? '绘图属性' : 'Drawing properties'} className="w-80 max-w-full rounded bg-white p-4 text-slate-900 shadow-xl"
            onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setPropertyEditor(null); canvasRef.current?.focus(); } }}
            onSubmit={event => {
              event.preventDefault();
              const current = historyRef.current.present.find(item => item.id === propertyEditor.id);
              if (useChartStore.getState().layoutRevision !== revisionRef.current || useChartStore.getState().charts[useChartStore.getState().activeChartIndex]?.id !== id || !current || current.locked || !supportsDrawingProperties(current)) { setPropertyEditor(null); return; }
              if (current.type === 'text_note' && (!propertyEditor.text?.trim() || propertyEditor.text.length > 160 || propertyEditor.text.split('\n').length > 4)) return;
              propertyPreviewRef.current = null;
              setPropertyEditor(null);
              applyHistory(commitDrawingProperties(historyRef.current, propertyEditor));
              canvasRef.current?.focus();
            }}>
            {propertyEditor.type === 'text_note' && <label className="block text-sm">{locale === 'zh' ? '文字' : 'Text'}<textarea required maxLength={160} value={propertyEditor.text ?? ''} onChange={e => setPropertyEditor({ ...propertyEditor, text: e.target.value })} className="block w-full rounded border p-2" /></label>}
            <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '颜色' : 'Color'}<input type="color" value={/^#[0-9a-f]{6}$/i.test(propertyEditor.color) ? propertyEditor.color : '#2962ff'} onChange={e => setPropertyEditor({ ...propertyEditor, color: e.target.value })} /></label>
            {supportsDrawingFillProperties(propertyEditor.type) && <>
              <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '填充颜色' : 'Fill color'}<input type="color" value={/^#[0-9a-f]{6}$/i.test(propertyEditor.backgroundColor ?? '') ? propertyEditor.backgroundColor! : (/^#[0-9a-f]{6}$/i.test(propertyEditor.color) ? propertyEditor.color : '#2962ff')} onChange={e => setPropertyEditor({ ...propertyEditor, backgroundColor: e.target.value })} /></label>
              <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '填充透明度' : 'Fill opacity'}<input type="range" min={0} max={100} step={1} value={Math.round((propertyEditor.backgroundOpacity ?? 0.14) * 100)} onChange={e => setPropertyEditor({ ...propertyEditor, backgroundOpacity: Number(e.target.value) / 100 })} /><span className="w-10 text-right tabular-nums">{Math.round((propertyEditor.backgroundOpacity ?? 0.14) * 100)}%</span></label>
            </>}
            {supportsDrawingLineProperties(propertyEditor.type) && <>
              <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '线宽' : 'Line width'}<select value={propertyEditor.lineWidth ?? 1.6} onChange={e => setPropertyEditor({ ...propertyEditor, lineWidth: Number(e.target.value) })}><option value={1.6}>1.6</option><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option><option value={4}>4</option></select></label>
              <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '线型' : 'Line style'}<select value={propertyEditor.lineStyle ?? 'solid'} onChange={e => setPropertyEditor({ ...propertyEditor, lineStyle: e.target.value as 'solid' | 'dashed' | 'dotted' })}><option value="solid">{locale === 'zh' ? '实线' : 'Solid'}</option><option value="dashed">{locale === 'zh' ? '虚线' : 'Dashed'}</option><option value="dotted">{locale === 'zh' ? '点线' : 'Dotted'}</option></select></label>
            </>}
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => { setPropertyEditor(null); canvasRef.current?.focus(); }}>{locale === 'zh' ? '取消' : 'Cancel'}</button><button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">{locale === 'zh' ? '应用' : 'Apply'}</button></div>
          </form>
        </div>}
        {noteEditor && <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40" onPointerDown={event => event.stopPropagation()}>
          <form role="dialog" aria-modal="true" aria-label={locale === 'zh' ? '编辑文字便笺' : 'Edit text note'}
            className="w-80 max-w-full rounded bg-white p-4 text-slate-900 shadow-xl"
            onSubmit={event => {
              event.preventDefault();
              if (useChartStore.getState().layoutRevision !== revisionRef.current) { setNoteEditor(null); return; }
              if (!noteEditor.text.trim() || noteEditor.text.length > 160 || noteEditor.text.split('\n').length > 4 || !/^#[0-9a-f]{6}$/i.test(noteEditor.color)) return;
              const updated = { ...noteEditor.drawing, text: noteEditor.text, color: noteEditor.color };
              const present = historyRef.current.present;
              if (!noteEditor.isNew && !present.some(item => item.id === updated.id && !item.locked)) { setNoteEditor(null); return; }
              applyHistory(commitDrawings(historyRef.current, noteEditor.isNew ? [...present, updated] : present.map(item => item.id === updated.id ? updated : item)));
              selectedRef.current = updated.id;
              publishDrawingObjectSelection(id, updated.id);
              setNoteEditor(null);
              scheduleRender();
              canvasRef.current?.focus();
            }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setNoteEditor(null); canvasRef.current?.focus(); } }}>
            <label className="block text-sm font-medium">{locale === 'zh' ? '文字（最多 4 行、160 字符）' : 'Text (up to 4 lines, 160 characters)'}
              <textarea autoFocus required maxLength={160} value={noteEditor.text} onChange={event => setNoteEditor({ ...noteEditor, text: event.target.value })} className="mt-2 block h-24 w-full rounded border p-2" />
            </label>
            {(!noteEditor.text.trim() || noteEditor.text.split('\n').length > 4) && <p role="alert" className="mt-1 text-xs text-red-700">{locale === 'zh' ? '请输入非空文字，最多 4 行。' : 'Enter text using at most 4 lines.'}</p>}
            <label className="mt-3 flex items-center gap-2 text-sm">{locale === 'zh' ? '颜色' : 'Color'}<input type="color" value={noteEditor.color} onChange={event => setNoteEditor({ ...noteEditor, color: event.target.value })} /></label>
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => { setNoteEditor(null); canvasRef.current?.focus(); }}>{locale === 'zh' ? '取消' : 'Cancel'}</button><button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">{locale === 'zh' ? '保存' : 'Save'}</button></div>
          </form>
        </div>}

        {paneGeometry?.dividers.map(divider => (
          <div key={divider.aboveId} role="separator" aria-orientation="horizontal" tabIndex={0}
            aria-label={locale === 'zh' ? '调整窗格高度' : 'Resize panes'}
            style={{ position: 'absolute', top: divider.bounds.y - 3, left: 0, width: divider.bounds.width, height: Math.max(10, divider.bounds.height + 6), zIndex: 15, cursor: 'row-resize', touchAction: 'none' }}
            onPointerDown={event => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); dividerDragRef.current = { id: divider.aboveId, y: event.clientY }; }}
            onPointerMove={event => {
              const drag = dividerDragRef.current; const canvas = canvasRef.current; const chart = chartRef.current;
              if (!drag || !canvas || !chart || drag.id !== divider.aboveId) return;
              const dpr = chart.chart_bounds()[4] || 1;
              const rect = { x: 0, y: 0, width: canvas.width / dpr, height: Math.max(0, canvas.height - Math.round(28 * dpr)) / dpr };
              const next = resizePaneDivider(paneLayoutStateRef.current, rect, drag.id, event.clientY - drag.y, { axisWidth: (canvas.width - chart.chart_bounds()[2]) / dpr });
              drag.y = event.clientY;
              if (next !== paneLayoutStateRef.current) { commitPaneLayout(next); scheduleRender(); }
            }}
            onPointerUp={() => { dividerDragRef.current = null; }} onPointerCancel={() => { dividerDragRef.current = null; }}
            onKeyDown={event => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              const canvas = canvasRef.current; const chart = chartRef.current; if (!canvas || !chart) return;
              event.preventDefault(); const dpr = chart.chart_bounds()[4] || 1;
              const next = resizePaneDivider(paneLayoutStateRef.current, { x: 0, y: 0, width: canvas.width / dpr, height: Math.max(0, canvas.height - Math.round(28 * dpr)) / dpr }, divider.aboveId, event.key === 'ArrowUp' ? -10 : 10);
              if (next !== paneLayoutStateRef.current) { commitPaneLayout(next); scheduleRender(); }
            }} />
        ))}

        <div className="pointer-events-none absolute inset-x-2 top-1 bottom-8 z-20 flex flex-col items-start gap-1">
          <div className="flex w-full items-start gap-1">
            {legendSettings.showMainSeries && <div data-snapshot-main-series className="min-w-0 flex-1 max-h-12 overflow-y-auto pointer-events-auto rounded bg-trading-bg px-1">
              <MainSeriesStatusLine chartId={id} symbol={symbol} interval={interval} chartType={chartType} locale={locale} />
            </div>}
            <div className="pointer-events-auto shrink-0">
              <GoToDateControl timezone={timezone} key={`${id}:${symbol}:${interval}`} adapter={adapterRef.current?.activeChart() ?? null} disabled={!isReady} locale={locale} theme={theme} />
            </div>
          </div>
          <div className="pointer-events-auto flex max-h-[40%] max-w-full flex-col items-start gap-1 overflow-auto">
            {legendSettings.showComparisons && ((priceScaleMode < 2 && comparisons.some(item => item.priceScale !== 'new-right')) || comparisons.some(item => item.priceScale === 'new-right')) && (
              <div className="max-w-full space-y-1 text-xs" aria-label={locale === 'zh' ? '比较品种' : 'Comparisons'}>
                {alignComparisonSeries(barsRef.current, replayCutoff === undefined ? comparisons : comparisons.map(item => ({ ...item, bars: getReplayBars(item.bars, interval, replayCutoff) })), comparisonRange).filter(({ id: seriesId }) => { const item = comparisons.find(value => value.id === seriesId); return item?.priceScale === 'new-right' || priceScaleMode < 2; }).map(({ legend }) => (
                  <div key={legend.id} className="flex max-w-full items-center gap-1 rounded bg-trading-bg/90 px-2 py-1 text-trading-text">
                    <span style={{ color: legend.color }}>●</span><span className="min-w-0 break-all">{legend.market.source === 'udf' ? legend.market.symbol : `${legend.market.exchange}:${legend.market.symbol}`}</span>
                    <span className="shrink-0">{legend.status === 'loading' ? (locale === 'zh' ? '加载中' : 'Loading') : legend.status === 'empty' ? (locale === 'zh' ? '无数据' : 'No data') : legend.status === 'error' ? (legend.error || 'Error') : legend.price !== null ? `${formatSymbolPrice(legend.price, legend.metadata, locale === 'zh' ? 'zh-CN' : 'en-US')} (${legend.changePercent?.toFixed(2)}%)` : '—'}</span>
                    <button type="button" aria-label={`${locale === 'zh' ? '移除' : 'Remove'} ${legend.market.symbol}`} onClick={(event) => { event.stopPropagation(); const state = useChartStore.getState(); const pane = parseRustPaneState(state.chartStates[id]); state.setChartState(id, { ...pane, comparisons: (pane.comparisons ?? []).filter(item => comparisonMarketKey(item) !== legend.id) }); }}>×</button>
                  </div>
                ))}
              </div>
            )}
            {isActive && legendSettings.showStudies && <PineIndicatorLegend containerRef={containerRef} isReady={isReady} embedded filterOverlay={paneGeometry && paneGeometry.panes.length > 1 ? true : undefined} />}
          </div>
        </div>

        <TimeAxisControls
          locale={locale}
          theme={theme}
          disabled={!isReady}
          onAction={(actionId) => executeChartAction(id, actionId)}
        />

        <button
          type="button"
          aria-label={locale === 'zh' ? '切换对数价格轴' : 'Toggle logarithmic price scale'}
          aria-pressed={priceScaleMode === 1}
          title={locale === 'zh' ? '对数价格轴' : 'Logarithmic price scale'}
          onClick={(event) => {
            event.stopPropagation();
            const chart = chartRef.current;
            if (!chart) return;
            const next = chart.get_price_scale_mode() === 1 ? 0 : 1;
            if (chart.set_price_scale_mode(next)) {
              setPriceScaleMode(next);
              saveViewport();
              scheduleRender();
            }
          }}
          className={`absolute bottom-1 right-2 z-20 rounded px-1 text-[10px] ${priceScaleMode === 1 ? 'text-trading-blue' : 'text-trading-textMuted'} bg-trading-bg/90`}
        >
          log
        </button>

        {/* Subtle engine status, sub-pane toggle, & fallback toggle pill */}
        <div
          className={`absolute bottom-8 left-2.5 z-20 flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border backdrop-blur-sm select-none ${
            theme === 'dark'
              ? 'bg-[#1e222d]/85 text-[#d1d4dc] border-[#2a2e39]'
              : 'bg-white/90 text-[#131722] border-[#e0e3eb] shadow-sm'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              initError
                ? 'bg-[#f23645]'
                : dataError
                  ? 'bg-[#ff9800]'
                : isReady
                  ? 'bg-[#089981]'
                  : 'bg-[#ff9800] animate-pulse'
            }`}
          />
          <span>Rust wgpu</span>
          {dataStatus?.source && <span>{dataStatus.source === 'mock' ? (locale === 'zh' ? '模拟行情' : 'Mock data') : dataStatus.source}</span>}
          {dataStatus?.connection === 'disconnected' && <span className="text-amber-600">{locale === 'zh' ? '服务连接断开' : 'Server disconnected'}</span>}
          {dataStatus?.connection === 'connecting' && <span>{locale === 'zh' ? '服务连接中' : 'Connecting to server'}</span>}
          {dataStatus?.connection === 'connected' && upstreamStatus?.status === 'disconnected' && <span className="text-amber-600">{locale === 'zh' ? '交易所连接断开' : 'Exchange disconnected'}</span>}
          {dataStatus?.connection === 'connected' && upstreamStatus?.status === 'connecting' && <span>{locale === 'zh' ? '交易所连接中' : 'Connecting to exchange'}</span>}
          {dataStatus?.history === 'loading' && <span>{locale === 'zh' ? '加载中' : 'Loading'}</span>}
          {dataStatus?.history === 'empty' && <span>{locale === 'zh' ? '无行情数据' : 'No data'}</span>}
          {activeTool !== 'cursor' && (
            <span className="px-1 rounded bg-[#2962ff]/20 text-[#2962ff] text-[10px] capitalize">
              {activeTool}
            </span>
          )}
          {isMagnet && (
            <span className="px-1 rounded bg-[#2962ff]/20 text-[#2962ff] text-[10px]">
              Magnet
            </span>
          )}
          {hasSubPane && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                let next = paneLayoutStateRef.current;
                const collapse = !next.panes.filter(p => p.scriptId !== null).every(p => p.collapsed);
                for (const pane of next.panes) if (pane.scriptId !== null) next = setPaneCollapsed(next, pane.id, collapse);
                commitPaneLayout(next);
                scheduleRender();
              }}
              className={`ml-0.5 px-1.5 py-0.2 rounded text-[10px] transition ${
                theme === 'dark'
                  ? 'hover:bg-[#2a2e39] text-[#787b86] hover:text-[#d1d4dc]'
                  : 'hover:bg-[#f0f3fa] text-[#6a6d78] hover:text-[#131722]'
              }`}
              title={subPaneCollapsed ? 'Show oscillator pane' : 'Collapse oscillator pane'}
            >
              {subPaneCollapsed ? 'Show Osc' : 'Hide Osc'}
            </button>
          )}
        </div>

        {dataError && !initError && (
          <div role="status" className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-2 rounded border border-amber-500/50 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">
            <span className="min-w-0 break-words">{dataError}</span>
            <button type="button" onClick={() => dataSessionRef.current?.reload()} className="shrink-0 rounded border border-amber-600 px-2 py-1">Retry</button>
          </div>
        )}

        {/* Graceful fallback banner if WebGPU/WebGL2 initialization fails */}
        {initError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div
              className={`max-w-md w-full rounded-lg border p-4 shadow-xl ${
                theme === 'dark'
                  ? 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc]'
                  : 'bg-white border-[#e0e3eb] text-[#131722]'
              }`}
            >
              <div className="text-sm font-semibold text-[#f23645] mb-1">
                Rust wgpu Chart Renderer Unavailable
              </div>
              <p className="text-xs opacity-80 mb-3 break-words">{initError}</p>
            </div>
          </div>
        )}
        <ChartContextMenu
          open={contextMenu.open}
          zone={contextMenu.zone}
          position={contextMenu.position}
          state={contextMenu.state}
          theme={theme}
          locale={locale}
          rustChart={chartRef.current}
          onAction={handleContextMenuAction}
          onClose={() => setContextMenu(prev => ({ ...prev, open: false }))}
        />
      </div>
    </div>
  );
};


