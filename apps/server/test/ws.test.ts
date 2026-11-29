import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import WebSocket from 'ws';
import { createServer } from '../src/server';
import type { FastifyInstance } from 'fastify';

describe('WebSocket Market Stream Integration Tests', () => {
  let app: FastifyInstance;
  let wsUrl: string;

  beforeAll(async () => {
    app = await createServer();
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as any).port;
    wsUrl = `ws://127.0.0.1:${port}/ws/market`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('should connect, handle ping/pong and receive market updates', async () => {
    const ws = new WebSocket(wsUrl);

    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });

    // 1. Test ping / pong
    const pongPromise = new Promise<any>((resolve) => {
      const listener = (data: WebSocket.RawData) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'pong') {
          ws.off('message', listener);
          resolve(msg);
        }
      };
      ws.on('message', listener);
    });

    ws.send(JSON.stringify({ action: 'ping' }));
    const pong = await pongPromise;
    expect(pong.type).toBe('pong');
    expect(pong.timestamp).toBeGreaterThan(0);

    const statusPromise = new Promise<any>((resolve) => {
      const listener = (data: WebSocket.RawData) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'upstream_status') { ws.off('message', listener); resolve(msg); }
      };
      ws.on('message', listener);
    });
    ws.send(JSON.stringify({ action: 'subscribe_upstream_status', exchange: 'BINANCE' }));
    expect(await statusPromise).toEqual({ type: 'upstream_status', exchange: 'BINANCE', source: 'mock', status: 'connected' });
    ws.send(JSON.stringify({ action: 'unsubscribe_upstream_status', exchange: 'BINANCE' }));

    // 2. Test subscribe ticker
    const tickerPromise = new Promise<any>((resolve) => {
      const listener = (data: WebSocket.RawData) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ticker_update' && msg.symbol === 'BTCUSDT') {
          ws.off('message', listener);
          resolve(msg);
        }
      };
      ws.on('message', listener);
    });

    ws.send(JSON.stringify({ action: 'subscribe_ticker', symbol: 'BTCUSDT', exchange: 'MOCK' }));
    const tickerMsg = await tickerPromise;
    expect(tickerMsg.type).toBe('ticker_update');
    expect(tickerMsg.quote.lastPrice).toBeGreaterThan(0);

    // 3. Test subscribe bars
    const barPromise = new Promise<any>((resolve) => {
      const listener = (data: WebSocket.RawData) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'bar_update' && msg.symbol === 'BTCUSDT') {
          ws.off('message', listener);
          resolve(msg);
        }
      };
      ws.on('message', listener);
    });

    ws.send(JSON.stringify({ action: 'subscribe_bars', symbol: 'BTCUSDT', resolution: '1', exchange: 'MOCK' }));
    const barMsg = await barPromise;
    expect(barMsg.type).toBe('bar_update');
    expect(barMsg.bar.close).toBeGreaterThan(0);

    ws.close();
  });
});
