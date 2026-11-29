import { describe, expect, it } from 'vitest';
import { infoLineLabel, loadedBarDistance, screenAngle } from '../src/chart/drawing-measurement';

describe('drawing measurements', () => {
  it('reports a directional screen angle and handles zero-length lines', () => {
    expect(screenAngle({ x: 0, y: 0 }, { x: 10, y: -10 })).toBe(45);
    expect(screenAngle({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(0);
    expect(screenAngle({ x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull();
    expect(screenAngle({ x: 0, y: 0 }, { x: 10, y: -20 })).not.toBe(45);
  });
  it('counts actual irregular bars only inside the loaded range', () => {
    expect(loadedBarDistance(10, 50, [10, 20, 50])).toBe(2);
    expect(loadedBarDistance(50, 10, [10, 20, 50])).toBe(2);
    expect(loadedBarDistance(0, 50, [10, 20, 50])).toBeNull();
    expect(loadedBarDistance(10, 50, [])).toBeNull();
  });
  it('formats price movement, elapsed time and safely handles zero base price', () => {
    const text = infoLineLabel({ timeSec: 10, price: 10 }, { timeSec: 50, price: 15 }, { x: 0, y: 0 }, { x: 10, y: -10 }, [10, 20, 50]);
    expect(text).toContain('50.00%'); expect(text).toContain('2 bars'); expect(text).toContain('40s'); expect(text).toContain('screen 45.0°');
    expect(infoLineLabel({ timeSec: 0, price: 0 }, { timeSec: 1, price: 1 }, { x: 0, y: 0 }, { x: 0, y: 0 }, [])).toContain('(—) · — bars');
  });
});
