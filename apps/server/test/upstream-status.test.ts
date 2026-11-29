import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sockets = vi.hoisted(() => [] as any[]);
vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeSocket extends EventEmitter {
    static OPEN = 1;
    readyState = 0;
    send = vi.fn();
    close = vi.fn();
    constructor() { super(); sockets.push(this); }
  }
  return { default: FakeSocket };
});

describe('upstream websocket status', () => {
  afterEach(() => { vi.useRealTimers(); sockets.length = 0; });
  it('binance reports real socket transitions and cancels reconnect on close', async () => {
    vi.useFakeTimers();
    const Provider = (await import('../src/market/binance-provider')).BinanceMarketProvider;
    const provider = new Provider();
    const statuses: string[] = [];
    const stop = provider.subscribeConnectionStatus((status) => statuses.push(status));
    sockets[0].readyState = 1;
    sockets[0].emit('open');
    sockets[0].emit('close');
    await vi.advanceTimersByTimeAsync(5000);
    expect(statuses).toEqual(['connecting', 'connected', 'disconnected', 'connecting']);
    expect(sockets).toHaveLength(2);
    sockets[1].readyState = 1;
    sockets[1].emit('open');
    expect(statuses.at(-1)).toBe('connected');
    stop();
    await provider.close();
    sockets[1].emit('close');
    await vi.advanceTimersByTimeAsync(5000);
    expect(sockets).toHaveLength(2);
    expect(statuses.at(-1)).toBe('connected');
  });

  it('okx requires both connections and reconnects only the failed channel', async () => {
    vi.useFakeTimers();
    const { OkxMarketProvider } = await import('../src/market/okx-provider');
    const provider = new OkxMarketProvider();
    const statuses: string[] = [];
    provider.subscribeConnectionStatus(status => statuses.push(status));
    expect(sockets).toHaveLength(2);
    sockets[0].readyState = 1;
    sockets[0].emit('open');
    expect(statuses).toEqual(['connecting']);
    sockets[1].readyState = 1;
    sockets[1].emit('open');
    expect(statuses.at(-1)).toBe('connected');
    sockets[1].readyState = 3;
    sockets[1].emit('close');
    expect(statuses.at(-1)).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(5000);
    expect(statuses.at(-1)).toBe('connecting');
    expect(sockets).toHaveLength(3);
    sockets[2].readyState = 1;
    sockets[2].emit('open');
    expect(statuses.at(-1)).toBe('connected');
    sockets[0].readyState = 3;
    sockets[0].emit('close');
    expect(statuses.at(-1)).toBe('disconnected');
    await provider.close();
    expect(sockets[2].close).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sockets).toHaveLength(3);
    expect(statuses.at(-1)).toBe('disconnected');
  });
});
