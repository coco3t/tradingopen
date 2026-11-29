import { describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import type { DrawingProjection } from './drawing-interaction';
import {
  SHAPE_NOTE_TOOL_IDS,
  SHAPE_NOTE_TOOL_REGISTRY,
  computeArcControlPoint,
  hitTestShapeNoteDrawing,
  isShapeNoteTool,
  renderShapeNoteDrawing,
  resolveAnchoredScreenPoint,
  sampleCubicBezier,
  sampleQuadraticBezier,
  shapeNotePointSpec,
  simplifyFreehandPoints,
  type ShapeNoteDrawing,
  type ShapeNoteViewport,
} from './drawing-tools-shapes-notes';
import {
  PATTERN_TRADE_TOOL_IDS,
  PATTERN_TRADE_TOOL_REGISTRY,
  computeAnchoredVwap,
  computeCypherRatios,
  computeFixedRangeVolumeProfile,
  computeRiskRewardMetrics,
  computeThreeDrivesRatios,
  computeXabcdRatios,
  extractBarsPatternGhost,
  hitTestPatternTradeDrawing,
  isPatternTradeTool,
  patternTradePointCount,
  renderPatternTradeDrawing,
  type PatternTradeDrawing,
} from './drawing-tools-patterns-trade';

/** Deterministic affine projection: 1 sec = 1 px from t=1000, price 100 -> y=300, price 200 -> y=100 (2 px per $1). */
const projection: DrawingProjection = {
  timeToX: (t) => (t - 1000) * 1,
  priceToY: (p) => 500 - p * 2,
  xToTime: (x) => 1000 + x,
  yToPrice: (y) => (500 - y) / 2,
};

const viewport: ShapeNoteViewport = { x: 0, y: 0, width: 1000, height: 600, dpr: 1 };

function makeMockCtx(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((t: string) => ({ width: t.length * 7 })),
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    lineJoin: 'round',
    lineCap: 'round',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
  } as unknown as CanvasRenderingContext2D;
}

describe('Tool Registries (D06–D10)', () => {
  it('registers all 16 D06+D07 shapes, paths & annotation tools', () => {
    expect(SHAPE_NOTE_TOOL_IDS).toHaveLength(16);
    for (const id of SHAPE_NOTE_TOOL_IDS) {
      expect(isShapeNoteTool(id)).toBe(true);
      expect(SHAPE_NOTE_TOOL_REGISTRY[id].id).toBe(id);
      expect(shapeNotePointSpec(id).minPoints).toBeGreaterThanOrEqual(1);
    }
    expect(isShapeNoteTool('unknown_tool')).toBe(false);
    expect(shapeNotePointSpec('brush').isFreehand).toBe(true);
    expect(shapeNotePointSpec('highlighter').isFreehand).toBe(true);
    expect(shapeNotePointSpec('polyline').isMultiPoint).toBe(true);
    expect(shapeNotePointSpec('path').isMultiPoint).toBe(true);
  });

  it('registers all 21 D08+D09+D10 pattern, wave, cycle, trade & volume tools', () => {
    expect(PATTERN_TRADE_TOOL_IDS).toHaveLength(21);
    for (const id of PATTERN_TRADE_TOOL_IDS) {
      expect(isPatternTradeTool(id)).toBe(true);
      expect(PATTERN_TRADE_TOOL_REGISTRY[id].id).toBe(id);
      expect(patternTradePointCount(id)).toBeGreaterThanOrEqual(1);
    }
    expect(patternTradePointCount('xabcd_pattern')).toBe(5);
    expect(patternTradePointCount('head_and_shoulders')).toBe(7);
    expect(patternTradePointCount('elliott_impulse_wave')).toBe(6);
    expect(patternTradePointCount('anchored_vwap')).toBe(1);
    expect(patternTradePointCount('fixed_range_volume_profile')).toBe(2);
  });
});

