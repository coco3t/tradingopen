/**
 * Open-source TypeScript interface declarations for the Rust chart widget adapter,
 * Pine study bridge, and datafeed contracts.
 */

export type ResolutionString = string;
export type EntityId = string;
export type StudyInputValue = string | number | boolean;
export type StudyOverrides = Record<string, string | number | boolean>;

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface LibrarySymbolInfo {
  name: string;
  ticker?: string;
  full_name?: string;
  description: string;
  type: string;
  session: string;
  exchange: string;
  listed_exchange: string;
  timezone: string;
  minmov: number;
  pricescale: number;
  fractional?: boolean;
  minmove2?: number;
  variable_tick_size?: string;
  has_intraday?: boolean;
  supported_resolutions?: ResolutionString[];
  has_daily?: boolean;
  has_weekly_and_monthly?: boolean;
  currency_code?: string;
  unit_id?: string;
  data_status?: string;
  format?: string;
  has_empty_bars?: boolean;
  [key: string]: any;
}

export interface SearchSymbolResultItem {
  symbol: string;
  full_name?: string;
  description: string;
  exchange: string;
  ticker?: string;
  type: string;
}

export interface DatafeedConfiguration {
  supported_resolutions?: ResolutionString[];
  exchanges?: Array<{ value: string; name: string; desc: string }>;
  symbols_types?: Array<{ name: string; value: string }>;
  supports_marks?: boolean;
  supports_timescale_marks?: boolean;
  supports_time?: boolean;
}

export interface PeriodParams {
  from: number;
  to: number;
  countBack?: number;
  firstDataRequest?: boolean;
}

export interface HistoryMetadata {
  noData?: boolean;
  nextTime?: number | null;
}

export type SubscribeBarsCallback = (bar: Bar) => void;
export type ResolveCallback = (symbolInfo: LibrarySymbolInfo) => void;
export type ErrorCallback = (reason: string) => void;
export type DatafeedErrorCallback = ErrorCallback;
export type HistoryCallback = (bars: Bar[], meta?: HistoryMetadata) => void;
export type SearchSymbolsCallback = (items: SearchSymbolResultItem[]) => void;
export type OnReadyCallback = (configuration: DatafeedConfiguration) => void;
export type GetMarksCallback<T> = (marks: T[]) => void;
export type ServerTimeCallback = (serverTime: number) => void;
export type SymbolResolveExtension = Record<string, any>;

export interface QuoteData {
  s: 'ok' | 'error';
  n: string;
  v: Record<string, any>;
}
export type QuotesCallback = (data: QuoteData[]) => void;
export type QuotesErrorCallback = (reason: string) => void;

export interface Mark {
  id: string | number;
  time: number;
  color: any;
  text: string;
  label: string;
  labelFontColor: string;
  minSize: number;
}

export interface TimescaleMark {
  id: string | number;
  time: number;
  color: string;
  label: string;
  tooltip: string[];
}

export interface IExternalDatafeed {
  onReady(callback: OnReadyCallback): void;
}

export interface IDatafeedQuotesApi {
  getQuotes(symbols: string[], onDataCallback: QuotesCallback, onErrorCallback: QuotesErrorCallback): void;
  subscribeQuotes(symbols: string[], fastSymbols: string[], onRealtimeCallback: QuotesCallback, listenerGUID: string): void;
  unsubscribeQuotes(listenerGUID: string): void;
}

export interface IDatafeedChartApi {
  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback,
  ): void;
  resolveSymbol(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: ErrorCallback,
    extension?: SymbolResolveExtension,
  ): void;
  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: ErrorCallback,
  ): void;
  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeededCallback: () => void,
  ): void;
  unsubscribeBars(listenerGuid: string): void;
  getMarks?(
    symbolInfo: LibrarySymbolInfo,
    from: number,
    to: number,
    onDataCallback: GetMarksCallback<Mark>,
    resolution: ResolutionString,
  ): void;
  getTimescaleMarks?(
    symbolInfo: LibrarySymbolInfo,
    from: number,
    to: number,
    onDataCallback: GetMarksCallback<TimescaleMark>,
    resolution: ResolutionString,
  ): void;
  getServerTime?(callback: ServerTimeCallback): void;
}

export interface IBasicDataFeed extends IExternalDatafeed, IDatafeedChartApi {}

