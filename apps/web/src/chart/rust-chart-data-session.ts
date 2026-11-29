import type { Bar } from '@tradingopen/shared';
import type { Bar as FeedBar, HistoryCallback, LibrarySymbolInfo, PeriodParams, ResolutionString } from 'datafeed-api';
import type { UdfPollStatus } from './udf-bar-poller';

export interface RustChartSessionFeed {
  historyNextTimeUnit?: 'seconds' | 'milliseconds';
  resolveSymbol(symbol: string, onResolve: (info: LibrarySymbolInfo) => void, onError: (error: string) => void): void;
  getBars(info: LibrarySymbolInfo, resolution: ResolutionString, period: PeriodParams, onResult: HistoryCallback, onError: (error: string) => void): void;
  subscribeBars(info: LibrarySymbolInfo, resolution: ResolutionString, onBar: (bar: FeedBar) => void, listener: string, onReset: () => void): void;
  unsubscribeBars(listener: string): void;
  subscribeConnectionStatus?(callback: (status: ChartConnectionStatus) => void): () => void;
  subscribeBarPollingStatus?(id: string, callback: (status: UdfPollStatus) => void): () => void;
}

export type ChartConnectionStatus = 'connecting' | 'connected' | 'disconnected';
export interface RustChartSessionStatus {
  history: 'loading' | 'ready' | 'empty' | 'error';
  connection: ChartConnectionStatus | 'unknown';
  source: string | null;
  error: string | null;
}

export interface RustChartSessionUpdate {
  bars: Bar[];
  tail?: Bar;
  preserveViewport: boolean;
  historyLoaded?: boolean;
  /** Replay provenance captured when the request that produced these bars started. */
  replayEpoch?: number;
  replayCutoff?: number;
}

export function resolutionToSeconds(resolution: string): number {
  const seconds = /^([1-9]\d*)S$/.exec(resolution);
  if (seconds) return Number(seconds[1]);
  const duration = /^(\d+)?([DWM])$/.exec(resolution);
  if (duration) {
    const units = { D: 86400, W: 604800, M: 2592000 };
    return Number(duration[1] || 1) * units[duration[2] as keyof typeof units];
  }
  const minutes = Number(resolution);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 1) * 60;
}

export function normalizeChartBar(bar: FeedBar): Bar | null {
  // The datafeed contract is UTC milliseconds; the Wasm chart accepts whole seconds.
  // Never guess units or round: either operation can silently move a candle.
  const { time } = bar;
  const volume = bar.volume == null ? Number.NaN : bar.volume;
  if (!Number.isSafeInteger(time) || time % 1000 !== 0) return null;
  if (![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) || (!Number.isNaN(volume) && !Number.isFinite(volume))) return null;
  if (volume < 0 || bar.low > Math.min(bar.open, bar.close) || bar.high < Math.max(bar.open, bar.close)) return null;
  return { ...bar, time, volume };
}

export function mergeChartBars(...groups: readonly FeedBar[][]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const group of groups) {
    for (const bar of group) {
      const normalized = normalizeChartBar(bar);
      if (normalized) byTime.set(normalized.time, normalized);
    }
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}

let sessionSequence = 0;

/** Owns request generations so a disposed chart or an older reset cannot publish bars. */
export class RustChartDataSession {
  private disposed = false;
  private status: RustChartSessionStatus = { history: 'loading', connection: 'unknown', source: null, error: null };
  private unsubscribeStatus?: () => void;
  private unsubscribePollingStatus?: () => void;
  private subscribed = false;
  private requestVersion = 0;
  private info: LibrarySymbolInfo | null = null;
  private bars: Bar[] = [];
  private liveBars = new Map<number, Bar>();
  private initialLoaded = false;
  private historyPending = false;
  private backfillPending = false;
  private historyExhausted = false;
  private retryBackfillAfter = Number.NEGATIVE_INFINITY;
  private listener: string;
  private coverage: { from: number; to: number }[] = [];
  private navigation: { from: number; to: number; resolve: () => void; reject: (error: Error) => void } | null = null;
  private navigationInFlight = false;
  private dataProvenance?: { epoch: number; cutoff?: number };

  private currentProvenance(provenance?: { epoch: number; cutoff?: number }): boolean {
    const current = this.options.getReplayProvenance?.();
    return !provenance || (!!current && provenance.epoch === current.epoch && provenance.cutoff === current.cutoff && current.epoch >= 0);
  }

