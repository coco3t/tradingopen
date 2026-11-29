import type { Bar as SharedBar } from '@tradingopen/shared';
import type { Bar, DatafeedConfiguration, DatafeedErrorCallback, HistoryCallback, LibrarySymbolInfo, PeriodParams, ResolutionString, ResolveCallback, SearchSymbolsCallback, ServerTimeCallback, SubscribeBarsCallback, SymbolResolveExtension } from 'datafeed-api';
import type { ReplayBaseFeed, ReplaySource } from './replay-datafeed';
import { UdfDatafeed } from './udf-datafeed';
import type { UdfPollStatus } from './udf-bar-poller';

type Entry = { bar: SharedBar; version: number };
/** One cache belongs to exactly one UDF feed instance. Use this object as both ReplayBaseFeed and ReplaySource. */
export class UdfReplaySource implements ReplaySource, ReplayBaseFeed {
  readonly historyNextTimeUnit = 'milliseconds' as const;
  private series = new Map<string, Map<number, Entry>>();
  private subscriptions = new Map<string, object>();
  private version = 0;
  private disposed = false;
  constructor(readonly feed: UdfDatafeed) {}

  private key(symbol: LibrarySymbolInfo, resolution: ResolutionString): string {
    return JSON.stringify([symbol.exchange, symbol.ticker ?? symbol.name, symbol.currency_code, symbol.unit_id, resolution]);
  }
  private merge(symbol: LibrarySymbolInfo, resolution: ResolutionString, bars: Bar[], version: number): void {
    if (this.disposed || !bars.length) return;
    const key = this.key(symbol, resolution);
    const series = this.series.get(key) ?? new Map<number, Entry>();
    for (const bar of bars) {
      const current = series.get(bar.time);
      if (!current || current.version <= version) series.set(bar.time, { bar: { ...bar, volume: bar.volume ?? Number.NaN }, version });
    }
    this.series.set(key, series);
  }
  readCache(symbol: LibrarySymbolInfo, resolution: ResolutionString): SharedBar[] {
    return [...(this.series.get(this.key(symbol, resolution))?.values() ?? [])].sort((a, b) => a.bar.time - b.bar.time).map(({ bar }) => ({ ...bar }));
  }
  async fetchHistory(symbol: LibrarySymbolInfo, resolution: ResolutionString, period: PeriodParams) {
    const { bars, meta } = await this.feed.fetchPrivateHistory(symbol, resolution, period);
    if (this.disposed) throw new Error('UDF replay source is disposed');
    return { bars: bars.map((bar) => ({ ...bar, volume: bar.volume ?? Number.NaN })), meta };
  }
  onReady(callback: (config: DatafeedConfiguration) => void): void {
    this.feed.onReady(config => callback({
      ...config,
      supports_marks: false,
      supports_timescale_marks: false,
      supports_time: config.supports_time === true && typeof this.feed.getServerTime === 'function',
    }));
  }
  getServerTime(callback: ServerTimeCallback): void {
    if (this.disposed || typeof this.feed.getServerTime !== 'function') return;
    this.feed.getServerTime(serverTime => { if (!this.disposed) callback(serverTime); });
  }
  searchSymbols(query: string, exchange: string, type: string, callback: SearchSymbolsCallback): void { this.feed.searchSymbols(query, exchange, type, callback); }
  resolveSymbol(symbol: string, success: ResolveCallback, error: DatafeedErrorCallback, extension?: SymbolResolveExtension): void { this.feed.resolveSymbol(symbol, success, error, extension); }
  getBars(symbol: LibrarySymbolInfo, resolution: ResolutionString, period: PeriodParams, success: HistoryCallback, error: DatafeedErrorCallback): void {
    const version = ++this.version;
    this.feed.getBars(symbol, resolution, period, (bars, meta) => {
      if (this.disposed) return;
      this.merge(symbol, resolution, bars, version);
      success(bars, meta);
    }, (message) => { if (!this.disposed) error(message); });
  }
  subscribeBars(symbol: LibrarySymbolInfo, resolution: ResolutionString, callback: SubscribeBarsCallback, id: string, reset: () => void): void {
    const token = {}; this.subscriptions.set(id, token);
    this.feed.subscribeBars(symbol, resolution, (bar) => {
      if (this.disposed || this.subscriptions.get(id) !== token) return;
      this.merge(symbol, resolution, [bar], ++this.version);
      callback(bar);
    }, id, () => { if (!this.disposed && this.subscriptions.get(id) === token) reset(); });
  }
  unsubscribeBars(id: string): void { this.subscriptions.delete(id); this.feed.unsubscribeBars(id); }
  subscribeBarPollingStatus(id: string, callback: (status: UdfPollStatus) => void): () => void {
    if (this.disposed || !this.subscriptions.has(id)) return () => {};
    return this.feed.subscribeBarPollingStatus(id, callback);
  }
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true; this.subscriptions.clear(); this.series.clear(); this.feed.destroy();
  }
}
