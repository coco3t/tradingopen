/**
 * Pine Study Bridge
 * Bridges PineEngine with Charting Library custom_indicators_getter,
 * manages study hot-reloading & recreation, Pine drawings (line, box, label),
 * and paper trading order/position lines on chart.
 */

import type {
  IChartingLibraryWidget,
  IChartWidgetApi,
  EntityId,
  IPositionLineAdapter,
  IOrderLineAdapter,
  CustomIndicator,
  StudyInputId,
  StudyMetaInfo,
} from 'charting_library';
import type {
  Bar,
  PineDrawingCommand,
  PineOhlcPoint,
  PineTableModel,
  PaperPosition,
  PaperOrder,
} from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';

/** Convert a Pine drawing's bar_time coordinate (Unix milliseconds) to overlay seconds. */
export function pineBarTimeToOverlaySeconds(timeMs: number): number {
  return Math.floor(barTimeToSeconds(timeMs));
}

/** Resolve a Pine label's x coordinate to overlay seconds using its declared xloc. */
export function pineCoordinateToOverlaySeconds(
  x: number,
  xloc: 'bar_time' | 'bar_index',
  bars: readonly Bar[],
): number {
  if (xloc === 'bar_time') return pineBarTimeToOverlaySeconds(x);
  if (bars.length === 0) return Math.floor(Date.now() / 1000);

  let intervalMs = 60 * 1000;
  if (bars.length >= 2) {
    intervalMs = Math.max(1000, bars[bars.length - 1].time - bars[bars.length - 2].time);
  }
  if (x >= 0 && x < bars.length) return pineBarTimeToOverlaySeconds(bars[x].time);
  if (x < 0) return pineBarTimeToOverlaySeconds(bars[0].time + x * intervalMs);

  const lastBar = bars[bars.length - 1];
  const diff = x - (bars.length - 1);
  return pineBarTimeToOverlaySeconds(lastBar.time + diff * intervalMs);
}

export interface RegisteredIndicator {
  name: string;
  metainfo: StudyMetaInfo;
  calculate?: (context: any, inputs: any) => any;
  customConstructor?: any;
}

export interface PineOverlayLabel {
  id: string;
  barIndex: number;
  time: number; // unix seconds
  price: number;
  text: string;
  color: string;
  textColor: string;
  style: string; // 'label_up' | 'label_down' | 'label_left' | 'label_right' | 'none'
  size: string;
}

export interface PineOverlayShape {
  id: string;
  scriptId?: string;
  time: number; // unix seconds
  price: number;
  shape: string; // 'circle' | 'triangle_up' | 'triangle_down' | 'arrow_up' | 'arrow_down' | 'cross' | 'xcross' | 'diamond' | 'square' | 'label_up' | 'label_down' | 'char'
  location?: 'abovebar' | 'belowbar' | 'top' | 'bottom' | 'absolute';
  color?: string;
  textColor?: string;
  text?: string;
  char?: string;
  size?: string; // 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto'
}

export interface PineOverlayLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  xloc: 'bar_index' | 'bar_time';
  extend: 'none' | 'left' | 'right' | 'both';
  color: string;
  style: 'solid' | 'dashed' | 'dotted';
  width: number;
}

export interface PineOverlayBox {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  xloc: 'bar_index' | 'bar_time';
  color?: string;
  bgcolor?: string;
  width?: number;
  style?: string; // 'solid' | 'dashed' | 'dotted'
  extend?: 'none' | 'left' | 'right' | 'both';
  text?: string;
  textColor?: string;
}

export interface PineOverlayFill {
  id: string;
  scriptId: string;
  bars: Bar[];
  color: string;
  colors?: (string | null)[];
  plot1?: string;
  plot2?: string;
  series1?: (number | null)[];
  series2?: (number | null)[];
  hlinePrice1?: number;
  hlinePrice2?: number;
}

export interface PineOverlayPayload {
  labels: PineOverlayLabel[];
  shapes?: PineOverlayShape[];
  lines?: PineOverlayLine[];
  boxes: PineOverlayBox[];
  fills: PineOverlayFill[];
  bgColors: (string | null)[];
  bars: any[];
}

export type PineOverlayLabelPayload = PineOverlayPayload;

interface PineStudyLayout {
  kind: 'overlay' | 'pane';
  lines: number;
  candles: number;
  bars: number;
}

interface PineStudySlotAssignment extends PineStudyLayout {
  scriptId: string;
  slotKey: string;
  indicatorName: string;
}

const LINE_CAPACITIES = [0, 8, 24, 64];
const OHLC_CAPACITIES = [0, 2, 8, 16];
const CANDLE_OUTPUT_SIZE = 7;
const BAR_OUTPUT_SIZE = 5;
const STUDY_KEY_INPUT = 'pine_script_key';
const STUDY_REVISION_INPUT = 'pine_revision' as StudyInputId;
const DEFAULT_PLOT_PALETTE = [
  '#2962ff',
  '#ff9800',
  '#089981',
  '#f23645',
  '#9c27b0',
  '#00bcd4',
  '#ffeb3b',
  '#e91e63',
  '#2196f3',
  '#4caf50',
  '#ff5722',
  '#607d8b',
  '#795548',
  '#3f51b5',
  '#009688',
  '#cddc39',
];

function pineStudyName({ kind, lines, candles, bars }: PineStudyLayout): string {
  return `TradingOpen Pine ${kind === 'overlay' ? 'Overlay' : 'Pane'} ${lines}-${candles}-${bars}`;
}

function pineStudyOutputSize({ lines, candles, bars }: PineStudyLayout): number {
  return lines * 2 + candles * CANDLE_OUTPUT_SIZE + bars * BAR_OUTPUT_SIZE + 1;
}

function plotPaletteColor(index: number): string {
  return DEFAULT_PLOT_PALETTE[index % DEFAULT_PLOT_PALETTE.length];
}

/**
 * Pack CSS hex/rgb/rgba color into Charting Library v29 32-bit RGBA integer:
 * r + 256*g + 65536*b + 16777216*Math.round(255*a)
 */
function colorStringToRgbaInt(colorStr: string | null | undefined, fallbackHex: string): number {
  const raw = (colorStr || fallbackHex || '#2962ff').trim();
  let r = 41;
  let g = 98;
  let b = 255;
  let a = 1;

  if (raw.startsWith('#')) {
    const hex = raw.slice(1);
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16);
      g = parseInt(hex[1] + hex[1], 16);
      b = parseInt(hex[2] + hex[2], 16);
    } else if (hex.length === 6) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
    } else if (hex.length === 8) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
      a = parseInt(hex.slice(6, 8), 16) / 255;
    }
  } else {
    const match = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (match) {
      r = Math.min(255, Math.max(0, Math.round(parseFloat(match[1]))));
      g = Math.min(255, Math.max(0, Math.round(parseFloat(match[2]))));
      b = Math.min(255, Math.max(0, Math.round(parseFloat(match[3]))));
      a = match[4] !== undefined ? Math.min(1, Math.max(0, parseFloat(match[4]))) : 1;
    }
  }

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) {
    return 41 + 256 * 98 + 65536 * 255 + 16777216 * 255;
  }
  const alphaByte = Math.round(255 * a);
  return r + 256 * g + 65536 * b + 16777216 * alphaByte;
}

export interface RustPlotLineSeries {
  values: (number | null)[];
  colors?: (string | null)[];
  color?: string;
}

export interface RustPlotHline {
  price: number;
  color?: string;
  linestyle?: string;
  linewidth?: number;
}

export interface RustStudyPlotSnapshot {
  scriptId: string;
  slotKey: string;
  kind: 'overlay' | 'pane';
  bars: Bar[];
  lineSeries: RustPlotLineSeries[];
  hlines: RustPlotHline[];
  replayEpoch?: number;
  replayCutoff?: number;
  overrides?: Record<string, any>;
}