  private provenanceFields(provenance?: { epoch: number; cutoff?: number }): Pick<RustChartSessionUpdate, 'replayEpoch' | 'replayCutoff'> {
    return provenance ? { replayEpoch: provenance.epoch, replayCutoff: provenance.cutoff } : {};
  }


  constructor(private readonly options: {
    id: string;
    symbol: string;
    resolution: string;
    feed: RustChartSessionFeed;
    onUpdate: (update: RustChartSessionUpdate) => void;
    onSymbolResolved?: (info: LibrarySymbolInfo) => void;
    onError: (error: string | null) => void;
    onStatus?: (status: RustChartSessionStatus) => void;
    onPollingStatus?: (status: UdfPollStatus) => void;
    getReplayProvenance?: () => { epoch: number; cutoff?: number };
    now?: () => number;
  }) {
    this.listener = `rust_chart_${options.id}_${++sessionSequence}`;
  }

  start(): void {
    this.publishStatus({ history: 'loading', error: null });
    this.unsubscribeStatus = this.options.feed.subscribeConnectionStatus?.((connection) => this.publishStatus({ connection }));
    this.options.feed.resolveSymbol(this.options.symbol, (info) => {
      if (this.disposed || this.info) return;
      this.info = info;
      this.options.onSymbolResolved?.(info);
      if (this.disposed) return;
      this.options.onError(null);
      this.reload();
      if (this.disposed) return;
      this.subscribed = true;
      this.options.feed.subscribeBars(info, this.options.resolution as ResolutionString, (bar) => this.receiveLive(bar), this.listener, () => this.reload());
      if (!this.disposed && this.options.onPollingStatus) {
        const unsubscribe = this.options.feed.subscribeBarPollingStatus?.(this.listener, status => {
          if (!this.disposed) this.options.onPollingStatus?.(status);
        });
        if (this.disposed) unsubscribe?.();
        else this.unsubscribePollingStatus = unsubscribe;
      }
    }, (error) => {
      if (!this.disposed) { this.publishStatus({ history: 'error', error }); this.options.onError(error); }
    });
  }

  reload(): void {
    if (this.disposed || !this.info) return;
    const version = ++this.requestVersion;
    const provenance = this.options.getReplayProvenance?.();
    if (provenance && this.dataProvenance && provenance.epoch !== this.dataProvenance.epoch) this.bars = [];
    this.dataProvenance = provenance;
    this.cancelNavigation('Visible range request cancelled by data reset');
    this.navigationInFlight = false;
    this.coverage = [];
    this.liveBars.clear();
    this.historyPending = true;
    this.publishStatus({ history: 'loading', error: null });
    this.backfillPending = false;
    this.historyExhausted = false;
    const to = Math.floor(this.now() / 1000);
    const period: PeriodParams = {
      from: to - resolutionToSeconds(this.options.resolution) * 1000,
      to,
      countBack: 1000,
      firstDataRequest: true,
    };
    const info = this.info;
    const step = resolutionToSeconds(this.options.resolution);
    const request = (current: PeriodParams, attempts: number) => {
      let settled = false;
      const fail = (error: string) => {
        if (settled || this.disposed || version !== this.requestVersion) return;
        if (!this.currentProvenance(provenance)) {
          this.historyPending = false;
          if (this.currentProvenance(this.options.getReplayProvenance?.())) this.reload();
          return;
        }
        settled = true;
        this.historyPending = false;
        this.liveBars.clear();
        this.publishStatus({ history: 'error', error });
        this.options.onError(error);
      };
      try {
        this.options.feed.getBars(info, this.options.resolution as ResolutionString, current, (history, meta) => {
          if (settled || this.disposed || version !== this.requestVersion) return;
          if (!this.currentProvenance(provenance)) {
            this.historyPending = false;
            if (this.currentProvenance(this.options.getReplayProvenance?.())) this.reload();
            return;
          }
          settled = true;
          const incoming = mergeChartBars(history);
          if (!incoming.length && !this.liveBars.size) {
            const hint = this.nextTimeSeconds(meta?.nextTime);
            if (attempts < 8 && hint !== null && hint < current.from) {
              const end = Math.min(current.from, hint + step);
              if (end > hint && end < current.to) {
                request({ ...current, from: end - step * 1000, to: end, firstDataRequest: false }, attempts + 1);
                return;
              }
            }
          }
          this.historyPending = false;
          this.bars = mergeChartBars(incoming, [...this.liveBars.values()]);
          this.recordBarCoverage(this.bars);
          this.liveBars.clear();
          const preserveViewport = this.initialLoaded;
          this.initialLoaded = true;
          this.publishStatus({ history: this.bars.length ? 'ready' : 'empty', source: (meta as { source?: string | null } | undefined)?.source ?? null, error: null });
          this.options.onError(null);
          this.options.onUpdate({ bars: this.bars, preserveViewport, historyLoaded: true, ...this.provenanceFields(provenance) });
        }, fail);
      } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
    };
    request(period, 1);
  }

