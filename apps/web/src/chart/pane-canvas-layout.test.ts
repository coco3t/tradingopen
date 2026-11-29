import { describe, expect, it } from 'vitest';
import { createPaneLayout, resizePaneDivider, setPaneMaximized, studyPaneId } from './pane-layout';
import { calculateCanvasPanes, canvasPlotAt, canvasStudyAxisAt, handlePaneEscape, moveCanvasPane, reconcileMaximizedPane, restoreCanvasPaneLayout, setCanvasPaneMaximized, syncIndicatorPanes, toggleCanvasPaneMaximized } from './pane-canvas-layout';

describe('canvas pane integration geometry', () => {
  it('identifies plot areas without treating axes, dividers or collapsed panes as plots', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }]);
    const layout = calculateCanvasPanes(state, 800, 600, 736, 1);
    const main = layout.panes[0], study = layout.panes[1], divider = layout.dividers[0];
    expect(canvasPlotAt(layout, 20, main.bounds.y + 1)?.id).toBe('main');
    expect(canvasPlotAt(layout, 20, study.bounds.y + 1)?.id).toBe('study:a');
    expect(canvasPlotAt(layout, 750, study.bounds.y + 1)).toBeNull();
    expect(canvasStudyAxisAt(layout, 750, study.bounds.y + 1)?.id).toBe('study:a');
    expect(canvasStudyAxisAt(layout, 750, main.bounds.y + 1)).toBeNull();
    expect(canvasStudyAxisAt(layout, 20, study.bounds.y + 1)).toBeNull();
    expect(canvasPlotAt(layout, 20, divider.bounds.y)).toBeNull();
    expect(canvasPlotAt(layout, 20, 590)).toBeNull();
    expect(canvasPlotAt(null, 20, 20)).toBeNull();
  });
  it('uses durable indicator metadata through empty or delayed plot snapshots', () => {
    const indicators = [{ scriptId: 'rsi', overlay: false }, { scriptId: 'sma', overlay: true }];
    const original = syncIndicatorPanes(createPaneLayout(), indicators);
    const resized = resizePaneDivider(original, { x: 0, y: 0, width: 800, height: 572 }, 'main', 40);
    const rehydrated = syncIndicatorPanes(JSON.parse(JSON.stringify(resized)), indicators);
    expect(rehydrated).toEqual(resized);
    expect(syncIndicatorPanes(rehydrated, []).panes.map(p => p.id)).toEqual(['main']);
    expect(syncIndicatorPanes(syncIndicatorPanes(rehydrated, []), indicators).panes.map(p => p.id)).toEqual(['main', studyPaneId('rsi')]);
  });
  it('aligns every edge to physical pixels and reserves the time axis at the bottom', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }, { scriptId: 'b', overlay: false }]);
    for (const dpr of [1, 1.25, 1.5, 2]) {
      const result = calculateCanvasPanes(state, 997, 753, 917, dpr);
      const all = [...result.panes.map(p => p.bounds), ...result.dividers.map(d => d.bounds)].sort((a,b) => a.y-b.y);
      expect(all[0].y).toBe(0);
      for (let i = 1; i < all.length; i++) expect(all[i].y).toBeCloseTo(all[i-1].y + all[i-1].height);
      expect((all.at(-1)!.y + all.at(-1)!.height) * dpr).toBeCloseTo(753 - Math.round(28*dpr));
      for (const p of result.panes) {
        expect(p.bounds.y*dpr).toBeCloseTo(Math.round(p.bounds.y*dpr));
        expect(p.plotBounds.width*dpr).toBeCloseTo(917);
      }
    }
  });
  it('handles zero and malformed dimensions without negative or non-finite geometry', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }]);
    const layout = calculateCanvasPanes(state, 0, 0, NaN, NaN);
    expect(layout.panes.every(p => p.bounds.height === 0 && p.plotBounds.width === 0)).toBe(true);
  });
  it('preserves persisted study and main pane maximization across restore', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }]);
    const studyMax = setPaneMaximized(state, studyPaneId('a'));
    expect(restoreCanvasPaneLayout(studyMax)).toEqual(studyMax);
    const mainMax = setPaneMaximized(state, 'main');
    expect(restoreCanvasPaneLayout(mainMax)).toEqual(mainMax);
    // Stale maximizedId pointing to a non-existent study is still cleared
    expect(restoreCanvasPaneLayout({ ...state, maximizedId: studyPaneId('missing') }).maximizedId).toBeNull();
  });
  it('supports study pane maximize/restore, toggle, Escape, and removal/hide recovery', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }, { scriptId: 'b', overlay: false }]);
    const studyMax = setCanvasPaneMaximized(state, studyPaneId('a'), true);
    expect(studyMax.maximizedId).toBe(studyPaneId('a'));
    // Unmaximizing a different pane leaves the active maximized pane intact
    expect(setCanvasPaneMaximized(studyMax, studyPaneId('b'), false).maximizedId).toBe(studyPaneId('a'));
    // Toggle restores when already maximized, and maximizes when not
    expect(toggleCanvasPaneMaximized(studyMax, studyPaneId('a')).maximizedId).toBeNull();
    expect(toggleCanvasPaneMaximized(state, studyPaneId('b')).maximizedId).toBe(studyPaneId('b'));
    // Escape restores any maximized study or main pane
    expect(handlePaneEscape(studyMax).maximizedId).toBeNull();
    expect(handlePaneEscape(setCanvasPaneMaximized(state, 'main', true)).maximizedId).toBeNull();
    expect(handlePaneEscape(state)).toBe(state);
    // Hiding the maximized study clears maximizedId
    expect(reconcileMaximizedPane(studyMax, new Set(['a'])).maximizedId).toBeNull();
    expect(reconcileMaximizedPane(studyMax, new Set(['b'])).maximizedId).toBe(studyPaneId('a'));
    // Removing the maximized study via syncIndicatorPanes clears maximizedId cleanly
    const removed = syncIndicatorPanes(studyMax, [{ scriptId: 'b', overlay: false }]);
    expect(removed.maximizedId).toBeNull();
    expect(removed.panes.map(p => p.id)).toEqual(['main', studyPaneId('b')]);
  });
  it('keeps plot hit testing aligned after resize and fractional DPR changes', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }]);
    for (const [width, height, dpr] of [[800, 600, 1], [997, 753, 1.25], [400, 300, 2]]) {
      const layout = calculateCanvasPanes(state, width, height, width - 64, dpr);
      for (const pane of layout.panes) {
        const { x, y, width: w, height: h } = pane.plotBounds;
        expect(canvasPlotAt(layout, x + w / 2, y + h / 2)?.id).toBe(pane.id);
        expect(canvasPlotAt(layout, x + w, y + h / 2)).toBeNull();
      }
    }
  });
});
import { parseRustPaneState } from './workspace-layout';

