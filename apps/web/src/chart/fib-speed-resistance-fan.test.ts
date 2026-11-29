import { describe, expect, it } from 'vitest';
import {
  buildFibFanGeometry, fibFanBarIndex, fibFanPriceLevel, hitTestFibFan,
  type FanLevel,
} from './fib-speed-resistance-fan';

const level = (index: number, coordinate: number): FanLevel => ({ index, coefficient: 0.5, coordinate, color: '#123456' });

describe('Fibonacci speed/resistance fan geometry', () => {
  it('resolves price and rounded index coefficients in both reverse directions', () => {
    expect(fibFanPriceLevel(100, 80, 0, false)).toBe(80);
    expect(fibFanPriceLevel(100, 80, 1, false)).toBe(100);
    expect(fibFanPriceLevel(100, 80, 0, true)).toBe(100);
    expect(fibFanPriceLevel(100, 80, 1, true)).toBe(80);
    expect(fibFanBarIndex(0, -1, 0.5, false)).toBe(0); // Math.round(-0.5) === -0
  });

  it('clips a ray that begins outside the plot and keeps all returned geometry in bounds', () => {
    const geometry = buildFibFanGeometry(
      [{ x: -10, y: 50 }, { x: 20, y: 20 }], [level(1, 20)], [],
      { left: 0, top: 0, right: 100, bottom: 100 },
    );
    const ray = geometry.segments.find(item => item.kind === 'horizontal-fan');
    expect(ray?.start.x).toBe(0);
    expect(ray?.start.y).toBeCloseTo(40);
    expect(ray?.end.x).toBeCloseTo(40);
    expect(ray?.end.y).toBe(0);
    for (const segment of geometry.segments) {
      for (const point of [segment.start, segment.end]) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(100);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it('hits the same forward ray used for drawing and ignores a zero-length ray', () => {
    const anchors: [{ x: number; y: number }, { x: number; y: number }] = [{ x: 10, y: 80 }, { x: 80, y: 20 }];
    const horizontal = [level(5, 50)];
    expect(hitTestFibFan({ x: 45, y: 65 }, anchors, horizontal, [], 0.01)?.kind).toBe('horizontal-fan');
    expect(hitTestFibFan({ x: 90, y: 1 }, anchors, horizontal, [], 0.01)).toBeNull();
    const degenerate = buildFibFanGeometry([{ x: 5, y: 5 }, { x: 5, y: 5 }], [level(1, 5)], [], { left: 0, top: 0, right: 10, bottom: 10 });
    expect(degenerate.segments.filter(item => item.kind === 'horizontal-fan')).toHaveLength(0);
  });
});
