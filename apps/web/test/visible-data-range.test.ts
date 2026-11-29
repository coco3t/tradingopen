import { describe, expect, it } from 'vitest';
import { historyRequestFrom } from '../src/chart/visible-data-range';

describe('history viewport edge', () => {
  it('preserves epoch zero and extrapolates when all bars are off-screen', () => {
    const chart = { has_visible_data: () => true, visible_from_time: () => 0,
      chart_bounds: () => Float32Array.from([10, 0, 800, 600, 1]), x_to_time: () => -315619200 };
    expect(historyRequestFrom(chart)).toBe(0);
    chart.has_visible_data = () => false;
    expect(historyRequestFrom(chart)).toBe(-315619200);
    chart.x_to_time = () => NaN;
    expect(historyRequestFrom(chart)).toBeNaN();
    chart.chart_bounds = () => Float32Array.from([0, 0, 0, 0, 1]);
    chart.x_to_time = () => 0;
    expect(historyRequestFrom(chart)).toBeNaN();
  });
});
