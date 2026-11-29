import type { Bar, LibrarySymbolInfo } from 'datafeed-api';
import type { UdfClient } from './udf-client';

type SymbolInfo = Pick<LibrarySymbolInfo, 'ticker' | 'currency_code' | 'unit_id'>;
export type UdfPollStatus = { status: 'pending' | 'ready' | 'empty' | 'stopped' } | { status: 'error'; error: Error };
type Listener = { callback: (bar: Bar) => void; onError?: (error: Error) => void; lastTime: number | null; pendingBar?: Bar; status: UdfPollStatus; observers: Set<(status: UdfPollStatus) => void> };
type Group = { symbol: SymbolInfo; resolution: string; listeners: Map<string, Listener>; pending?: AbortController };

/** UDF bar polling; identical instruments share requests. */
export class UdfBarPoller {
  private groups = new Map<string, Group>();
  private timer?: ReturnType<typeof setInterval>;
  private disposed = false;
  constructor(private client: UdfClient, private intervalMs = 10_000) {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new Error('Invalid UDF polling interval');
  }

  subscribe(id: string, symbol: SymbolInfo, resolution: string, callback: (bar: Bar) => void, onError?: (error: Error) => void): void {
    if (this.disposed) throw new Error('UDF poller is disposed');
    if ([...this.groups.values()].some((group) => group.listeners.has(id))) throw new Error('Duplicate UDF subscription id');
    periodSeconds(resolution); // Validate before starting a timer.
    const key = JSON.stringify([symbol.ticker, symbol.currency_code, symbol.unit_id, resolution]);
    let group = this.groups.get(key);
    if (!group) { group = { symbol: { ...symbol }, resolution, listeners: new Map() }; this.groups.set(key, group); }
    group.listeners.set(id, { callback, onError, lastTime: null, status: { status: 'pending' }, observers: new Set() });
    if (!this.timer) this.timer = setInterval(() => this.poll(), this.intervalMs);
  }

  unsubscribe(id: string): void {
    for (const [key, group] of this.groups) {
      const listener = group.listeners.get(id);
      if (!listener) continue;
      group.listeners.delete(id);
      this.publish(listener, { status: 'stopped' });
      listener.observers.clear();
      if (!group.listeners.size) { group.pending?.abort(); this.groups.delete(key); }
      break;
    }
    if (!this.groups.size && this.timer) { clearInterval(this.timer); this.timer = undefined; }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    for (const group of this.groups.values()) {
      group.pending?.abort();
      const listeners = [...group.listeners.values()];
      group.listeners.clear();
      for (const listener of listeners) { this.publish(listener, { status: 'stopped' }); listener.observers.clear(); }
    }
    this.groups.clear();
  }

  subscribeStatus(id: string, observer: (status: UdfPollStatus) => void): () => void {
    const listener = [...this.groups.values()].map(group => group.listeners.get(id)).find(Boolean);
    if (!listener) throw new Error('Unknown UDF polling subscription');
    listener.observers.add(observer);
    observer(listener.status);
    return () => { listener.observers.delete(observer); };
  }

  private publish(listener: Listener, status: UdfPollStatus): void {
    listener.status = status;
    for (const observer of [...listener.observers]) {
      if (listener.status !== status) break;
      if (listener.observers.has(observer)) { try { observer(status); } catch { /* Isolate observers. */ } }
    }
  }

