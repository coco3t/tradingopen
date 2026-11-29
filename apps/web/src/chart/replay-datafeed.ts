/**
 * Bar Replay Datafeed Interceptor
 * Hides future bars beyond a cutoff timestamp and steps historical bars forward
 */

import type {
  IExternalDatafeed,
  IDatafeedChartApi,
  DatafeedConfiguration,
  SearchSymbolsCallback,
  ResolveCallback,
  DatafeedErrorCallback,
  PeriodParams,
  HistoryCallback,
  SubscribeBarsCallback,
  LibrarySymbolInfo,
  ResolutionString,
  ServerTimeCallback,
} from 'datafeed-api';
import type { Bar, ExchangeId } from '@tradingopen/shared';
import { api } from '../services/api';
import { resolutionToSeconds } from './rust-chart-data-session';
import { CryptoDatafeed } from './crypto-datafeed';
import { UdfReplaySource } from './udf-replay-source';
import { getPineBarCloseTime } from '@tradingopen/pine-engine';
import type { MarketConnectionStatus } from '../services/ws';
import { toFeedBar, toSharedBar } from './bar-volume';
import type { UdfPollStatus } from './udf-bar-poller';

export type ReplayBaseFeed = IExternalDatafeed & IDatafeedChartApi & {
  historyNextTimeUnit?: 'seconds' | 'milliseconds';
  subscribeConnectionStatus?: (callback: (status: MarketConnectionStatus) => void) => () => void;
  subscribeBarPollingStatus?: (id: string, callback: (status: UdfPollStatus) => void) => () => void;
};
/** Both methods must use the same source as baseFeed. fetchHistory must not publish into a shared cache. */
export interface ReplaySource {
  historyNextTimeUnit?: 'seconds' | 'milliseconds';
  readCache(symbolInfo: LibrarySymbolInfo, resolution: ResolutionString): Bar[];
  fetchHistory(symbolInfo: LibrarySymbolInfo, resolution: ResolutionString, period: PeriodParams): Promise<{ bars: Bar[]; meta?: { noData?: boolean; nextTime?: number | null } }>;
}

export function getReplayBars(bars: Bar[], resolution: string, cutoff: number): Bar[] {
  return bars.filter((bar) => bar.isClosed !== false && getPineBarCloseTime(bar, resolution) <= cutoff);
}

export class ReplayDatafeed implements IExternalDatafeed, IDatafeedChartApi {
  private baseFeed: ReplayBaseFeed;
  get historyNextTimeUnit(): 'seconds' | 'milliseconds' | undefined {
    return this.isReplayActive && this.source ? this.source.historyNextTimeUnit : this.baseFeed.historyNextTimeUnit;
  }
  private disposed = false;
  private isReplayActive = false;
  private replayCutoffTime = 0; // ms
  private isPlaying = false;
  private playTimer: any = null;
  private playSpeed = 1; // 1x, 2x, 5x, 10x
  private replayGeneration = 0;
  private prefetched = new Map<string, Bar[]>();
  private pendingFetches = new Set<string>();
  private pendingStep: string | null = null;
  private exhausted = new Map<string, number>();

  private listenerKey(listener: { symbolInfo: LibrarySymbolInfo; resolution: ResolutionString }): string {
    return `${listener.symbolInfo.exchange}:${listener.symbolInfo.ticker ?? listener.symbolInfo.name}:${listener.resolution}`;
  }

  private activeListener() {
    const active = this.getActiveSeries?.();
    return [...this.activeListeners.values()].find((listener) => {
      if (active && listener.resolution !== active.resolution) return false;
      if (!active?.symbol) return true;
      const symbol = active.symbol.toUpperCase();
      const ticker = (listener.symbolInfo.ticker ?? listener.symbolInfo.name).toUpperCase();
      return ticker === symbol || symbol === listener.symbolInfo.name.toUpperCase()
        || symbol === `${listener.symbolInfo.exchange}:${ticker}`.toUpperCase();
    });
  }

