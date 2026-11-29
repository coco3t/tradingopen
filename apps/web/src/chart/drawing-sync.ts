import type { ChartDrawing } from './DrawingToolbar';

/**
 * Cross-chart drawing synchronization scope (PANE06).
 * - `off`: drawings stay local to each chart pane.
 * - `same-symbol`: drawings replicate only to panes showing the same normalized symbol.
 * - `all-charts`: drawings replicate to every registered chart pane in the layout.
 */
export type DrawingSyncMode = 'off' | 'same-symbol' | 'all-charts';

export type DrawingSyncMutationKind = 'upsert' | 'delete' | 'replace-all' | 'undo' | 'redo';

export interface DrawingSyncEvent {
  sourceChartId: string;
  symbol: string;
  revision: number;
  kind: DrawingSyncMutationKind;
  drawings: ChartDrawing[];
  affectedIds?: string[];
  timestamp: number;
}

export type DrawingSyncListener = (event: DrawingSyncEvent) => void;
export type DrawingSyncModeListener = (mode: DrawingSyncMode) => void;

interface RegisteredChart {
  chartId: string;
  symbol: string;
  onSync: DrawingSyncListener;
  lastAppliedRevision: number;
}

export function normalizeSyncSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

/**
 * Determines whether a target chart pane should receive a drawing sync event from a source pane.
 */
export function isEligibleDrawingSyncTarget(
  mode: DrawingSyncMode,
  sourceChartId: string,
  sourceSymbol: string,
  targetChartId: string,
  targetSymbol: string,
): boolean {
  if (mode === 'off') return false;
  if (!sourceChartId || !targetChartId || sourceChartId === targetChartId) return false;
  if (mode === 'all-charts') return true;
  const normSource = normalizeSyncSymbol(sourceSymbol);
  const normTarget = normalizeSyncSymbol(targetSymbol);
  return normSource.length > 0 && normSource === normTarget;
}

function cloneDrawings(drawings: readonly ChartDrawing[]): ChartDrawing[] {
  return drawings.map((d) => ({
    ...d,
    points: d.points.map((p) => ({ timeSec: p.timeSec, price: p.price })),
  }));
}

/**
 * Cross-chart drawing synchronization hub modeled after TradingView v29.4.0 `LineToolsSynchronizer`.
 * Uses `sourceChartId`, monotonic hub `revision` numbers, and per-chart re-entrancy guards
 * (`applyingDepth`) so edits, deletes, undos, and redos replicate cleanly without event loops.
 */
export class DrawingSyncHub {
  private mode: DrawingSyncMode;
  private revision = 0;
  private readonly charts = new Map<string, RegisteredChart>();
  private readonly applyingDepth = new Map<string, number>();
  private readonly modeListeners = new Set<DrawingSyncModeListener>();
  private readonly latestBySymbol = new Map<string, { revision: number; drawings: ChartDrawing[] }>();

  constructor(initialMode: DrawingSyncMode = 'same-symbol') {
    this.mode = initialMode;
  }

  getMode(): DrawingSyncMode {
    return this.mode;
  }

  setMode(mode: DrawingSyncMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.modeListeners.forEach((listener) => listener(mode));
  }

  subscribeMode(listener: DrawingSyncModeListener): () => void {
    this.modeListeners.add(listener);
    listener(this.mode);
    return () => {
      this.modeListeners.delete(listener);
    };
  }

  getRevision(): number {
    return this.revision;
  }

  getLastAppliedRevision(chartId: string): number {
    return this.charts.get(chartId)?.lastAppliedRevision ?? 0;
  }

  isApplyingRemote(chartId: string): boolean {
    return (this.applyingDepth.get(chartId) ?? 0) > 0;
  }

  registerChart(chartId: string, symbol: string, onSync: DrawingSyncListener): () => void {
    const existing = this.charts.get(chartId);
    this.charts.set(chartId, {
      chartId,
      symbol,
      onSync,
      lastAppliedRevision: existing?.lastAppliedRevision ?? 0,
    });
    return () => {
      this.charts.delete(chartId);
      this.applyingDepth.delete(chartId);
    };
  }

  updateChartSymbol(chartId: string, symbol: string): void {
    const chart = this.charts.get(chartId);
    if (!chart) return;
    chart.symbol = symbol;
  }

  getLatestSnapshotForSymbol(symbol: string): { revision: number; drawings: ChartDrawing[] } | null {
    const entry = this.latestBySymbol.get(normalizeSyncSymbol(symbol));
    if (!entry) return null;
    return { revision: entry.revision, drawings: cloneDrawings(entry.drawings) };
  }

  /**
   * Publishes a local drawing mutation from `sourceChartId`.
   * Returns the emitted `DrawingSyncEvent`, or `null` if sync is off or suppressed by the re-entrancy guard.
   */
  publish(
    sourceChartId: string,
    symbol: string,
    kind: DrawingSyncMutationKind,
    drawings: readonly ChartDrawing[],
    affectedIds?: readonly string[],
  ): DrawingSyncEvent | null {
    if (this.mode === 'off') return null;
    if (this.isApplyingRemote(sourceChartId)) return null;

    const nextRevision = ++this.revision;
    const sourceEntry = this.charts.get(sourceChartId);
    if (sourceEntry) {
      sourceEntry.symbol = symbol;
      sourceEntry.lastAppliedRevision = nextRevision;
    }

    const baseSnapshot = cloneDrawings(drawings);
    const normSymbol = normalizeSyncSymbol(symbol);
    if (normSymbol) {
      this.latestBySymbol.set(normSymbol, {
        revision: nextRevision,
        drawings: cloneDrawings(baseSnapshot),
      });
    }

    const event: DrawingSyncEvent = {
      sourceChartId,
      symbol,
      revision: nextRevision,
      kind,
      drawings: baseSnapshot,
      affectedIds: affectedIds ? [...affectedIds] : undefined,
      timestamp: Date.now(),
    };

    for (const target of this.charts.values()) {
      if (!isEligibleDrawingSyncTarget(this.mode, sourceChartId, symbol, target.chartId, target.symbol)) {
        continue;
      }
      if (target.lastAppliedRevision >= nextRevision) {
        continue;
      }
      target.lastAppliedRevision = nextRevision;

      const depth = this.applyingDepth.get(target.chartId) ?? 0;
      this.applyingDepth.set(target.chartId, depth + 1);
      try {
        target.onSync({
          ...event,
          drawings: cloneDrawings(baseSnapshot),
          affectedIds: event.affectedIds ? [...event.affectedIds] : undefined,
        });
      } finally {
        const remaining = (this.applyingDepth.get(target.chartId) ?? 1) - 1;
        if (remaining <= 0) {
          this.applyingDepth.delete(target.chartId);
        } else {
          this.applyingDepth.set(target.chartId, remaining);
        }
      }
    }

    return event;
  }

  reset(mode: DrawingSyncMode = 'same-symbol'): void {
    this.mode = mode;
    this.revision = 0;
    this.charts.clear();
    this.applyingDepth.clear();
    this.latestBySymbol.clear();
  }
}

export function createDrawingSyncHub(initialMode?: DrawingSyncMode): DrawingSyncHub {
  return new DrawingSyncHub(initialMode);
}

export const drawingSyncHub = new DrawingSyncHub('same-symbol');
