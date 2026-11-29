import { describe, expect, it } from 'vitest';
import { barMarkCenterY } from '../src/chart/bar-mark-position';

const pane = { x: 10, y: 20, width: 300, height: 200 };

describe('bar mark vertical positioning', () => {
  it('keeps the existing 12px bottom inset when the radius fits it', () => {
    expect(barMarkCenterY(pane, 8)).toBe(208);
    expect(barMarkCenterY(pane, 12)).toBe(208);
  });

  it('moves large marks upward until their lower edge fits the pane', () => {
    expect(barMarkCenterY(pane, 18)).toBe(202);
    expect(barMarkCenterY(pane, 40)).toBe(180);
  });

  it('keeps a mark inside a short pane when its full diameter still fits', () => {
    const shortPane = { ...pane, height: 18 };
    expect(barMarkCenterY(shortPane, 8)).toBe(28);
  });

  it('returns null when the full mark cannot fit or its geometry is invalid', () => {
    expect(barMarkCenterY({ ...pane, height: 15 }, 8)).toBeNull();
    expect(barMarkCenterY(pane, -1)).toBeNull();
    expect(barMarkCenterY(pane, Number.NaN)).toBeNull();
    expect(barMarkCenterY({ ...pane, width: 0 }, 8)).toBeNull();
  });
});
