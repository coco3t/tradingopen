/** Pure pane state and CSS-pixel geometry. The caller owns per-chart persistence. */
export const MAIN_PANE_ID = 'main';
export const studyPaneId = (scriptId: string) => `study:${encodeURIComponent(scriptId)}`;

export interface PaneStudy { scriptId: string; kind: 'overlay' | 'pane' }
export interface Pane { id: string; scriptId: string | null; weight: number; collapsed: boolean }
export interface PaneLayoutState { version: 1; panes: Pane[]; maximizedId: string | null }
export interface Rect { x: number; y: number; width: number; height: number }
export interface PaneGeometry { id: string; scriptId: string | null; collapsed: boolean; bounds: Rect; plotBounds: Rect; axisBounds: Rect }
export interface PaneDivider { aboveId: string; belowId: string; bounds: Rect }
export interface PaneLayout { panes: PaneGeometry[]; dividers: PaneDivider[] }
export interface PaneLayoutOptions { axisWidth?: number; dividerHeight?: number; mainMinHeight?: number; studyMinHeight?: number; collapsedHeight?: number }

const positive = (n: unknown, fallback: number) => typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : fallback;
const dimension = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;
const main = (): Pane => ({ id: MAIN_PANE_ID, scriptId: null, weight: 3, collapsed: false });
export const createPaneLayout = (): PaneLayoutState => ({ version: 1, panes: [main()], maximizedId: null });

/** Reconcile against the current per-chart snapshots; overlay studies remain in the main pane. */
export function syncPaneStudies(state: PaneLayoutState, studies: readonly PaneStudy[]): PaneLayoutState {
  const ids = new Set(studies.filter(s => s.kind === 'pane' && s.scriptId).map(s => s.scriptId));
  const panes = state.panes.filter(p => p.id === MAIN_PANE_ID || (p.scriptId !== null && ids.has(p.scriptId)));
  const existing = new Set(panes.map(p => p.scriptId));
  for (const scriptId of ids) if (!existing.has(scriptId)) panes.push({ id: studyPaneId(scriptId), scriptId, weight: 1, collapsed: false });
  const maximizedId = panes.some(p => p.id === state.maximizedId) ? state.maximizedId : null;
  return { version: 1, panes, maximizedId };
}

/** Restore only validated state. Call syncPaneStudies afterwards to remove stale studies. */
export function restorePaneLayout(value: unknown): PaneLayoutState {
  if (!value || typeof value !== 'object') return createPaneLayout();
  const raw = value as Partial<PaneLayoutState>;
  if (raw.version !== 1 || !Array.isArray(raw.panes)) return createPaneLayout();
  const panes: Pane[] = [];
  const seen = new Set<string>();
  for (const p of raw.panes) {
    if (!p || typeof p !== 'object') continue;
    const isMain = p.id === MAIN_PANE_ID && p.scriptId === null;
    const isStudy = typeof p.scriptId === 'string' && p.scriptId.length > 0 && p.id === studyPaneId(p.scriptId);
    if ((!isMain && !isStudy) || seen.has(p.id)) continue;
    seen.add(p.id);
    panes.push({ id: p.id, scriptId: p.scriptId, weight: positive(p.weight, isMain ? 3 : 1), collapsed: isMain ? false : p.collapsed === true });
  }
  if (!seen.has(MAIN_PANE_ID)) panes.unshift(main());
  else {
    // The GPU main plot is anchored at the top, including for older saved layouts.
    const index = panes.findIndex(p => p.id === MAIN_PANE_ID);
    if (index > 0) panes.unshift(...panes.splice(index, 1));
  }
  return { version: 1, panes, maximizedId: panes.some(p => p.id === raw.maximizedId) ? raw.maximizedId! : null };
}

/** Move any pane to a zero-based position. */
export function movePane(state: PaneLayoutState, id: string, index: number): PaneLayoutState {
  const from = state.panes.findIndex(p => p.id === id);
  if (from < 0 || !Number.isFinite(index)) return state;
  const panes = state.panes.slice();
  const [pane] = panes.splice(from, 1);
  panes.splice(Math.max(0, Math.min(panes.length, Math.trunc(index))), 0, pane);
  return { ...state, panes };
}
export function setPaneCollapsed(state: PaneLayoutState, id: string, collapsed: boolean): PaneLayoutState {
  if (id === MAIN_PANE_ID || !state.panes.some(p => p.id === id)) return state;
  return { ...state, panes: state.panes.map(p => p.id === id ? { ...p, collapsed } : p) };
}
export function setPaneMaximized(state: PaneLayoutState, id: string | null): PaneLayoutState {
  if (id !== null && !state.panes.some(p => p.id === id)) return state;
  return { ...state, maximizedId: id };
}

