import type { QuoteData, QuotesCallback } from 'datafeed-api';
import type { UdfClient } from './udf-client';

type Subscription = { symbols: string[]; fast: string[]; callback: QuotesCallback };
/** Two shared timers; each tick coalesces unique symbols across subscribers. */
export class UdfQuotePoller {
  private subscriptions = new Map<string, Subscription>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private pending = new Map<'fast' | 'symbols', AbortController>();
  private queued = new Set<'fast' | 'symbols'>();
  private disposed = false;
  constructor(private client: UdfClient, private report: (error: Error) => void, private fastMs = 10_000, private generalMs = 60_000) {
    if (![fastMs, generalMs].every((ms) => Number.isFinite(ms) && ms > 0)) throw new Error('Invalid UDF quote polling interval');
  }
  subscribe(id: string, symbols: string[], fastSymbols: string[], callback: QuotesCallback): void {
    if (this.disposed) throw new Error('UDF quote poller is disposed');
    this.subscriptions.set(id, { symbols: [...new Set(symbols)], fast: [...new Set(fastSymbols)], callback });
    if (!this.timers.length) this.timers = [setInterval(() => this.poll('fast'), this.fastMs), setInterval(() => this.poll('symbols'), this.generalMs)];
  }
  unsubscribe(id: string): void {
    this.subscriptions.delete(id);
    if (!this.subscriptions.size) this.stop();
  }
  dispose(): void { this.disposed = true; this.subscriptions.clear(); this.stop(); }
  private stop(): void {
    this.timers.forEach(clearInterval); this.timers = [];
    for (const controller of this.pending.values()) controller.abort();
    this.pending.clear();
    this.queued.clear();
  }
  private poll(kind: 'fast' | 'symbols'): void {
    if (this.pending.size) { this.queued.add(kind); return; }
    const snapshot = [...this.subscriptions.entries()];
    const symbols = [...new Set(snapshot.flatMap(([, sub]) => sub[kind]))];
    if (!symbols.length) return;
    const controller = new AbortController(); this.pending.set(kind, controller);
    void this.client.quotes(symbols, controller.signal).then((quotes) => {
      if (controller.signal.aborted) return;
      for (const [id, sub] of snapshot) {
        if (this.subscriptions.get(id) !== sub) continue;
        const wanted = new Set(sub[kind]);
        if (wanted.size) {
          try { sub.callback(quotes.filter((quote: QuoteData) => wanted.has(quote.n))); }
          catch (error) { this.report(error instanceof Error ? error : new Error(String(error))); }
        }
      }
    }).catch((error: unknown) => { if (!controller.signal.aborted) this.report(error instanceof Error ? error : new Error(String(error))); })
      .finally(() => {
        if (this.pending.get(kind) !== controller) return;
        this.pending.delete(kind);
        const next = this.queued.values().next().value;
        if (next !== undefined) { this.queued.delete(next); this.poll(next); }
      });
  }
}