interface PineChartSession {
  activeStudyEntityIds: Map<string, { id: EntityId; slot: PineStudySlotAssignment; chart: IChartWidgetApi; styleKey?: string }>;
  scriptSlotMap: Map<string, PineStudySlotAssignment>;
  activeDrawingShapeIdsByScript: Map<string, EntityId[]>;
  activeTablesByScript: Map<string, PineTableModel>;
  activeLabelsByScript: Map<string, PineOverlayLabel[]>;
  activeShapesByScript: Map<string, PineOverlayShape[]>;
  activeLinesByScript: Map<string, PineOverlayLine[]>;
  activeBoxesByScript: Map<string, PineOverlayBox[]>;
  activeFillsByScript: Map<string, PineOverlayFill[]>;
  activeBgColorsByScript: Map<string, (string | null)[]>;
  applyStudyLocks: Map<string, Promise<EntityId | null>>;
  lastBars: any[];
  rustPlotSnapshots: Map<string, RustStudyPlotSnapshot>;
  pinePlotTimeMap: Map<string, Map<number, number[]>>;
  activePositionLines: Map<string, IPositionLineAdapter | EntityId>;
  activeOrderLines: Map<string, IOrderLineAdapter | EntityId>;
  paperPositionRevision: number;
  paperOrderRevision: number;
}

export class PineStudyBridge {
  private widget: IChartingLibraryWidget | null = null;
  private session: PineChartSession = this.newSession();
  private root: PineStudyBridge = this;
  private boundLifetime?: { id: number };
  private nextLifetimeId = 0;
  private registeredIndicators = new Map<string, RegisteredIndicator>();

  // Drawings management (isolated per scriptId)
  private tableChangeListeners = new Map<(table: PineTableModel | null) => void, string | undefined>();
  private studyRevision = 0;
  private queuedRevisions: Array<(revision: number) => void> = [];
  private labelChangeListeners = new Map<(payload: PineOverlayLabelPayload) => void, string | undefined>();
  private plotChangeListeners = new Map<(snapshots: RustStudyPlotSnapshot[]) => void, string | undefined>();

  // Each study looks up its own output using its hidden script key input.
  private pineJs: any = null;

  // Paper trading line adapters

  // Runtime and overlay state belongs to a chart, even when two charts use the same script ID.
  private chartId = '__default__';
  private chartWidgets = new Map<string, IChartingLibraryWidget>();
  private chartLifetimes = new Map<string, { id: number }>();
  private chartSessions = new Map<string, ReturnType<PineStudyBridge['captureSession']>>();
  private chartLifecycleListeners = new Set<(chartId: string, event: 'registered' | 'released') => void>();

  /** Registration follows adapter identity, independently of focus changes. */
  subscribeChartLifecycle(listener: (chartId: string, event: 'registered' | 'released') => void): () => void {
    this.chartLifecycleListeners.add(listener);
    return () => this.chartLifecycleListeners.delete(listener);
  }

  private notifyChartLifecycle(chartId: string, event: 'registered' | 'released'): void {
    for (const listener of this.chartLifecycleListeners) listener(chartId, event);
  }

  private captureSession(): PineChartSession { return this.session; }

  private restoreSession(session: PineChartSession): void { this.session = session; }

  private newSession(): PineChartSession {
    return {
      activeStudyEntityIds: new Map(),
      scriptSlotMap: new Map(),
      activeDrawingShapeIdsByScript: new Map(),
      activeTablesByScript: new Map(),
      activeLabelsByScript: new Map(),
      activeShapesByScript: new Map(),
      activeLinesByScript: new Map(),
      activeBoxesByScript: new Map(),
      activeFillsByScript: new Map(),
      activeBgColorsByScript: new Map(),
      applyStudyLocks: new Map(),
      lastBars: [],
      rustPlotSnapshots: new Map(),
      pinePlotTimeMap: new Map(),
      activePositionLines: new Map(),
      activeOrderLines: new Map(),
      paperPositionRevision: 0,
      paperOrderRevision: 0,
    };
  }

  constructor() {
    this.registerBuiltinIndicators();
  }

  setWidget(widget: IChartingLibraryWidget | null, chartId = '__default__'): void {
    if (this.widget === widget && this.chartId === chartId) return;
    this.chartSessions.set(this.chartId, this.captureSession());
    this.widget = widget;
    this.chartId = chartId;
    this.restoreSession(this.chartSessions.get(chartId) ?? this.newSession());
    const priorWidget = this.chartWidgets.get(chartId);
    if (widget && priorWidget && priorWidget !== widget) {
      const previous = this.session;
      this.clearPaperSession(previous, priorWidget);
      this.session = {
        ...previous,
        activeStudyEntityIds: new Map(), activeDrawingShapeIdsByScript: new Map(),
        activePositionLines: new Map(), activeOrderLines: new Map(), applyStudyLocks: new Map(),
        scriptSlotMap: new Map(previous.scriptSlotMap),
        activeTablesByScript: new Map(previous.activeTablesByScript),
        activeLabelsByScript: new Map(previous.activeLabelsByScript), activeShapesByScript: new Map(previous.activeShapesByScript),
        activeLinesByScript: new Map(previous.activeLinesByScript), activeBoxesByScript: new Map(previous.activeBoxesByScript),
        activeFillsByScript: new Map(previous.activeFillsByScript), activeBgColorsByScript: new Map(previous.activeBgColorsByScript),
        rustPlotSnapshots: new Map(Array.from(previous.rustPlotSnapshots, ([id, snapshot]) => [id, { ...snapshot }])),
        pinePlotTimeMap: new Map(Array.from(previous.pinePlotTimeMap, ([key, values]) => [key, new Map(values)])),
      };
    }
    this.chartSessions.set(chartId, this.session);
    if (widget) {
      this.chartWidgets.set(chartId, widget);
      if (priorWidget !== widget) {
        this.chartLifetimes.set(chartId, { id: ++this.root.nextLifetimeId });
        this.notifyChartLifecycle(chartId, 'registered');
      }
    }
    this.notifyPlotChange();
    this.notifyLabelChange();
    this.notifyTableChange();
  }

  /** Register a chart adapter without changing the focused bridge session. */
  registerChart(chartId: string, widget: IChartingLibraryWidget): void {
    if (this.chartWidgets.get(chartId) === widget) return;
    if (this.chartId === chartId) {
      this.setWidget(widget, chartId);
      return;
    }
    // A replacement owns a fresh session; old async operations retain the old
    // maps and fail their lifetime check before they can publish.
    const previous = this.chartSessions.get(chartId);
    const previousWidget = this.chartWidgets.get(chartId);
    if (previous && previousWidget) this.clearPaperSession(previous, previousWidget);
    this.chartWidgets.set(chartId, widget);
    this.chartSessions.set(chartId, this.newSession());
    this.chartLifetimes.set(chartId, { id: ++this.root.nextLifetimeId });
    this.notifyChartLifecycle(chartId, 'registered');
  }

  /** Release a chart after its widget is disposed. */
  releaseChart(chartId: string, widget: IChartingLibraryWidget): void {
    // A disposed adapter must not release a newer adapter with the same chart ID.
    if (this.chartWidgets.get(chartId) !== widget) return;
    const session = this.chartId === chartId ? this.session : this.chartSessions.get(chartId);
    if (session) this.clearPaperSession(session, widget);
    if (this.chartId === chartId && this.widget === widget) this.setWidget(null);
    this.chartWidgets.delete(chartId);
    this.chartLifetimes.delete(chartId);
    this.chartSessions.delete(chartId);
    this.notifyChartLifecycle(chartId, 'released');
  }

  private sessionView(chartId: string, session: PineChartSession, widget: IChartingLibraryWidget | null): PineStudyBridge {
    const view: PineStudyBridge = Object.create(this.root);
    view.root = this.root;
    view.chartId = chartId;
    view.widget = widget;
    view.session = session;
    view.boundLifetime = this.root.chartLifetimes.get(chartId);
    return view;
  }

