import { calculatePaneLayout, MAIN_PANE_ID, movePane, restorePaneLayout, setPaneMaximized, syncPaneStudies, type PaneLayout, type PaneLayoutState } from './pane-layout';

/** Restore validated pane layout state, preserving both main and study pane maximization. */
export function restoreCanvasPaneLayout(value: unknown): PaneLayoutState {
  return restorePaneLayout(value);
}

/** Maximize or restore any existing pane (main or study). */
export function setCanvasPaneMaximized(state: PaneLayoutState, paneId: string, maximized: boolean): PaneLayoutState {
  if (maximized) {
    return setPaneMaximized(state, paneId);
  }
  return setPaneMaximized(state, state.maximizedId === paneId ? null : state.maximizedId);
}

/** Toggle maximize/restore for any existing pane (main or study). */
export function toggleCanvasPaneMaximized(state: PaneLayoutState, paneId: string): PaneLayoutState {
  if (!state.panes.some(p => p.id === paneId)) return state;
  return setCanvasPaneMaximized(state, paneId, state.maximizedId !== paneId);
}

/** Restore any maximized pane (main or study) on Escape; returns `state` unchanged if none is maximized. */
export function handlePaneEscape(state: PaneLayoutState): PaneLayoutState {
  return state.maximizedId !== null ? { ...state, maximizedId: null } : state;
}

/** Clear study maximization if the maximized study pane was removed or hidden. */
export function reconcileMaximizedPane(state: PaneLayoutState, hiddenScriptIds?: ReadonlySet<string>): PaneLayoutState {
  if (!state.maximizedId || state.maximizedId === MAIN_PANE_ID) return state;
  const pane = state.panes.find(p => p.id === state.maximizedId);
  if (!pane || (pane.scriptId !== null && hiddenScriptIds?.has(pane.scriptId))) {
    return { ...state, maximizedId: null };
  }
  return state;
}

/** Indicator metadata survives asynchronous plot execution, including initial empty snapshots. */
export interface PaneIndicator { scriptId: string; overlay: boolean }

/** Locate a plot in CSS pixels; axes, dividers and collapsed panes are excluded. */
export function canvasPlotAt(layout: PaneLayout | null | undefined, x: number, y: number) {
  if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return layout.panes.find(p => {
    const b = p.plotBounds;
    return !p.collapsed && b.width > 0 && b.height > 0 && x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  }) ?? null;
}
/** A study value axis must never be routed to the main-price axis. */
export function canvasStudyAxisAt(layout: PaneLayout | null | undefined, x: number, y: number) {
  if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return layout.panes.find(p => {
    const b = p.axisBounds;
    return p.scriptId !== null && !p.collapsed && b.width > 0 && b.height > 0 && x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  }) ?? null;
}
export function syncIndicatorPanes(state: PaneLayoutState, indicators: readonly PaneIndicator[]): PaneLayoutState {
  return syncPaneStudies(state, indicators.map(item => ({ scriptId: item.scriptId, kind: item.overlay ? 'overlay' : 'pane' })));
}

/** The GPU main pane is anchored at the top; only study panes can be reordered. */
export function moveCanvasPane(state: PaneLayoutState, id: string, index: number): PaneLayoutState {
  const from = state.panes.findIndex(pane => pane.id === id);
  if (from < 0) throw new Error('Pane no longer exists');
  if (!Number.isInteger(index) || index < 0 || index >= state.panes.length) throw new RangeError('Invalid pane index');
  if (from === index) return state;
  if (id === MAIN_PANE_ID || index === 0) throw new Error('The main pane must remain first');
  return movePane(state, id, index);
}

/**
 * The Rust viewport uses physical pixels and reserves a 28 CSS-pixel time axis at
 * the bottom. Snap pane edges to that same pixel grid so the GPU main plot and
 * overlay cannot drift apart at fractional device pixel ratios.
 */
export function calculateCanvasPanes(state: PaneLayoutState, physicalWidth: number, physicalHeight: number, chartPhysicalWidth: number, pixelRatio: number): PaneLayout {
  const dpr = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  const width = Number.isFinite(physicalWidth) ? Math.max(0, Math.round(physicalWidth)) : 0;
  const height = Number.isFinite(physicalHeight) ? Math.max(0, Math.round(physicalHeight)) : 0;
  const plotWidth = Number.isFinite(chartPhysicalWidth) ? Math.max(0, Math.min(width, Math.round(chartPhysicalWidth))) : 0;
  const contentHeight = Math.max(0, height - Math.round(28 * dpr));
  const layout = calculatePaneLayout(state, { x: 0, y: 0, width: width / dpr, height: contentHeight / dpr }, { axisWidth: (width - plotWidth) / dpr });
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  return {
    panes: layout.panes.map(p => {
      const y = snap(p.bounds.y), bottom = snap(p.bounds.y + p.bounds.height);
      const bounds = { ...p.bounds, y, height: bottom - y };
      return { ...p, bounds, plotBounds: { ...p.plotBounds, y, height: bounds.height }, axisBounds: { ...p.axisBounds, y, height: bounds.height } };
    }),
    dividers: layout.dividers.map(d => {
      const y = snap(d.bounds.y), bottom = snap(d.bounds.y + d.bounds.height);
      return { ...d, bounds: { ...d.bounds, y, height: bottom - y } };
    }),
  };
}
