import { describe, expect, it, vi } from 'vitest';
import {
  HARMONIC_PATTERN_DEFINITIONS,
  HarmonicPatternScanner,
  scanHarmonicPatterns,
  toXabcdDrawingSpec,
  type HarmonicBar,
  type HarmonicPatternType,
} from './harmonic-scanner';
import {
  ExecutionShapeRegistry,
  computeExecutionShapeLayout,
  hitTestExecutionShape,
  renderExecutionShapes,
  type ExecutionViewport,
} from './execution-shapes';

/**
 * Build synthetic OHLC bars that produce exact swing pivots at the requested
 * (X, A, B, C, D) prices for a bullish (low-high-low-high-low) harmonic pattern.
 */
function buildSyntheticBullishBars(
  prices: [number, number, number, number, number],
  minSwingSize = 2,
): HarmonicBar[] {
  const [pX, pA, pB, pC, pD] = prices;
  const step = minSwingSize + 1;
  const pivotSpecs: Array<{ price: number; type: 'low' | 'high' }> = [
    { price: pX, type: 'low' },
    { price: pA, type: 'high' },
    { price: pB, type: 'low' },
    { price: pC, type: 'high' },
    { price: pD, type: 'low' },
  ];

  // Linearly interpolate between pivots, with padding bars at both ends
  const totalBars = minSwingSize + (pivotSpecs.length - 1) * step + minSwingSize + 1;
  const bars: HarmonicBar[] = [];

  const pivotIndices = pivotSpecs.map((_, idx) => minSwingSize + idx * step);

  for (let i = 0; i < totalBars; i++) {
    let price: number;
    if (i <= pivotIndices[0]) {
      // Slope down into X (low)
      const dist = pivotIndices[0] - i;
      price = pX + dist * 5;
    } else if (i >= pivotIndices[pivotIndices.length - 1]) {
      // Slope up out of D (low)
      const dist = i - pivotIndices[pivotIndices.length - 1];
      price = pD + dist * 5;
    } else {
      // Find surrounding pivots
      let seg = 0;
      while (seg < pivotIndices.length - 2 && i > pivotIndices[seg + 1]) {
        seg++;
      }
      const i0 = pivotIndices[seg];
      const i1 = pivotIndices[seg + 1];
      const t = (i - i0) / (i1 - i0);
      price = pivotSpecs[seg].price + t * (pivotSpecs[seg + 1].price - pivotSpecs[seg].price);
    }

    bars.push({
      time: 1_700_000_000 + i * 60,
      open: price,
      high: price,
      low: price,
      close: price,
    });
  }

  return bars;
}

