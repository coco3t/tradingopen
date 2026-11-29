import type { UdfClient } from './udf-client';

export type UdfClockState =
  | { status: 'idle' | 'loading' | 'unsupported' | 'expired' | 'disposed' }
  | { status: 'fresh'; seconds: number; requestStartedAt: number; receivedAt: number; wallRequestStartedAt: number; wallReceivedAt: number }
  | { status: 'error'; error: Error };

/** An explicitly refreshed sample, never an extrapolated clock. Each instance owns its request. */
export class UdfServerClock {
  private state: UdfClockState = { status: 'idle' };
  private listeners = new Set<(state: UdfClockState) => void>();
  private pending?: AbortController;
  private expiry?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private disposed = false;

  constructor(private readonly client: UdfClient, private readonly maxAgeMs: number, private readonly onDispose?: () => void) {
    if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) throw new Error('Invalid UDF clock max age');
  }

  getState(): UdfClockState { return this.state; }
  subscribe(listener: (state: UdfClockState) => void): () => void {
    if (this.disposed) { listener(this.state); return () => {}; }
    this.listeners.add(listener);
    listener(this.state);
    return () => { this.listeners.delete(listener); };
  }
  private publish(state: UdfClockState): void {
    this.state = state;
    for (const listener of [...this.listeners]) {
      if (this.state !== state) break;
      if (!this.listeners.has(listener)) continue;
      try { listener(state); } catch { /* One observer must not block others. */ }
    }
  }
  refresh(): void {
    if (this.disposed) return;
    this.invalidate();
    const generation = this.generation;
    const controller = new AbortController();
    this.pending = controller;
    this.publish({ status: 'loading' });
    if (this.disposed || generation !== this.generation) return;
    void this.client.configuration().then(async config => {
      if (this.disposed || generation !== this.generation) return;
      if (config.supports_time !== true) { this.pending = undefined; this.publish({ status: 'unsupported' }); return; }
      // Capture only the actual /time request, not configuration loading. The
      // monotonic samples allow callers to bound network uncertainty and age.
      const requestStartedAt = performance.now();
      const wallRequestStartedAt = Date.now();
      const seconds = await this.client.serverTime(controller.signal);
      if (this.disposed || generation !== this.generation) return;
      const receivedAt = performance.now();
      const wallReceivedAt = Date.now();
      if (![requestStartedAt, receivedAt, wallRequestStartedAt, wallReceivedAt].every(Number.isFinite) || receivedAt < requestStartedAt) {
        throw new Error('UDF clock: invalid local clock sample');
      }
      this.pending = undefined;
      this.publish({ status: 'fresh', seconds, requestStartedAt, receivedAt, wallRequestStartedAt, wallReceivedAt });
      if (this.disposed || generation !== this.generation) return;
      this.expiry = setTimeout(() => { this.expiry = undefined; if (!this.disposed && generation === this.generation) this.publish({ status: 'expired' }); }, this.maxAgeMs);
    }).catch((error: unknown) => {
      if (this.disposed || generation !== this.generation) return;
      this.pending = undefined;
      this.publish({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) });
    });
  }
  /** Cancel invalidates the sample as well as any in-flight request. */
  cancel(): void {
    if (this.disposed) return;
    this.invalidate();
    this.publish({ status: 'idle' });
  }
  private invalidate(): void {
    ++this.generation;
    this.pending?.abort(); this.pending = undefined;
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = undefined;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.invalidate();
    this.publish({ status: 'disposed' });
    this.listeners.clear();
    this.onDispose?.();
  }
}
