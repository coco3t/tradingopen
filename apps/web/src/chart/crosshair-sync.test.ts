import { describe, expect, it } from 'vitest';
import { eligibleCrosshairTime, synchronizedBarTime, usesSourceBarTimes } from './crosshair-sync';
import { parseWorkspaceLayout } from './workspace-layout';

describe('multi-chart crosshair time mapping', () => {
  const bars = [{ time: 0 }, { time: 300_000 }, { time: 900_000 }];
  it('uses the receiving interval, never the source bar index', () => {
    expect(synchronizedBarTime(bars, 360_000, '5')).toBe(300_000);
    expect(synchronizedBarTime(bars, 900_000, '5')).toBe(900_000);
  });
  it('does not invent bars in gaps or outside loaded history', () => {
    expect(synchronizedBarTime(bars, 600_000, '5')).toBeNull();
    expect(synchronizedBarTime(bars, 1_200_000, '5')).toBeNull();
    expect(synchronizedBarTime([], 0, '5')).toBeNull();
    expect(synchronizedBarTime(bars, NaN, '5')).toBeNull();
  });
  it('requires exact opens for calendar resolutions', () => {
    expect(synchronizedBarTime(bars, 360_000, '1D')).toBeNull();
    expect(synchronizedBarTime(bars, 300_000, '1D')).toBe(300_000);
  });
  it('defaults off and restores the workspace preference', () => {
    const input = { charts: [{ id: 'a', symbol: 'X', interval: '5' }] };
    expect(parseWorkspaceLayout(input).syncCrosshair).toBe(false);
    expect(parseWorkspaceLayout({ ...input, syncCrosshair: true }).syncCrosshair).toBe(true);
  });
});

describe('crosshair source isolation', () => {
  const panes = [{ id: 'a', symbol: 'X', interval: '1', chartType: 1 }, { id: 'b', symbol: 'Y', interval: '5', chartType: 1 }];
  const source = { chartId: 'a', layoutRevision: 2, syncTime: -60_000, symbol: 'X', interval: '1', chartType: 1 };
  it('accepts current visible local events and negative timestamps', () => {
    expect(eligibleCrosshairTime(source, 'b', 2, true, panes)).toBe(-60_000);
    expect(synchronizedBarTime([{ time: -300_000 }], -60_000, '5')).toBe(-300_000);
  });
  it('allows different source-time styles while requiring the target pane to be visible', () => {
    expect(eligibleCrosshairTime(source, 'b', 2, true, [panes[0], { ...panes[1], chartType: 8 }])).toBe(-60_000);
    expect(eligibleCrosshairTime(source, 'b', 2, true, [panes[0]])).toBeNull();
  });
  it.each([0, 1, 2, 3, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21])(
    'allows source-time ChartType %i as both source and target', chartType => {
      expect(usesSourceBarTimes(chartType)).toBe(true);
      const sourcePane = { ...panes[0], chartType };
      const targetPane = { ...panes[1], chartType };
      const event = { ...source, chartType };
      expect(eligibleCrosshairTime(event, 'b', 2, true, [sourcePane, targetPane])).toBe(-60_000);
    },
  );
  it.each([4, 5, 6, 7, 11, 17, 18, 20, 22])(
    'rejects non-source-time or unsupported ChartType %i', chartType => {
      expect(usesSourceBarTimes(chartType)).toBe(false);
      expect(eligibleCrosshairTime({ ...source, chartType }, 'b', 2, true, panes)).toBeNull();
      expect(eligibleCrosshairTime(source, 'b', 2, true, [{ ...panes[0] }, { ...panes[1], chartType }])).toBeNull();
    },
  );
  it('clears on leave, disabled sync, own events, stale layouts or hidden sources', () => {
    expect(eligibleCrosshairTime(null, 'b', 2, true, panes)).toBeNull();
    expect(eligibleCrosshairTime(source, 'b', 2, false, panes)).toBeNull();
    expect(eligibleCrosshairTime(source, 'a', 2, true, panes)).toBeNull();
    expect(eligibleCrosshairTime(source, 'b', 3, true, panes)).toBeNull();
    expect(eligibleCrosshairTime(source, 'b', 2, true, panes.slice(1))).toBeNull();
    expect(eligibleCrosshairTime({ ...source, interval: '15' }, 'b', 2, true, panes)).toBeNull();
    expect(eligibleCrosshairTime({ ...source, chartType: 4 }, 'b', 2, true, panes)).toBeNull();
  });
});