describe('DEMO04: HarmonicPatternScanner', () => {
  // Exact synthetic price fixtures for all 6 bullish harmonic patterns
  // Using X = 100, A = 200 (XA = 100) so ratios are directly transparent.
  const patternFixtures: Array<{
    type: HarmonicPatternType;
    prices: [number, number, number, number, number];
  }> = [
    // Gartley: AB=0.618*XA (B=138.2), BC=0.618*AB (C=176.3924), CD=1.44*BC -> D=121.4 (AD=0.786*XA)
    { type: 'gartley', prices: [100, 200, 138.2, 176.3924, 121.4] },
    // Bat: AB=0.45*XA (B=155), BC=0.618*AB (C=182.81), CD=2.57*BC -> D=111.4 (AD=0.886*XA)
    { type: 'bat', prices: [100, 200, 155, 182.81, 111.4] },
    // Butterfly: AB=0.786*XA (B=121.4), BC=0.618*AB (C=169.9748), CD=2.0*BC -> D=72.8 (AD=1.272*XA)
    { type: 'butterfly', prices: [100, 200, 121.4, 169.9748, 72.8] },
    // Crab: AB=0.50*XA (B=150), BC=0.618*AB (C=180.9), CD=3.0*BC -> D=38.2 (AD=1.618*XA -> 200-161.8=38.2)
    // Wait: CD = 180.9 - 38.2 = 142.7; BC = 30.9; CD/BC = 4.618 (too high).
    // Let's pick BC=0.886*AB (AB=50 -> BC=44.3, C=194.3), D=38.2 -> CD=156.1, CD/BC=3.5237 in [2.236, 3.618]!
    { type: 'crab', prices: [100, 200, 150, 194.3, 38.2] },
    // Shark: AB=0.50*XA (B=150), BC=1.30*AB (C=215), CD=1.80*BC (CD=117 -> D=98, AD=1.02 in [0.886, 1.13])
    { type: 'shark', prices: [100, 200, 150, 215, 98] },
    // Cypher: AB=0.50*XA (B=150), BC=1.272*AB (C=213.6), CD=1.45*BC (CD=92.2 -> D=121.4, AD=0.786)
    { type: 'cypher', prices: [100, 200, 150, 213.6, 121.4] },
  ];

  it('defines all 6 harmonic patterns with exact Fibonacci ratio targets', () => {
    expect(Object.keys(HARMONIC_PATTERN_DEFINITIONS).sort()).toEqual([
      'bat',
      'butterfly',
      'crab',
      'cypher',
      'gartley',
      'shark',
    ]);
  });

  for (const fixture of patternFixtures) {
    it(`detects ${fixture.type} pattern with X/A/B/C/D anchors, confidence, and PRZ`, () => {
      const bars = buildSyntheticBullishBars(fixture.prices, 2);
      const result = scanHarmonicPatterns(bars, {
        minSwingSize: 2,
        tolerance: 0.05,
        patternTypes: [fixture.type],
      });

      expect(result.swings.length).toBe(5);
      expect(result.patterns.length).toBeGreaterThanOrEqual(1);

      const match = result.patterns[0];
      expect(match.type).toBe(fixture.type);
      expect(match.direction).toBe('bullish');
      expect(match.confidence).toBeGreaterThanOrEqual(90);
      expect(match.anchors).toHaveLength(5);
      expect(match.anchors.map((a) => a.price)).toEqual(fixture.prices);

      // PRZ sanity for bullish pattern: stopLoss < entry < target1 < target2
      expect(match.prz.entry).toBe(fixture.prices[4]);
      expect(match.prz.stopLoss).toBeLessThan(match.prz.entry);
      expect(match.prz.target1).toBeGreaterThan(match.prz.entry);
      expect(match.prz.target2).toBeGreaterThan(match.prz.target1);

      // Ready to render directly via `xabcd_pattern`
      const spec = toXabcdDrawingSpec(match);
      expect(spec.tool).toBe('xabcd_pattern');
      expect(spec.points).toEqual(match.anchors);
      expect(spec.label).toContain(match.name);
    });
  }

  it('respects configurable tolerance and rejects out-of-tolerance ratios', () => {
    const scanner = new HarmonicPatternScanner({ tolerance: 0.01 });
    expect(scanner.isValidRatio(0.618, [0.618])).toBe(true);
    expect(scanner.isValidRatio(0.65, [0.618])).toBe(false);
    expect(scanner.isValidRatio(0.65, [0.618], 0.05)).toBe(true);
  });
});

