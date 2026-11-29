import { describe, expect, it, vi } from 'vitest';
vi.mock('./comparison-series', () => ({ alignComparisonSeries: () => [], comparisonVisibleRange: () => ({ from: 0, to: 1 }), drawComparisonSeries: () => {} }));
import { getStudyPaneScale, studyValueAtY } from './rust-overlay-renderer';
import type { RustStudyPlotSnapshot } from './pine-study-bridge';

const plot = { x: 0, y: 100, width: 300, height: 120 };
const bar = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
const study = (values: (number | null)[]): RustStudyPlotSnapshot => ({
  scriptId: 'rsi', slotKey: 'rsi', kind: 'pane', bars: [bar(1000000), bar(2000000), bar(3000000)],
  lineSeries: [{ values }], hlines: [],
});
const project = (time: number) => time / 10;

describe('study crosshair value scale', () => {
  it('inverts the same padded visible-data scale used to draw the study', () => {
    const scale = getStudyPaneScale(study([10, 50, 90]), plot, project, 10)!;
    for (const value of [10, 50, 90]) expect(studyValueAtY(scale, plot, scale.valueToY(value)!)).toBeCloseTo(value);
    const resized = { ...plot, y: 20, height: 200 };
    const next = getStudyPaneScale(study([10, 50, 90]), resized, project, 10)!;
    expect(studyValueAtY(next, resized, next.valueToY(50)!)).toBeCloseTo(50);
  });
  it('does not invent a value for empty data or zero height', () => {
    expect(getStudyPaneScale(study([null, null, null]), plot, project, 10)).toBeNull();
    expect(getStudyPaneScale({ ...study([null, null, null]), overrides: { 'plot 1.plottype': 'histogram' } }, plot, project, 10)).toBeNull();
    expect(studyValueAtY(null, plot, 150)).toBeNull();
    expect(studyValueAtY({ min: 0, max: 1 }, { y: 0, height: 0 }, 0)).toBeNull();
    expect(studyValueAtY({ min: 0, max: 1 }, plot, 220)).toBeNull();
  });
  it('handles constant values and ignores data outside the visible window', () => {
    const scale = getStudyPaneScale(study([50, 50, 1000]), { ...plot, width: 210 }, project, 0)!;
    expect(scale.max).toBeLessThan(1000);
    expect(studyValueAtY(scale, plot, scale.valueToY(50)!)).toBeCloseTo(50);
  });
});