/** Heights fill the supplied content rectangle; axes and plots never overlap. */
export function calculatePaneLayout(state: PaneLayoutState, rect: Rect, options: PaneLayoutOptions = {}): PaneLayout {
  const x = Number.isFinite(rect.x) ? rect.x : 0, y = Number.isFinite(rect.y) ? rect.y : 0;
  const width = dimension(rect.width), height = dimension(rect.height);
  const axis = Math.min(width, dimension(options.axisWidth ?? 64));
  const panes = state.maximizedId ? state.panes.filter(p => p.id === state.maximizedId) : state.panes;
  if (!panes.length) return { panes: [], dividers: [] };
  const divider = panes.length > 1 ? Math.min(dimension(options.dividerHeight ?? 4), height / (panes.length - 1)) : 0;
  const available = Math.max(0, height - divider * (panes.length - 1));
  const mins = panes.map(p => state.maximizedId ? 0 : p.collapsed ? dimension(options.collapsedHeight ?? 24) : dimension(p.id === MAIN_PANE_ID ? options.mainMinHeight ?? 80 : options.studyMinHeight ?? 48));
  const minSum = mins.reduce((a, b) => a + b, 0);
  const heights = mins.map(v => minSum > available && minSum > 0 ? v * available / minSum : v);
  let extra = Math.max(0, available - minSum);
  const flexible = panes.map((p, i) => (!p.collapsed || state.maximizedId) ? i : -1).filter(i => i >= 0);
  // If every pane is collapsed, still fill the rectangle deterministically.
  const recipients = flexible.length ? flexible : panes.map((_, i) => i);
  const weightSum = recipients.reduce((sum, i) => sum + positive(panes[i].weight, 1), 0);
  for (const i of recipients) heights[i] += extra * positive(panes[i].weight, 1) / weightSum;
  const result: PaneLayout = { panes: [], dividers: [] };
  let top = y;
  panes.forEach((p, i) => {
    const h = heights[i];
    const bounds = { x, y: top, width, height: h };
    result.panes.push({ id: p.id, scriptId: p.scriptId, collapsed: p.collapsed && !state.maximizedId, bounds, plotBounds: { x, y: top, width: width - axis, height: h }, axisBounds: { x: x + width - axis, y: top, width: axis, height: h } });
    top += h;
    if (i < panes.length - 1) {
      result.dividers.push({ aboveId: p.id, belowId: panes[i + 1].id, bounds: { x, y: top, width, height: divider } });
      top += divider;
    }
  });
  return result;
}

/** Move a divider by CSS pixels; clamp to minima and preserve all other pane heights. */
export function resizePaneDivider(state: PaneLayoutState, rect: Rect, aboveId: string, delta: number, options: PaneLayoutOptions = {}): PaneLayoutState {
  if (state.maximizedId || !Number.isFinite(delta)) return state;
  const layout = calculatePaneLayout(state, rect, options);
  const index = layout.dividers.findIndex(d => d.aboveId === aboveId);
  if (index < 0) return state;
  const a = layout.panes[index], b = layout.panes[index + 1];
  if (a.collapsed || b.collapsed) return state;
  const minFor = (id: string) => dimension(id === MAIN_PANE_ID ? options.mainMinHeight ?? 80 : options.studyMinHeight ?? 48);
  // When the viewport cannot satisfy minimums, resizing cannot create a valid result.
  if (layout.panes.some(p => !p.collapsed && p.bounds.height + 1e-7 < minFor(p.id))) return state;
  const applied = Math.max(minFor(a.id) - a.bounds.height, Math.min(delta, b.bounds.height - minFor(b.id)));
  if (Math.abs(applied) < 1e-9) return state;
  const heights = new Map(layout.panes.map(p => [p.id, p.bounds.height]));
  heights.set(a.id, a.bounds.height + applied); heights.set(b.id, b.bounds.height - applied);
  // Weight is the amount above the minimum. This reproduces the requested geometry on the next layout.
  return { ...state, panes: state.panes.map(p => p.collapsed ? p : { ...p, weight: Math.max(1e-9, heights.get(p.id)! - minFor(p.id)) }) };
}

/** Resize a pane against its adjacent neighbor, preserving other panes. */
export function setPaneHeight(state: PaneLayoutState, rect: Rect, id: string, height: number, options: PaneLayoutOptions = {}): PaneLayoutState {
  if (!Number.isFinite(height) || height <= 0 || state.maximizedId) return state;
  const layout = calculatePaneLayout(state, rect, options);
  const index = layout.panes.findIndex(p => p.id === id);
  if (index < 0 || layout.panes[index].collapsed || layout.panes.length < 2) return state;
  const delta = height - layout.panes[index].bounds.height;
  return index < layout.panes.length - 1
    ? resizePaneDivider(state, rect, id, delta, options)
    : resizePaneDivider(state, rect, layout.panes[index - 1].id, -delta, options);
}

/** Independent linear value scale for each study pane. */
export function paneValueScale(values: readonly number[], plot: Rect, padding = 0.08): { min: number; max: number; valueToY: (value: number) => number | null } | null {
  const finite = values.filter(Number.isFinite);
  if (!finite.length || dimension(plot.height) === 0) return null;
  let min = Infinity, max = -Infinity;
  for (const value of finite) { min = Math.min(min, value); max = Math.max(max, value); }
  if (min === max) { const span = Math.max(Math.abs(min) * 0.01, 1); min -= span; max += span; }
  const pad = (max - min) * Math.max(0, Number.isFinite(padding) ? padding : 0);
  min -= pad; max += pad;
  return { min, max, valueToY: value => Number.isFinite(value) ? plot.y + (max - value) / (max - min) * plot.height : null };
}

