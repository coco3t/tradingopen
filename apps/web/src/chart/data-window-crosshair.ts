/** Crosshair selection shared by the active chart canvas and Data Window. */
import type { DisplayCandle } from './display-candle';

export interface DataWindowCrosshair {
  chartId: string;
  /** Layout generation and eligible bar time for multi-chart synchronization. */
  layoutRevision?: number;
  syncTime?: number;
  /** Bar opening timestamp in milliseconds; null denotes empty chart space. */
  time: number | null;
  /** Present for aggregate styles, including null when hovering empty space. */
  displayCandle?: DisplayCandle | null;
  symbol?: string;
  interval?: string;
  chartType?: number;
  replayEpoch?: number;
  replayCutoff?: number;
}

type Listener = (crosshair: DataWindowCrosshair | null) => void;
let currentCrosshair: DataWindowCrosshair | null = null;
const listeners = new Set<Listener>();
export function getDataWindowCrosshair(): DataWindowCrosshair | null { return currentCrosshair; }
export function publishDataWindowCrosshair(crosshair: DataWindowCrosshair | null): void {
  const a = currentCrosshair;
  const b = crosshair;
  if (a === b || (a && b && a.chartId === b.chartId && a.time === b.time && a.layoutRevision === b.layoutRevision && a.syncTime === b.syncTime &&
      a.symbol === b.symbol && a.interval === b.interval && a.chartType === b.chartType && a.replayEpoch === b.replayEpoch && a.replayCutoff === b.replayCutoff &&
      a.displayCandle === b.displayCandle)) return;
  currentCrosshair = crosshair;
  for (const listener of listeners) listener(currentCrosshair);
}
export function subscribeDataWindowCrosshair(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentCrosshair);
  return () => listeners.delete(listener);
}
