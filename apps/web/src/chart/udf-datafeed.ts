import type { IDatafeedChartApi, IDatafeedQuotesApi, IExternalDatafeed, QuotesCallback, QuotesErrorCallback, DatafeedConfiguration, SearchSymbolsCallback, ResolveCallback, DatafeedErrorCallback, PeriodParams, HistoryCallback, SubscribeBarsCallback, LibrarySymbolInfo, ResolutionString, SymbolResolveExtension, GetMarksCallback, Mark, TimescaleMark, ServerTimeCallback } from 'datafeed-api';
import { UdfClient, type UdfLimitedHistory, type UdfPeriod } from './udf-client';
import { UdfBarPoller } from './udf-bar-poller';
import { UdfQuotePoller } from './udf-quote-poller';
import { udfSourceId } from './udf-source-id';
import { UdfServerClock } from './udf-server-clock';
import type { UdfPollStatus } from './udf-bar-poller';

export interface UdfDatafeedOptions {
  url: string;
  fetcher?: typeof fetch;
  requestTimeoutMs?: number;
  pollingIntervalMs?: number;
  limitedHistory?: UdfLimitedHistory;
  symbolGroups?: string[];
  fastQuotesIntervalMs?: number;
  quotesIntervalMs?: number;
  /** Diagnostics for operations whose chart callback has no error channel. */
  onError?: (error: Error) => void;
}

/** Inject as the chart datafeed via `new UdfDatafeed({ url })`; no endpoint is enabled by default. */
export class UdfDatafeed implements IExternalDatafeed, IDatafeedChartApi, IDatafeedQuotesApi {
  /** `HistoryMetadata.nextTime` follows IDatafeedChartApi and is milliseconds. */
  readonly historyNextTimeUnit = 'milliseconds' as const;
  /** Stable opaque identity for saved comparisons; the endpoint itself is not persisted. */
  readonly comparisonSourceId: string;
  private readonly client: UdfClient;
  private readonly poller: UdfBarPoller;
  private readonly quotePoller: UdfQuotePoller;
  private readonly pending = new Set<AbortController>();
  private readonly clocks = new Set<UdfServerClock>();
  private disposed = false;
  private readonly onError?: (error: Error) => void;

