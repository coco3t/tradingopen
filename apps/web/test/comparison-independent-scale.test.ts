import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/services/api', () => ({ api: {} }));
vi.mock('../src/services/ws', () => ({ marketWs: {} }));
import { independentComparisonScale, independentComparisonY } from '../src/chart/comparison-independent-scale';
import type { ComparisonSeries } from '../src/chart/comparison-series';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComparisonPriceAxis, COMPARISON_AXIS_WIDTH } from '../src/chart/ComparisonPriceAxis';

const bar = (time: number, close: number) => ({ time, open: close, high: close + 2, low: close - 2, close, volume: 1 });
const series = (bars: ReturnType<typeof bar>[]): ComparisonSeries => ({ id: 'BTC', market: { exchange: 'OKX', symbol: 'BTC' }, color: 'red', status: 'ready', bars });

describe('independent comparison scale', () => {
  it('fits adopted visible values and never takes a future bar', () => {
    const primary = [bar(1000, 1), bar(2000, 1), bar(3000, 1), bar(4000, 1)];
    const scale = independentComparisonScale(primary, series([bar(1500, 10), bar(2500, 20), bar(4500, 999)]), { from: 2, to: 3 });
    expect(scale?.points.map(point => point.value)).toEqual([null, 10, 20, 20]);
    expect(scale).toMatchObject({ min: 9.5, max: 20.5 });
    expect(independentComparisonY(20.5, scale!, 10, 200)).toBe(10);
    expect(independentComparisonY(9.5, scale!, 10, 200)).toBe(210);
  });
  it('supports selected sources and flat, zero and negative values', () => {
    const item = { ...series([bar(1000, -2)]), priceSource: 'high' as const };
    const scale = independentComparisonScale([bar(1000, 1)], item, { from: 1, to: 1 });
    expect(scale?.points[0].value).toBe(0);
    expect(scale!.min).toBeLessThan(0);
    expect(scale!.max).toBeGreaterThan(0);
    expect(independentComparisonY(0, scale!, 0, 100)).toBe(50);
    expect(independentComparisonScale([bar(1000, 1)], series([bar(2000, 4)]), { from: 1, to: 1 })).toBeNull();
  });
  it('renders an independent axis with the comparison title and reset control', () => {
    const markup = renderToStaticMarkup(React.createElement(ComparisonPriceAxis, {
      bars: [bar(1000, 1), bar(2000, 1)], series: [{ ...series([bar(1000, 10), bar(2000, 20)]), priceScale: 'new-right' }],
      range: { from: 1, to: 2 }, top: 10, height: 200, zoom: 1, onZoomChange: () => {},
    }));
    expect(markup).toContain('aria-label="Comparison price scale"');
    expect(markup).toContain('BTC');
    expect(markup).toContain('Reset comparison scale');
    expect(markup).toContain(`width:${COMPARISON_AXIS_WIDTH}px`);
    expect(markup).toContain('top:8px');
    expect(markup).toContain('top:192px');
  });
});
