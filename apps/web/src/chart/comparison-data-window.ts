import { comparisonSourceValue, type ComparisonSeries } from './comparison-series';

export interface ComparisonDataWindowSnapshot {
  chartId: string;
  symbol: string;
  interval: string;
  replayEpoch: number;
  replayCutoff?: number;
  series: ComparisonSeries[];
}

type Listener = (snapshot: ComparisonDataWindowSnapshot | null) => void;
const snapshots = new Map<string, ComparisonDataWindowSnapshot>();
const listeners = new Map<string, Set<Listener>>();
const keyFor = (chartId: string, symbol: string, interval: string) => JSON.stringify([chartId, symbol, interval]);

export function registerComparisonDataWindow(chartId: string, symbol: string, interval: string, replayEpoch: number, replayCutoff?: number) {
  const key = keyFor(chartId, symbol, interval);
  let owned: ComparisonDataWindowSnapshot = { chartId, symbol, interval, replayEpoch, replayCutoff, series: [] };
  const notify = (snapshot: ComparisonDataWindowSnapshot | null) => {
    for (const listener of listeners.get(key) ?? []) listener(snapshot);
  };
  snapshots.set(key, owned);
  notify(owned);
  return {
    publish(series: ComparisonSeries[]) {
      if (snapshots.get(key) !== owned) return;
      owned = { chartId, symbol, interval, replayEpoch, replayCutoff, series };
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

export function getComparisonDataWindow(chartId: string, symbol: string, interval: string): ComparisonDataWindowSnapshot | null {
  return snapshots.get(keyFor(chartId, symbol, interval)) ?? null;
}

export function subscribeComparisonDataWindow(chartId: string, symbol: string, interval: string, listener: Listener): () => void {
  const key = keyFor(chartId, symbol, interval);
  const routeListeners = listeners.get(key) ?? new Set<Listener>();
  listeners.set(key, routeListeners);
  routeListeners.add(listener);
  listener(snapshots.get(key) ?? null);
  return () => {
    routeListeners.delete(listener);
    if (!routeListeners.size && listeners.get(key) === routeListeners) listeners.delete(key);
  };
}

export function comparisonValueAt(series: ComparisonSeries, time: number | null): number | null {
  if (time === null) return null;
  let latestTime = -Infinity;
  let value: number | null = null;
  for (const bar of series.bars) {
    const candidate = comparisonSourceValue(bar, series.priceSource);
    if (Number.isFinite(bar.time) && Number.isFinite(candidate) && bar.time <= time && bar.time >= latestTime) {
      latestTime = bar.time;
      value = candidate;
    }
  }
  return value;
}
