/**
 * Kline Storage & Synchronization Service
 * Manages permanent disk storage and in-memory caching of high-depth candlestick data (5000+ bars),
 * with multi-batch pagination against Binance / OKX APIs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetch } from 'undici';
import { getUndiciDispatcher } from './proxy';
import type { Bar } from './types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BITCOIN_INTERVALS = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '1d',
  '1w',
  '1M',
];

export class KlineStore {
  private dataDir: string;
  private cache = new Map<string, Bar[]>();
  private dirtyFlushTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    // Resolve data directory: either project-root/data/klines or apps/server/data/klines
    const rootData = path.resolve(process.cwd(), 'data/klines');
    const serverData = path.resolve(__dirname, '../../data/klines');
    this.dataDir = fs.existsSync(path.resolve(process.cwd(), 'packages')) ? rootData : serverData;

    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
    } catch (err) {
      console.warn('[KlineStore] Failed to create dataDir:', this.dataDir, err);
    }
  }

  private getKey(symbol: string, interval: string, exchange = 'BINANCE'): string {
    const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
    const safeIv = interval === '1M' ? '1mo' : interval.toLowerCase();
    const ex = exchange.toUpperCase();
    return ex === 'BINANCE' ? `${cleanSym}_${safeIv}` : `${ex}_${cleanSym}_${safeIv}`;
  }

  private getFilePath(symbol: string, interval: string, exchange = 'BINANCE'): string {
    const key = this.getKey(symbol, interval, exchange);
    return path.join(this.dataDir, `${key}.json`);
  }

  /**
   * List all `(exchange, symbol, interval)` pairs currently persisted on disk.
   */
  listCachedPairs(): Array<{ exchange: 'BINANCE' | 'OKX'; symbol: string; interval: string }> {
    try {
      if (!fs.existsSync(this.dataDir)) return [];
      const files = fs.readdirSync(this.dataDir);
      const result: Array<{ exchange: 'BINANCE' | 'OKX'; symbol: string; interval: string }> = [];
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const base = file.slice(0, -5);
        const parts = base.split('_');
        let exchange: 'BINANCE' | 'OKX' = 'BINANCE';
        let symbol = '';
        let rawIv = '';
        if (parts.length === 3 && (parts[0] === 'BINANCE' || parts[0] === 'OKX')) {
          exchange = parts[0];
          symbol = parts[1];
          rawIv = parts[2];
        } else if (parts.length === 2) {
          symbol = parts[0];
          rawIv = parts[1];
        } else {
          continue;
        }
        if (!symbol || !rawIv) continue;
        const interval = rawIv === '1mo' ? '1M' : rawIv;
        result.push({ exchange, symbol, interval });
      }
      return result;
    } catch {
      return [];
    }
  }

  /**
   * Load bars from in-memory cache or disk file.
   */
  loadBars(symbol: string, interval: string, exchange = 'BINANCE'): Bar[] {
    const key = this.getKey(symbol, interval, exchange);
    if (this.cache.has(key)) {
      return this.cache.get(key) || [];
    }

    const filePath = this.getFilePath(symbol, interval, exchange);
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.cache.set(key, parsed);
          return parsed;
        }
      } catch (err) {
        console.warn(`[KlineStore] Failed to read ${filePath}:`, err);
      }
    }

    return [];
  }

  /**
   * Save bars to in-memory cache and write to disk file.
   */
  saveBars(symbol: string, interval: string, bars: Bar[], exchange = 'BINANCE'): void {
    const key = this.getKey(symbol, interval, exchange);
    const sorted = [...bars].sort((a, b) => a.time - b.time);
    this.cache.set(key, sorted);

    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const filePath = this.getFilePath(symbol, interval, exchange);
      fs.writeFileSync(filePath, JSON.stringify(sorted), 'utf-8');
    } catch (err) {
      console.warn(`[KlineStore] Failed to save bars to disk:`, err);
    }
  }

  /**
   * Merge incoming bars into cached bars, deduplicate by timestamp, and persist to disk.
   */
  mergeBars(symbol: string, interval: string, incoming: Bar[], exchange = 'BINANCE', maxBars = 10000): Bar[] {
    const existing = this.loadBars(symbol, interval, exchange);
    if (incoming.length === 0) return existing;
    const timeMap = new Map<number, Bar>();
    for (const b of existing) timeMap.set(b.time, b);
    for (const b of incoming) timeMap.set(b.time, b);
    const merged = Array.from(timeMap.values()).sort((a, b) => a.time - b.time).slice(-maxBars);
    this.saveBars(symbol, interval, merged, exchange);
    return merged;
  }

  private scheduleFlush(symbol: string, interval: string, exchange = 'BINANCE'): void {
    const key = this.getKey(symbol, interval, exchange);
    if (this.dirtyFlushTimers.has(key)) return;
    const timer = setTimeout(() => {
      this.dirtyFlushTimers.delete(key);
      const bars = this.cache.get(key);
      if (bars && bars.length > 0) {
        this.saveBars(symbol, interval, bars, exchange);
      }
    }, 5_000);
    timer.unref?.();
    this.dirtyFlushTimers.set(key, timer);
  }

  /**
   * Update or append latest real-time bar.
   */
  updateLatestBar(symbol: string, interval: string, bar: Bar, exchange = 'BINANCE'): void {
    const current = this.loadBars(symbol, interval, exchange);
    if (current.length === 0) {
      this.saveBars(symbol, interval, [bar], exchange);
      return;
    }

    const lastIdx = current.length - 1;
    const lastBar = current[lastIdx];

    if (lastBar.time === bar.time) {
      current[lastIdx] = bar;
    } else if (bar.time > lastBar.time) {
      current.push(bar);
      if (current.length > 10000) {
        current.shift();
      }
    }
    const key = this.getKey(symbol, interval, exchange);
    this.cache.set(key, current);
    if (bar.isClosed) {
      this.saveBars(symbol, interval, current, exchange);
    } else {
      this.scheduleFlush(symbol, interval, exchange);
    }
  }

  /**
   * Fetch a single batch of up to 1000 klines from Binance API.
   */
  async fetchBinanceBatch(
    symbol: string,
    interval: string,
    endTime?: number,
    limit = 1000
  ): Promise<Bar[]> {
    const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
    const url = new URL('https://api.binance.com/api/v3/klines');
    url.searchParams.set('symbol', cleanSym);
    url.searchParams.set('interval', interval);
    url.searchParams.set('limit', String(Math.min(1000, limit)));
    if (endTime) {
      url.searchParams.set('endTime', String(endTime));
    }

    const dispatcher = getUndiciDispatcher();
    const res = await fetch(url.toString(), {
      dispatcher,
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(`Binance API error ${res.status}: ${res.statusText}`);
    }

    const data = (await res.json()) as any[];
    if (!Array.isArray(data)) return [];

    return data.map((item) => ({
      time: item[0],
      closeTime: item[6] + 1,
      open: parseFloat(item[1]),
      high: parseFloat(item[2]),
      low: parseFloat(item[3]),
      close: parseFloat(item[4]),
      volume: parseFloat(item[5]),
      quoteVolume: parseFloat(item[7]),
      trades: item[8],
      isClosed: item[6] < Date.now(),
    }));
  }

  /**
   * Pull up to targetCount (default 5000) historical bars from Binance by paginating backwards.
   * Merges and saves to disk.
   */
  async syncSymbolInterval(
    symbol = 'BTCUSDT',
    interval = '1m',
    targetCount = 5000
  ): Promise<Bar[]> {
    const existing = this.loadBars(symbol, interval);
    let allBars: Bar[] = [];
    let endTime: number | undefined = undefined;
    const maxBatches = Math.ceil(targetCount / 1000);

    for (let b = 0; b < maxBatches; b++) {
      try {
        const batch = await this.fetchBinanceBatch(symbol, interval, endTime, 1000);
        if (!batch || batch.length === 0) break;
        allBars = batch.concat(allBars);
        endTime = batch[0].time - 1;
        if (batch.length < 1000) {
          // Reached earliest candle available on exchange
          break;
        }
      } catch (err: any) {
        console.warn(`[KlineStore] Batch ${b} failed for ${symbol} ${interval}:`, err.message);
        break;
      }
    }

    // Merge with any existing cached bars
    const timeMap = new Map<number, Bar>();
    for (const b of existing) {
      timeMap.set(b.time, b);
    }
    for (const b of allBars) {
      timeMap.set(b.time, b);
    }

    const merged = Array.from(timeMap.values()).sort((a, b) => a.time - b.time);
    const finalBars = merged.slice(-targetCount);

    if (finalBars.length > 0) {
      this.saveBars(symbol, interval, finalBars);
    }

    return finalBars;
  }

  /**
   * Synchronize all major Bitcoin (BTCUSDT) timeframes up to targetCount (5000) bars.
   */
  async syncAllBitcoinIntervals(targetCount = 5000): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    for (const iv of BITCOIN_INTERVALS) {
      try {
        const bars = await this.syncSymbolInterval('BTCUSDT', iv, targetCount);
        results[iv] = bars.length;
        console.log(`[KlineStore] Synced BTCUSDT ${iv}: ${bars.length} bars`);
      } catch (err: any) {
        console.error(`[KlineStore] Failed syncing BTCUSDT ${iv}:`, err.message);
        results[iv] = 0;
      }
    }
    return results;
  }
}

export const klineStore = new KlineStore();