  // This deliberately bypasses CryptoDatafeed.getBars: that method publishes its
  // entire result to the shared chart cache, including future replay candles.
  private prefetch(listener: { symbolInfo: LibrarySymbolInfo; resolution: ResolutionString }, requestStep = false): boolean {
    const key = this.listenerKey(listener);
    const from = this.replayCutoffTime;
    if (this.exhausted.get(key) === from) return false;
    if (requestStep) this.pendingStep = key;
    if (this.pendingFetches.has(key)) return true;
    const now = Date.now();
    if (from >= now) return false;
    const seconds = resolutionToSeconds(listener.resolution);
    // Monthly periods can contain 31 days. A 64-bar window stays below the
    // providers' backwards-count limits, including calendar boundary padding.
    const span = (/M$/.test(listener.resolution) ? seconds * 31 / 30 : seconds) * 64;
    const to = Math.min(now, from + span * 1000);
    const generation = this.replayGeneration;
    this.pendingFetches.add(key);
    const request = this.source ? this.source.fetchHistory(listener.symbolInfo, listener.resolution, {
      from: Math.floor(from / 1000), to: Math.floor(to / 1000), countBack: 100, firstDataRequest: false,
    }) : api.getHistoryWithSource(listener.symbolInfo.name, listener.resolution,
      Math.floor(from / 1000), Math.floor(to / 1000),
      (listener.symbolInfo.exchange as ExchangeId) || 'BINANCE', 100);
    void request.then(({ bars }) => {
        if (!this.isReplayActive || generation !== this.replayGeneration) return;
        const current = [...this.activeListeners.values()].some((item) => this.listenerKey(item) === key);
        if (!current) { this.pendingFetches.delete(key); return; }
        const byTime = new Map((this.prefetched.get(key) ?? []).map((bar) => [bar.time, bar]));
        for (const bar of bars) {
          if (bar.isClosed !== false && getPineBarCloseTime(bar, listener.resolution) <= now) byTime.set(bar.time, toSharedBar(bar));
        }
        this.prefetched.set(key, [...byTime.values()].sort((a, b) => a.time - b.time));
        this.pendingFetches.delete(key);
        if (!bars.some((bar) => bar.isClosed !== false && getPineBarCloseTime(bar, listener.resolution) > from && getPineBarCloseTime(bar, listener.resolution) <= now)) this.exhausted.set(key, from);
        if (this.pendingStep === key) {
          this.pendingStep = null;
          const active = this.getActiveSeries?.();
          if ((!active || this.activeListener() && this.listenerKey(this.activeListener()!) === key) && !this.stepForward() && this.pendingFetches.size === 0) this.pause();
        }
      })
      .catch(() => {
        if (generation !== this.replayGeneration) return;
        this.pendingFetches.delete(key);
        this.pendingStep = null;
        this.pause();
      });
    return true;
  }

  private activeListeners = new Map<
    string,
    {
      symbolInfo: LibrarySymbolInfo;
      resolution: ResolutionString;
      onTick: SubscribeBarsCallback;
      onResetCache: () => void;
    }
  >();

  constructor(
    baseFeed?: ReplayBaseFeed,
    private readonly onCutoffChange?: (time: number) => void,
    private readonly getActiveSeries?: () => { bars: Bar[]; resolution: string; symbol?: string },
    private readonly onPlayingChange?: (playing: boolean) => void,
    private readonly source?: ReplaySource,
  ) {
    if (source && !baseFeed) throw new Error('An injected replay source requires its matching base feed');
    this.baseFeed = baseFeed || new CryptoDatafeed();
  }

  /** Exchange comparison identifiers are only valid for the built-in crypto source. */
  get supportsExchangeComparisons(): boolean {
    return this.baseFeed instanceof CryptoDatafeed && !this.source;
  }
  get udfComparisonFeed() { return this.source instanceof UdfReplaySource ? this.source.feed : undefined; }

  // Delegate base metadata
  onReady(callback: (config: DatafeedConfiguration) => void): void {
    this.baseFeed.onReady((config) => callback({
      ...config,
      supports_marks: false,
      supports_timescale_marks: false,
      supports_time: config.supports_time === true && typeof this.baseFeed.getServerTime === 'function',
    }));
  }

