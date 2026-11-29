import { MAIN_PANE_ID, type PaneLayout, type PaneLayoutState, type Rect } from './pane-layout';

/** CSS-pixel layout and mutations owned by the canvas. Missing mutations are unsupported. */
export interface RustPaneContext {
  getPaneLayout?: () => PaneLayout | undefined;
  getPaneLayoutState?: () => PaneLayoutState;
  setPaneHeight?: (id: string, height: number) => void;
  movePane?: (id: string, index: number) => void;
  setPaneCollapsed?: (id: string, collapsed: boolean) => void;
  setPaneMaximized?: (id: string, maximized: boolean) => void;
  getStudyPriceRange?: (id: string) => { from: number; to: number } | null;
  setStudyPriceRange?: (id: string, range: { from: number; to: number }) => void;
  isStudyAutoScale?: (id: string) => boolean;
  setStudyAutoScale?: (id: string, auto: boolean) => void;
  getStudyEntityId?: (scriptId: string) => string | null;
  getMainScaleStudies?: () => string[];
}

export function getMainScaleStudies(ctx: RustPaneContext): string[] {
  return ctx.getMainScaleStudies?.() ?? [];
}

export function createRustPaneApi(ctx: RustPaneContext, mainScale: object, fallbackBounds: () => Rect, isDisposed: () => boolean) {
  const unsupported = (operation: string): never => { throw new Error(`${operation} is not supported by this chart`); };
  const state = () => ctx.getPaneLayoutState?.() ?? { version: 1 as const, panes: [{ id: MAIN_PANE_ID, scriptId: null, weight: 1, collapsed: false }], maximizedId: null };
  const requirePane = (id: string) => {
    if (isDisposed()) throw new Error('Chart has been disposed');
    const pane = state().panes.find(p => p.id === id);
    if (!pane) throw new Error('Pane no longer exists');
    return pane;
  };
  const geometry = (id: string) => {
    requirePane(id);
    const layout = ctx.getPaneLayout?.();
    if (layout) return layout.panes.find(p => p.id === id);
    if (id === MAIN_PANE_ID && !ctx.getPaneLayout) {
      const bounds = fallbackBounds();
      return { id, scriptId: null, collapsed: false, bounds, plotBounds: bounds, axisBounds: { ...bounds, width: 0 } };
    }
    return undefined;
  };
  const cache = new Map<string, ReturnType<typeof makePane>>();
  function makePane(id: string) {
    const isMain = () => requirePane(id).id === MAIN_PANE_ID;
    const studyScale = {
      getMode: () => { requirePane(id); return 0; },
      setMode: () => unsupported('Study price scale mode'),
      isInverted: () => { requirePane(id); return false; },
      setInverted: () => unsupported('Study price scale inversion'),
      isLocked: () => unsupported('Study price scale lock'),
      setLocked: () => unsupported('Study price scale lock'),
      isAutoScale: () => { requirePane(id); return ctx.isStudyAutoScale ? ctx.isStudyAutoScale(id) : true; },
      setAutoScale: (auto: boolean) => { requirePane(id); if (!ctx.setStudyAutoScale) return unsupported('Study price scale autoscale'); ctx.setStudyAutoScale(id, Boolean(auto)); },
      getVisiblePriceRange: () => { requirePane(id); return geometry(id) ? ctx.getStudyPriceRange?.(id) ?? null : null; },
      setVisiblePriceRange: (range: { from: number; to: number }) => { requirePane(id); if (!ctx.setStudyPriceRange) return unsupported('Study price range'); ctx.setStudyPriceRange(id, range); },
      hasMainSeries: () => { requirePane(id); return false; },
      getStudies: () => { const pane = requirePane(id); const entity = pane.scriptId && ctx.getStudyEntityId?.(pane.scriptId); return entity ? [entity] : []; },
      currency: () => unsupported('Study price scale currency'),
      setCurrency: () => unsupported('Study price scale currency'),
      unit: () => unsupported('Study price scale unit'),
      setUnit: () => unsupported('Study price scale unit'),
    };
    const scale = () => isMain() ? mainScale : studyScale;
    return {
      hasMainSeries: isMain,
      getLeftPriceScales: () => { requirePane(id); return []; },
      getRightPriceScales: () => { requirePane(id); return [scale()]; },
      getMainSourcePriceScale: scale,
      getPriceScaleById: (scaleId: string) => { requirePane(id); return scaleId === (id === MAIN_PANE_ID ? 'main' : id) ? scale() : null; },
      getHeight: () => geometry(id)?.bounds.height ?? 0,
      /** Nonstandard extension: coordinates are CSS pixels relative to the canvas. */
      getBounds: () => { const b = geometry(id)?.bounds; return b ? { ...b } : null; },
      setHeight: (height: number) => { requirePane(id); if (!Number.isFinite(height) || height <= 0) throw new RangeError('Pane height must be positive'); if (!ctx.setPaneHeight) return unsupported('Pane height'); ctx.setPaneHeight(id, height); },
      moveTo: (index: number) => { requirePane(id); const panes = state().panes; if (!Number.isInteger(index) || index < 0 || index >= panes.length) throw new RangeError('Invalid pane index'); if (index !== panes.findIndex(p => p.id === id) && (id === MAIN_PANE_ID || index === 0)) throw new Error('The main pane must remain first'); if (!ctx.movePane) return unsupported('Pane move'); ctx.movePane(id, index); },
      paneIndex: () => { requirePane(id); return state().panes.findIndex(p => p.id === id); },
      collapse: () => { requirePane(id); if (!ctx.setPaneCollapsed) return unsupported('Pane collapse'); ctx.setPaneCollapsed(id, true); },
      restore: () => { requirePane(id); if (!ctx.setPaneCollapsed) return unsupported('Pane restore'); ctx.setPaneCollapsed(id, false); },
      isCollapsed: () => requirePane(id).collapsed,
      setMaximized: (value: boolean) => { requirePane(id); if (!ctx.setPaneMaximized) return unsupported('Pane maximize'); ctx.setPaneMaximized(id, value); },
      isMaximized: () => { requirePane(id); return state().maximizedId === id; },
    };
  }
  return () => {
    if (isDisposed()) throw new Error('Chart has been disposed');
    return state().panes.map(p => { let api = cache.get(p.id); if (!api) { api = makePane(p.id); cache.set(p.id, api); } return api; });
  };
}
