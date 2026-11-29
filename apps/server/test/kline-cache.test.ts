import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KlineStore } from '../src/market/kline-store';
import { intervalToResolution, KlineKeeper } from '../src/market/kline-keeper';
import type { Bar } from '../src/market/types';

function makeBar(time: number, close = 100): Bar {
  return { time, open: close - 1, high: close + 2, low: close - 2, close, volume: 10, isClosed: true };
}

describe('KlineStore server-side cache', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('isolates exchanges and distinguishes 1m vs 1M on disk', () => {
    const store = new KlineStore();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-store-'));
    tempDirs.push(tmp);
    (store as any).dataDir = tmp;

    store.saveBars('TESTSYM', '1m', [makeBar(1000, 10)], 'BINANCE');
    store.saveBars('TESTSYM', '1M', [makeBar(2000, 20)], 'BINANCE');
    store.saveBars('TESTSYM', '1m', [makeBar(3000, 30)], 'OKX');

    const freshStore = new KlineStore();
    (freshStore as any).dataDir = tmp;

    expect(freshStore.loadBars('TESTSYM', '1m', 'BINANCE').map((b) => b.close)).toEqual([10]);
    expect(freshStore.loadBars('TESTSYM', '1M', 'BINANCE').map((b) => b.close)).toEqual([20]);
    expect(freshStore.loadBars('TESTSYM', '1m', 'OKX').map((b) => b.close)).toEqual([30]);
  });

  it('merges and deduplicates incoming bars onto disk', () => {
    const store = new KlineStore();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-merge-'));
    tempDirs.push(tmp);
    (store as any).dataDir = tmp;

    store.saveBars('TESTSYM', '15m', [makeBar(1000, 10), makeBar(2000, 20)], 'OKX');
    const merged = store.mergeBars('TESTSYM', '15m', [makeBar(2000, 25), makeBar(3000, 30)], 'OKX');

    expect(merged.map((b) => [b.time, b.close])).toEqual([
      [1000, 10],
      [2000, 25],
      [3000, 30],
    ]);

    const freshStore = new KlineStore();
    (freshStore as any).dataDir = tmp;
    expect(freshStore.loadBars('TESTSYM', '15m', 'OKX').map((b) => b.close)).toEqual([10, 25, 30]);
  });

  it('persists closed WebSocket bars immediately', () => {
    const store = new KlineStore();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-ws-'));
    tempDirs.push(tmp);
    (store as any).dataDir = tmp;

    store.saveBars('TESTSYM', '1h', [makeBar(1000, 10)], 'BINANCE');
    const saveSpy = vi.spyOn(store, 'saveBars');
    store.updateLatestBar('TESTSYM', '1h', makeBar(2000, 22), 'BINANCE');

    expect(saveSpy).toHaveBeenCalledTimes(1);
    const freshStore = new KlineStore();
    (freshStore as any).dataDir = tmp;
    expect(freshStore.loadBars('TESTSYM', '1h', 'BINANCE').map((b) => b.close)).toEqual([10, 22]);
  });

  it('lists cached pairs across exchanges and maps intervals to resolutions', () => {
    const store = new KlineStore();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-list-'));
    tempDirs.push(tmp);
    (store as any).dataDir = tmp;

    store.saveBars('BTCUSDT', '15m', [makeBar(1000)], 'BINANCE');
    store.saveBars('BTCUSDT', '1M', [makeBar(1000)], 'BINANCE');
    store.saveBars('ETHUSDT', '1h', [makeBar(1000)], 'OKX');

    const pairs = store.listCachedPairs();
    expect(pairs).toEqual(
      expect.arrayContaining([
        { exchange: 'BINANCE', symbol: 'BTCUSDT', interval: '15m' },
        { exchange: 'BINANCE', symbol: 'BTCUSDT', interval: '1M' },
        { exchange: 'OKX', symbol: 'ETHUSDT', interval: '1h' },
      ]),
    );
    expect(intervalToResolution('15m')).toBe('15');
    expect(intervalToResolution('1h')).toBe('60');
    expect(intervalToResolution('1M')).toBe('M');
  });

  it('collects default warm targets in KlineKeeper', () => {
    const keeper = new KlineKeeper();
    const targets = keeper.collectTargets();
    expect(targets.length).toBeGreaterThanOrEqual(4);
    expect(targets).toEqual(
      expect.arrayContaining([
        { exchange: 'BINANCE', symbol: 'BTCUSDT', resolution: '15' },
        { exchange: 'BINANCE', symbol: 'BTCUSDT', resolution: 'D' },
      ]),
    );
    keeper.stop();
  });
});
