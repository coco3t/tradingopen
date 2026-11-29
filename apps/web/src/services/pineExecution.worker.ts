import { PineBatchExecutor, type PineBatchRequest, type PineBatchResponse } from './pineExecutionBatch';
import type { Bar, PineMarketRequest } from '@tradingopen/pine-engine';

let nextMarketRequest = 0;
const pending = new Map<number, { resolve: (bars: Bar[]) => void; reject: (error: Error) => void; cleanup: () => void }>();
const executor = new PineBatchExecutor(({ signal, ...request }: PineMarketRequest) => new Promise<Bar[]>((resolve, reject) => {
  if (signal?.aborted) { reject(new Error('Pine market request aborted.')); return; }
  const marketId = ++nextMarketRequest;
  const abort = () => { pending.delete(marketId); worker.postMessage({ type: 'market-cancel', marketId }); reject(new Error('Pine market request aborted.')); };
  signal?.addEventListener('abort', abort, { once: true });
  pending.set(marketId, { resolve, reject, cleanup: () => signal?.removeEventListener('abort', abort) });
  worker.postMessage({ type: 'market-request', marketId, request });
}));
const worker = self as unknown as {
  onmessage: (event: MessageEvent<PineBatchRequest | { type: 'market-result'; marketId: number; bars?: Bar[]; error?: string }>) => void;
  postMessage: (message: PineBatchResponse | { id: number; failure: string } | { type: 'market-request'; marketId: number; request: Omit<PineMarketRequest, 'signal'> } | { type: 'market-cancel'; marketId: number }) => void;
};

worker.onmessage = async ({ data }) => {
  if ('type' in data) {
    const task = pending.get(data.marketId);
    if (task) {
      pending.delete(data.marketId);
      task.cleanup();
      if (data.error !== undefined) task.reject(new Error(data.error)); else task.resolve(data.bars ?? []);
    }
    return;
  }
  try {
    worker.postMessage(await executor.run(data));
  } catch (error) {
    worker.postMessage({ id: data.id, failure: error instanceof Error ? error.message : String(error) });
  }
};
