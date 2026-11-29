import { describe, expect, it, vi } from 'vitest';
import { calculatePaneLayout, createPaneLayout, setPaneMaximized, studyPaneId, syncPaneStudies } from './pane-layout';
import { createRustPaneApi, getMainScaleStudies } from './rust-pane-api';
import { moveCanvasPane } from './pane-canvas-layout';

describe('Rust pane API', () => {
  it('returns the studies assigned to the main price scale, or an empty list', () => {
    expect(getMainScaleStudies({})).toEqual([]);
    expect(getMainScaleStudies({ getMainScaleStudies: () => ['overlay-1', 'overlay-2'] })).toEqual(['overlay-1', 'overlay-2']);
  });

  it('reads current pane geometry and delegates mutations', () => {
    let state = syncPaneStudies(createPaneLayout(), [{ scriptId: 'rsi', kind: 'pane' }, { scriptId: 'macd', kind: 'pane' }]);
    const rect = { x: 0, y: 0, width: 600, height: 400 };
    const setHeight = vi.fn();
    const getPanes = createRustPaneApi({ getPaneLayoutState: () => state, getPaneLayout: () => calculatePaneLayout(state, rect), setPaneHeight: setHeight, getStudyPriceRange: () => ({ from: 10, to: 90 }) }, {}, () => rect, () => false);
    const [main, study, other] = getPanes();
    expect(main.hasMainSeries()).toBe(true);
    expect(study.getHeight()).toBeGreaterThan(0);
    expect((study.getMainSourcePriceScale() as { getVisiblePriceRange(): { from: number; to: number } | null }).getVisiblePriceRange()).toEqual({ from: 10, to: 90 });
    expect(study.getLeftPriceScales()).toEqual([]);
    expect(study.getRightPriceScales()).toHaveLength(1);
    study.setHeight(100);
    expect(setHeight).toHaveBeenCalledWith(studyPaneId('rsi'), 100);
    expect(() => study.moveTo(0)).toThrow('main pane must remain first');
    expect(() => study.moveTo(2)).toThrow('not supported');
    state = setPaneMaximized(state, studyPaneId('rsi'));
    expect(main.getHeight()).toBe(0);
    expect(other.getBounds()).toBeNull();
    expect(study.isMaximized()).toBe(true);
  });
  it('reorders studies while preserving cached pane identity', () => {
    let state = syncPaneStudies(createPaneLayout(), [{ scriptId: 'a', kind: 'pane' }, { scriptId: 'b', kind: 'pane' }]);
    const getPanes = createRustPaneApi({ getPaneLayoutState: () => state, movePane: (id, index) => { state = moveCanvasPane(state, id, index); } }, {}, () => ({ x: 0, y: 0, width: 1, height: 1 }), () => false);
    const [main, a, b] = getPanes();
    b.moveTo(1);
    expect(getPanes()).toEqual([main, b, a]);
    expect(b.paneIndex()).toBe(1);
    expect(() => main.moveTo(1)).toThrow('main pane must remain first');
    expect(() => a.moveTo(0)).toThrow('main pane must remain first');
    expect(() => a.moveTo(3)).toThrow('Invalid pane index');
  });
  it('rejects removed panes and disposed charts', () => {
    let state = syncPaneStudies(createPaneLayout(), [{ scriptId: 'rsi', kind: 'pane' }]);
    let disposed = false;
    const getPanes = createRustPaneApi({ getPaneLayoutState: () => state }, {}, () => ({ x: 0, y: 0, width: 1, height: 1 }), () => disposed);
    const pane = getPanes()[1];
    state = syncPaneStudies(state, []);
    expect(() => pane.getHeight()).toThrow('no longer exists');
    disposed = true;
    expect(() => getPanes()).toThrow('disposed');
  });
});
