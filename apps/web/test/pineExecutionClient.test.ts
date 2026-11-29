import { afterEach, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import { executePineBatch, invalidatePineWorkerContext } from '../src/services/pineExecutionClient';
import type { PineBatchRequest } from '../src/services/pineExecutionBatch';

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  requests: PineBatchRequest[] = [];
  terminated = false;
  constructor() { FakeWorker.instances.push(this); }
  postMessage(request: PineBatchRequest) { this.requests.push(request); }
  terminate() { this.terminated = true; }
  reply() {
    const request = this.requests.at(-1)!;
    this.onmessage?.({ data: { id: request.id, studies: [{ id: 'same' }], duration: 1 } } as MessageEvent);
  }
}
const request = { context: { generation: 1, symbol: 'BTCUSDT', exchange: 'BINANCE' as const, timeframe: '1' }, studies: [], activeIds: [] };
const bar = (close: number): Bar => ({ time: 1, open: 1, high: 2, low: 0, close, volume: 1, isClosed: false });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

afterEach(() => {
  invalidatePineWorkerContext('a');
  invalidatePineWorkerContext('b');
  invalidatePineWorkerContext();
  vi.unstubAllGlobals();
  FakeWorker.instances = [];
});

it('isolates concurrent charts and cancels only the destroyed chart, including an ID reuse', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const a = executePineBatch(request, [bar(1)], () => true, 'a');
  const b = executePineBatch(request, [bar(2)], () => true, 'b');
  await flush();
  const [wa, wb] = FakeWorker.instances;
  expect(wa.requests[0].update.bars[0].close).toBe(1);
  expect(wb.requests[0].update.bars[0].close).toBe(2);
  invalidatePineWorkerContext('a');
  const replacement = executePineBatch(request, [bar(3)], () => true, 'a');
  await flush();
  const replacementWorker = FakeWorker.instances[2];
  expect(wa.terminated).toBe(true);
  expect(wb.terminated).toBe(false);
  wb.reply();
  replacementWorker.reply();
  expect((await a).studies).toEqual([]);
  expect((await b).studies).toHaveLength(1);
  expect((await replacement).studies).toHaveLength(1);
});

it('discards a stale result and starts its successor from a full snapshot', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  let current = true;
  const first = executePineBatch(request, [bar(1)], () => current, 'a');
  await flush();
  const worker = FakeWorker.instances[0];
  const second = executePineBatch(request, [bar(2)], () => true, 'a');
  current = false;
  worker.reply();
  expect((await first).studies).toEqual([]);
  await flush();
  const fresh = FakeWorker.instances[1];
  expect(fresh.requests[0].update).toEqual({ bars: [bar(2)] });
  fresh.reply();
  expect((await second).studies).toHaveLength(1);
});

it('uses only the matching applied batch as an incremental baseline', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const study = { id: 'same', code: '', inputs: {}, styles: {} };
  const first = executePineBatch({ ...request, studies: [study] }, [bar(1)], () => true, 'a');
  await flush();
  const worker = FakeWorker.instances[0];
  worker.reply();
  const result = await first;
  const second = executePineBatch({ ...request, studies: [{ ...study, baseBatch: result.id }] }, [bar(2)], () => true, 'a');
  await flush();
  expect(worker.requests[1].update).toEqual({ from: 0, bars: [bar(2)] });
  worker.reply();
  await second;
  const third = executePineBatch({ ...request, studies: [{ ...study, baseBatch: result.id }] }, [bar(1)], () => true, 'a');
  await flush();
  expect(worker.requests[2].update).toEqual({ bars: [bar(1)] });
  worker.reply();
  await third;
});


it('captures queued bars and study configuration before callers mutate them', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const first = executePineBatch(request, [bar(1)], () => true, 'a');
  await flush();
  const worker = FakeWorker.instances[0];
  const inputs = { length: 7 };
  const styles = { plot: { color: 'red' } };
  const bars = [bar(2)];
  const next = executePineBatch({ ...request, studies: [{ id: 'same', code: 'v1', inputs, styles }] }, bars, () => true, 'a');
  inputs.length = 99;
  styles.plot.color = 'blue';
  bars[0].close = 99;
  worker.reply();
  await first;
  await flush();
  expect(worker.requests[1].studies[0]).toMatchObject({ inputs: { length: 7 }, styles: { plot: { color: 'red' } } });
  expect(worker.requests[1].update.bars[0].close).toBe(2);
  worker.reply();
  await next;
});