export type ColorGradient = any;
export type CustomThemeColors = Record<string, any>;
export interface CustomThemes {
  light: CustomThemeColors;
  dark: CustomThemeColors;
}
export interface ChartData {
  id?: string | number;
  name: string;
  symbol: string;
  resolution: ResolutionString;
  content: string;
  timestamp?: number;
}
export interface ChartMetaInfo {
  id: string | number;
  name: string;
  symbol: string;
  resolution: ResolutionString;
  timestamp: number;
}
export interface StudyTemplateData {
  name: string;
  content: string;
}
export interface StudyTemplateMetaInfo {
  name: string;
}
export interface ChartTemplate {
  content?: ChartTemplateContent;
}
export interface ChartTemplateContent {
  [key: string]: any;
}
export interface LineToolsAndGroupsState {
  [key: string]: any;
}
export type LineToolsAndGroupsLoadRequestType = string;
export interface LineToolsAndGroupsLoadRequestContext {
  [key: string]: any;
}
export interface IExternalSaveLoadAdapter {
  getAllCharts(): Promise<ChartMetaInfo[]>;
  removeChart(id: string | number): Promise<void>;
  saveChart(chartData: ChartData): Promise<string | number>;
  getChartContent(chartId: string | number): Promise<string>;
  getAllStudyTemplates(): Promise<StudyTemplateMetaInfo[]>;
  removeStudyTemplate(studyTemplateInfo: StudyTemplateMetaInfo): Promise<void>;
  saveStudyTemplate(studyTemplateData: StudyTemplateData): Promise<void>;
  getStudyTemplateContent(studyTemplateInfo: StudyTemplateMetaInfo): Promise<string>;
  getDrawingTemplates?(toolName: string): Promise<string[]>;
  loadDrawingTemplate?(toolName: string, templateName: string): Promise<string>;
  removeDrawingTemplate?(toolName: string, templateName: string): Promise<void>;
  saveDrawingTemplate?(toolName: string, templateName: string, content: string): Promise<void>;
  getAllChartTemplates?(): Promise<string[]>;
  getChartTemplateContent?(templateName: string): Promise<ChartTemplate>;
  saveChartTemplate?(newName: string, theme: ChartTemplateContent): Promise<void>;
  removeChartTemplate?(templateName: string): Promise<void>;
  saveLineToolsAndGroups?(layoutId: string, chartId: string | number, state: LineToolsAndGroupsState): Promise<void>;
  loadLineToolsAndGroups?(layoutId: string | undefined, chartId: string | number, requestType: LineToolsAndGroupsLoadRequestType, requestContext: LineToolsAndGroupsLoadRequestContext): Promise<Partial<LineToolsAndGroupsState> | null>;
}
export interface ExportDataOptions {
  from?: number;
  to?: number;
  includeTime?: boolean;
  includeSeries?: boolean;
  includedStudies?: string[] | 'all';
  includeOffsetStudyValues?: boolean;
  includeHiddenStudies?: boolean;
  includeOHLCValuesForSingleValuePlots?: boolean;
  includeUserTime?: boolean;
  includeDisplayedValues?: boolean;
}
export interface ExportedData {
  schema: Array<{ type: string; [key: string]: any }>;
  data: Array<Float64Array | number[]>;
  displayedData?: string[][];
}
export type IPositionLineAdapter = any;
export type IOrderLineAdapter = any;
export type CustomIndicator = Record<string, any>;
export type StudyInputId = string;
export type StudyMetaInfo = Record<string, any>;
export interface ICustomThemesApi {
  [key: string]: any;
}

export interface IWatchedValueReadonly<T> {
  value(): T;
  subscribe(callback: (value: T) => void, options?: { once?: boolean; callWithLast?: boolean }): void;
  unsubscribe(callback?: (value: T) => void): void;
}

export interface IWatchedValue<T> extends IWatchedValueReadonly<T> {
  setValue(value: T, forceUpdate?: boolean): void;
}

export interface StudyOrSignalInfo {
  id: EntityId;
  name: string;
}

export interface IChartWidgetApi {
  chartType(): number;
  setChartType(style: number): void;
  getVisibleRange(): any;
  setVisibleRange(range: any): Promise<void>;
  [key: string]: any;
}

export interface IChartingLibraryWidget {
  activeChart(): IChartWidgetApi;
  onChartReady(callback: () => void): void;
  subscribe(event: string, callback: (...args: any[]) => void): void;
  unsubscribe(event: string, callback: (...args: any[]) => void): void;
  applyOverrides(overrides: Record<string, any>): void;
  changeTheme(themeName: 'light' | 'dark'): Promise<void> | void;
  customThemes?(): ICustomThemesApi;
  save(callback: (state: any) => void): void;
  load(state: any): void;
  remove(): void;
  [key: string]: any;
}