  requestEarlier(visibleFromSeconds: number): void {
    if (this.disposed || !this.info || !this.initialLoaded || this.historyPending || this.backfillPending || this.historyExhausted || this.now() < this.retryBackfillAfter) return;
    const oldest = this.bars[0]?.time;
    if (oldest === undefined || !Number.isFinite(visibleFromSeconds)) return;
    const step = resolutionToSeconds(this.options.resolution);
    if (visibleFromSeconds > oldest / 1000 + step * 30) return;
    const version = this.requestVersion;
    const provenance = this.options.getReplayProvenance?.();
    const to = oldest / 1000;
    this.backfillPending = true;
    const info = this.info;
    const request = (end: number, attempts: number) => {
      const from = end - step * 1000;
      let settled = false;
      const fail = (error: string) => {
        if (settled || this.disposed || version !== this.requestVersion) return;
        if (!this.currentProvenance(provenance)) { this.backfillPending = false; return; }
        settled = true;
        this.backfillPending = false;
        this.retryBackfillAfter = this.now() + 5000;
        this.options.onError(error);
      };
      try {
        this.options.feed.getBars(info, this.options.resolution as ResolutionString, {
          from, to: end, countBack: 1000, firstDataRequest: false,
        }, (history, meta) => {
          if (settled || this.disposed || version !== this.requestVersion) return;
          if (!this.currentProvenance(provenance)) { this.backfillPending = false; return; }
          settled = true;
          const earlier = mergeChartBars(history).filter((bar) => bar.time < oldest);
          if (!earlier.length) {
            const hint = this.nextTimeSeconds(meta?.nextTime);
            // The hint names a bar strictly before the empty requested range.
            if (attempts < 8 && hint !== null && hint < from) {
              const nextEnd = Math.min(from, hint + step);
              if (nextEnd > hint && nextEnd < end) { request(nextEnd, attempts + 1); return; }
            }
            this.backfillPending = false;
            this.historyExhausted = true;
            return;
          }
          this.backfillPending = false;
          this.historyExhausted = meta?.noData === true;
          this.bars = mergeChartBars(earlier, this.bars);
          this.recordBarCoverage(earlier, end);
          this.options.onError(null);
          this.options.onUpdate({ bars: this.bars, preserveViewport: true, ...this.provenanceFields(provenance) });
        }, fail);
      } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
    };
    request(to, 1);
  }

  private nextTimeSeconds(value: number | null | undefined): number | null {
    const unit = this.options.feed.historyNextTimeUnit;
    if (!unit || typeof value !== 'number' || !Number.isSafeInteger(value)) return null;
    if (unit === 'milliseconds' && value % 1000 !== 0) return null;
    const seconds = unit === 'milliseconds' ? value / 1000 : value;
    return Number.isSafeInteger(seconds * 1000) ? seconds : null;
  }