  getServerTime(callback: ServerTimeCallback): void {
    if (this.disposed || typeof this.baseFeed.getServerTime !== 'function') return;
    this.baseFeed.getServerTime((serverTime) => {
      if (!this.disposed) callback(serverTime);
    });
  }

  subscribeConnectionStatus(callback: (status: MarketConnectionStatus) => void): () => void {
    return this.baseFeed.subscribeConnectionStatus?.(callback) ?? (() => {});
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback
  ): void {
    this.baseFeed.searchSymbols(userInput, exchange, symbolType, onResult);
  }

  resolveSymbol(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: DatafeedErrorCallback
  ): void {
    this.baseFeed.resolveSymbol(symbolName, onResolve, onError);
  }

  // Intercept historical bars
  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback
  ): void {
    // Initial loads are normally anchored at "now". Move that window to the
    // replay cursor so an old cursor does not receive only future candles.
    let request = periodParams;
    if (this.isReplayActive && periodParams.to * 1000 > this.replayCutoffTime) {
      const to = Math.ceil(this.replayCutoffTime / 1000);
      if (periodParams.firstDataRequest) {
        request = { ...periodParams, from: to - (periodParams.to - periodParams.from), to };
      } else if (periodParams.from >= to) {
        onResult([], { noData: true });
        return;
      } else {
        request = { ...periodParams, to };
      }
    }
    const generation = this.replayGeneration;
    if (this.isReplayActive && this.source) {
      void this.source.fetchHistory(symbolInfo, resolution, request).then(({ bars, meta }) => {
        if (generation !== this.replayGeneration) return;
        const visibleBars = getReplayBars(bars, resolution, this.replayCutoffTime);
        onResult(visibleBars.map(toFeedBar), { ...meta, noData: visibleBars.length === 0 });
      }).catch((error: unknown) => { if (generation === this.replayGeneration) onError(error instanceof Error ? error.message : String(error)); });
      return;
    }
    this.baseFeed.getBars(
      symbolInfo,
      resolution,
      request,
      (bars: any[], meta?: any) => {
        if (generation !== this.replayGeneration) return;
        if (!this.isReplayActive) {
          onResult(bars.map(toFeedBar), meta);
          return;
        }

        const visibleBars = getReplayBars(bars, resolution, this.replayCutoffTime);
        onResult(visibleBars.map(toFeedBar), { ...meta, noData: visibleBars.length === 0 });
      },
      (error) => { if (generation === this.replayGeneration) onError(error); }
    );
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeededCallback: () => void
  ): void {
    if (this.activeListeners.has(listenerGuid)) this.unsubscribeBars(listenerGuid);
    this.activeListeners.set(listenerGuid, {
      symbolInfo,
      resolution,
      onTick,
      onResetCache: onResetCacheNeededCallback,
    });

    const listener = this.activeListeners.get(listenerGuid)!;
    this.baseFeed.subscribeBars(
      symbolInfo,
      resolution,
      (bar) => {
        if (!this.isReplayActive && this.activeListeners.get(listenerGuid) === listener) onTick(toFeedBar(bar));
      },
      listenerGuid,
      () => {
        if (this.activeListeners.get(listenerGuid) === listener) onResetCacheNeededCallback();
      },
    );
  }

  unsubscribeBars(listenerGuid: string): void {
    this.activeListeners.delete(listenerGuid);
    this.baseFeed.unsubscribeBars(listenerGuid);
  }

  subscribeBarPollingStatus(id: string, callback: (status: UdfPollStatus) => void): () => void {
    if (this.disposed || !this.activeListeners.has(id) || !this.baseFeed.subscribeBarPollingStatus) return () => {};
    return this.baseFeed.subscribeBarPollingStatus(id, status => {
      if (!this.disposed && this.activeListeners.has(id)) callback(status);
    });
  }

  /** Stop timers and detach all listeners before the owner disposes the base feed. */
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.replayGeneration++;
    this.pause();
    for (const id of [...this.activeListeners.keys()]) this.unsubscribeBars(id);
    this.prefetched.clear();
    this.pendingFetches.clear();
    this.exhausted.clear();
  }

  // --- Replay Controls ---

  getIsReplayActive(): boolean {
    return this.isReplayActive;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  getPlaySpeed(): number {
    return this.playSpeed;
  }

  getReplayCutoffTime(): number {
    return this.replayCutoffTime;
  }

  startReplay(cutoffTime: number): void {
    this.replayGeneration++;
    this.prefetched.clear();
    this.exhausted.clear();
    this.pendingFetches.clear();
    this.pendingStep = null;
    this.isReplayActive = true;
    this.replayCutoffTime = cutoffTime;
    this.pause();

    // Trigger reset cache on all charts to redraw with cutoff
    for (const listener of this.activeListeners.values()) {
      listener.onResetCache();
    }
  }

  stopReplay(): void {
    this.replayGeneration++;
    this.prefetched.clear();
    this.exhausted.clear();
    this.pendingFetches.clear();
    this.pendingStep = null;
    this.isReplayActive = false;
    this.pause();
    this.replayCutoffTime = 0;

    for (const listener of this.activeListeners.values()) {
      listener.onResetCache();
    }
  }

  stepForward(): boolean {
    if (!this.isReplayActive) return false;

    const firstListener = this.activeListeners.values().next().value;
    const activeListener = this.activeListener();
    const selected = this.getActiveSeries?.();
    const active = this.source ? (activeListener ? { resolution: activeListener.resolution, bars: this.source.readCache(activeListener.symbolInfo, activeListener.resolution) } : undefined) : selected ?? (firstListener ? {
      resolution: firstListener.resolution,
      bars: CryptoDatafeed.getLoadedBars(firstListener.symbolInfo.ticker ?? firstListener.symbolInfo.name, firstListener.resolution),
    } : undefined);
    const previousCutoff = this.replayCutoffTime;
    const prefetched = activeListener ? this.prefetched.get(this.listenerKey(activeListener)) ?? [] : [];
    const nextBar = active && [...active.bars, ...prefetched]
      .filter((bar) => bar.isClosed !== false && getPineBarCloseTime(bar, active.resolution) > previousCutoff)
      .reduce<Bar | undefined>((next, bar) => !next || getPineBarCloseTime(bar, active.resolution) < getPineBarCloseTime(next, active.resolution) ? bar : next, undefined);
    if (!active || !nextBar) {
      // Keep the synchronous return value for callers. A manual step is
      // completed when the fetch arrives; playback waits for the next tick.
      if (activeListener && this.prefetch(activeListener, !this.isPlaying)) return false;
      this.pause();
      return false;
    }

    const cutoff = getPineBarCloseTime(nextBar, active.resolution);
    this.replayCutoffTime = cutoff;
    this.onCutoffChange?.(cutoff);
    for (const { symbolInfo, resolution, onTick } of this.activeListeners.values()) {
      const listener = { symbolInfo, resolution };
      const series = [...(this.source ? this.source.readCache(symbolInfo, resolution) : CryptoDatafeed.getLoadedBars(symbolInfo.ticker ?? symbolInfo.name, resolution)),
        ...(this.prefetched.get(this.listenerKey(listener)) ?? [])];
      const eligible = new Map<number, Bar>();
      for (const bar of series) {
        const closeTime = getPineBarCloseTime(bar, resolution);
        if (closeTime > previousCutoff && closeTime <= cutoff && bar.isClosed !== false) eligible.set(bar.time, bar);
      }
      for (const bar of [...eligible.values()].sort((a, b) => a.time - b.time)) onTick(toFeedBar(bar));
    }
    return true;
  }

  play(): void {
    if (!this.isReplayActive || this.isPlaying) return;
    this.isPlaying = true;
    this.onPlayingChange?.(true);

    const interval = Math.max(100, Math.floor(1000 / this.playSpeed));
    this.playTimer = setInterval(() => {
      const hasMore = this.stepForward();
      if (!hasMore && this.pendingFetches.size === 0) this.pause();
    }, interval);
  }

  pause(): void {
    this.pendingStep = null;
    if (this.isPlaying) this.onPlayingChange?.(false);
    this.isPlaying = false;
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = null;
    }
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed <= 0) return;
    this.playSpeed = speed;
    if (this.isPlaying) {
      this.pause();
      this.play();
    }
  }
}




