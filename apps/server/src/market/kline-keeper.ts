import { config } from '../config';
import { klineStore } from './kline-store';
import { marketHub } from './market-hub';
import type { ExchangeId, ResolutionString } from './types';

export interface TrackedKlineTarget {
  exchange: ExchangeId;
  symbol: string;
  resolution: ResolutionString;
}

const INTERVAL_TO_RESOLUTION: Record<string, ResolutionString> = {
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '1H': '60',
  '2h': '120',
  '2H': '120',
  '4h': '240',
  '4H': '240',
  '1d': 'D',
  '1Dutc': 'D',
  '1w': 'W',
  '1Wutc': 'W',
  '1M': 'M',
  '1Mutc': 'M',
};

export function intervalToResolution(interval: string): ResolutionString | null {
  return INTERVAL_TO_RESOLUTION[interval] ?? INTERVAL_TO_RESOLUTION[interval.toLowerCase()] ?? null;
}

const DEFAULT_SYMBOLS = ['BTCUSDT'];
const DEFAULT_RESOLUTIONS: ResolutionString[] = ['15', '60', '240', 'D'];
const MAX_BACKGROUND_STREAMS = 24;
const REFRESH_INTERVAL_MS = 5 * 60_000;

export class KlineKeeper {
  private subscriptions = new Map<string, () => void>();
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  private getKey(target: TrackedKlineTarget): string {
    return `${target.exchange}:${target.symbol.toUpperCase().replace(/[-_/]/g, '')}:${target.resolution}`;
  }

  collectTargets(): TrackedKlineTarget[] {
    const map = new Map<string, TrackedKlineTarget>();

    // 1. Keep all previously cached (exchange, symbol, interval) pairs warm
    for (const item of klineStore.listCachedPairs()) {
      const resolution = intervalToResolution(item.interval);
      if (!resolution) continue;
      const target: TrackedKlineTarget = { exchange: item.exchange, symbol: item.symbol, resolution };
      map.set(this.getKey(target), target);
    }

    // 2. Ensure default / configured warm symbols are always tracked
    const envSymbols = process.env.KLINE_PREFETCH_SYMBOLS?.split(',').map((s) => s.trim()).filter(Boolean);
    const envResolutions = process.env.KLINE_PREFETCH_RESOLUTIONS?.split(',').map((r) => r.trim() as ResolutionString).filter(Boolean);
    const symbols = envSymbols && envSymbols.length > 0 ? envSymbols : DEFAULT_SYMBOLS;
    const resolutions = envResolutions && envResolutions.length > 0 ? envResolutions : DEFAULT_RESOLUTIONS;

    for (const symbol of symbols) {
      for (const resolution of resolutions) {
        const target: TrackedKlineTarget = { exchange: 'BINANCE', symbol, resolution };
        const key = this.getKey(target);
        if (!map.has(key)) map.set(key, target);
      }
    }

    return Array.from(map.values()).slice(0, MAX_BACKGROUND_STREAMS);
  }

  private ensureSubscribed(target: TrackedKlineTarget): void {
    const key = this.getKey(target);
    if (this.subscriptions.has(key)) return;
    try {
      const unsub = marketHub.subscribeBars(target.exchange, target.symbol, target.resolution, () => {
        // Provider updates klineStore automatically on every live tick / closed bar
      });
      this.subscriptions.set(key, unsub);
    } catch (err: any) {
      console.warn(`[KlineKeeper] Failed to subscribe ${key}:`, err?.message);
    }
  }

  async syncTargets(targets = this.collectTargets()): Promise<void> {
    if (!this.running) return;
    for (const target of targets) {
      if (!this.running) break;
      this.ensureSubscribed(target);
      try {
        const nowSec = Math.floor(Date.now() / 1000);
        await marketHub.getBars(target.exchange, target.symbol, target.resolution, nowSec - 86400 * 30, nowSec, 500);
      } catch (err: any) {
        console.warn(`[KlineKeeper] Sync failed for ${this.getKey(target)}:`, err?.message);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  start(): void {
    if (this.running || config.isTest || config.useMockMarket) return;
    this.running = true;

    const targets = this.collectTargets();
    for (const target of targets) {
      this.ensureSubscribed(target);
    }
    console.log(`[KlineKeeper] Keeping ${targets.length} kline streams warm in background.`);

    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.syncTargets(this.collectTargets());
    }, 1500);
    this.startupTimer.unref?.();

    this.refreshTimer = setInterval(() => {
      void this.syncTargets(this.collectTargets());
    }, REFRESH_INTERVAL_MS);
    this.refreshTimer.unref?.();
  }

  stop(): void {
    this.running = false;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    for (const unsub of this.subscriptions.values()) {
      try { unsub(); } catch {}
    }
    this.subscriptions.clear();
  }
}

export const klineKeeper = new KlineKeeper();
