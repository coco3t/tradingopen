import { paneValueScale, type Rect } from './pane-layout';

/** Per-study-pane manual value-axis scale state (independent of main price scale). */
export interface StudyValueScaleState {
  autoScale: boolean;
  manualMin: number | null;
  manualMax: number | null;
}

export type StudyValueScaleMap = Record<string, StudyValueScaleState>;

/** Anchored drag session for a single study pane's value axis. */
export interface StudyScaleDragSession {
  paneId: string;
  startY: number;
  snapshotMin: number;
  snapshotMax: number;
  plotHeight: number;
}

export interface ResolvedStudyValueScale {
  min: number;
  max: number;
  autoScale: boolean;
  valueToY: (value: number) => number | null;
  yToValue: (y: number) => number | null;
}

export function createStudyValueScaleState(): StudyValueScaleState {
  return { autoScale: true, manualMin: null, manualMax: null };
}

export function getStudyValueScaleState(
  map: StudyValueScaleMap,
  paneId: string,
): StudyValueScaleState {
  return map[paneId] ?? createStudyValueScaleState();
}

/**
 * Resolves the active linear value scale for a study pane.
 * Uses manual `[manualMin, manualMax]` when `autoScale === false` and bounds are valid;
 * otherwise auto-fits from visible `values`.
 */
export function resolveStudyValueScale(
  values: readonly number[],
  plot: Rect,
  state?: StudyValueScaleState | null,
  padding = 0.08,
): ResolvedStudyValueScale | null {
  const height = Number.isFinite(plot.height) ? Math.max(0, plot.height) : 0;
  if (height === 0) return null;

  if (
    state &&
    !state.autoScale &&
    typeof state.manualMin === 'number' &&
    typeof state.manualMax === 'number' &&
    Number.isFinite(state.manualMin) &&
    Number.isFinite(state.manualMax) &&
    state.manualMax > state.manualMin
  ) {
    const min = state.manualMin;
    const max = state.manualMax;
    const span = max - min;
    return {
      min,
      max,
      autoScale: false,
      valueToY: value => (Number.isFinite(value) ? plot.y + ((max - value) / span) * height : null),
      yToValue: y => (Number.isFinite(y) ? max - ((y - plot.y) / height) * span : null),
    };
  }

  const auto = paneValueScale(values, plot, padding);
  if (!auto) return null;
  const span = auto.max - auto.min;
  return {
    min: auto.min,
    max: auto.max,
    autoScale: true,
    valueToY: auto.valueToY,
    yToValue: y => (Number.isFinite(y) ? auto.max - ((y - plot.y) / height) * span : null),
  };
}

/** Starts an anchored vertical drag scaling session for a single study pane's value axis. */
export function beginStudyScaleDrag(
  paneId: string,
  startY: number,
  currentRange: { min: number; max: number } | null,
  plotHeight: number,
): StudyScaleDragSession | null {
  if (
    !paneId ||
    !currentRange ||
    !Number.isFinite(startY) ||
    !Number.isFinite(plotHeight) ||
    plotHeight <= 0 ||
    !Number.isFinite(currentRange.min) ||
    !Number.isFinite(currentRange.max) ||
    currentRange.max <= currentRange.min
  ) {
    return null;
  }
  return {
    paneId,
    startY,
    snapshotMin: currentRange.min,
    snapshotMax: currentRange.max,
    plotHeight,
  };
}

/**
 * Updates ONLY `session.paneId`'s manual value scale using TradingView's drift-free
 * anchored ratio: `max(0.1, (startFromBottom + 0.2*(h-1)) / (curFromBottom + 0.2*(h-1)))`.
 * Returning `currentY` to `session.startY` restores the exact snapshot range.
 */
export function updateStudyScaleDrag(
  map: StudyValueScaleMap,
  session: StudyScaleDragSession,
  currentY: number,
): StudyValueScaleMap {
  if (!Number.isFinite(currentY) || session.plotHeight <= 0) return map;
  const h = session.plotHeight;
  const startFromBottom = Math.max(0, h - session.startY);
  const curFromBottom = Math.max(0, h - currentY);
  const pad = 0.2 * Math.max(1, h - 1);
  const scaleFactor = Math.max(0.1, (startFromBottom + pad) / (curFromBottom + pad));
  const mid = (session.snapshotMin + session.snapshotMax) * 0.5;
  const halfSpan = Math.max(1e-12, (session.snapshotMax - session.snapshotMin) * 0.5 * scaleFactor);

  return {
    ...map,
    [session.paneId]: {
      autoScale: false,
      manualMin: mid - halfSpan,
      manualMax: mid + halfSpan,
    },
  };
}

/** Resets ONLY `paneId` back to auto-scale (e.g. on double-clicking that study's value axis). */
export function resetStudyValueScale(
  map: StudyValueScaleMap,
  paneId: string,
): StudyValueScaleMap {
  if (!map[paneId] || map[paneId].autoScale) return map;
  const next = { ...map };
  next[paneId] = createStudyValueScaleState();
  return next;
}

/** Explicitly sets a manual `[min, max]` range for a single study pane. */
export function setStudyManualRange(
  map: StudyValueScaleMap,
  paneId: string,
  min: number,
  max: number,
): StudyValueScaleMap {
  if (!paneId || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return map;
  return {
    ...map,
    [paneId]: {
      autoScale: false,
      manualMin: min,
      manualMax: max,
    },
  };
}

/** Removes scale entries for study panes that no longer exist. */
export function pruneStudyValueScales(
  map: StudyValueScaleMap,
  activePaneIds: ReadonlySet<string>,
): StudyValueScaleMap {
  let changed = false;
  const next: StudyValueScaleMap = {};
  for (const [id, state] of Object.entries(map)) {
    if (activePaneIds.has(id)) {
      next[id] = state;
    } else {
      changed = true;
    }
  }
  return changed ? next : map;
}