  private poll(): void {
    for (const group of this.groups.values()) {
      if (group.pending) continue;
      const controller = new AbortController();
      group.pending = controller;
      // Match the pulse-provider lifecycle: a request only serves listeners
      // that existed when its polling tick began.
      const listeners = [...group.listeners];
      const to = Math.floor(Date.now() / 1000);
      void this.client.history(group.symbol, group.resolution, { from: to - 10 * periodSeconds(group.resolution), to, countBack: 2 }, controller.signal)
        .then(async ({ bars }) => {
          if (controller.signal.aborted) return;
          if (!bars.length) {
            for (const [id, listener] of listeners) {
              if (group.listeners.get(id) === listener && !listener.pendingBar) this.publish(listener, { status: 'empty' });
            }
            return;
          }
          const last = bars[bars.length - 1];
          const missing = listeners.filter(([id, listener]) => group.listeners.get(id) === listener && listener.lastTime !== null && last.time > listener.lastTime && !bars.some(bar => bar.time === listener.lastTime));
          let recovered = bars;
          if (missing.length) {
            const oldest = Math.min(...missing.map(([, listener]) => listener.lastTime!));
            const maxBars = 1000;
            try {
              const history = await this.client.history(group.symbol, group.resolution, {
                from: oldest / 1000,
                to: last.time / 1000 + 1,
                countBack: maxBars,
              }, controller.signal);
              if (controller.signal.aborted) return;
              // The pulse is this delivery batch's upper boundary. A server
              // returning newer history must not make the final pulse regress.
              const combined = new Map(history.bars.filter(bar => bar.time <= last.time).map(bar => [bar.time, bar]));
              for (const bar of bars) combined.set(bar.time, bar);
              recovered = [...combined.values()].sort((a, b) => a.time - b.time);
            } catch (error) {
              if (controller.signal.aborted) return;
              // Listeners whose anchor was present can still consume this poll.
            }
          }
          for (const [id, listener] of listeners) {
            if (group.listeners.get(id) !== listener) continue;
            if (listener.pendingBar) {
              const pending = listener.pendingBar;
              const failure = this.notifyBar(listener, pending);
              if (group.listeners.get(id) !== listener || controller.signal.aborted) continue;
              if (failure) {
                this.publish(listener, { status: 'error', error: failure });
                continue;
              }
              listener.lastTime = pending.time;
              listener.pendingBar = undefined;
            }
            if (listener.lastTime !== null && last.time < listener.lastTime) {
              // Replaying a retained bar does not make an older server response
              // fresh. Keep the prior status until a current poll succeeds.
              continue;
            }
            if (listener.lastTime !== null && last.time > listener.lastTime) {
              const anchor = recovered.findIndex(bar => bar.time === listener.lastTime);
              if (anchor < 0) {
                const error = new Error('UDF polling: previous bar unavailable');
                this.publish(listener, { status: 'error', error });
                if (group.listeners.get(id) === listener) this.notifyError(listener, error);
                continue;
              }
              let failed = false;
              for (const bar of recovered.slice(anchor, -1)) {
                const failure = this.notifyBar(listener, bar);
                if (group.listeners.get(id) !== listener || controller.signal.aborted) { failed = true; break; }
                if (failure) {
                  listener.pendingBar = bar;
                  this.publish(listener, { status: 'error', error: failure });
                  failed = true; break;
                }
                listener.lastTime = bar.time;
              }
              if (failed) continue;
            }
            const failure = this.notifyBar(listener, last);
            if (group.listeners.get(id) !== listener || controller.signal.aborted) continue;
            if (failure) {
              listener.pendingBar = last;
              this.publish(listener, { status: 'error', error: failure });
              continue;
            }
            listener.lastTime = last.time;
            this.publish(listener, { status: 'ready' });
          }
        }).catch((error: unknown) => {
          if (!controller.signal.aborted) for (const [id, listener] of listeners) {
            if (group.listeners.get(id) === listener) {
              const failure = error instanceof Error ? error : new Error(String(error));
              this.publish(listener, { status: 'error', error: failure });
              if (group.listeners.get(id) === listener) this.notifyError(listener, failure);
            }
          }
        }).finally(() => { if (group.pending === controller) group.pending = undefined; });
    }
  }

  // Consumer errors are retained with this listener and its failed bar is
  // retried before any later update. Other listeners remain unaffected.
  private notifyBar(listener: Listener, bar: Bar): Error | null {
    try { listener.callback(bar); return null; }
    catch (error) { return error instanceof Error ? error : new Error(String(error)); }
  }
  private notifyError(listener: Listener, error: Error): void { try { listener.onError?.(error); } catch { /* Isolate consumers. */ } }
}

function periodSeconds(resolution: string): number {
  const seconds = /^([1-9]\d*)S$/.exec(resolution);
  if (seconds) return Number(seconds[1]);
  const match = /^(\d+)?([DWM])$/.exec(resolution);
  if (match) return Number(match[1] || 1) * ({ D: 86400, W: 604800, M: 2678400 } as Record<string, number>)[match[2]];
  if (/^[1-9]\d*$/.test(resolution)) return Number(resolution) * 60;
  throw new Error(`Unsupported UDF polling resolution: ${resolution}`);
}