  constructor(options: UdfDatafeedOptions) {
    if (!options.url.trim()) throw new Error('UDF URL is required');
    this.comparisonSourceId = udfSourceId(options.url);
    const timeout = options.requestTimeoutMs ?? 15_000;
    if (!Number.isFinite(timeout) || timeout <= 0) throw new Error('Invalid UDF request timeout');
    this.onError = options.onError;
    const fetcher = options.fetcher ?? fetch;
    const transport: typeof fetch = async (input, init) => {
      if (this.disposed) throw new Error('UDF datafeed is disposed');
      const controller = new AbortController();
      this.pending.add(controller);
      const abort = () => controller.abort();
      init?.signal?.addEventListener('abort', abort, { once: true });
      if (init?.signal?.aborted) controller.abort();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          fetcher(input, { ...init, signal: controller.signal }).then(async (response) => {
            const body = await response.text();
            return new Response(response.status === 204 || response.status === 205 || response.status === 304 ? null : body, { status: response.status, statusText: response.statusText, headers: response.headers });
          }),
          new Promise<never>((_, reject) => {
            if (controller.signal.aborted) reject(new Error('UDF request aborted'));
            else controller.signal.addEventListener('abort', () => reject(new Error('UDF request aborted')), { once: true });
          }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new Error('UDF request timed out')); controller.abort(); }, timeout); }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        init?.signal?.removeEventListener('abort', abort);
        this.pending.delete(controller);
      }
    };
    this.client = new UdfClient(options.url, transport, options.limitedHistory, options.symbolGroups);
    this.poller = new UdfBarPoller(this.client, options.pollingIntervalMs);
    this.quotePoller = new UdfQuotePoller(this.client, (error) => this.report(error), options.fastQuotesIntervalMs, options.quotesIntervalMs);
  }

  private report(error: unknown): void { this.onError?.(error instanceof Error ? error : new Error(String(error))); }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }

  onReady(callback: (config: DatafeedConfiguration) => void): void {
    void this.client.configuration().then((config) => {
      if (this.disposed) return;
      if (!config.supports_search && !config.supports_group_request) this.report(new Error('UDF configuration supports neither search nor group requests'));
      callback({ ...config, supports_search: Boolean(config.supports_search), supports_group_request: Boolean(config.supports_group_request),
        supports_marks: config.supports_marks === true, supports_timescale_marks: config.supports_timescale_marks === true, supports_time: config.supports_time === true } as DatafeedConfiguration);
    }).catch((error) => {
      if (this.disposed) return;
      this.report(error);
      callback({ supported_resolutions: [], supports_search: false, supports_group_request: false, supports_marks: false, supports_timescale_marks: false, supports_time: false } as DatafeedConfiguration);
    });
  }

  getServerTime(callback: ServerTimeCallback): void {
    void this.client.configuration().then((config) => {
      if (this.disposed || config.supports_time !== true) return;
      return this.client.serverTime().then((time) => { if (!this.disposed) callback(time); });
    }).catch((error) => { if (!this.disposed) this.report(error); });
  }

  /** Independent, explicitly refreshed server-time samples. No local-time extrapolation. */
  createServerClock(maxAgeMs: number): UdfServerClock {
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    const clock = new UdfServerClock(this.client, maxAgeMs, () => this.clocks.delete(clock));
    this.clocks.add(clock);
    return clock;
  }

  getMarks(symbol: LibrarySymbolInfo, from: number, to: number, callback: GetMarksCallback<Mark>, resolution: string): void {
    void this.client.configuration().then(config => {
      if (this.disposed || config.supports_marks !== true) return;
      return this.client.marks('marks', symbol, from, to, resolution).then(marks => { if (!this.disposed) callback(marks); });
    }).catch(error => { if (!this.disposed) { this.report(error); callback([]); } });
  }

  getTimescaleMarks(symbol: LibrarySymbolInfo, from: number, to: number, callback: GetMarksCallback<TimescaleMark>, resolution: string): void {
    void this.client.configuration().then(config => {
      if (this.disposed || config.supports_timescale_marks !== true) return;
      return this.client.marks('timescale_marks', symbol, from, to, resolution).then(marks => { if (!this.disposed) callback(marks); });
    }).catch(error => { if (!this.disposed) { this.report(error); callback([]); } });
  }

  searchSymbols(query: string, exchange: string, type: string, callback: SearchSymbolsCallback): void {
    void this.searchPrivateSymbols(query, exchange, type).then((result) => { if (!this.disposed) callback(result); }).catch((error) => { if (!this.disposed) { this.report(error); callback([]); } });
  }

  async searchPrivateSymbols(query: string, exchange = '', type = '', signal?: AbortSignal) {
    if (this.disposed) return Promise.reject(new Error('UDF datafeed is disposed'));
    signal?.throwIfAborted();
    const config = await this.client.configuration();
    signal?.throwIfAborted();
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    const result = config.supports_search ? await this.client.search(query, exchange, type, signal)
      : config.supports_group_request ? await this.client.searchGroups(query, exchange, type, signal)
      : (() => { throw new Error('UDF search is unavailable'); })();
    signal?.throwIfAborted();
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    return result;
  }

  resolveSymbol(symbol: string, onResolve: ResolveCallback, onError: DatafeedErrorCallback, extension?: SymbolResolveExtension): void {
    void this.client.configuration().then((config) => {
      return config.supports_group_request ? this.client.resolveGroup(symbol, extension) : this.client.resolve(symbol, extension);
    }).then((info) => { if (!this.disposed) onResolve(info); }).catch((error) => { if (!this.disposed) onError(this.message(error)); });
  }

  /** Private history does not publish bars to any chart or replay cache. */
  fetchPrivateHistory(symbol: LibrarySymbolInfo, resolution: ResolutionString, period: UdfPeriod & { firstDataRequest?: boolean }, signal?: AbortSignal) {
    if (this.disposed) return Promise.reject(new Error('UDF datafeed is disposed'));
    return this.client.history(symbol, resolution, period, signal);
  }

  /** Resolve privately without publishing a chart session. */
  async resolvePrivateSymbol(symbol: string, signal?: AbortSignal): Promise<LibrarySymbolInfo> {
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    signal?.throwIfAborted();
    const config = await this.client.configuration();
    signal?.throwIfAborted();
    const info = config.supports_group_request ? await this.client.resolveGroup(symbol, {}, signal) : await this.client.resolve(symbol, {}, signal);
    signal?.throwIfAborted();
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    return info;
  }

  getBars(symbol: LibrarySymbolInfo, resolution: ResolutionString, period: PeriodParams, onResult: HistoryCallback, onError: DatafeedErrorCallback): void {
    void this.client.history(symbol, resolution, period).then(({ bars, meta }) => { if (!this.disposed) onResult(bars, meta); })
      .catch((error) => { if (!this.disposed) onError(this.message(error)); });
  }

  subscribeBars(symbol: LibrarySymbolInfo, resolution: ResolutionString, onTick: SubscribeBarsCallback, id: string, onReset: () => void): void {
    if (this.disposed) throw new Error('UDF datafeed is disposed');
    this.poller.unsubscribe(id);
    this.poller.subscribe(id, symbol, resolution, onTick, (error) => {
      this.report(error);
      if (error.message === 'UDF polling: previous bar unavailable') onReset();
    });
  }
  unsubscribeBars(id: string): void { this.poller.unsubscribe(id); }
  subscribeBarPollingStatus(id: string, callback: (status: UdfPollStatus) => void): () => void {
    return this.poller.subscribeStatus(id, callback);
  }
  getQuotes(symbols: string[], onData: QuotesCallback, onError: QuotesErrorCallback): void {
    void this.client.quotes([...new Set(symbols)]).then((quotes) => { if (!this.disposed) onData(quotes); })
      .catch((error) => { if (!this.disposed) onError(this.message(error)); });
  }
  subscribeQuotes(symbols: string[], fastSymbols: string[], callback: QuotesCallback, id: string): void {
    this.quotePoller.subscribe(id, symbols, fastSymbols, callback);
  }
  unsubscribeQuotes(id: string): void { this.quotePoller.unsubscribe(id); }
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const clock of this.clocks) clock.dispose();
    this.clocks.clear();
    this.poller.dispose();
    this.quotePoller.dispose();
    for (const controller of this.pending) controller.abort();
    this.pending.clear();
  }
}



