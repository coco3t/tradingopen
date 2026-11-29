import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

it('delivers ordered valid ticker updates independently per subscription and ignores old sockets', async () => {
  vi.useFakeTimers();
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor(_url: string) { sockets.push(this); }
    send = vi.fn();
    close = vi.fn();
  }
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' } });
  vi.stubGlobal('WebSocket', FakeSocket);
  const { marketWs } = await import('../src/services/ws');
  const binance = vi.fn();
  const okx = vi.fn();
  const stop1 = marketWs.subscribeTicker('BINANCE', 'BTCUSDT', binance);
  const stop2 = marketWs.subscribeTicker('OKX', 'BTCUSDT', okx);
  sockets[0].onopen?.();
  const send = (socket: FakeSocket, exchange: string, timestamp: number, lastPrice: number) => socket.onmessage?.({ data: JSON.stringify({ type: 'ticker_update', exchange, symbol: 'BTCUSDT', quote: { timestamp, lastPrice } }) });
  send(sockets[0], 'BINANCE', 100, 10);
  send(sockets[0], 'BINANCE', 100, 11);
  send(sockets[0], 'BINANCE', 99, 12);
  send(sockets[0], 'BINANCE', 101, 0);
  send(sockets[0], 'OKX', 99, 13);
  expect(binance.mock.calls.map(([q]) => q.lastPrice)).toEqual([10, 11]);
  expect(okx).toHaveBeenCalledOnce();
  sockets[0].onclose?.();
  await vi.advanceTimersByTimeAsync(5000);
  sockets[1].onopen?.();
  send(sockets[0], 'BINANCE', 102, 14);
  send(sockets[1], 'BINANCE', 101, 15);
  expect(binance.mock.calls.map(([q]) => q.lastPrice)).toEqual([10, 11, 15]);
  stop1(); stop2();
});
