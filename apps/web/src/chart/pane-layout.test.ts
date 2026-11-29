import { describe, expect, it } from 'vitest';
import { calculatePaneLayout, createPaneLayout, MAIN_PANE_ID, movePane, paneValueScale, resizePaneDivider, restorePaneLayout, setPaneCollapsed, setPaneMaximized, studyPaneId, syncPaneStudies } from './pane-layout';

const rect = { x: 10, y: 20, width: 400, height: 600 };
const studies = [{ scriptId: 'rsi', kind: 'pane' as const }, { scriptId: 'macd', kind: 'pane' as const }, { scriptId: 'sma', kind: 'overlay' as const }];
const state = () => syncPaneStudies(createPaneLayout(), studies);

describe('pane layout', () => {
  it('gives each study a stable identity and retains order and weights on snapshot updates', () => {
    const reordered = movePane(state(), studyPaneId('macd'), 1);
    const updated = syncPaneStudies(reordered, [studies[1], studies[0], { scriptId: 'new', kind: 'pane' }]);
    expect(updated.panes.map(p => p.id)).toEqual(['main', 'study:macd', 'study:rsi', 'study:new']);
    expect(syncPaneStudies(updated, [studies[1]]).panes.map(p => p.id)).toEqual(['main', 'study:macd']);
    expect(studyPaneId('a/b')).not.toBe(studyPaneId('a%2Fb'));
  });
  it('tiles plot and axis rectangles without overlapping, including narrow and zero-sized viewports', () => {
    for (const size of [rect, { x: 0, y: 0, width: 5, height: 2 }, { x: 0, y: 0, width: 0, height: 0 }]) {
      const layout = calculatePaneLayout(state(), size);
      expect(layout.panes.length).toBe(3);
      expect(layout.panes.reduce((sum, p) => sum + p.bounds.height, 0) + layout.dividers.reduce((sum, d) => sum + d.bounds.height, 0)).toBeCloseTo(size.height);
      for (const p of layout.panes) {
        expect(p.plotBounds.width).toBeGreaterThanOrEqual(0);
        expect(p.plotBounds.width + p.axisBounds.width).toBeCloseTo(size.width);
        expect(p.plotBounds.x + p.plotBounds.width).toBe(p.axisBounds.x);
        expect(p.bounds.height).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('clamps divider movement to minimums and maintains other pane geometry on resize', () => {
    const before = calculatePaneLayout(state(), rect);
    const changed = resizePaneDivider(state(), rect, MAIN_PANE_ID, 30);
    const after = calculatePaneLayout(changed, rect);
    expect(after.panes[0].bounds.height).toBeCloseTo(before.panes[0].bounds.height + 30);
    expect(after.panes[1].bounds.height).toBeCloseTo(before.panes[1].bounds.height - 30);
    expect(after.panes[2].bounds.height).toBeCloseTo(before.panes[2].bounds.height);
    const clamped = calculatePaneLayout(resizePaneDivider(state(), rect, MAIN_PANE_ID, 9999), rect);
    expect(clamped.panes[1].bounds.height).toBeCloseTo(48);
    const resized = calculatePaneLayout(changed, { ...rect, height: 800 });
    expect(resized.panes[0].bounds.height).toBeGreaterThan(after.panes[0].bounds.height);
    expect(resizePaneDivider(state(), { ...rect, height: 10 }, MAIN_PANE_ID, 5)).toEqual(state());
  });
  it('restores collapsed and maximized state without losing prior proportions', () => {
    const collapsed = setPaneCollapsed(state(), studyPaneId('rsi'), true);
    const maximized = setPaneMaximized(collapsed, studyPaneId('macd'));
    expect(calculatePaneLayout(maximized, rect).panes).toHaveLength(1);
    const restored = restorePaneLayout(JSON.parse(JSON.stringify(maximized)));
    expect(restored).toEqual(maximized);
    const unmaximized = setPaneMaximized(restored, null);
    expect(calculatePaneLayout(unmaximized, rect).panes[1].bounds.height).toBe(24);
    expect(setPaneCollapsed(unmaximized, MAIN_PANE_ID, true)).toEqual(unmaximized);
    expect(syncPaneStudies(restored, [studies[0]]).maximizedId).toBeNull();
  });
  it('rejects invalid persisted state and provides independent value scales', () => {
    expect(restorePaneLayout({ version: 99, panes: [] })).toEqual(createPaneLayout());
    const scale = paneValueScale([10, 20, NaN], { x: 0, y: 100, width: 20, height: 200 }, 0)!;
    expect(scale.valueToY(20)).toBe(100);
    expect(scale.valueToY(10)).toBe(200 + 100);
    expect(paneValueScale([5, 5], rect)!.valueToY(5)).toBeCloseTo(320);
    expect(paneValueScale([NaN], rect)).toBeNull();
  });
});
