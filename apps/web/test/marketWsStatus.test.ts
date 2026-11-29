import { afterEach, describe, expect, it, vi } from 'vitest';

describe('market websocket connection', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

  it('reports disconnect and recovery without emitting simulated bars', async () => {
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
    const statuses: string[] = [];
    const onBar = vi.fn();
    const onError = vi.fn();
    const stopErrors = marketWs.subscribeErrors(onError);
    const stopStatus = marketWs.subscribeStatus((status) => statuses.push(status));
    const stopBar = marketWs.subscribeBars('BINANCE', 'BTCUSDT', '1', onBar);
    sockets[0].onopen?.();
    sockets[0].onmessage?.({ data: JSON.stringify({ type: 'error', message: 'market unavailable' }) });
    expect(onError).toHaveBeenCalledWith('market unavailable');
    sockets[0].onclose?.();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onBar).not.toHaveBeenCalled();
    sockets[1].onopen?.();
    expect(statuses).toEqual(['connecting', 'connected', 'disconnected', 'connecting', 'connected']);
    expect(sockets[1].send).toHaveBeenCalledOnce();
    stopBar(); stopStatus(); stopErrors();
  });
  it('tracks each upstream and clears stale state on browser reconnect', async () => {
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
    const updates: any[] = [];
    const stop = marketWs.subscribeUpstreamStatus('BINANCE', (status) => updates.push(status));
    sockets[0].onopen?.();
    sockets[0].onmessage?.({ data: JSON.stringify({ type: 'upstream_status', exchange: 'BINANCE', source: 'mock', status: 'connected' }) });
    sockets[0].onclose?.();
    await vi.advanceTimersByTimeAsync(5000);
    sockets[1].onopen?.();
    expect(updates).toEqual([
      { exchange: 'BINANCE', source: 'unknown', status: 'connecting' },
      { exchange: 'BINANCE', source: 'mock', status: 'connected' },
      { exchange: 'BINANCE', source: 'unknown', status: 'disconnected' },
      { exchange: 'BINANCE', source: 'unknown', status: 'connecting' },
    ]);
    expect(JSON.parse(sockets[1].send.mock.calls[0][0])).toEqual({ action: 'subscribe_upstream_status', exchange: 'BINANCE' });
    stop();
    expect(JSON.parse(sockets[1].send.mock.calls[1][0])).toEqual({ action: 'unsubscribe_upstream_status', exchange: 'BINANCE' });
  });
});