describe('persisted canvas pane state', () => {
  it('survives chart state parsing including renko and drawings fields', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'rsi', overlay: false }]);
    const saved = parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [], renkoSizes: { BTCUSDT: 10 }, paneLayout: state })));
    expect(saved.paneLayout).toEqual(state);
    expect(saved.renkoSizes).toEqual({ BTCUSDT: 10 });
    expect(parseRustPaneState({ paneLayout: { version: 999 } }).paneLayout).toEqual(createPaneLayout());
  });
});
import { setPaneHeight } from './pane-layout';
import { parseWorkspaceLayout } from './workspace-layout';

describe('pane API operations', () => {
  it('moves only study panes and normalizes older layouts with a displaced main pane', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }, { scriptId: 'b', overlay: false }]);
    const moved = moveCanvasPane(state, 'study:b', 1);
    expect(moved.panes.map(p => p.id)).toEqual(['main', 'study:b', 'study:a']);
    expect(moveCanvasPane(moved, 'study:b', 1)).toBe(moved);
    expect(() => moveCanvasPane(state, 'study:a', 0)).toThrow('main pane must remain first');
    expect(() => moveCanvasPane(state, 'main', 2)).toThrow('main pane must remain first');
    expect(() => moveCanvasPane(state, 'missing', 1)).toThrow('no longer exists');
    const old = { ...state, panes: [state.panes[1], state.panes[0], state.panes[2]] };
    expect(parseRustPaneState({ paneLayout: old }).paneLayout!.panes.map(p => p.id)).toEqual(['main', 'study:a', 'study:b']);
  });
  it('resizes a pane against the next or previous neighbor and respects minimums', () => {
    const state = syncIndicatorPanes(createPaneLayout(), [{ scriptId: 'a', overlay: false }, { scriptId: 'b', overlay: false }]);
    const rect = { x: 0, y: 0, width: 800, height: 572 };
    const before = calculateCanvasPanes(state, 800, 600, 736, 1);
    const first = setPaneHeight(state, rect, 'study:a', before.panes[1].bounds.height + 20);
    const after = calculateCanvasPanes(first, 800, 600, 736, 1);
    expect(after.panes[1].bounds.height).toBeCloseTo(before.panes[1].bounds.height + 20, 0);
    const last = setPaneHeight(state, rect, 'study:b', 60);
    expect(calculateCanvasPanes(last, 800, 600, 736, 1).panes[2].bounds.height).toBeCloseTo(60, 0);
  });
  it('restores line break style in the workspace', () => {
    expect(parseWorkspaceLayout({ charts: [{ id: 'pane_0', symbol: 'BTCUSDT', interval: '15', chartType: 7 }] }).charts[0].chartType).toBe(7);
  });
});