describe('D09 Risk/Reward Long & Short Math', () => {
  it('computes exact Long Position metrics with percentage risk sizing', () => {
    // Entry 100, Target 130 (+30, +30%), Stop 90 (-10, -10%) -> R:R = 3.0
    // Account 10,000, risk 2% = $200 risk -> qty = 200 / 10 = 20 units -> Target PnL = +$600, Stop PnL = -$200
    const m = computeRiskRewardMetrics('long', 100, 130, 90, {
      accountSize: 10000,
      risk: 2,
      riskDisplayMode: 'percents',
      minTick: 0.25,
    });
    expect(m.rewardDistance).toBeCloseTo(30, 8);
    expect(m.riskDistance).toBeCloseTo(10, 8);
    expect(m.riskRewardRatio).toBeCloseTo(3, 8);
    expect(m.targetPercent).toBeCloseTo(30, 8);
    expect(m.stopPercent).toBeCloseTo(10, 8);
    expect(m.targetTicks).toBeCloseTo(120, 8);
    expect(m.stopTicks).toBeCloseTo(40, 8);
    expect(m.qty).toBeCloseTo(20, 8);
    expect(m.riskAmount).toBeCloseTo(200, 8);
    expect(m.targetPnl).toBeCloseTo(600, 8);
    expect(m.stopPnl).toBeCloseTo(-200, 8);
    expect(m.accountAtTarget).toBeCloseTo(10600, 8);
    expect(m.accountAtStop).toBeCloseTo(9800, 8);
  });

  it('computes exact Short Position metrics with fixed money risk sizing', () => {
    // Short Entry 200, Target 160 (+40, +20%), Stop 216 (-16, -8%) -> R:R = 2.5
    // Account 5,000, risk $400 -> qty = 400 / 16 = 25 units -> Target PnL = +$1000, Stop PnL = -$400
    const m = computeRiskRewardMetrics('short', 200, 160, 216, {
      accountSize: 5000,
      risk: 400,
      riskDisplayMode: 'money',
      minTick: 0.5,
    });
    expect(m.rewardDistance).toBeCloseTo(40, 8);
    expect(m.riskDistance).toBeCloseTo(16, 8);
    expect(m.riskRewardRatio).toBeCloseTo(2.5, 8);
    expect(m.targetPercent).toBeCloseTo(20, 8);
    expect(m.stopPercent).toBeCloseTo(8, 8);
    expect(m.targetTicks).toBeCloseTo(80, 8);
    expect(m.stopTicks).toBeCloseTo(32, 8);
    expect(m.qty).toBeCloseTo(25, 8);
    expect(m.targetPnl).toBeCloseTo(1000, 8);
    expect(m.stopPnl).toBeCloseTo(-400, 8);
    expect(m.accountAtTarget).toBeCloseTo(6000, 8);
    expect(m.accountAtStop).toBeCloseTo(4600, 8);
  });

  it('returns NaN R:R and 0 qty safely when stop equals entry', () => {
    const m = computeRiskRewardMetrics('long', 100, 120, 100);
    expect(Number.isNaN(m.riskRewardRatio)).toBe(true);
    expect(m.qty).toBe(0);
  });
});