  /** Bind operations to a chart registration, independent of focus. */
  forChart(chartId: string) {
    const root = this.root;
    const widget = root.chartWidgets.get(chartId);
    const lifetime = root.chartLifetimes.get(chartId);
    const session = chartId === root.chartId ? root.session : root.chartSessions.get(chartId);
    if (!widget || !lifetime || !session) return null;
    const view = root.sessionView(chartId, session, widget);
    const valid = () => root.chartWidgets.get(chartId) === widget && root.chartLifetimes.get(chartId) === lifetime;
    const requireValid = () => { if (!valid()) throw new Error('The chart session is no longer registered.'); };
    return {
      chartId,
      isValid: valid,
      allocateStudySlot: (...args: Parameters<PineStudyBridge['allocateStudySlot']>) => { requireValid(); return view.allocateStudySlot(...args); },
      setPinePlotSeries: (...args: Parameters<PineStudyBridge['setPinePlotSeries']>) => {
        requireValid();
        if (session.scriptSlotMap.get(args[0].scriptId) !== args[0]) throw new Error('The study slot belongs to another chart session.');
        return view.setPinePlotSeries(...args);
      },
      applyStudyToChart: (scriptId: string, slot: PineStudySlotAssignment, overrides?: Record<string, any>, isRunValid: () => boolean = () => true, commitPlots?: () => void) => {
        requireValid(); return view.applyStudyToChart(scriptId, slot, overrides, () => valid() && isRunValid(), commitPlots);
      },
      syncPineDrawingsForScript: (...args: Parameters<PineStudyBridge['syncPineDrawingsForScript']>) => { requireValid(); return view.syncPineDrawingsForScript(...args); },
      removeStudyFromChart: (...args: Parameters<PineStudyBridge['removeStudyFromChart']>) => { requireValid(); return view.removeStudyFromChart(...args); },
      clearPineDrawingsForScript: (...args: Parameters<PineStudyBridge['clearPineDrawingsForScript']>) => { requireValid(); return view.clearPineDrawingsForScript(...args); },
    };
  }

  /** Remove a study from its owning session without changing focus. */
  clearStudyForChart(chartId: string, scriptId: string, releaseSlot: boolean, drawings = true): void {
    const root = this.root;
    const session = chartId === root.chartId ? root.session : root.chartSessions.get(chartId);
    if (!session) return;
    const view = root.sessionView(chartId, session, root.chartWidgets.get(chartId) ?? null);
    view.removeStudyFromChart(scriptId, releaseSlot);
    if (drawings) view.clearPineDrawingsForScript(scriptId);
  }

  getChartId(): string {
    return this.chartId;
  }

  getWidget(): IChartingLibraryWidget | null {
    return this.widget;
  }

  getStudyEntityId(chartId: string, scriptId: string): EntityId | null {
    const entities = chartId === this.chartId
      ? this.session.activeStudyEntityIds
      : this.chartSessions.get(chartId)?.activeStudyEntityIds;
    return entities?.get(scriptId)?.id ?? null;
  }

  private getActiveChart(): IChartWidgetApi | null {
    if (!this.widget) return null;
    try {
      return this.widget.activeChart();
    } catch {
      return null;
    }
  }

  /**
   * Called by Charting Library's custom_indicators_getter
   */
  getCustomIndicators(PineJS: any): readonly CustomIndicator[] {
    this.pineJs = PineJS;
    const list: CustomIndicator[] = [];

    for (const [name, def] of this.registeredIndicators.entries()) {
      list.push({
        name,
        metainfo: def.metainfo,
        constructor:
          def.customConstructor ||
          function (this: any) {
            this.init = function (context: any, inputCallback: any) {};
            this.main = function (context: any, inputCallback: any) {
              if (def.calculate) {
                return def.calculate(context, inputCallback);
              }
              // Default EMA / SMA demo fallback plot
              const close = PineJS.Std.close(context);
              return [close];
            };
          },
      });
    }

    return list;
  }

  /**
   * Register or update a custom Pine study
   */
  registerIndicator(indicator: RegisteredIndicator): void {
    this.registeredIndicators.set(indicator.name, indicator);
  }

  /**
   * Allocate or reuse a dedicated study slot for a given scriptId and kind ('overlay' | 'pane')
   */
  allocateStudySlot(scriptId: string, kind: PineStudyLayout['kind'], counts: Omit<PineStudyLayout, 'kind'>): PineStudySlotAssignment {
    const lines = LINE_CAPACITIES.find((count) => count >= counts.lines);
    const candles = OHLC_CAPACITIES.find((count) => count >= counts.candles);
    const bars = OHLC_CAPACITIES.find((count) => count >= counts.bars);
    if (lines === undefined || candles === undefined || bars === undefined) {
      throw new Error('A Pine study can render up to 64 line or horizontal plots and up to 16 series of candles or bars per type.');
    }
    const layout = { kind, lines, candles, bars };
    const indicatorName = pineStudyName(layout);
    const lifetimeId = this.boundLifetime?.id ?? this.chartLifetimes.get(this.chartId)?.id ?? 0;
    const assignment = { ...layout, scriptId, slotKey: `${indicatorName}:${lifetimeId}:${scriptId}`, indicatorName };
    const previous = this.session.scriptSlotMap.get(scriptId);
    if (previous && previous.slotKey !== assignment.slotKey && previous.slotKey !== this.session.activeStudyEntityIds.get(scriptId)?.slot.slotKey) {
      this.session.pinePlotTimeMap.delete(previous.slotKey);
    }
    this.session.scriptSlotMap.set(scriptId, assignment);
    return assignment;
  }

  releaseStudySlot(scriptId: string): void {
    const existing = this.session.scriptSlotMap.get(scriptId);
    if (existing) {
      this.session.pinePlotTimeMap.delete(existing.slotKey);
      this.session.scriptSlotMap.delete(scriptId);
    }
  }

  /**
   * Pack the values in the same order as the study's plot definitions.
   */
  setPinePlotSeries(
    slot: PineStudySlotAssignment,
    bars: Bar[],
    lineSeries: Array<{ values: (number | null)[]; colors?: (string | null)[]; color?: string }>,
    hlines: Array<{ price: number; color?: string }>,
    candleSeries: Array<{ values: (PineOhlcPoint | null)[]; colorOverride?: string }>,
    barSeries: Array<{ values: (PineOhlcPoint | null)[]; colorOverride?: string }>,
    barColors: (string | null)[] = [],
    tailFrom?: number,
    provenance?: { epoch?: number; cutoff?: number },
  ): void {
    const previous = this.session.pinePlotTimeMap.get(slot.slotKey);
    if (tailFrom !== undefined && !previous) throw new Error('Pine plot history must be restored.');
    const timeMap = tailFrom === undefined ? new Map<number, number[]>() : previous!;
    const colors = new Map<string, number>();
    const packColor = (color: string | null | undefined, fallback: string): number => {
      const key = color || fallback;
      const saved = colors.get(key);
      if (saved !== undefined) return saved;
      const packed = colorStringToRgbaInt(key, fallback);
      colors.set(key, packed);
      return packed;
    };
    const outputSize = pineStudyOutputSize(slot);
    const lineColors = lineSeries.map((series, index) => packColor(series.color, plotPaletteColor(index)));
    const hlineColors = hlines.map((hline) => packColor(hline.color, '#787B86'));
    const candleStart = slot.lines * 2;
    const barStart = candleStart + slot.candles * CANDLE_OUTPUT_SIZE;
    const writeOhlc = (output: number[], series: typeof candleSeries, index: number, start: number, isCandle: boolean) => {
      const size = isCandle ? CANDLE_OUTPUT_SIZE : BAR_OUTPUT_SIZE;
      series.forEach(({ values, colorOverride }, i) => {
        const point = values[index];
        if (!point) return;
        const offset = start + i * size;
        const body = colorOverride || point.color || '#2962ff';
        output[offset] = point.open;
        output[offset + 1] = point.high;
        output[offset + 2] = point.low;
        output[offset + 3] = point.close;
        output[offset + 4] = packColor(body, '#2962ff');
        if (isCandle) {
          output[offset + 5] = packColor(point.wickColor || body, '#2962ff');
          output[offset + 6] = packColor(point.borderColor || body, '#2962ff');
        }
      });
    };

    const start = tailFrom ?? 0;
    for (let row = start; row < bars.length; row++) {
      const i = row - start;
      const rawTime = bars[row]?.time;
      if (typeof rawTime !== 'number') continue;
      // Shared Bar.time is always milliseconds, including dates before 1973.
      const tMs = rawTime;
      const values = new Array<number>(outputSize).fill(NaN);
      for (let p = 0; p < lineSeries.length; p++) {
        const series = lineSeries[p];
        values[p] = series.values[i] ?? NaN;
        const barColor = series.colors?.[i];
        values[slot.lines + p] = barColor ? packColor(barColor, plotPaletteColor(p)) : lineColors[p];
      }
      for (let p = 0; p < hlines.length; p++) {
        values[lineSeries.length + p] = hlines[p].price;
        values[slot.lines + lineSeries.length + p] = hlineColors[p];
      }
      writeOhlc(values, candleSeries, i, candleStart, true);
      writeOhlc(values, barSeries, i, barStart, false);
      if (barColors[i]) values[outputSize - 1] = packColor(barColors[i], '#2962ff');
      timeMap.set(tMs, values);
    }
    this.session.pinePlotTimeMap.set(slot.slotKey, timeMap);

    // Maintain full snapshot for Rust Wasm overlay canvas rendering
    const scriptId = slot.scriptId;
    const existingSnap = this.session.rustPlotSnapshots.get(scriptId);
    if (tailFrom !== undefined && existingSnap && existingSnap.slotKey === slot.slotKey) {
      const nextLineSeries = lineSeries.map((series, idx) => {
        const prevValues = existingSnap.lineSeries[idx]?.values ?? [];
        const mergedValues = prevValues.slice(0, tailFrom);
        for (let k = 0; k < series.values.length; k++) {
          mergedValues[tailFrom + k] = series.values[k];
        }
        let mergedColors = existingSnap.lineSeries[idx]?.colors;
        if (series.colors) {
          const baseCols = (mergedColors ?? []).slice(0, tailFrom);
          for (let k = 0; k < series.colors.length; k++) {
            baseCols[tailFrom + k] = series.colors[k];
          }
          mergedColors = baseCols;
        }
        return { values: mergedValues, colors: mergedColors, color: series.color };
      });
      this.session.rustPlotSnapshots.set(scriptId, {
        ...existingSnap,
        bars: [...bars],
        lineSeries: nextLineSeries,
        hlines: hlines.map((h) => ({ ...h })),
        replayEpoch: provenance?.epoch,
        replayCutoff: provenance?.cutoff,
      });
    } else {
      this.session.rustPlotSnapshots.set(scriptId, {
        scriptId,
        slotKey: slot.slotKey,
        kind: slot.kind,
        bars: [...bars],
        lineSeries: lineSeries.map((s) => ({
          values: [...s.values],
          colors: s.colors ? [...s.colors] : undefined,
          color: s.color,
        })),
        hlines: hlines.map((h) => ({ ...h })),
        overrides: existingSnap?.slotKey === slot.slotKey ? existingSnap.overrides : undefined,
        replayEpoch: provenance?.epoch,
        replayCutoff: provenance?.cutoff,
      });
    }
    this.notifyPlotChange();
  }

