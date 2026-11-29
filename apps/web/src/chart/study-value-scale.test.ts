import { describe, expect, it } from 'vitest';
import {
  beginStudyScaleDrag,
  createStudyValueScaleState,
  getStudyValueScaleState,
  pruneStudyValueScales,
  resetStudyValueScale,
  resolveStudyValueScale,
  setStudyManualRange,
  updateStudyScaleDrag,
  type StudyValueScaleMap,
} from './study-value-scale';

describe('independent study value-axis scaling', () => {
  const plot = { x: 0, y: 300, width: 700, height: 150 };

  it('auto-fits visible study values and round-trips valueToY / yToValue', () => {
    const scale = resolveStudyValueScale([20, 50, 80], plot);
    expect(scale).not.toBeNull();
    expect(scale!.autoScale).toBe(true);
    const yMid = scale!.valueToY(50)!;
    expect(scale!.yToValue(yMid)).toBeCloseTo(50, 9);
  });

  it('scales only the dragged study pane deterministically without drift and resets on double-click', () => {
    const initialAuto = resolveStudyValueScale([20, 50, 80], plot)!;
    let map: StudyValueScaleMap = {
      'study:rsi': createStudyValueScaleState(),
      'study:macd': { autoScale: false, manualMin: -2, manualMax: 2 },
    };

    const session = beginStudyScaleDrag('study:rsi', 50, initialAuto, plot.height);
    expect(session).not.toBeNull();

    // Dragging down expands the span for study:rsi only
    map = updateStudyScaleDrag(map, session!, 110);
    const rsiAfterDown = getStudyValueScaleState(map, 'study:rsi');
    expect(rsiAfterDown.autoScale).toBe(false);
    expect(rsiAfterDown.manualMax! - rsiAfterDown.manualMin!).toBeGreaterThan(
      initialAuto.max - initialAuto.min,
    );
    // study:macd is untouched
    expect(getStudyValueScaleState(map, 'study:macd')).toEqual({
      autoScale: false,
      manualMin: -2,
      manualMax: 2,
    });

    // Returning pointer to startY restores exact snapshot range (zero drift)
    map = updateStudyScaleDrag(map, session!, 50);
    const rsiBack = getStudyValueScaleState(map, 'study:rsi');
    expect(rsiBack.manualMin).toBeCloseTo(initialAuto.min, 9);
    expect(rsiBack.manualMax).toBeCloseTo(initialAuto.max, 9);

    // Resolved scale uses manual range while autoScale is false
    const manualResolved = resolveStudyValueScale([20, 50, 80], plot, rsiBack)!;
    expect(manualResolved.autoScale).toBe(false);

    // Double-click reset restores autoScale for study:rsi only
    map = resetStudyValueScale(map, 'study:rsi');
    expect(getStudyValueScaleState(map, 'study:rsi').autoScale).toBe(true);
    expect(getStudyValueScaleState(map, 'study:macd').autoScale).toBe(false);
  });

  it('supports explicit manual range setting and prunes removed study panes', () => {
    let map: StudyValueScaleMap = {};
    map = setStudyManualRange(map, 'study:rsi', 0, 100);
    map = setStudyManualRange(map, 'study:macd', -5, 5);
    expect(getStudyValueScaleState(map, 'study:rsi')).toEqual({
      autoScale: false,
      manualMin: 0,
      manualMax: 100,
    });

    const pruned = pruneStudyValueScales(map, new Set(['study:rsi']));
    expect(Object.keys(pruned)).toEqual(['study:rsi']);
  });
});