describe('D08 Harmonic Pattern Ratios (XABCD, Cypher, Three Drives)', () => {
  it('computes exact XABCD Gartley Fibonacci ratios', () => {
    // X=100, A=200 (XA=100), B=138.2 (AB=61.8 -> 0.618), C=176.4 (BC=38.2 -> 0.6181), D=121.4 (CD=55 -> 1.4398, AD=78.6 -> 0.786)
    const ratios = computeXabcdRatios([
      { timeSec: 1000, price: 100 },
      { timeSec: 1100, price: 200 },
      { timeSec: 1200, price: 138.2 },
      { timeSec: 1300, price: 176.4 },
      { timeSec: 1400, price: 121.4 },
    ]);
    expect(ratios).not.toBeNull();
    expect(ratios!.xab).toBeCloseTo(0.618, 4);
    expect(ratios!.abc).toBeCloseTo(38.2 / 61.8, 4);
    expect(ratios!.bcd).toBeCloseTo(55 / 38.2, 4);
    expect(ratios!.xad).toBeCloseTo(0.786, 4);
  });

  it('computes exact Cypher ratios (XAB, XAC, XCD)', () => {
    // X=100, A=200 (XA=100), B=150 (XAB=0.5), C=227.2 (XAC=0.272, XC=127.2), D=127.2 (CD=100 -> XCD=100/127.2=0.78616)
    const ratios = computeCypherRatios([
      { timeSec: 1000, price: 100 },
      { timeSec: 1100, price: 200 },
      { timeSec: 1200, price: 150 },
      { timeSec: 1300, price: 227.2 },
      { timeSec: 1400, price: 127.2 },
    ]);
    expect(ratios).not.toBeNull();
    expect(ratios!.xab).toBeCloseTo(0.5, 5);
    expect(ratios!.xac).toBeCloseTo(0.272, 5);
    expect(ratios!.xcd).toBeCloseTo(100 / 127.2, 5);
  });

  it('computes Three Drives ratios for 7 points', () => {
    const ratios = computeThreeDrivesRatios([
      { timeSec: 1000, price: 100 },
      { timeSec: 1050, price: 120 },
      { timeSec: 1100, price: 110 },
      { timeSec: 1150, price: 130 },
      { timeSec: 1200, price: 120 },
      { timeSec: 1250, price: 140 },
      { timeSec: 1300, price: 130 },
    ]);
    expect(ratios).not.toBeNull();
    expect(ratios!.drive1Retrace).toBeCloseTo(0.5, 5);
    expect(ratios!.drive2Ext).toBeCloseTo(2.0, 5);
  });
});

describe('D10 Anchored VWAP (exact cumulative TPV/Vol + bands + NaN volume safety)', () => {
  const sampleBars: Bar[] = [
    // Before anchor (t=1000s) — must be excluded when anchored at t=1100s
    { time: 1000_000, open: 50, high: 55, low: 45, close: 50, volume: 999 },
    // Anchor bar 0 (t=1100s): hlc3 = (103 + 97 + 100)/3 = 100, vol = 10
    { time: 1100_000, open: 99, high: 103, low: 97, close: 100, volume: 10 },
    // Bar 1 (t=1200s): hlc3 = (123 + 117 + 120)/3 = 120, vol = 30
    // cumTPV = 100*10 + 120*30 = 4600, cumVol = 40 -> vwap = 115
    // variance = (100^2*10 + 120^2*30)/40 - 115^2 = (100000 + 432000)/40 - 13225 = 13300 - 13225 = 75 -> stdev = sqrt(75)
    { time: 1200_000, open: 118, high: 123, low: 117, close: 120, volume: 30 },
    // Bar 2 (t=1300s): NaN volume! Must NOT poison cumTPV/cumVol -> vwap stays 115, stdev stays sqrt(75)
    { time: 1300_000, open: 130, high: 135, low: 125, close: 130, volume: Number.NaN },
  ];

  it('matches exact TradingView AnchoredVWAP formula and ±1σ/±2σ bands', () => {
    const pts = computeAnchoredVwap(sampleBars, 1100, {
      source: 'hlc3',
      showBand1: true,
      band1Multiplier: 1,
      showBand2: true,
      band2Multiplier: 2,
    });
    expect(pts).toHaveLength(3);
    expect(pts[0].timeSec).toBe(1100);
    expect(pts[0].vwap).toBeCloseTo(100, 8);
    expect(pts[0].stdev).toBeCloseTo(0, 8);

    const expectedStdev = Math.sqrt(75);
    expect(pts[1].vwap).toBeCloseTo(115, 8);
    expect(pts[1].stdev).toBeCloseTo(expectedStdev, 8);
    expect(pts[1].upper1).toBeCloseTo(115 + expectedStdev, 8);
    expect(pts[1].lower1).toBeCloseTo(115 - expectedStdev, 8);
    expect(pts[1].upper2).toBeCloseTo(115 + 2 * expectedStdev, 8);
    expect(pts[1].lower2).toBeCloseTo(115 - 2 * expectedStdev, 8);

    // Bar with NaN volume does not corrupt cumulative VWAP
    expect(Number.isFinite(pts[2].vwap)).toBe(true);
    expect(pts[2].vwap).toBeCloseTo(115, 8);
    expect(pts[2].stdev).toBeCloseTo(expectedStdev, 8);
  });

  it('handles all-NaN volume bars gracefully without returning NaN', () => {
    const noVolBars: Bar[] = [
      { time: 1000_000, open: 100, high: 100, low: 100, close: 100, volume: Number.NaN },
      { time: 1100_000, open: 110, high: 110, low: 110, close: 110, volume: Number.NaN },
    ];
    const pts = computeAnchoredVwap(noVolBars, 1000);
    expect(pts).toHaveLength(2);
    expect(pts[0].vwap).toBeCloseTo(100, 8);
    expect(pts[1].vwap).toBeCloseTo(105, 8);
    expect(pts[1].stdev).toBeCloseTo(5, 8);
  });
});

