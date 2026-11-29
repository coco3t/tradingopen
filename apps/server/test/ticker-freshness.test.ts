import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketHub } from '../src/market/market-hub';

describe('upstream ticker price freshness', () => {
  afterEach(() => vi.useRealTimers());

  it('rejects stale, future, invalid and out-of-order ticker prices before broadcasting quotes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const hub = new MarketHub();
    let onTicker!: (quote: any) => void;
    let onBar!: (bar: any) => void;
    (hub as any).getProvider = () => ({
      subscribeTicker: (_symbol: string, callback: typeof onTicker) => { onTicker = callback; return () => {}; },
      subscribeBars: (_symbol: string, _resolution: string, callback: typeof onBar) => { onBar = callback; return () => {}; },
    });
    const updates: number[] = [];
    const quotes: number[] = [];
    hub.on('price_update', (event) => updates.push(event.price));
    const stopTicker = hub.subscribeTicker('BINANCE', 'BTCUSDT', (quote) => quotes.push(quote.lastPrice));
    const stopBars = hub.subscribeBars('BINANCE', 'BTCUSDT', '60', () => {});
    const now = Date.now();
    onTicker({ lastPrice: 100, timestamp: now - 50_000 });
    onTicker({ lastPrice: 99, timestamp: now - 60_000 });
    onTicker({ lastPrice: 98, timestamp: now - 55_000 });
    onTicker({ lastPrice: 97, timestamp: now - 50_000 });
    onTicker({ lastPrice: 96, timestamp: now + 5_001 });
    onTicker({ lastPrice: NaN, timestamp: now });
    expect(hub.getLatestPrice('BINANCE', 'BTC-USDT')).toBe(97);
    expect(updates).toEqual([100, 97]);
    expect(quotes).toEqual([100, 97]);
    onBar({ close: 101, time: now - 3_600_000 });
    onTicker({ lastPrice: 98, timestamp: now - 55_000 });
    expect(hub.getLatestPrice('BINANCE', 'BTCUSDT')).toBe(97);
    vi.advanceTimersByTime(10_000);
    onBar({ close: 101, time: now - 3_600_000 });
    expect(hub.getLatestPrice('BINANCE', 'BTCUSDT')).toBeUndefined();
    onTicker({ lastPrice: 102, timestamp: Date.now() });
    expect(hub.getLatestPrice('BINANCE', 'BTCUSDT')).toBe(102);
    stopTicker(); stopBars();
    await hub.close();
  });

  it('expires a delayed ticker based on exchange time, not arrival time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const hub = new MarketHub();
    let onTicker!: (quote: any) => void;
    (hub as any).getProvider = () => ({ subscribeTicker: (_: string, callback: typeof onTicker) => { onTicker = callback; return () => {}; } });
    const stop = hub.subscribeTicker('OKX', 'BTC-USDT', () => {});
    onTicker({ lastPrice: 100, timestamp: Date.now() - 50_000 });
    vi.advanceTimersByTime(9_999);
    expect(hub.getLatestPrice('OKX', 'BTCUSDT')).toBe(100);
    vi.advanceTimersByTime(1);
    expect(hub.getLatestPrice('OKX', 'BTCUSDT')).toBeUndefined();
    stop();
    await hub.close();
  });
});
