import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

const state = vi.hoisted(() => ({ sockets: [] as any[], proxy: { proxy: true } }));
vi.mock('ws', () => ({
  default: class MockSocket extends EventEmitter {
    static OPEN = 1;
    readyState = 0;
    send = vi.fn();
    constructor(public url: string, public options: unknown) { super(); state.sockets.push(this); }
    open() { this.readyState = 1; this.emit('open'); }
    close() { this.readyState = 3; this.emit('close'); }
  },
}));
vi.mock('../src/market/proxy', () => ({ getWsProxyAgent: () => state.proxy, getUndiciDispatcher: () => undefined }));
import { OkxMarketProvider } from '../src/market/okx-provider';

afterEach(() => { vi.useRealTimers(); state.sockets.length = 0; });

describe('OKX websocket channels', () => {
  it('routes subscriptions and updates to their respective connections and reconnects independently', async () => {
    vi.useFakeTimers();
    const provider = new OkxMarketProvider();
    const [publicSocket, businessSocket] = state.sockets;
    expect(publicSocket.url).toBe('wss://ws.okx.com/ws/v5/public');
    expect(businessSocket.url).toBe('wss://ws.okx.com/ws/v5/business');
    expect(publicSocket.options).toEqual({ agent: state.proxy, handshakeTimeout: 5000 });
    expect(businessSocket.options).toEqual(publicSocket.options);
    const statuses: string[] = [];
    provider.subscribeConnectionStatus(s => statuses.push(s));
    const bar = vi.fn();
    const ticker = vi.fn();
    const unsubBar = provider.subscribeBars('BTCUSDT', '1', bar);
    const unsubTicker = provider.subscribeTicker('BTCUSDT', ticker);
    publicSocket.open();
    expect(statuses.at(-1)).toBe('connecting');
    businessSocket.open();
    expect(statuses.at(-1)).toBe('connected');
    const sent = (socket: any) => socket.send.mock.calls.map(([message]: [string]) => JSON.parse(message));
    expect(sent(publicSocket)).toEqual([{ op: 'subscribe', args: [{ channel: 'tickers', instId: 'BTC-USDT' }] }]);
    expect(sent(businessSocket)).toEqual([{ op: 'subscribe', args: [{ channel: 'candle1m', instId: 'BTC-USDT' }] }]);
    businessSocket.emit('message', Buffer.from(JSON.stringify({ arg: { channel: 'candle1m', instId: 'BTC-USDT' }, data: [['1000', '1', '3', '1', '2', '4', '8', '8', '0']] })));
    publicSocket.emit('message', Buffer.from(JSON.stringify({ arg: { channel: 'tickers', instId: 'BTC-USDT' }, data: [{ last: '2', open24h: '1', high24h: '3', low24h: '1', vol24h: '4', volCcy24h: '8', bidPx: '1', askPx: '2', bidSz: '1', askSz: '1', ts: '1000' }] })));
    expect(bar).toHaveBeenCalledWith(expect.objectContaining({ time: 1000, close: 2 }));
    expect(ticker).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'BTC-USDT', lastPrice: 2 }));
    businessSocket.close();
    expect(statuses.at(-1)).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(5000);
    const replacement = state.sockets[2];
    expect(replacement.url).toBe(businessSocket.url);
    replacement.open();
    expect(statuses.at(-1)).toBe('connected');
    expect(sent(replacement)).toEqual([{ op: 'subscribe', args: [{ channel: 'candle1m', instId: 'BTC-USDT' }] }]);
    expect(sent(publicSocket)).toHaveLength(1);
    const lateUpdate = Buffer.from(JSON.stringify({ arg: { channel: 'candle1m', instId: 'BTC-USDT' }, data: [['1000', '1', '3', '1', '9', '4', '8', '8', '0']] }));
    businessSocket.emit('message', lateUpdate);
    expect(bar).toHaveBeenCalledTimes(1);
    replacement.emit('message', lateUpdate);
    expect(bar).toHaveBeenCalledTimes(2);
    expect(bar).toHaveBeenLastCalledWith(expect.objectContaining({ close: 9 }));
    unsubBar();
    unsubTicker();
    expect(sent(replacement)[1].op).toBe('unsubscribe');
    expect(sent(publicSocket)[1].op).toBe('unsubscribe');
    await provider.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.sockets).toHaveLength(3);
  });
});