describe('D10 Fixed Range Volume Profile (N=24 rows, Up/Down split, POC, 70% VAH/VAL)', () => {
  it('computes exact row bucketing, Up/Down split, POC, and 70% Value Area', () => {
    // Price span: 100..124 -> with 24 rows, rowWidth = 1.0 exactly (row r covers [100+r, 101+r])
    const bars: Bar[] = [
      // Row 0 [100..101]: down bar, vol 10
      { time: 1000_000, open: 100.8, high: 101, low: 100, close: 100.2, volume: 10 },
      // Row 10 [110..111]: up bar, vol 50 (POC!)
      { time: 1100_000, open: 110.1, high: 111, low: 110, close: 110.9, volume: 50 },
      // Row 11 [111..112]: up bar, vol 30
      { time: 1200_000, open: 111.2, high: 112, low: 111, close: 111.8, volume: 30 },
      // Row 9 [109..110]: down bar, vol 20
      { time: 1300_000, open: 109.8, high: 110, low: 109, close: 109.1, volume: 20 },
      // Row 23 [123..124]: up bar, vol 10
      { time: 1400_000, open: 123.1, high: 124, low: 123, close: 123.9, volume: 10 },
      // Outside range (t=1600s): must be excluded
      { time: 1600_000, open: 120, high: 125, low: 95, close: 120, volume: 9999 },
    ];

    const vp = computeFixedRangeVolumeProfile(bars, 1400, 1000, {
      rowCount: 24,
      valueAreaPercent: 70,
    });

    expect(vp).not.toBeNull();
    expect(vp!.rows).toHaveLength(24);
    expect(vp!.rowWidth).toBeCloseTo(1, 8);
    expect(vp!.totalVolume).toBeCloseTo(120, 8);

    // POC is row 10 (vol 50), mid = 110.5
    expect(vp!.pocIndex).toBe(10);
    expect(vp!.pocPrice).toBeCloseTo(110.5, 8);
    expect(vp!.rows[10].isPoc).toBe(true);
    expect(vp!.rows[10].upVolume).toBeCloseTo(50, 8);
    expect(vp!.rows[10].downVolume).toBeCloseTo(0, 8);
    expect(vp!.rows[9].downVolume).toBeCloseTo(20, 8);

    // 70% of 120 = 84.
    // Start at POC row 10 (vol=50). Neighbors: row 9 (vol=20) vs row 11 (vol=30) -> expand to row 11 (cum=80 <= 84).
    // Next neighbors: row 9 (vol=20) vs row 12 (vol=0) -> expand to row 9 (cum=100 >= 84).
    // Final Value Area: rows [9..11] -> VAL = 109, VAH = 112.
    expect(vp!.vaStartIndex).toBe(9);
    expect(vp!.vaEndIndex).toBe(11);
    expect(vp!.valPrice).toBeCloseTo(109, 8);
    expect(vp!.vahPrice).toBeCloseTo(112, 8);
    expect(vp!.vaVolume).toBeGreaterThanOrEqual(84);
    expect(vp!.rows[9].inValueArea).toBe(true);
    expect(vp!.rows[10].inValueArea).toBe(true);
    expect(vp!.rows[11].inValueArea).toBe(true);
    expect(vp!.rows[0].inValueArea).toBe(false);
    expect(vp!.rows[23].inValueArea).toBe(false);
  });
});