describe('PLAT03: ExecutionShapes (IExecutionLineAdapter & multi-shape stacking)', () => {
  it('implements all 21 IExecutionLineAdapter members with fluent chaining and removal safety', async () => {
    const registry = new ExecutionShapeRegistry();
    const onChange = vi.fn();
    const unsub = registry.subscribe('chart-1', onChange);

    const adapter = await registry.createExecutionShape('chart-1');

    // Fluent chaining across all 10 setters
    const chained = adapter
      .setPrice(160.5)
      .setTime(1_700_000_120)
      .setDirection('sell')
      .setText('Short 100 @ 160.50')
      .setTooltip('Filled on NASDAQ')
      .setArrowHeight(10)
      .setArrowSpacing(6)
      .setFont('bold 13px monospace')
      .setTextColor('#ffffff')
      .setArrowColor('#ff1744');

    expect(chained).toBe(adapter);

    // All 10 getters
    expect(adapter.getPrice()).toBe(160.5);
    expect(adapter.getTime()).toBe(1_700_000_120);
    expect(adapter.getDirection()).toBe('sell');
    expect(adapter.getText()).toBe('Short 100 @ 160.50');
    expect(adapter.getTooltip()).toBe('Filled on NASDAQ');
    expect(adapter.getArrowHeight()).toBe(10);
    expect(adapter.getArrowSpacing()).toBe(6);
    expect(adapter.getFont()).toBe('bold 13px monospace');
    expect(adapter.getTextColor()).toBe('#ffffff');
    expect(adapter.getArrowColor()).toBe('#ff1744');

    expect(registry.getShapes('chart-1')).toHaveLength(1);
    expect(onChange).toHaveBeenCalled();

    // 21st member: remove()
    adapter.remove();
    expect(registry.getShapes('chart-1')).toHaveLength(0);

    // Calling remove() again or setters after remove() must not throw or corrupt state
    expect(() => adapter.remove()).not.toThrow();
    adapter.setPrice(999);
    expect(adapter.getPrice()).toBe(160.5);
    expect(registry.getShapes('chart-1')).toHaveLength(0);

    unsub();
  });

  it('stacks multiple execution shapes on the same bar cleanly without overlap (v29.4 L44)', () => {
    const registry = new ExecutionShapeRegistry();
    const barTime = 1_700_000_000;

    // 3 buy executions on the exact same bar
    for (let i = 0; i < 3; i++) {
      registry
        .createExecutionShapeSync('chart-stack')
        .setTime(barTime)
        .setPrice(100)
        .setDirection('buy')
        .setText(`Buy #${i + 1}`)
        .setArrowHeight(8)
        .setArrowSpacing(4);
    }

    // 2 sell executions on the exact same bar
    for (let i = 0; i < 2; i++) {
      registry
        .createExecutionShapeSync('chart-stack')
        .setTime(barTime)
        .setPrice(105)
        .setDirection('sell')
        .setText(`Sell #${i + 1}`)
        .setArrowHeight(8)
        .setArrowSpacing(4);
    }

    const viewport: ExecutionViewport = {
      timeToX: () => 200,
      priceToY: (p) => 300 - (p - 100) * 10,
    };

    const shapes = registry.getShapes('chart-stack');
    const layout = computeExecutionShapeLayout(shapes, viewport);
    expect(layout).toHaveLength(5);

    const buys = layout.filter((l) => l.shape.direction === 'buy');
    const sells = layout.filter((l) => l.shape.direction === 'sell');
    expect(buys).toHaveLength(3);
    expect(sells).toHaveLength(2);

    // Verify buy shapes stack downward without vertical overlap
    for (let i = 1; i < buys.length; i++) {
      const prev = buys[i - 1].boundingBox;
      const curr = buys[i].boundingBox;
      expect(curr.y).toBeGreaterThanOrEqual(prev.y + prev.height);
    }

    // Verify sell shapes stack upward without vertical overlap
    for (let i = 1; i < sells.length; i++) {
      const prev = sells[i - 1].boundingBox;
      const curr = sells[i].boundingBox;
      expect(curr.y + curr.height).toBeLessThanOrEqual(prev.y);
    }

    // Hit-test finds the exact stacked item
    const hit = hitTestExecutionShape(
      layout,
      buys[1].boundingBox.x + 2,
      buys[1].boundingBox.y + 2,
    );
    expect(hit?.shape.text).toBe('Buy #2');
  });

  it('renders all stacked execution shapes via Canvas2D', () => {
    const registry = new ExecutionShapeRegistry();
    registry
      .createExecutionShapeSync('chart-render')
      .setTime(1_700_000_000)
      .setPrice(100)
      .setDirection('buy')
      .setText('B1');
    registry
      .createExecutionShapeSync('chart-render')
      .setTime(1_700_000_000)
      .setPrice(100)
      .setDirection('buy')
      .setText('B2');

    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    const layout = renderExecutionShapes(
      ctx,
      registry.getShapes('chart-render'),
      {
        timeToX: () => 150,
        priceToY: () => 200,
      },
    );

    expect(layout).toHaveLength(2);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
  });
});
