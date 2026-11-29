import type { DisplayCandle } from './display-candle';

export interface DisplayCandlesSnapshot {
  chartId: string;
  symbol: string;
  interval: string;
  chartType: number;
  replayEpoch?: number;
  replayCutoff?: number;
  lastCandle: DisplayCandle | null;
}

type Listener = (snapshot: DisplayCandlesSnapshot | null) => void;
const snapshots = new Map<string, DisplayCandlesSnapshot>();
const listeners = new Map<string, Set<Listener>>();
const keyFor = (chartId: string, symbol: string, interval: string, chartType: number) =>
  JSON.stringify([chartId, symbol, interval, chartType]);

/** Owns the latest rendered candle for an exact chart route and style. */
export function registerDisplayCandles(chartId: string, symbol: string, interval: string, chartType: number, initialCandle: DisplayCandle | null = null) {
  const key = keyFor(chartId, symbol, interval, chartType);
  let owned: DisplayCandlesSnapshot = { chartId, symbol, interval, chartType, lastCandle: initialCandle };
  const notify = (snapshot: DisplayCandlesSnapshot | null) => {
    for (const listener of listeners.get(key) ?? []) listener(snapshot);
  };
  snapshots.set(key, owned);
  notify(owned);
  return {
    publish(candle: DisplayCandle | null, provenance?: { epoch: number; cutoff?: number }) {
      if (snapshots.get(key) !== owned) return;
      const previous = owned.lastCandle;
      if (previous === candle && owned.replayEpoch === provenance?.epoch && owned.replayCutoff === provenance?.cutoff) return;
      if (previous && candle && previous.index === candle.index && previous.time === candle.time &&
        previous.open === candle.open && previous.high === candle.high && previous.low === candle.low &&
        previous.close === candle.close && (previous.volume === candle.volume ||
          (Number.isNaN(previous.volume) && Number.isNaN(candle.volume))) && owned.replayEpoch === provenance?.epoch && owned.replayCutoff === provenance?.cutoff) return;
      owned = { chartId, symbol, interval, chartType, replayEpoch: provenance?.epoch, replayCutoff: provenance?.cutoff, lastCandle: candle };
      snapshots.set(key, owned);
      notify(owned);
    },
    dispose() {
      if (snapshots.get(key) !== owned) return;
      snapshots.delete(key);
      notify(null);
    },
  };
}

export function getDisplayCandlesSnapshot(chartId: string, symbol: string, interval: string, chartType: number): DisplayCandlesSnapshot | null {
  return snapshots.get(keyFor(chartId, symbol, interval, chartType)) ?? null;
}

export function subscribeDisplayCandles(chartId: string, symbol: string, interval: string, chartType: number, listener: Listener): () => void {
  const key = keyFor(chartId, symbol, interval, chartType);
  const routeListeners = listeners.get(key) ?? new Set<Listener>();
  listeners.set(key, routeListeners);
  routeListeners.add(listener);
  listener(snapshots.get(key) ?? null);
  return () => {
    routeListeners.delete(listener);
    if (routeListeners.size === 0 && listeners.get(key) === routeListeners) listeners.delete(key);
  };
}