describe('D09 Bars Pattern Ghost Extraction', () => {
  it('copies source bars preserving relative time & OHLC deltas', () => {
    const bars: Bar[] = [
      { time: 1000_000, open: 100, high: 105, low: 98, close: 104, volume: 10 },
      { time: 1060_000, open: 104, high: 110, low: 102, close: 108, volume: 12 },
    ];
    const ghost = extractBarsPatternGhost(bars, 1000, 1060, 2000, 150);
    expect(ghost).toHaveLength(2);
    expect(ghost[0]).toEqual({ timeSec: 2000, open: 150, high: 155, low: 148, close: 154 });
    expect(ghost[1]).toEqual({ timeSec: 2060, open: 154, high: 160, low: 152, close: 158 });
  });
});

describe('D06–D10 Geometry, Hit-Testing & Canvas2D Render Smoke', () => {
  it('computes Bezier & Arc geometry and simplifies freehand strokes', () => {
    const ctrl = computeArcControlPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 });
    const q = sampleQuadraticBezier({ x: 0, y: 0 }, ctrl, { x: 100, y: 0 }, 20);
    // Midpoint at t=0.5 must pass exactly through apex (50, 40)
    expect(q[10].x).toBeCloseTo(50, 6);
    expect(q[10].y).toBeCloseTo(40, 6);

    const c = sampleCubicBezier({ x: 0, y: 0 }, { x: 30, y: 50 }, { x: 70, y: -50 }, { x: 100, y: 0 }, 20);
    expect(c[0]).toEqual({ x: 0, y: 0 });
    expect(c[20]).toEqual({ x: 100, y: 0 });

    const simplified = simplifyFreehandPoints(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0.2 },
        { x: 20, y: 0 },
        { x: 30, y: 20 },
      ],
      1,
    );
    expect(simplified.length).toBeLessThan(4);
  });

  it('hit-tests anchored_text via screen-% coordinates independent of data pan', () => {
    const drawing: ShapeNoteDrawing = {
      id: 'at-1',
      type: 'anchored_text',
      points: [{ timeSec: 1000, price: 100 }],
      color: '#ffffff',
      text: 'Pinned',
      anchorXPercent: 0.5,
      anchorYPercent: 0.25,
    };
    const sp = resolveAnchoredScreenPoint(drawing, projection, viewport);
    expect(sp).toEqual({ x: 500, y: 150 });
    const hit = hitTestShapeNoteDrawing(drawing, { x: 510, y: 160 }, projection, 6, viewport);
    expect(hit).toEqual({ id: 'at-1', part: 'body' });
  });

  it('hit-tests callout, highlighter, long_position, xabcd_pattern, and respects locked/hidden', () => {
    const callout: ShapeNoteDrawing = {
      id: 'c-1',
      type: 'callout',
      points: [
        { timeSec: 1100, price: 150 }, // screen (100, 200)
        { timeSec: 1200, price: 180 }, // screen (200, 140)
      ],
      color: '#ffffff',
      text: 'Breakout',
    };
    expect(hitTestShapeNoteDrawing(callout, { x: 100, y: 200 }, projection, 6, viewport)).toEqual({
      id: 'c-1',
      part: 'anchor',
      anchorIndex: 0,
    });
    expect(hitTestShapeNoteDrawing({ ...callout, hidden: true }, { x: 100, y: 200 }, projection, 6, viewport)).toBeNull();
    expect(hitTestShapeNoteDrawing({ ...callout, locked: true }, { x: 100, y: 200 }, projection, 6, viewport)).toEqual({
      id: 'c-1',
      part: 'body',
    });

    const highlighter: ShapeNoteDrawing = {
      id: 'hl-1',
      type: 'highlighter',
      points: [
        { timeSec: 1100, price: 150 }, // (100, 200)
        { timeSec: 1200, price: 150 }, // (200, 200)
      ],
      color: '#f23645',
      lineWidth: 20,
    };
    // 12px away from centerline is still inside 10px half-width + 5px tolerance
    expect(hitTestShapeNoteDrawing(highlighter, { x: 150, y: 212 }, projection, 5, viewport)).toEqual({
      id: 'hl-1',
      part: 'body',
    });

    const longPos: PatternTradeDrawing = {
      id: 'lp-1',
      type: 'long_position',
      points: [
        { timeSec: 1100, price: 150 }, // (100, 200)
        { timeSec: 1250, price: 180 }, // (250, 140)
        { timeSec: 1250, price: 135 }, // (250, 230)
      ],
      color: '#808080',
    };
    expect(hitTestPatternTradeDrawing(longPos, { x: 180, y: 170 }, projection, 6, viewport)).toEqual({
      id: 'lp-1',
      part: 'body',
    });
    expect(hitTestPatternTradeDrawing(longPos, { x: 500, y: 500 }, projection, 6, viewport)).toBeNull();

    const xabcd: PatternTradeDrawing = {
      id: 'x-1',
      type: 'xabcd_pattern',
      points: [
        { timeSec: 1100, price: 100 },
        { timeSec: 1150, price: 150 },
        { timeSec: 1200, price: 120 },
        { timeSec: 1250, price: 140 },
        { timeSec: 1300, price: 110 },
      ],
      color: '#2962FF',
    };
    // Midpoint of X(100,300)-A(150,200) is (125,250)
    expect(hitTestPatternTradeDrawing(xabcd, { x: 125, y: 250 }, projection, 6, viewport)).toEqual({
      id: 'x-1',
      part: 'body',
    });
  });

  it('renders all D06–D10 tools cleanly to a mock Canvas2D context without throwing', () => {
    const ctx = makeMockCtx();
    const bars: Bar[] = [
      { time: 1100_000, open: 140, high: 150, low: 135, close: 148, volume: 100 },
      { time: 1150_000, open: 148, high: 160, low: 145, close: 155, volume: 150 },
      { time: 1200_000, open: 155, high: 165, low: 150, close: 152, volume: 120 },
    ];
    const pts7 = [
      { timeSec: 1100, price: 120 },
      { timeSec: 1120, price: 150 },
      { timeSec: 1140, price: 130 },
      { timeSec: 1160, price: 170 },
      { timeSec: 1180, price: 132 },
      { timeSec: 1200, price: 152 },
      { timeSec: 1220, price: 122 },
    ];

    for (const id of SHAPE_NOTE_TOOL_IDS) {
      const ok = renderShapeNoteDrawing(
        ctx,
        { id: `s-${id}`, type: id, points: pts7.slice(0, 4), color: '#2962FF', text: 'Test' },
        projection,
        viewport,
        { selected: true },
      );
      expect(ok).toBe(true);
    }

    for (const id of PATTERN_TRADE_TOOL_IDS) {
      const ok = renderPatternTradeDrawing(
        ctx,
        { id: `p-${id}`, type: id, points: pts7, color: '#2962FF' },
        projection,
        viewport,
        { selected: true, bars },
      );
      expect(ok).toBe(true);
    }
  });
});