  /** Load a target range before applying it. Timestamps are seconds. */
  ensureVisibleRange(range: { from: number; to: number }): Promise<void> {
    if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from >= range.to) {
      return Promise.reject(new RangeError('Visible range must contain finite, increasing timestamps'));
    }
    this.cancelNavigation('Visible range request superseded');
    if (this.disposed || !this.info || !this.initialLoaded || this.historyPending) {
      return Promise.reject(new Error('Chart history is not ready'));
    }
    if (this.coverage.some((span) => span.from <= range.from && span.to >= range.to)
      && this.hasBarsInRange(range.from, range.to)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      this.navigation = { ...range, resolve, reject };
      this.runNavigation();
    });
  }

  private hasBarsInRange(from: number, to: number): boolean {
    return this.bars.some((bar) => bar.time / 1000 >= from && bar.time / 1000 <= to);
  }

  private cancelNavigation(message: string): void {
    const pending = this.navigation;
    this.navigation = null;
    if (pending) pending.reject(new Error(message));
  }

  private runNavigation(): void {
    const pending = this.navigation;
    if (!pending || this.navigationInFlight || !this.info || this.disposed) return;
    const version = this.requestVersion;
    const provenance = this.options.getReplayProvenance?.();
    const step = resolutionToSeconds(this.options.resolution);
    this.navigationInFlight = true;
    let settled = false;
    const finish = (history?: FeedBar[], noData?: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      if (this.disposed || version !== this.requestVersion) return;
      if (!this.currentProvenance(provenance)) {
        this.navigationInFlight = false;
        if (this.navigation === pending) this.cancelNavigation('Visible range request cancelled by replay change');
        return;
      }
      this.navigationInFlight = false;
      if (this.navigation !== pending) { this.runNavigation(); return; }
      this.navigation = null;
      if (error) { pending.reject(new Error(error)); return; }
      const incoming = mergeChartBars(history ?? []);
      if (noData || !incoming.some((bar) => bar.time / 1000 >= pending.from && bar.time / 1000 <= pending.to)) {
        pending.reject(new Error('No data available in the requested visible range'));
        return;
      }
      // Existing realtime values win if historical data overlaps them.
      this.bars = mergeChartBars(incoming, this.bars);
      this.recordBarCoverage(incoming);
      this.options.onError(null);
      this.options.onUpdate({ bars: this.bars, preserveViewport: true, ...this.provenanceFields(provenance) });
      if (this.disposed || version !== this.requestVersion) pending.reject(new Error('Visible range request cancelled by data reset or disposal'));
      else pending.resolve();
    };
    try {
      this.options.feed.getBars(this.info, this.options.resolution as ResolutionString, {
        from: pending.from, to: pending.to,
        countBack: Math.min(5000, Math.max(1, Math.ceil((pending.to - pending.from) / step))),
        firstDataRequest: false,
      }, (history, meta) => finish(history, meta?.noData), (error) => finish(undefined, false, error));
    } catch (error) {
      finish(undefined, false, error instanceof Error ? error.message : String(error));
    }
  }

  private recordBarCoverage(bars: Bar[], end?: number): void {
    if (!bars.length) return;
    this.coverage.push({ from: bars[0].time / 1000, to: end ?? bars[bars.length - 1].time / 1000 });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelNavigation('Visible range request cancelled by disposal');
    this.requestVersion++;
    this.unsubscribeStatus?.();
    this.unsubscribePollingStatus?.();
    if (this.subscribed) this.options.feed.unsubscribeBars(this.listener);
    this.subscribed = false;
    this.liveBars.clear();
  }

  private publishStatus(update: Partial<RustChartSessionStatus>): void {
    if (this.disposed) return;
    this.status = { ...this.status, ...update };
    this.options.onStatus?.({ ...this.status });
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private receiveLive(value: FeedBar): void {
    if (this.disposed) return;
    const provenance = this.options.getReplayProvenance?.();
    if (!this.currentProvenance(provenance)) return;
    if (provenance && this.dataProvenance && provenance.epoch !== this.dataProvenance.epoch &&
        (provenance.cutoff === undefined || this.dataProvenance.cutoff === undefined || provenance.cutoff <= this.dataProvenance.cutoff)) {
      this.bars = [];
      this.liveBars.clear();
    }
    this.dataProvenance = provenance;
    const bar = normalizeChartBar(value);
    if (!bar) return;
    if (this.status.history === 'empty') this.publishStatus({ history: 'ready' });
    if (this.historyPending) this.liveBars.set(bar.time, bar);
    const last = this.bars.at(-1);
    if (!last || bar.time > last.time) this.bars.push(bar);
    else if (bar.time === last.time) this.bars[this.bars.length - 1] = bar;
    else this.bars = mergeChartBars(this.bars, [bar]);
    this.options.onUpdate({ bars: this.bars, tail: !last || bar.time >= last.time ? bar : undefined, preserveViewport: true, ...this.provenanceFields(provenance) });
  }
}
