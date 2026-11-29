import type { Bar } from '@tradingopen/shared';
import type { PineMarketRequest } from '@tradingopen/pine-engine';
import type { PineBatchExecutor, PineBatchRequest, PineBatchResponse, PineExecutionMode } from './pineExecutionBatch';
import { comparePineBars } from './pineBarUpdate';

type ExecutionScope = {
  worker?: Worker;
  workerUnavailable: boolean;
  cancel?: () => void;
  legacy?: PineBatchExecutor;
  legacyController?: AbortController;
  lastFrame?: { id: number; context: string; mode: PineExecutionMode; bars: Bar[] };
  pending: Promise<void>;
};

// The default scope preserves the existing active-chart callers. Explicit chart scopes
// must be invalidated when their chart/session is destroyed or replaced.
const DEFAULT_SCOPE = Symbol('active chart');
const scopes = new Map<string | symbol, ExecutionScope>();
type MarketLoader = (request: PineMarketRequest) => Promise<Bar[]>;
const marketLoaders = new Map<string, { loader: MarketLoader }>();
let nextBatch = 0;

/** Bind the external loader to one chart. Cleanup only removes its own registration. */
export function registerPineMarketSource(chartId: string, loader: MarketLoader): () => void {
  invalidatePineWorkerContext(chartId);
  const owner = { loader };
  marketLoaders.set(chartId, owner);
  return () => {
    if (marketLoaders.get(chartId) !== owner) return;
    marketLoaders.delete(chartId);
    invalidatePineWorkerContext(chartId);
  };
}

function scopeFor(key: string | symbol): ExecutionScope {
  let scope = scopes.get(key);
  if (!scope) {
    scope = { workerUnavailable: false, pending: Promise.resolve() };
    scopes.set(key, scope);
  }
  return scope;
}

function executionMode(): PineExecutionMode {
  try {
    const mode = localStorage.getItem('tradingopen_pine_execution_mode');
    if (mode === 'legacy' || mode === 'full') return mode;
  } catch {}
  return 'incremental';
}

export function profilePine(event: string, detail: Record<string, unknown>): void {
  try {
    if (localStorage.getItem('tradingopen_pine_profile') === '1') performance.mark(`pine:${event}`, { detail });
  } catch {}
}

function terminateWorker(scope: ExecutionScope): void {
  scope.worker?.terminate();
  scope.worker = undefined;
}

/** Invalidate only the given chart; omitting chartId targets the legacy active-chart scope. */
export function invalidatePineWorkerContext(chartId?: string): void {
  const key = chartId ?? DEFAULT_SCOPE;
  const scope = scopes.get(key);
  if (!scope) return;
  scopes.delete(key);
  scope.cancel?.();
  scope.legacyController?.abort();
  terminateWorker(scope);
}

function send(scope: ExecutionScope, request: PineBatchRequest, loader?: MarketLoader): Promise<PineBatchResponse> {
  scope.worker ??= new Worker(new URL('./pineExecution.worker.ts', import.meta.url), { type: 'module' });
  const current = scope.worker;
  return new Promise((resolve, reject) => {
    const marketRequests = new Map<number, AbortController>();
    const finish = () => {
      clearTimeout(timeout);
      for (const controller of marketRequests.values()) controller.abort();
      marketRequests.clear();
      scope.cancel = undefined;
      current.onmessage = current.onerror = current.onmessageerror = null;
    };
    const fail = (error: unknown) => {
      finish();
      reject(error);
    };
    const timeout = setTimeout(() => fail(new Error('Pine Worker did not respond.')), 20_000 * Math.max(1, request.studies.length));
    scope.cancel = () => fail(new Error('Pine chart context changed.'));
    current.onmessage = (event: MessageEvent<PineBatchResponse | { id: number; failure: string } | { type: 'market-request'; marketId: number; request: Omit<PineMarketRequest, 'signal'> } | { type: 'market-cancel'; marketId: number }>) => {
      const response = event.data;
      if ('type' in response) {
        if (response.type === 'market-cancel') { marketRequests.get(response.marketId)?.abort(); marketRequests.delete(response.marketId); return; }
        const controller = new AbortController();
        marketRequests.set(response.marketId, controller);
        const task = loader ? Promise.resolve().then(() => loader({ ...response.request, signal: controller.signal })) : Promise.reject(new Error('Pine secondary market data unavailable from the current chart feed.'));
        void task.then(bars => {
          if (!controller.signal.aborted) current.postMessage({ type: 'market-result', marketId: response.marketId, bars });
        }, error => {
          if (!controller.signal.aborted) current.postMessage({ type: 'market-result', marketId: response.marketId, error: error instanceof Error ? error.message : String(error) });
        }).finally(() => marketRequests.delete(response.marketId));
        return;
      }
      if (response.id !== request.id) return;
      if ('failure' in response) {
        fail(new Error(response.failure));
        return;
      }
      finish();
      resolve(response);
    };
    current.onerror = event => fail(new Error(event.message || 'Pine Worker failed.'));
    current.onmessageerror = () => fail(new Error('Could not read the Pine Worker result.'));
    try {
      current.postMessage(request);
    } catch (error) {
      fail(error);
    }
  });
}