  /**
   * Hot-reloads or recreates a study on the active chart (serialized per scriptId to prevent duplicate studies)
   */
  async applyStudyToChart(
    scriptId: string,
    slot: PineStudySlotAssignment,
    overrides?: Record<string, any>,
    isRunValid: () => boolean = () => true,
    commitPlots?: () => void,
  ): Promise<EntityId | null> {
    const widget = this.widget;
    const chartId = this.chartId;
    const session = this.captureSession();
    const lifetime = this.chartLifetimes.get(chartId);
    // Capture the adapter and maps before any await; focus is unrelated to lifetime.
    const isValid = () => !!widget && !!lifetime && this.chartWidgets.get(chartId) === widget
      && this.chartLifetimes.get(chartId) === lifetime
      && session.scriptSlotMap.get(scriptId) === slot
      && session.applyStudyLocks.get(scriptId) === nextRun
      && isRunValid();
    const prevLock = session.applyStudyLocks.get(scriptId) || Promise.resolve(null);
    const nextRun = prevLock
      .catch(() => null)
      .then(async () => {
        if (!isValid()) return null;
        let chart: IChartWidgetApi | null = null;
        try { chart = widget!.activeChart(); } catch {}
        if (!chart) throw new Error('The chart is still loading. Try adding the Pine study again.');

        const existing = session.activeStudyEntityIds.get(scriptId);
        // A failed refresh must not expose a partially committed plot snapshot.
        const oldTimeMap = session.pinePlotTimeMap.get(slot.slotKey);
        const savedTimeMap = oldTimeMap && new Map(oldTimeMap);
        const savedSnapshot = session.rustPlotSnapshots.get(scriptId);
        const restorePlots = () => {
          if (this.chartLifetimes.get(chartId) !== lifetime || session.applyStudyLocks.get(scriptId) !== nextRun) return;
          if (savedTimeMap) session.pinePlotTimeMap.set(slot.slotKey, savedTimeMap);
          else session.pinePlotTimeMap.delete(slot.slotKey);
          if (savedSnapshot) session.rustPlotSnapshots.set(scriptId, savedSnapshot);
          else session.rustPlotSnapshots.delete(scriptId);
          this.notifyPlotChangeForSession(chartId, session, lifetime);
        };
        const revision = ++this.root.studyRevision;
        const styleKey = overrides && JSON.stringify(overrides);
        if (existing?.slot.slotKey === slot.slotKey && existing.chart === chart) {
          if (!isValid()) return null;
          try {
            commitPlots?.();
            const study = chart.getStudyById(existing.id);
            if (overrides && existing.styleKey !== styleKey) study.applyOverrides(overrides);
            await this.refreshStudy(isValid, study);
            if (!isValid()) { restorePlots(); return null; }
            existing.styleKey = styleKey;
            const snap = session.rustPlotSnapshots.get(scriptId);
            if (snap) {
              snap.overrides = overrides;
              this.notifyPlotChangeForSession(chartId, session, lifetime);
            }
            return existing.id;
          } catch {
            restorePlots();
            // The user may have removed the chart entity outside the Pine editor.
          }
        }

        const entityId = await chart.createStudy(slot.indicatorName, slot.kind === 'overlay', false, {
          [STUDY_KEY_INPUT]: slot.slotKey,
          [STUDY_REVISION_INPUT]: revision,
        }, overrides);
        if (!entityId) throw new Error(`The chart could not add ${slot.indicatorName}.`);
        const removeCreated = () => {
          let reusedChart = false;
          if (this.chartLifetimes.get(chartId) !== lifetime) {
            try { reusedChart = this.chartWidgets.get(chartId)?.activeChart() === chart; } catch {}
          }
          if (!reusedChart) {
            try { chart.removeEntity(entityId); } catch {}
          }
        };
        if (!isValid()) {
          // A replacement lifetime may reuse the same underlying chart and entity IDs.
          // In that case removal could delete the replacement's entity.
          removeCreated();
          return null;
        }
        // Publish data only after creation succeeds and its owning run is still valid.
        // The caller's callback must be synchronous and validate its own focus/session.
        if (commitPlots) {
          try {
            commitPlots();
            await this.refreshStudy(isValid, chart.getStudyById(entityId));
          } catch (error) {
            restorePlots();
            removeCreated();
            throw error;
          }
          if (!isValid()) {
            restorePlots();
            removeCreated();
            return null;
          }
        }
        if (existing) {
          try {
            existing.chart.removeEntity(existing.id);
          } catch {}
          if (existing.slot.slotKey !== slot.slotKey) {
            session.pinePlotTimeMap.delete(existing.slot.slotKey);
          }
        }
        session.activeStudyEntityIds.set(scriptId, { id: entityId, slot, chart, styleKey });
        const snap = session.rustPlotSnapshots.get(scriptId);
        if (snap) {
          snap.overrides = overrides;
          this.notifyPlotChangeForSession(chartId, session, lifetime);
        }
        return entityId;
      });

    session.applyStudyLocks.set(scriptId, nextRun);
    try {
      return await nextRun;
    } catch (error) {
      if (isValid()) {
        const existing = session.activeStudyEntityIds.get(scriptId)?.slot;
        if (!existing || existing.slotKey !== slot.slotKey) {
          session.pinePlotTimeMap.delete(slot.slotKey);
          session.scriptSlotMap.delete(scriptId);
        }
        if (existing) session.scriptSlotMap.set(scriptId, existing);
      }
      throw error;
    } finally {
      if (session.applyStudyLocks.get(scriptId) === nextRun) session.applyStudyLocks.delete(scriptId);
    }
  }

