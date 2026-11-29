import type { Bar } from '@tradingopen/shared';
import type { LibrarySymbolInfo } from 'datafeed-api';

export type ChartSymbolMetadata = Pick<LibrarySymbolInfo, 'minmov' | 'pricescale' | 'fractional' | 'minmove2' | 'variable_tick_size' | 'currency_code' | 'unit_id'> & Partial<Pick<LibrarySymbolInfo, 'timezone'>>;

export interface ChartBarsSnapshot {
  chartId: string;
  symbol: string;
  interval: string;
  bars: readonly Bar[];
  metadata: ChartSymbolMetadata | null;
}

export interface ChartBarsRegistration {
  publish(bars: readonly Bar[]): void;
  publishMetadata(metadata: ChartSymbolMetadata): void;
  dispose(): void;
}

type Listener = (snapshot: ChartBarsSnapshot | null) => void;

const snapshots = new Map<string, ChartBarsSnapshot>();
const listeners = new Map<string, Set<Listener>>();

function routeKey(chartId: string, symbol: string, interval: string): string {
  return JSON.stringify([chartId, symbol, interval]);
}

function makeSnapshot(chartId: string, symbol: string, interval: string, bars: readonly Bar[], metadata: ChartSymbolMetadata | null = null): ChartBarsSnapshot {
  return { chartId, symbol, interval, bars: bars.slice(), metadata };
}

function notify(key: string, snapshot: ChartBarsSnapshot | null): void {
  for (const listener of listeners.get(key) ?? []) listener(snapshot);
}

/** Register the current owner of one chart series and return its publish/cleanup handle. */
export function registerChartBars(chartId: string, symbol: string, interval: string, initialBars: readonly Bar[] = []): ChartBarsRegistration {
  const key = routeKey(chartId, symbol, interval);
  let ownedSnapshot = makeSnapshot(chartId, symbol, interval, initialBars);
  snapshots.set(key, ownedSnapshot);
  notify(key, ownedSnapshot);

  return {
    publish(bars) {
      // A replacement series may already own this route. Late callbacks from the
      // previous session must not overwrite its snapshot.
      if (snapshots.get(key) !== ownedSnapshot) return;
      ownedSnapshot = makeSnapshot(chartId, symbol, interval, bars, ownedSnapshot.metadata);
      snapshots.set(key, ownedSnapshot);
      notify(key, ownedSnapshot);
    },
    publishMetadata(metadata) {
      if (snapshots.get(key) !== ownedSnapshot) return;
      const { minmov, pricescale, fractional, minmove2, variable_tick_size, currency_code, unit_id, timezone } = metadata;
      ownedSnapshot = makeSnapshot(chartId, symbol, interval, ownedSnapshot.bars, { minmov, pricescale, fractional, minmove2, variable_tick_size, currency_code, unit_id, timezone });
      snapshots.set(key, ownedSnapshot);
      notify(key, ownedSnapshot);
    },
    dispose() {
      // Likewise, an old effect cleanup must never remove the new owner's data.
      if (snapshots.get(key) !== ownedSnapshot) return;
      snapshots.delete(key);
      notify(key, null);
    },
  };
}

/** Returns null only when no Rust chart session currently owns this series. */
export function getChartBarsSnapshot(chartId: string, symbol: string, interval: string): ChartBarsSnapshot | null {
  return snapshots.get(routeKey(chartId, symbol, interval)) ?? null;
}

/** Subscribe to one exact chart/symbol/interval route; the current value is sent immediately. */
export function subscribeChartBars(chartId: string, symbol: string, interval: string, listener: Listener): () => void {
  const key = routeKey(chartId, symbol, interval);
  const routeListeners = listeners.get(key) ?? new Set<Listener>();
  listeners.set(key, routeListeners);
  routeListeners.add(listener);
  listener(snapshots.get(key) ?? null);

  return () => {
    routeListeners.delete(listener);
    if (routeListeners.size === 0 && listeners.get(key) === routeListeners) listeners.delete(key);
  };
}
