import { expect, it, vi } from 'vitest';
import { executePineBatch, registerPineMarketSource } from '../src/services/pineExecutionClient';
import type { PineMarketRequest } from '@tradingopen/pine-engine';

const start = Date.UTC(2024, 0, 1);
const bars = [0, 1, 2].map(i => ({ time: start + i * 60_000, open: i, high: i, low: i, close: i, volume: 1 }));
const request = { context: { generation: 1, symbol: 'NYSE:ABC', timeframe: '1', externalMarket: true }, activeIds: ['s'], studies: [{ id: 's', code: '//@version=6\nindicator("test")\nplot(request.security("NASDAQ:XYZ", "1", close))', inputs: {}, styles: {} }] };

it('keeps a newer registration even when an older owner cleans up', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'legacy' });
  const loader = vi.fn(async (_request: PineMarketRequest) => bars);
  const old = registerPineMarketSource('scope-owner', loader);
  const cleanup = registerPineMarketSource('scope-owner', loader);
  old();
  const result = await executePineBatch(request, bars, () => true, 'scope-owner');
  expect(result.studies[0].error).toBeUndefined();
  expect(loader).toHaveBeenCalled();
  cleanup();
  vi.unstubAllGlobals();
});

it('aborts a pending request when its chart is unregistered', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'legacy' });
  let signal: AbortSignal | undefined;
  const loader = vi.fn((request: PineMarketRequest) => new Promise<typeof bars>((_resolve, reject) => {
    signal = request.signal;
    signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const cleanup = registerPineMarketSource('scope-cancel', loader);
  const task = executePineBatch(request, bars, () => true, 'scope-cancel');
  await vi.waitFor(() => expect(loader).toHaveBeenCalled());
  cleanup();
  expect(signal?.aborted).toBe(true);
  expect((await task).studies).toEqual([]);
  vi.unstubAllGlobals();
});