  private refreshStudy(isValid: () => boolean, study: ReturnType<IChartWidgetApi['getStudyById']>): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.queuedRevisions.length) {
        queueMicrotask(() => {
          const updates = this.queuedRevisions.splice(0);
          const revision = ++this.root.studyRevision;
          for (const update of updates) update(revision);
        });
      }
      this.queuedRevisions.push(revision => {
        try {
          if (isValid()) {
            study.setInputValues([{ id: STUDY_REVISION_INPUT, value: revision }]);
          }
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  removeStudyFromChart(scriptId: string, releaseSlot: boolean = true): void {
    const session = this.session;
    const origin = this.root.sessionView(this.chartId, session, this.widget);
    session.applyStudyLocks.delete(scriptId);
    const existing = session.activeStudyEntityIds.get(scriptId);
    if (existing) {
      try {
        existing.chart.removeEntity(existing.id);
      } catch {}
      session.pinePlotTimeMap.delete(existing.slot.slotKey);
    }
    session.activeStudyEntityIds.delete(scriptId);
    if (session.rustPlotSnapshots.delete(scriptId)) {
      origin.notifyPlotChange();
    }
    if (releaseSlot) {
      origin.releaseStudySlot(scriptId);
    }
  }

  // --- Pine Drawing Sync (isolated per scriptId: lines, boxes, labels, tables, plotshapes) ---

  async syncPineDrawings(
    drawings: PineDrawingCommand[],
    bars?: any[],
    shapeSignals?: Array<{
      time: number;
      price: number;
      isUp: boolean;
      text?: string;
      color?: string;
    }>
  ): Promise<void> {
    return this.syncPineDrawingsForScript('__default__', drawings, bars, shapeSignals);
  }

  async syncPineDrawingsForScript(
    scriptId: string,
    drawings: PineDrawingCommand[],
    bars?: any[],
    shapeSignals?: Array<{
      time: number;
      price: number;
      isUp: boolean;
      text?: string;
      color?: string;
    }>,
    bgColors?: (string | null)[],
    fills?: Array<{ id: string; plot1: string; plot2: string; color: string; title?: string; transp?: number }>,
    plotsData?: Record<string, (number | null)[]>,
    hlines?: Array<{ id: string; price: number; title: string; color?: string; linewidth?: number }>
  ): Promise<void> {
    const session = this.session;
    const origin = this.root.sessionView(this.chartId, session, this.widget);
    const chart = this.getActiveChart();
    if (!chart) return;

    if (bars && bars.length > 0) {
      session.lastBars = bars;
    }

    // Clear ONLY this script's previous drawing shapes
    const prevShapes = session.activeDrawingShapeIdsByScript.get(scriptId) || [];
    for (const shapeId of prevShapes) {
      try {
        chart.removeEntity(shapeId);
      } catch {}
    }
    const nextShapeIds: EntityId[] = [];
    session.activeDrawingShapeIdsByScript.set(scriptId, nextShapeIds);

    const overlayLabels: PineOverlayLabel[] = [];
    const overlayLines: PineOverlayLine[] = [];
    const overlayBoxes: PineOverlayBox[] = [];
    const dynamicFills: Array<{ id: string; plot1: string; plot2: string; color: string; colors?: (string | null)[]; title?: string; transp?: number }> = [];
    let scriptTable: PineTableModel | null = null;

    // Render new drawings for this script
    for (const cmd of drawings) {
      try {
        if (cmd.type === 'line' && cmd.x1 !== undefined && cmd.y1 !== undefined && cmd.x2 !== undefined && cmd.y2 !== undefined) {
          if (
            !Number.isFinite(cmd.x1) ||
            !Number.isFinite(cmd.y1) ||
            !Number.isFinite(cmd.x2) ||
            !Number.isFinite(cmd.y2)
          ) {
            continue;
          }
          // Skip invalid negative bar_index endpoints from early-bar lookbacks
          if (cmd.xloc !== 'bar_time' && (cmd.x1 < 0 || cmd.x2 < 0)) {
            continue;
          }
          const rawExtend = String(cmd.extend || (cmd.raw && (cmd.raw as any).extend) || '').toLowerCase();
          let extend: 'none' | 'left' | 'right' | 'both' = 'none';
          if (rawExtend === 'both' || rawExtend === 'b') extend = 'both';
          else if (rawExtend === 'left' || rawExtend === 'l') extend = 'left';
          else if (rawExtend === 'right' || rawExtend === 'r') extend = 'right';

          overlayLines.push({
            id: `${scriptId}_${cmd.id || `line_${overlayLines.length}`}`,
            x1: cmd.x1,
            y1: cmd.y1,
            x2: cmd.x2,
            y2: cmd.y2,
            xloc: cmd.xloc || 'bar_index',
            extend,
            color: cmd.color || '#2962ff',
            style: cmd.style === 'dashed' ? 'dashed' : cmd.style === 'dotted' ? 'dotted' : 'solid',
            width: cmd.width || 1,
          });
        } else if (cmd.type === 'box' && cmd.x1 !== undefined && cmd.y1 !== undefined && cmd.x2 !== undefined && cmd.y2 !== undefined) {
          const rawExtend = String(cmd.extend || (cmd.raw && (cmd.raw as any).extend) || '').toLowerCase();
          let extend: 'none' | 'left' | 'right' | 'both' = 'none';
          if (rawExtend.includes('both')) extend = 'both';
          else if (rawExtend.includes('left')) extend = 'left';
          else if (rawExtend.includes('right')) extend = 'right';

          overlayBoxes.push({
            id: `${scriptId}_${cmd.id || `box_${overlayBoxes.length}`}`,
            x1: cmd.x1,
            y1: cmd.y1,
            x2: cmd.x2,
            y2: cmd.y2,
            xloc: cmd.xloc || 'bar_index',
            color: cmd.color || '#2962ff',
            bgcolor: cmd.bgcolor || 'rgba(41, 98, 255, 0.2)',
            width: cmd.width || 1,
            style: cmd.style || 'solid',
            extend,
            text: cmd.text || '',
            textColor: cmd.textColor || '#ffffff',
          });
        } else if (cmd.type === 'fill') {
          const raw = (cmd.raw as any) || {};
          const p1 = raw.plot1 || (cmd as any).plot1 || '';
          const p2 = raw.plot2 || (cmd as any).plot2 || '';
          const col = cmd.color || raw.color || '#2196F3';
          dynamicFills.push({
            id: cmd.id || `fill_dyn_${dynamicFills.length}`,
            plot1: p1,
            plot2: p2,
            color: col,
            colors: Array.isArray(raw.colors) ? raw.colors : undefined,
            title: raw.title,
            transp: raw.transp,
          });
        } else if (cmd.type === 'label' && (cmd.time !== undefined || cmd.x1 !== undefined) && (cmd.price !== undefined || cmd.y1 !== undefined)) {
          const rawX = (cmd.time !== undefined ? cmd.time : cmd.x1)!;
          const t = pineCoordinateToOverlaySeconds(rawX, cmd.xloc === 'bar_time' ? 'bar_time' : 'bar_index', bars ?? []);
          const p = (cmd.price !== undefined ? cmd.price : cmd.y1)!;
          const barIdx = cmd.xloc === 'bar_time' ? -1 : rawX;

          overlayLabels.push({
            id: `${scriptId}_${cmd.id || `lbl_${overlayLabels.length}`}`,
            barIndex: barIdx,
            time: t,
            price: p,
            text: cmd.text || '',
            color: cmd.bgcolor || cmd.color || '#2962ff',
            textColor: cmd.textColor || '#ffffff',
            style: cmd.style || 'label_down',
            size: cmd.size || 'normal',
          });
        } else if (cmd.type === 'table' && cmd.tableData) {
          scriptTable = cmd.tableData;
        }
      } catch (err) {
        console.warn('[PineStudyBridge] Drawing command failed:', err);
      }
    }

    if (overlayLabels.length > 0) {
      session.activeLabelsByScript.set(scriptId, overlayLabels);
    } else {
      session.activeLabelsByScript.delete(scriptId);
    }

    if (overlayLines.length > 0) {
      session.activeLinesByScript.set(scriptId, overlayLines);
    } else {
      session.activeLinesByScript.delete(scriptId);
    }

    if (overlayBoxes.length > 0) {
      session.activeBoxesByScript.set(scriptId, overlayBoxes);
    } else {
      session.activeBoxesByScript.delete(scriptId);
    }

    // Process fills: prefer runtime dynamicFills (which include per-bar dynamic colors), falling back to compiled AST fills
    const overlayFills: PineOverlayFill[] = [];
    const allFills = dynamicFills.length > 0 ? dynamicFills : (fills || []);
    if (allFills.length > 0) {
      for (const f of allFills) {
        let s1: (number | null)[] | undefined = undefined;
        let s2: (number | null)[] | undefined = undefined;
        let hp1: number | undefined = undefined;
        let hp2: number | undefined = undefined;

        // Match plotsData
        if (plotsData && plotsData[f.plot1]) {
          s1 = plotsData[f.plot1];
        }
        if (plotsData && plotsData[f.plot2]) {
          s2 = plotsData[f.plot2];
        }

        // Match hlines
        if (hlines && hlines.length > 0) {
          const h1 = hlines.find((h) => h.id === f.plot1 || h.title === f.plot1);
          if (h1) hp1 = h1.price;
          const h2 = hlines.find((h) => h.id === f.plot2 || h.title === f.plot2);
          if (h2) hp2 = h2.price;
        }

        // Unresolved dependencies must not be guessed from unrelated plots.
        if ((!s1 && hp1 === undefined) || (!s2 && hp2 === undefined)) continue;

        overlayFills.push({
          id: `${scriptId}_${f.id}`,
          scriptId,
          bars: bars || [],
          color: f.color || 'rgba(41, 98, 255, 0.2)',
          colors: (f as any).colors,
          plot1: f.plot1,
          plot2: f.plot2,
          series1: s1,
          series2: s2,
          hlinePrice1: hp1,
          hlinePrice2: hp2,
        });
      }
    }

    if (overlayFills.length > 0) {
      session.activeFillsByScript.set(scriptId, overlayFills);
    } else {
      session.activeFillsByScript.delete(scriptId);
    }

    // Process bgColors
    if (bgColors && bgColors.length > 0) {
      session.activeBgColorsByScript.set(scriptId, bgColors);
    } else {
      session.activeBgColorsByScript.delete(scriptId);
    }

    origin.notifyLabelChange();

    if (scriptTable) {
      session.activeTablesByScript.set(scriptId, scriptTable);
    } else {
      session.activeTablesByScript.delete(scriptId);
    }
    origin.notifyTableChange();

    // Render plotshape / plotchar / plotarrow signals onto 60fps canvas overlay
    const overlayShapes: PineOverlayShape[] = [];
    if (drawings && drawings.length > 0) {
      for (const cmd of drawings) {
        if (cmd.type !== 'shape' && cmd.type !== 'char' && cmd.type !== 'arrow') continue;
        const rawTime = Number(cmd.time);
        const rawPrice = Number(cmd.price);
        if (!Number.isFinite(rawTime) || !Number.isFinite(rawPrice)) continue;
        const tSec = pineBarTimeToOverlaySeconds(rawTime);
        const raw = (cmd.raw || {}) as Record<string, any>;
        overlayShapes.push({
          id: cmd.id,
          scriptId,
          time: tSec,
          price: rawPrice,
          shape: cmd.type === 'char' ? 'char' : String(raw.shape || cmd.style || 'triangle_up'),
          location: raw.location,
          color: cmd.color || '#2962ff',
          textColor: cmd.textColor,
          text: cmd.text,
          char: raw.char ? String(raw.char) : undefined,
          size: cmd.size || 'small',
        });
      }
    }
    if (overlayShapes.length === 0 && shapeSignals && shapeSignals.length > 0) {
      for (let i = 0; i < shapeSignals.length; i++) {
        const sig = shapeSignals[i] as any;
        const tSec = sig.time > 1e11 ? Math.floor(sig.time / 1000) : sig.time;
        if (!Number.isFinite(tSec) || !Number.isFinite(sig.price)) continue;
        overlayShapes.push({
          id: `${scriptId}_sig_${i}`,
          scriptId,
          time: tSec,
          price: sig.price,
          shape: sig.shape || (sig.isUp ? 'triangle_up' : 'triangle_down'),
          location: sig.location,
          color: sig.color || (sig.isUp ? '#089981' : '#f23645'),
          textColor: sig.textColor,
          text: sig.text,
          size: sig.size || 'small',
        });
      }
    }
    if (overlayShapes.length > 0) {
      session.activeShapesByScript.set(scriptId, overlayShapes);
    } else {
      session.activeShapesByScript.delete(scriptId);
    }
    origin.notifyLabelChange();
  }

  // --- Clear Drawings ---

  clearPineDrawingsForScript(scriptId: string): void {
    const session = this.session;
    const origin = this.root.sessionView(this.chartId, session, this.widget);
    const chart = this.getActiveChart();
    const prevShapes = session.activeDrawingShapeIdsByScript.get(scriptId) || [];
    if (chart) {
      for (const shapeId of prevShapes) {
        try {
          chart.removeEntity(shapeId);
        } catch {}
      }
    }
    session.activeDrawingShapeIdsByScript.delete(scriptId);
    session.activeLinesByScript.delete(scriptId);
    session.activeBoxesByScript.delete(scriptId);
    session.activeFillsByScript.delete(scriptId);
    session.activeBgColorsByScript.delete(scriptId);
    session.activeShapesByScript.delete(scriptId);

    session.activeLabelsByScript.delete(scriptId);
    origin.notifyLabelChange();
    if (session.activeTablesByScript.delete(scriptId)) {
      origin.notifyTableChange();
    }
  }

  clearPineDrawings(): void {
    const session = this.session;
    const origin = this.root.sessionView(this.chartId, session, this.widget);
    const chart = this.getActiveChart();
    if (chart) {
      for (const shapeIds of session.activeDrawingShapeIdsByScript.values()) {
        for (const shapeId of shapeIds) {
          try {
            chart.removeEntity(shapeId);
          } catch {}
        }
      }
    }
    session.activeDrawingShapeIdsByScript.clear();
    session.activeLabelsByScript.clear();
    session.activeShapesByScript.clear();
    session.activeLinesByScript.clear();
    session.activeBoxesByScript.clear();
    session.activeFillsByScript.clear();
    session.activeBgColorsByScript.clear();
    origin.notifyLabelChange();
    session.activeTablesByScript.clear();
    origin.notifyTableChange();
  }

  // --- Label Overlay Subscription (merged across all active scripts) ---

  private getMergedLabelsPayload(): PineOverlayLabelPayload {
    const mergedLabels: PineOverlayLabel[] = [];
    const mergedShapes: PineOverlayShape[] = [];
    const mergedLines: PineOverlayLine[] = [];
    const mergedBoxes: PineOverlayBox[] = [];
    const mergedFills: PineOverlayFill[] = [];
    let bars: any[] = this.session.lastBars || [];
    let bgColors: (string | null)[] = [];

    for (const labels of this.session.activeLabelsByScript.values()) {
      mergedLabels.push(...labels);
    }
    for (const shapes of this.session.activeShapesByScript.values()) {
      mergedShapes.push(...shapes);
    }
    for (const lines of this.session.activeLinesByScript.values()) {
      mergedLines.push(...lines);
    }
    for (const boxes of this.session.activeBoxesByScript.values()) {
      mergedBoxes.push(...boxes);
    }
    for (const fills of this.session.activeFillsByScript.values()) {
      mergedFills.push(...fills);
    }
    for (const cols of this.session.activeBgColorsByScript.values()) {
      if (cols.length > 0) {
        if (bgColors.length === 0) {
          bgColors = [...cols];
        } else {
          for (let i = 0; i < Math.max(bgColors.length, cols.length); i++) {
            if (cols[i]) bgColors[i] = cols[i];
          }
        }
      }
    }

    return {
      labels: mergedLabels,
      shapes: mergedShapes,
      lines: mergedLines,
      boxes: mergedBoxes,
      fills: mergedFills,
      bgColors,
      bars,
    };
  }

  private withSession<T>(chartId: string | undefined, read: (view: PineStudyBridge) => T, empty: T): T {
    const root = this.root;
    if (chartId === undefined || chartId === root.chartId) return read(root);
    const session = root.chartSessions.get(chartId);
    return session ? read(root.sessionView(chartId, session, root.chartWidgets.get(chartId) ?? null)) : empty;
  }

  subscribeLabelChanges(listener: (payload: PineOverlayLabelPayload) => void, chartId?: string): () => void {
    this.labelChangeListeners.set(listener, chartId);
    const empty: PineOverlayLabelPayload = { labels: [], shapes: [], lines: [], boxes: [], fills: [], bgColors: [], bars: [] };
    listener(this.withSession(chartId, view => view.getMergedLabelsPayload(), empty));
    return () => { this.labelChangeListeners.delete(listener); };
  }

  getPlotSnapshots(chartId?: string): RustStudyPlotSnapshot[] {
    return this.withSession(chartId, view => Array.from(view.session.rustPlotSnapshots.values()), []);
  }

  subscribePlotChanges(listener: (snapshots: RustStudyPlotSnapshot[]) => void, chartId?: string): () => void {
    this.plotChangeListeners.set(listener, chartId);
    listener(this.getPlotSnapshots(chartId));
    return () => { this.plotChangeListeners.delete(listener); };
  }

  private notifyPlotChangeForSession(chartId: string, session: ReturnType<PineStudyBridge['captureSession']>, lifetime: object | undefined): void {
    const snapshots = Array.from(session.rustPlotSnapshots.values());
    queueMicrotask(() => {
      if (!lifetime || this.chartLifetimes.get(chartId) !== lifetime) return;
      for (const [listener, target] of this.plotChangeListeners) {
        if (target === chartId || (target === undefined && this.root.chartId === chartId)) listener(snapshots);
      }
    });
  }

  private notifyPlotChange(): void {
    // Capture at mutation time so a focus switch cannot redirect a queued notification.
    const id = this.chartId;
    const snapshots = Array.from(this.session.rustPlotSnapshots.values());
    const lifetime = this.boundLifetime ?? this.chartLifetimes.get(id);
    queueMicrotask(() => {
      if (lifetime && this.chartLifetimes.get(id) !== lifetime) return;
      for (const [listener, target] of this.plotChangeListeners) {
        if (target === id || (target === undefined && this.root.chartId === id)) listener(snapshots);
      }
    });
  }

  private notifyLabelChange(): void {
    const id = this.chartId;
    const payload = this.getMergedLabelsPayload();
    const lifetime = this.boundLifetime ?? this.chartLifetimes.get(id);
    queueMicrotask(() => {
      if (lifetime && this.chartLifetimes.get(id) !== lifetime) return;
      for (const [listener, target] of this.labelChangeListeners) {
        if (target === id || (target === undefined && this.root.chartId === id)) listener(payload);
      }
    });
  }

  private getActiveTableModel(): PineTableModel | null {
    let last: PineTableModel | null = null;
    for (const tbl of this.session.activeTablesByScript.values()) last = tbl;
    return last;
  }

  getTableModel(chartId: string): PineTableModel | null {
    return this.withSession(chartId, view => view.getActiveTableModel(), null);
  }

  subscribeTableChanges(listener: (table: PineTableModel | null) => void, chartId?: string): () => void {
    this.tableChangeListeners.set(listener, chartId);
    listener(this.withSession(chartId, view => view.getActiveTableModel(), null));
    return () => { this.tableChangeListeners.delete(listener); };
  }

  private notifyTableChange(): void {
    const id = this.chartId;
    const active = this.getActiveTableModel();
    const lifetime = this.boundLifetime ?? this.chartLifetimes.get(id);
    queueMicrotask(() => {
      if (lifetime && this.chartLifetimes.get(id) !== lifetime) return;
      for (const [listener, target] of this.tableChangeListeners) {
        if (target === id || (target === undefined && this.root.chartId === id)) listener(active);
      }
    });
  }

  // --- Paper Trading Order & Position Lines ---

  private removePaperLine(chart: IChartWidgetApi | null, line: IPositionLineAdapter | IOrderLineAdapter | EntityId): void {
    try {
      if (typeof line === 'object' && line !== null && 'remove' in line) line.remove();
      else if (chart) chart.removeEntity(line as EntityId);
    } catch { /* The widget may already have been disposed. */ }
  }

  private clearPaperSession(session: PineChartSession, widget: IChartingLibraryWidget): void {
    session.paperPositionRevision++;
    session.paperOrderRevision++;
    let chart: IChartWidgetApi | null = null;
    try { chart = widget.activeChart(); } catch {}
    for (const line of session.activePositionLines.values()) this.removePaperLine(chart, line);
    for (const line of session.activeOrderLines.values()) this.removePaperLine(chart, line);
    session.activePositionLines.clear();
    session.activeOrderLines.clear();
  }

  async syncPaperPositions(positions: PaperPosition[]): Promise<void> {
    const chart = this.getActiveChart();
    if (!chart) return;
    const session = this.session, widget = this.widget, chartId = this.chartId;
    const lifetime = this.root.chartLifetimes.get(chartId);
    const revision = ++session.paperPositionRevision;
    const valid = () => session.paperPositionRevision === revision &&
      this.root.chartWidgets.get(chartId) === widget && this.root.chartLifetimes.get(chartId) === lifetime;
    for (const line of session.activePositionLines.values()) this.removePaperLine(chart, line);
    session.activePositionLines.clear();

    // Resolve duplicates before filtering so the most recent state wins.
    for (const pos of new Map(positions.map(pos => [pos.id, pos])).values()) {
      if (!valid()) return;
      if (pos.size === 0) continue;
      let line: IPositionLineAdapter | EntityId | undefined;
      try {
        if (typeof chart.createPositionLine === 'function') {
          line = await chart.createPositionLine();
          if (!valid()) { this.removePaperLine(chart, line); return; }
          const isLong = pos.side === 'long';
          line.setPrice(pos.entryPrice)
            .setText(`${pos.symbol} ${pos.side.toUpperCase()} @ ${pos.entryPrice}`)
            .setQuantity(String(pos.size))
            .setLineColor(isLong ? '#089981' : '#f23645')
            .setBodyBorderColor(isLong ? '#089981' : '#f23645')
            .setBodyBackgroundColor(isLong ? 'rgba(8, 153, 129, 0.2)' : 'rgba(242, 54, 69, 0.2)');
        } else {
          line = await chart.createShape(
            { time: Math.floor(Date.now() / 1000), price: pos.entryPrice },
            { shape: 'horizontal_line', text: `POS: ${pos.side.toUpperCase()} ${pos.size} @ ${pos.entryPrice}`,
              overrides: { linecolor: pos.side === 'long' ? '#089981' : '#f23645', linewidth: 2 } }
          );
        }
        if (line != null) {
          if (!valid()) { this.removePaperLine(chart, line); return; }
          session.activePositionLines.set(pos.id, line);
        }
      } catch (err) {
        if (line != null) this.removePaperLine(chart, line);
        console.warn('[PineStudyBridge] Position line creation failed:', err);
      }
    }
  }

  async syncPaperOrders(orders: PaperOrder[]): Promise<void> {
    const chart = this.getActiveChart();
    if (!chart) return;
    const session = this.session, widget = this.widget, chartId = this.chartId;
    const lifetime = this.root.chartLifetimes.get(chartId);
    const revision = ++session.paperOrderRevision;
    const valid = () => session.paperOrderRevision === revision &&
      this.root.chartWidgets.get(chartId) === widget && this.root.chartLifetimes.get(chartId) === lifetime;
    for (const line of session.activeOrderLines.values()) this.removePaperLine(chart, line);
    session.activeOrderLines.clear();

    for (const ord of new Map(orders.map(ord => [ord.id, ord])).values()) {
      if (!valid()) return;
      if (ord.status !== 'pending' || !ord.price) continue;
      let line: IOrderLineAdapter | EntityId | undefined;
      try {
        if (typeof chart.createOrderLine === 'function') {
          line = await chart.createOrderLine();
          if (!valid()) { this.removePaperLine(chart, line); return; }
          const isBuy = ord.side === 'buy';
          line.setPrice(ord.price).setText(`${ord.side.toUpperCase()} ${ord.type.toUpperCase()}`)
            .setQuantity(String(ord.quantity)).setLineColor(isBuy ? '#2962ff' : '#f23645').setLineStyle(1);
        } else {
          line = await chart.createShape(
            { time: Math.floor(Date.now() / 1000), price: ord.price },
            { shape: 'horizontal_line', text: `ORD: ${ord.side.toUpperCase()} ${ord.type.toUpperCase()} ${ord.quantity}`,
              overrides: { linecolor: ord.side === 'buy' ? '#2962ff' : '#f23645', linestyle: 1 } }
          );
        }
        if (line != null) {
          if (!valid()) { this.removePaperLine(chart, line); return; }
          session.activeOrderLines.set(ord.id, line);
        }
      } catch (err) {
        if (line != null) this.removePaperLine(chart, line);
        console.warn('[PineStudyBridge] Order line creation failed:', err);
      }
    }
  }

  /**
   * Register default built-in indicators available to Charting Library
   */
  private registerBuiltinIndicators(): void {
    const createPineStudy = (layout: PineStudyLayout) => {
      const { kind, lines, candles, bars } = layout;
      const name = pineStudyName(layout);
      const empty = new Array<number>(pineStudyOutputSize(layout)).fill(NaN);
      const linePlots = Array.from({ length: lines }, (_, i) => ({
        id: `plot_${i}`,
        type: 'line',
      }));
      const colorerPlots = Array.from({ length: lines }, (_, i) => ({
        id: `plot_${i}_color`,
        type: 'colorer',
        target: `plot_${i}`,
      }));
      const plots: { id: string; type: string; target?: string }[] = [...linePlots, ...colorerPlots];
      const styles: Record<string, any> = {};
      const defaultStyles: Record<string, any> = {};
      for (let i = 0; i < lines; i++) {
        styles[`plot_${i}`] = {
          title: `Plot ${i + 1}`,
          histogramBase: 0,
          joinPoints: true,
        };
        defaultStyles[`plot_${i}`] = {
          color: plotPaletteColor(i),
          linewidth: 2,
          linestyle: 0,
          plottype: 0,
          trackPrice: false,
          transparency: 0,
        };
      }

      const ohlcPlots: Record<string, any> = {};
      const defaultOhlcPlots: Record<string, any> = {};
      const addOhlcPlots = (count: number, candle: boolean) => {
        for (let i = 0; i < count; i++) {
          const target = `${candle ? 'candles' : 'bars'}_${i}`;
          ohlcPlots[target] = { title: `${candle ? 'Candles' : 'Bars'} ${i + 1}` };
          defaultOhlcPlots[target] = {
            plottype: candle ? 'ohlc_candles' : 'ohlc_bars',
            color: '#2962ff',
            display: 15,
            ...(candle ? { drawWick: true, drawBorder: true, wickColor: '#2962ff', borderColor: '#2962ff' } : {}),
          };
          const fields = ['open', 'high', 'low', 'close'];
          for (const field of fields) plots.push({ id: `${target}_${field}`, type: `ohlc_${field}`, target });
          plots.push({ id: `${target}_color`, type: 'ohlc_colorer', target });
          if (candle) {
            plots.push({ id: `${target}_wick`, type: 'wick_colorer', target });
            plots.push({ id: `${target}_border`, type: 'border_colorer', target });
          }
        }
      };
      addOhlcPlots(candles, true);
      addOhlcPlots(bars, false);
      plots.push({ id: 'main_bar_color', type: 'bar_colorer' });

      this.registerIndicator({
        name,
        metainfo: {
          _metainfoVersion: 53,
          id: `TradingOpenPine_${kind}_${lines}_${candles}_${bars}@tv-basicstudies-1`,
          name,
          description: name,
          shortDescription: name,
          is_price_study: kind === 'overlay',
          isCustomIndicator: true,
          is_hidden_study: true,
          isRGB: true,
          format: { type: 'price', precision: 2 },
          plots,
          styles,
          ohlcPlots,
          defaults: {
            styles: defaultStyles,
            ohlcPlots: defaultOhlcPlots,
            inputs: { [STUDY_KEY_INPUT]: '', [STUDY_REVISION_INPUT]: 0 },
            precision: 2,
          },
          inputs: [
            { id: STUDY_KEY_INPUT, name: 'Script key', type: 'text', defval: '', isHidden: true },
            { id: STUDY_REVISION_INPUT, name: 'Revision', type: 'integer', defval: 0, isHidden: true },
          ],
        } as any,
        calculate: (context: any, input: (index: number) => string) => {
          const key = input(0);
          const timeMap = this.root.session.pinePlotTimeMap.get(key)
            ?? Array.from(this.root.chartSessions.values()).map(session => session.pinePlotTimeMap.get(key)).find(Boolean);
          if (!timeMap || timeMap.size === 0 || !this.pineJs?.Std?.time) {
            return empty;
          }
          const t = this.pineJs.Std.time(context);
          if (typeof t !== 'number' || Number.isNaN(t)) {
            return empty;
          }
          return (
            timeMap.get(t) ||
            timeMap.get(t * 1000) ||
            empty
          );
        },
      });
    };

    for (const kind of ['overlay', 'pane'] as const) {
      for (const lines of LINE_CAPACITIES) {
        for (const candles of OHLC_CAPACITIES) {
          for (const bars of OHLC_CAPACITIES) createPineStudy({ kind, lines, candles, bars });
        }
      }
    }

    // 1. Dual EMA Ribbon
    this.registerIndicator({
      name: 'TradingOpen Dual EMA',
      metainfo: {
        _metainfoVersion: 53,
        id: 'TradingOpenDualEMA@tv-basicstudies-1',
        name: 'TradingOpen Dual EMA',
        description: 'TradingOpen Fast and Slow EMA',
        shortDescription: 'Dual EMA',
        is_price_study: true,
        isCustomIndicator: true,
        format: { type: 'price', precision: 2 },
        plots: [
          { id: 'plot_0', type: 'line' },
          { id: 'plot_1', type: 'line' },
        ],
        styles: {
          plot_0: { title: 'EMA Fast (9)' },
          plot_1: { title: 'EMA Slow (21)' },
        },
        defaults: {
          styles: {
            plot_0: { color: '#2962ff', linewidth: 2 },
            plot_1: { color: '#ff9800', linewidth: 2 },
          },
          inputs: { in_0: 9, in_1: 21 },
        },
        inputs: [
          { id: 'in_0', name: 'Fast Length', type: 'integer', defval: 9, min: 1, max: 200 },
          { id: 'in_1', name: 'Slow Length', type: 'integer', defval: 21, min: 1, max: 200 },
        ],
      } as any,
      calculate: (context: any, inputCallback: any) => {
        const fastLen = inputCallback(0);
        const slowLen = inputCallback(1);
        const fast = (window as any).PineJS?.Std?.ema(context.new_var(context.fn.close()), fastLen, context) || 0;
        const slow = (window as any).PineJS?.Std?.ema(context.new_var(context.fn.close()), slowLen, context) || 0;
        return [fast, slow];
      },
    });

    // 2. SuperTrend Oscillator
    this.registerIndicator({
      name: 'TradingOpen SuperTrend',
      metainfo: {
        _metainfoVersion: 53,
        id: 'TradingOpenSuperTrend@tv-basicstudies-1',
        name: 'TradingOpen SuperTrend',
        description: 'TradingOpen SuperTrend Indicator',
        shortDescription: 'SuperTrend',
        is_price_study: true,
        isCustomIndicator: true,
        format: { type: 'price', precision: 2 },
        plots: [{ id: 'plot_0', type: 'line' }],
        styles: {
          plot_0: { title: 'SuperTrend' },
        },
        defaults: {
          styles: {
            plot_0: { color: '#089981', linewidth: 2 },
          },
          inputs: { in_0: 10, in_1: 3 },
        },
        inputs: [
          { id: 'in_0', name: 'ATR Period', type: 'integer', defval: 10 },
          { id: 'in_1', name: 'Multiplier', type: 'float', defval: 3 },
        ],
      } as any,
    });
  }
}

export const pineStudyBridge = new PineStudyBridge();
