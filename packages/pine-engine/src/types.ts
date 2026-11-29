/**
 * TradingOpen Pine Engine Types & Contracts
 * Re-exports and extends @tradingopen/shared types
 */

export type {
  Bar,
  ExchangeId,
  ResolutionString,
  SymbolMeta,
  TickerQuote,
} from '@tradingopen/shared';

export type {
  PineDiagnostic,
  PineInputType,
  PineInputDef,
  PinePlotType,
  PinePlotDef,
  PineTableCell,
  PineTableModel,
  PineDrawingCommand,
  PineLogEntry,
  PineAlertEvent,
  StrategyTrade,
  StrategyEquityPoint,
  StrategyMetrics,
  StrategyReport,
  StudyMetaInfo,
  StudyMetaInfoPlot,
  StudyMetaInfoStyle,
  StudyMetaInfoDefaultStyle,
  StudyMetaInfoInput,
  StudyMetaInfoBand,
  StudyMetaInfoFilledArea,
} from '@tradingopen/shared';

import type {
  Bar,
  ExchangeId,
  PineDiagnostic,
  PineInputDef,
  PineOhlcPoint,
  PinePlotDef,
  PineDrawingCommand,
  PineTableModel,
  PineLogEntry,
  PineAlertEvent,
  StrategyReport,
  StudyMetaInfo,
} from '@tradingopen/shared';

export interface PineHlineDef {
  id: string;
  price: number;
  title: string;
  color?: string;
  linestyle?: string;
  linewidth?: number;
  display?: number;
}

export interface PineFillDef {
  id: string;
  plot1: string;
  plot2: string;
  color: string;
  title?: string;
  transp?: number;
}

export interface PineLineDrawing {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  xloc: 'bar_index' | 'bar_time';
  extend?: string;
  color: string;
  style: string;
  width: number;
}

export interface PineLabelDrawing {
  id: string;
  x: number;
  y: number;
  xloc: 'bar_index' | 'bar_time';
  text: string;
  color: string;
  textcolor: string;
  style: string;
  size: string;
  textalign: string;
  tooltip: string;
}

export interface PineBoxDrawing {
  id: string;
  top_left_x: number;
  top_left_y: number;
  bottom_right_x: number;
  bottom_right_y: number;
  xloc: 'bar_index' | 'bar_time';
  border_color: string;
  border_width: number;
  border_style: string;
  bgcolor: string;
  text?: string;
  text_color?: string;
  text_size?: string;
  text_halign?: string;
  text_valign?: string;
}

export interface PinePlotStyleMeta {
  id: string;
  title: string;
  type: string;
  defaultColor: string;
  defaultWidth: number;
  visible: boolean;
  transparency?: number;
}

export interface PineStyleOverride {
  visible?: boolean;
  color?: string;
  linewidth?: number;
  transparency?: number;
}

export type PineStyleOverrides = Record<string, PineStyleOverride>;

export interface PineMarketRequest {
  symbol: string;
  exchange: ExchangeId;
  timeframe: string;
  from?: number;
  to?: number;
  countBack?: number;
  signal?: AbortSignal;
}

/** A normalized secondary series accessed during one execution. The chart session
 * supplies the source identity; this value alone is not a global subscription key. */
export interface PineMarketDependency {
  exchange: string;
  symbol: string;
  timeframe: string;
}

/** Metadata resolved by the chart feed. Missing fields remain unavailable. */
export interface PineSymbolInfo {
  name?: string; ticker?: string; exchange?: string; description?: string; type?: string;
  timezone?: string; session?: string; currency?: string; basecurrency?: string;
  minmove?: number; pricescale?: number; pointvalue?: number;
}

export interface PineRuntimeOptions {
  inputs?: Record<string, any>;
  symbol?: string;
  exchange?: ExchangeId;
  timeframe?: string;
  /** Latest visible close boundary. Secondary series cannot read later candles. */
  endTime?: number;
  /** External chart source: never route secondary requests to the crypto market API. */
  externalMarket?: boolean;
  symbolInfo?: PineSymbolInfo;
  loadBars?: (request: PineMarketRequest) => Promise<Bar[]>;
  /** Explicitly trusted chart feed loader; never falls back to the crypto loader. */
  externalLoadBars?: (request: PineMarketRequest) => Promise<Bar[]>;
  /** Receives each distinct secondary series accessed by this market context.
   * This is tentative discovery, including failed requests; callers must commit it
   * only when the enclosing study execution succeeds and is still current. */
  onSecondaryDependency?: (dependency: PineMarketDependency) => void;
  styleOverrides?: PineStyleOverrides;
}

export interface CompiledPineProgram {
  version: 4 | 5 | 6;
  type: 'indicator' | 'strategy' | 'library';
  name: string;
  shortName: string;
  overlay: boolean;
  metaInfo: StudyMetaInfo;
  metainfoHash: string;
  inputs: PineInputDef[];
  plots: PinePlotDef[];
  plotStyles?: Record<string, PinePlotStyleMeta>;
  hlines: PineHlineDef[];
  fills: PineFillDef[];
  diagnostics: PineDiagnostic[];
  program?: any;
  analysis?: any;
}

export type PineCompilationResult = CompiledPineProgram;

export interface PineExecutionResult {
  metaInfo: StudyMetaInfo;
  metainfoHash: string;
  plotsData: Record<string, (number | null)[]>;
  plotStyles?: Record<string, PinePlotStyleMeta>;
  plotColorsData?: Record<string, (string | null)[]>;
  ohlcPlotsData?: Record<string, (PineOhlcPoint | null)[]>;
  barColors?: (string | null)[];
  bgColors?: (string | null)[];
  plotsMeta?: PinePlotDef[];
  hlines?: PineHlineDef[];
  drawings: {
    lines: PineLineDrawing[];
    labels: PineLabelDrawing[];
    boxes: PineBoxDrawing[];
    tables: PineTableModel[];
    commands: PineDrawingCommand[];
  };
  logs: PineLogEntry[];
  alerts: PineAlertEvent[];
  strategyReport?: StrategyReport;
}
