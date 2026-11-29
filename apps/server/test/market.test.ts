import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createServer } from '../src/server';
import { marketHub } from '../src/market/market-hub';
import type { FastifyInstance } from 'fastify';

describe('Market Hub Integration Tests', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/market/symbols should return supported symbol metadata', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/market/symbols?exchange=MOCK',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.symbols).toBeInstanceOf(Array);
    expect(body.symbols.length).toBeGreaterThanOrEqual(5);

    const btc = body.symbols.find((s: any) => s.name === 'BTCUSDT');
    expect(btc).toBeDefined();
    expect(btc.pricescale).toBe(100);
    expect(btc.has_intraday).toBe(true);
  });

  it('GET /api/market/bars should return deterministic historical candles', async () => {
    const from = 1700000000;
    const to = 1700003600;

    const res = await app.inject({
      method: 'GET',
      url: `/api/market/bars?symbol=BTCUSDT&resolution=1&from=${from}&to=${to}&exchange=MOCK`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.bars).toBeInstanceOf(Array);
    expect(body.source).toBe('mock');
    expect(body.bars.length).toBeGreaterThan(0);

    const first = body.bars[0];
    expect(first.open).toBeGreaterThan(0);
    expect(first.high).toBeGreaterThanOrEqual(first.open);
    expect(first.low).toBeLessThanOrEqual(first.open);
    expect(first.close).toBeGreaterThan(0);
  });

  it('preserves empty provider results and propagates failures', async () => {
    const provider = { getBars: vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('upstream unavailable')) };
    const spy = vi.spyOn(marketHub as any, 'getProvider').mockReturnValue(provider);
    try {
      const empty = await app.inject('/api/market/bars?symbol=BTCUSDT&resolution=1&exchange=BINANCE');
      expect(empty.statusCode).toBe(200);
      expect(empty.json().bars).toEqual([]);
      const failed = await app.inject('/api/market/bars?symbol=BTCUSDT&resolution=1&exchange=BINANCE');
      expect(failed.statusCode).toBe(500);
      expect(failed.json().error).toBe('upstream unavailable');
    } finally { spy.mockRestore(); }
  });

  it('GET /api/market/bars with countBack and to should strictly return bars ending at or before to', async () => {
    const to = 1700003600;
    const countBack = 10;

    const res = await app.inject({
      method: 'GET',
      url: `/api/market/bars?symbol=BTCUSDT&resolution=1&to=${to}&countBack=${countBack}&exchange=MOCK`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.bars).toBeInstanceOf(Array);
    expect(body.bars.length).toBeLessThanOrEqual(countBack);
    // Every returned bar must have time <= to (in milliseconds)
    const toMs = to * 1000;
    for (const b of body.bars) {
      expect(b.time).toBeLessThanOrEqual(toMs);
    }
  });

  it('propagates ticker and symbol provider failures without mock data', async () => {
    const provider = { getTicker: vi.fn().mockRejectedValue(new Error('ticker unavailable')), getSymbols: vi.fn().mockRejectedValue(new Error('symbols unavailable')) };
    const spy = vi.spyOn(marketHub as any, 'getProvider').mockReturnValue(provider);
    try {
      const ticker = await app.inject('/api/market/ticker?symbol=BTCUSDT&exchange=BINANCE');
      expect(ticker.statusCode).toBe(500);
      expect(ticker.json().error).toBe('ticker unavailable');
      const symbols = await app.inject('/api/market/symbols?exchange=BINANCE');
      expect(symbols.statusCode).toBe(500);
      expect(symbols.json().message).toBe('symbols unavailable');
    } finally { spy.mockRestore(); }
  });

  it('expires cached prices and bounds the cache', () => {
    vi.useFakeTimers();
    try {
      const hub = marketHub as any;
      for (let i = 0; i < 1001; i++) hub.recordPrice(`BINANCE:S${i}`, { exchange: 'BINANCE', symbol: `S${i}`, price: i + 1, timestamp: Date.now() });
      expect(hub.latestPrices.size).toBe(1000);
      expect(marketHub.getLatestPrice('BINANCE', 'S0')).toBeUndefined();
      expect(marketHub.getLatestPrice('BINANCE', 'S1000')).toBe(1001);
      vi.advanceTimersByTime(60_001);
      expect(marketHub.getLatestPrice('BINANCE', 'S1000')).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it('GET /api/market/ticker should return valid 24h ticker metrics', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/market/ticker?symbol=BTCUSDT&exchange=MOCK',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toBe('mock');
    expect(body.quote).toBeDefined();
    expect(body.quote.symbol).toBe('BTCUSDT');
    expect(body.quote.lastPrice).toBeGreaterThan(0);
    expect(body.quote.high24h).toBeGreaterThanOrEqual(body.quote.low24h);
  });

  it('serves Pine candle pages with millisecond bounds in explicit test market mode', async () => {
    const latest = await app.inject('/api/market/pine-bars?exchange=OKX&symbol=ETH-USDT&resolution=5&countBack=3');
    expect(latest.statusCode).toBe(200);
    expect(latest.json().bars).toHaveLength(3);

    const to = Date.UTC(2024, 0, 1, 0, 12);
    const from = to - 17 * 60_000;
    const historical = await app.inject(`/api/market/pine-bars?exchange=BINANCE&symbol=BTCUSDT&resolution=5&from=${from}&to=${to}&countBack=10`);
    expect(historical.statusCode).toBe(200);
    expect(historical.json().bars.map((bar: { time: number }) => bar.time)).toEqual([0, 5, 10, 15].map((minutes) => from + minutes * 60_000));
  });

  it('rejects unsupported Pine markets rather than substituting a feed', async () => {
    const invalid = await app.inject('/api/market/pine-bars?exchange=NYSE&symbol=AAPL&resolution=1');
    expect(invalid.statusCode).toBe(400);
  });
});