export function executePineBatch(
  request: Omit<PineBatchRequest, 'id' | 'mode' | 'update'>,
  bars: Bar[],
  isCurrent: () => boolean,
  chartId?: string,
): Promise<PineBatchResponse> {
  const key = chartId ?? DEFAULT_SCOPE;
  const scope = scopeFor(key);
  const loader = chartId === undefined ? undefined : marketLoaders.get(chartId)?.loader;
  const id = ++nextBatch;
  // Own the snapshot while this request waits behind earlier work.
  const snapshot = bars.map(bar => ({ ...bar }));
  // Queued requests must not retain mutable study inputs or styles from the store.
  const taskRequest = structuredClone(request);
  const context = JSON.stringify(taskRequest.context);
  const current = () => scopes.get(key) === scope && isCurrent();
  const empty = (): PineBatchResponse => ({ id, studies: [], duration: 0 });
  const task = scope.pending.then(async () => {
    if (!current()) return empty();
    const mode = executionMode();
    const sameFrame = scope.lastFrame?.context === context && scope.lastFrame.mode === mode &&
      taskRequest.studies.every(study => study.baseBatch === scope.lastFrame?.id);
    const update = comparePineBars(sameFrame ? scope.lastFrame?.bars : undefined, snapshot);
    if (mode !== 'legacy' && !scope.workerUnavailable) {
      try {
        const response = await send(scope, { ...taskRequest, id, mode, update }, loader);
        if (!current()) { terminateWorker(scope); scope.lastFrame = undefined; return empty(); }
        scope.lastFrame = { id, context, mode, bars: snapshot };
        return response;
      } catch {
        terminateWorker(scope);
        scope.lastFrame = undefined;
        if (!current()) return empty();
        try {
          const response = await send(scope, { ...taskRequest, id, mode, update: { bars: snapshot } }, loader);
          if (!current()) { terminateWorker(scope); return empty(); }
          scope.lastFrame = { id, context, mode, bars: snapshot };
          return response;
        } catch {
          terminateWorker(scope);
          scope.lastFrame = undefined;
          if (current()) {
            scope.workerUnavailable = true;
          }
        }
      }
    }
    if (!current()) return empty();
    if (!scope.legacy) {
      const controller = new AbortController();
      scope.legacyController = controller;
      const legacyLoader = loader && ((request: PineMarketRequest) => loader({ ...request, signal: request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal }));
      scope.legacy = new (await import('./pineExecutionBatch')).PineBatchExecutor(legacyLoader);
    }
    if (!current()) return empty();
    scope.lastFrame = undefined;
    const response = await scope.legacy.run({ ...taskRequest, id, mode: 'legacy', update: { bars: snapshot } });
    if (!current()) { scope.legacy = undefined; return empty(); }
    return response;
  });
  scope.pending = task.then(() => undefined, () => undefined);
  return task;
}
