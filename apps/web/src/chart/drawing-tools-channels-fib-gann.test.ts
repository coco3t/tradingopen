import { describe, expect, it, vi } from 'vitest';
import type { DrawingPoint } from './DrawingToolbar';
import { drawingPointCount, hitTestDrawings, type EditableDrawing } from './drawing-interaction';
import {
  ALL_DRAWING_TOOL_IDS,
  DRAWING_TOOLBAR_GROUPS,
  resolveDrawingToolId,
  TV_SUPPORTED_LINE_TOOLS_TO_INTERNAL,
} from './drawing-registry';
import {
  CHANNEL_DRAWING_TOOLS,
  CHANNEL_TOOL_IDS,
  computeOlsRegression,
  disjointAngleTool,
  flatBottomTool,
  getChannelDrawingTool,
  insidePitchforkTool,
  pitchfanTool,
  pitchforkTool,
  regressionTrendTool,
  schiffPitchforkModifiedTool,
  schiffPitchforkTool,
  type ChannelToolProjection,
  type RegressionBar,
} from './drawing-tools-channels';
import {
  continuousFibSpiralRadius,
  FIB_GANN_DRAWING_TOOLS,
  FIB_GANN_TOOL_IDS,
  fibChannelTool,
  fibSpeedResistArcsTool,
  fibSpiralTool,
  fibTrendTimeTool,
  fibWedgeTool,
  gannBoxFixedTool,
  gannBoxSquareTool,
  gannBoxTool,
  getFibGannDrawingTool,
} from './drawing-tools-fib-gann';

// Linear 1:1 projection: x = timeSec, y = 500 - price
const linearProj: ChannelToolProjection = {
  timeToX: (t) => t,
  priceToY: (p) => 500 - p,
  xToTime: (x) => x,
  yToPrice: (y) => 500 - y,
  timeToBarIndex: (t) => Math.round(t / 10),
  barIndexToX: (idx) => idx * 10,
  viewport: { left: 0, top: 0, right: 1000, bottom: 600 },
};

const nullProj: ChannelToolProjection = {
  timeToX: () => null,
  priceToY: () => null,
  xToTime: () => null,
  yToPrice: () => null,
};

function createMockCtx(): CanvasRenderingContext2D {
  return {
    canvas: { width: 1000, height: 600 },
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

describe('D03 Channels, Pitchforks, Pitchfan & Regression Trend', () => {
  it('exports all 8 channel tools via registry helpers', () => {
    expect(CHANNEL_TOOL_IDS).toEqual([
      'disjoint_angle',
      'flat_bottom',
      'pitchfork',
      'schiff_pitchfork',
      'schiff_pitchfork_modified',
      'inside_pitchfork',
      'pitchfan',
      'regression_trend',
    ]);
    for (const id of CHANNEL_TOOL_IDS) {
      expect(getChannelDrawingTool(id)).toBe(CHANNEL_DRAWING_TOOLS[id]);
    }
    expect(getChannelDrawingTool('unknown_tool')).toBeUndefined();
  });

  describe('disjoint_angle', () => {
    // p0=(100,400), p1=(200,300), p2=(200,450) -> dy = -100, mirrored line2: t=(100, 350) -> r=(200, 450)
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 },
      { timeSec: 200, price: 200 },
      { timeSec: 200, price: 50 },
    ];

    it('mirrors baseline slope on opposite side per TradingView DisjointChannelPaneView', () => {
      const geom = disjointAngleTool.computeGeometry(pts, linearProj)!;
      expect(geom).not.toBeNull();
      expect(geom.segments).toHaveLength(2);
      const [line1, line2] = geom.segments;
      expect(line1.start).toEqual({ x: 100, y: 400 });
      expect(line1.end).toEqual({ x: 200, y: 300 });
      expect(line2.start).toEqual({ x: 100, y: 350 });
      expect(line2.end).toEqual({ x: 200, y: 450 });
      expect(geom.bands).toHaveLength(1);
    });

    it('hit-tests both edges positively and far points negatively', () => {
      expect(disjointAngleTool.hitTest(150, 350, pts, linearProj, 5)).toBe(true); // midpoint of line1
      expect(disjointAngleTool.hitTest(150, 400, pts, linearProj, 5)).toBe(true); // midpoint of line2
      expect(disjointAngleTool.hitTest(10, 10, pts, linearProj, 5)).toBe(false);
    });
  });

  describe('flat_bottom', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 }, // (100, 400)
      { timeSec: 300, price: 200 }, // (300, 300)
      { timeSec: 250, price: 50 },  // flat y = 450
    ];

    it('creates sloped line p0->p1 and horizontal line at p2.y spanning [p0.x, p1.x]', () => {
      const geom = flatBottomTool.computeGeometry(pts, linearProj)!;
      expect(geom.segments).toHaveLength(2);
      expect(geom.segments[0].start).toEqual({ x: 100, y: 400 });
      expect(geom.segments[0].end).toEqual({ x: 300, y: 300 });
      expect(geom.segments[1].start).toEqual({ x: 100, y: 450 });
      expect(geom.segments[1].end).toEqual({ x: 300, y: 450 });
    });

    it('hit-tests flat edge and sloped edge', () => {
      expect(flatBottomTool.hitTest(200, 450, pts, linearProj, 4)).toBe(true);
      expect(flatBottomTool.hitTest(200, 350, pts, linearProj, 4)).toBe(true);
      expect(flatBottomTool.hitTest(200, 100, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('pitchfork variants (Andrews, Schiff, Modified Schiff, Inside) & pitchfan', () => {
    // p0=(100, 400), p1=(200, 200), p2=(300, 300)
    // medianPoint = (250, 250), halfSpan = (50, 50)
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 }, // (100, 400)
      { timeSec: 200, price: 300 }, // (200, 200)
      { timeSec: 300, price: 200 }, // (300, 300)
    ];

    it('computes Andrews pitchfork median and default visible levels (0.5 and 1)', () => {
      const geom = pitchforkTool.computeGeometry(pts, linearProj)!;
      const median = geom.segments.find((s) => s.kind === 'median')!;
      expect(median.start).toEqual({ x: 100, y: 400 });
      expect(median.end).toEqual({ x: 250, y: 250 });
      const upperLevels = geom.segments.filter((s) => s.kind === 'level-upper');
      const lowerLevels = geom.segments.filter((s) => s.kind === 'level-lower');
      expect(upperLevels.map((l) => l.coeff)).toEqual([0.5, 1]);
      expect(lowerLevels.map((l) => l.coeff)).toEqual([-0.5, -1]);
      // Hit test along extended median ray beyond medianPoint: (250+150, 250-150) = (400, 100)
      expect(pitchforkTool.hitTest(400, 100, pts, linearProj, 5)).toBe(true);
      expect(pitchforkTool.hitTest(10, 10, pts, linearProj, 5)).toBe(false);
    });

    it('computes classic Schiff origin at (p0.x, (p0.y+p1.y)/2)', () => {
      const geom = schiffPitchforkTool.computeGeometry(pts, linearProj)!;
      const median = geom.segments.find((s) => s.kind === 'median')!;
      expect(median.start).toEqual({ x: 100, y: 300 });
      expect(median.end).toEqual({ x: 250, y: 250 });
      expect(geom.segments.some((s) => s.kind === 'back-side')).toBe(true);
    });

    it('computes Modified Schiff origin at midpoint of p0 and p1 in both X and Y', () => {
      const geom = schiffPitchforkModifiedTool.computeGeometry(pts, linearProj)!;
      const median = geom.segments.find((s) => s.kind === 'median')!;
      expect(median.start).toEqual({ x: 150, y: 300 });
      expect(median.end).toEqual({ x: 250, y: 250 });
    });

    it('computes Inside Pitchfork with dir = p2 - midpoint(p0, p1)', () => {
      const geom = insidePitchforkTool.computeGeometry(pts, linearProj)!;
      const median = geom.segments.find((s) => s.kind === 'median')!;
      // origin=(150,300), p2=(300,300) -> dir=(150,0), median starts at (250,250) -> (400,250)
      expect(median.start).toEqual({ x: 250, y: 250 });
      expect(median.end).toEqual({ x: 400, y: 250 });
      expect(insidePitchforkTool.hitTest(500, 250, pts, linearProj, 5)).toBe(true);
    });

    it('computes Pitchfan rays radiating from p0 through median ± coeff * halfSpan', () => {
      const geom = pitchfanTool.computeGeometry(pts, linearProj)!;
      const uppers = geom.segments.filter((s) => s.kind === 'fan-upper');
      expect(uppers).toHaveLength(2);
      expect(uppers[0].start).toEqual({ x: 100, y: 400 });
      expect(uppers[0].end).toEqual({ x: 275, y: 275 }); // median(250,250) + 0.5*(50,50)
      expect(uppers[1].end).toEqual({ x: 300, y: 300 }); // median + 1*(50,50)
      expect(pitchfanTool.hitTest(275, 275, pts, linearProj, 4)).toBe(true);
      expect(pitchfanTool.hitTest(50, 50, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('regression_trend (OLS linear regression, ±2σ, Pearson r)', () => {
    it('computes exact OLS slope, intercept, zero stdDev, and r = 1 on perfect uptrend', () => {
      const stats = computeOlsRegression([10, 12, 14, 16, 18])!;
      expect(stats.slope).toBeCloseTo(2, 10);
      expect(stats.intercept).toBeCloseTo(10, 10);
      expect(stats.stdDev).toBeCloseTo(0, 10);
      expect(stats.pearsonsR).toBeCloseTo(1, 10);
      expect(stats.startPrice).toBeCloseTo(10, 10);
      expect(stats.endPrice).toBeCloseTo(18, 10);
    });

    it('computes exact OLS, ±2σ channel, and Pearson r on noisy bars', () => {
      // y = [10, 14, 12, 16, 18]
      // meanX = 2, meanY = 14, Sxx = 10, Sxy = 18 -> slope = 1.8, intercept = 10.4
      // residuals: -0.4, +1.8, -2.0, +0.2, +0.4 -> SSE = 0.16+3.24+4+0.04+0.16 = 7.6
      // sigma = sqrt(7.6/5) = sqrt(1.52) ≈ 1.2328828
      // Syy = 16+0+4+4+16 = 40, r = 18 / sqrt(400) = 0.9
      const bars: RegressionBar[] = [
        { timeSec: 100, open: 10, high: 11, low: 9, close: 10 },
        { timeSec: 110, open: 14, high: 15, low: 13, close: 14 },
        { timeSec: 120, open: 12, high: 13, low: 11, close: 12 },
        { timeSec: 130, open: 16, high: 17, low: 15, close: 16 },
        { timeSec: 140, open: 18, high: 19, low: 17, close: 18 },
      ];
      // Test reversed anchor order [140, 100] as well
      const pts: DrawingPoint[] = [
        { timeSec: 140, price: 18 },
        { timeSec: 100, price: 10 },
      ];
      const geom = regressionTrendTool.computeGeometry(pts, linearProj, bars)!;
      expect(geom).not.toBeNull();
      expect(geom.regression!.slope).toBeCloseTo(1.8, 10);
      expect(geom.regression!.intercept).toBeCloseTo(10.4, 10);
      expect(geom.regression!.stdDev).toBeCloseTo(Math.sqrt(1.52), 10);
      expect(geom.regression!.pearsonsR).toBeCloseTo(0.9, 10);
      expect(geom.regression!.upperStartPrice).toBeCloseTo(10.4 + 2 * Math.sqrt(1.52), 10);
      expect(geom.regression!.lowerEndPrice).toBeCloseTo(17.6 - 2 * Math.sqrt(1.52), 10);
      expect(geom.segments.map((s) => s.kind)).toEqual(['base', 'upper', 'lower']);
      expect(geom.labels?.[0].text).toBe('0.9000');

      // Hit-test midpoint of base line: x=120, price=14 -> y=486
      expect(regressionTrendTool.hitTest(120, 486, pts, linearProj, 4, bars)).toBe(true);
      expect(regressionTrendTool.hitTest(120, 100, pts, linearProj, 4, bars)).toBe(false);
    });

    it('falls back cleanly when bars are omitted', () => {
      const pts: DrawingPoint[] = [
        { timeSec: 100, price: 100 },
        { timeSec: 200, price: 200 },
      ];
      const geom = regressionTrendTool.computeGeometry(pts, linearProj)!;
      expect(geom).not.toBeNull();
      expect(geom.regression!.sampleCount).toBe(2);
    });
  });
});

describe('D04 Remaining Fibonacci Tools & D05 Remaining Gann Tools', () => {
  it('exports all 8 fib/gann tools via registry helpers', () => {
    expect(FIB_GANN_TOOL_IDS).toEqual([
      'fib_trend_time',
      'fib_spiral',
      'fib_speed_resist_arcs',
      'fib_channel',
      'fib_wedge',
      'gannbox',
      'gannbox_square',
      'gannbox_fixed',
    ]);
    for (const id of FIB_GANN_TOOL_IDS) {
      expect(getFibGannDrawingTool(id)).toBe(FIB_GANN_DRAWING_TOOLS[id]);
    }
    expect(getFibGannDrawingTool('nonexistent')).toBeUndefined();
  });

  describe('fib_trend_time', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 }, // bar 10
      { timeSec: 200, price: 200 }, // bar 20 (delta = 10)
      { timeSec: 300, price: 150 }, // bar 30
    ];

    it('produces 10 visible TV vertical levels using bar-index projection', () => {
      const geom = fibTrendTimeTool.computeGeometry(pts, linearProj)!;
      const levels = geom.segments.filter((s) => s.kind === 'time-level');
      expect(levels).toHaveLength(10);
      // coeff 0 -> bar 30 (x=300), coeff 1 -> bar 40 (x=400), coeff 2 -> bar 50 (x=500)
      expect(levels[0].start.x).toBe(300);
      expect(levels.find((l) => l.coeff === 1)!.start.x).toBe(400);
      expect(levels.find((l) => l.coeff === 2)!.start.x).toBe(500);
      expect(fibTrendTimeTool.hitTest(400, 250, pts, linearProj, 4)).toBe(true);
      expect(fibTrendTimeTool.hitTest(425, 250, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('fib_spiral', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 200, price: 250 }, // (200, 250)
      { timeSec: 250, price: 250 }, // (250, 250), dist = 50
    ];

    it('matches exact TV continuousFibSpiralRadius sequence and generates 501 spiral points', () => {
      expect(continuousFibSpiralRadius(0)).toBe(0);
      expect(continuousFibSpiralRadius(1)).toBe(1);
      expect(continuousFibSpiralRadius(4)).toBe(5);
      expect(continuousFibSpiralRadius(10)).toBe(89);
      expect(continuousFibSpiralRadius(10.5)).toBeNull();
      expect(continuousFibSpiralRadius(-1)).toBeNull();

      const geom = fibSpiralTool.computeGeometry(pts, linearProj)!;
      expect(geom.polylines).toHaveLength(1);
      expect(geom.polylines[0].points).toHaveLength(501);
      // At step 200 (quarterTurns=4 -> angle=2π, fibR=5, scale=50/5=10 -> r=50) -> passes right through p1=(250, 250)!
      const pAtTurn1 = geom.polylines[0].points[200];
      expect(pAtTurn1.x).toBeCloseTo(250, 6);
      expect(pAtTurn1.y).toBeCloseTo(250, 6);

      expect(fibSpiralTool.hitTest(250, 250, pts, linearProj, 4)).toBe(true);
      expect(fibSpiralTool.hitTest(10, 10, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('fib_speed_resist_arcs', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 200, price: 300 }, // (200, 200)
      { timeSec: 200, price: 200 }, // (200, 300), dist = 100, dir = +1
    ];

    it('produces 11 concentric TV arcs with radii = dist * coeff', () => {
      const geom = fibSpeedResistArcsTool.computeGeometry(pts, linearProj)!;
      expect(geom.arcs).toHaveLength(11);
      expect(geom.arcs[0].rx).toBeCloseTo(23.6, 6);
      expect(geom.arcs[5].rx).toBeCloseTo(100, 6); // coeff 1
      expect(geom.arcs[5].startAngle).toBe(0);
      expect(geom.arcs[5].endAngle).toBe(Math.PI);
      // Point on bottom of coeff=1 arc: (200, 300)
      expect(fibSpeedResistArcsTool.hitTest(200, 300, pts, linearProj, 4)).toBe(true);
      // Point on right of coeff=0.5 arc: (250, 200)
      expect(fibSpeedResistArcsTool.hitTest(250, 200, pts, linearProj, 4)).toBe(true);
      expect(fibSpeedResistArcsTool.hitTest(10, 10, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('fib_channel', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 }, // (100, 400)
      { timeSec: 300, price: 200 }, // (300, 300)
      { timeSec: 100, price: 200 }, // (100, 300) -> norm = (0, -100)
    ];

    it('produces 11 parallel TV fib channel lines offset by coeff * (p2 - p0)', () => {
      const geom = fibChannelTool.computeGeometry(pts, linearProj)!;
      expect(geom.segments).toHaveLength(11);
      const half = geom.segments.find((s) => s.coeff === 0.5)!;
      expect(half.start).toEqual({ x: 100, y: 350 });
      expect(half.end).toEqual({ x: 300, y: 250 });
      expect(fibChannelTool.hitTest(200, 300, pts, linearProj, 4)).toBe(true);
      expect(fibChannelTool.hitTest(50, 50, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('fib_wedge', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 200, price: 200 }, // (200, 300)
      { timeSec: 300, price: 200 }, // (300, 300) -> angle 0, baseLen=100
      { timeSec: 200, price: 100 }, // (200, 400) -> angle π/2
    ];

    it('produces 6 minor-arc wedges between edges p0->p1 and p0->p2', () => {
      const geom = fibWedgeTool.computeGeometry(pts, linearProj)!;
      expect(geom.arcs).toHaveLength(6);
      expect(geom.arcs[0].startAngle).toBeCloseTo(0, 6);
      expect(geom.arcs[0].endAngle).toBeCloseTo(Math.PI / 2, 6);
      expect(geom.arcs[5].rx).toBeCloseTo(100, 6); // coeff 1
      // Point on coeff=1 arc at 45°: (200 + 70.71, 300 + 70.71)
      expect(fibWedgeTool.hitTest(270.71, 370.71, pts, linearProj, 4)).toBe(true);
      expect(fibWedgeTool.hitTest(50, 50, pts, linearProj, 4)).toBe(false);
    });
  });

  describe('gannbox, gannbox_square, gannbox_fixed', () => {
    const pts: DrawingPoint[] = [
      { timeSec: 100, price: 100 }, // (100, 400)
      { timeSec: 300, price: 300 }, // (300, 200) -> width=200, height=-200
    ];

    it('gannbox produces 7 horizontal and 7 vertical TV default levels', () => {
      const geom = gannBoxTool.computeGeometry(pts, linearProj)!;
      const hLevels = geom.segments.filter((s) => s.kind === 'hlevel');
      const vLevels = geom.segments.filter((s) => s.kind === 'vlevel');
      expect(hLevels).toHaveLength(7);
      expect(vLevels).toHaveLength(7);
      expect(hLevels.map((l) => l.coeff)).toEqual([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]);
      expect(gannBoxTool.hitTest(200, 300, pts, linearProj, 4)).toBe(true); // 0.5 intersection
      expect(gannBoxTool.hitTest(10, 10, pts, linearProj, 4)).toBe(false);
    });

    it('gannbox_square produces 5x5 grid (12 lines), 3 visible fanlines, and 11 arcs', () => {
      const geom = gannBoxSquareTool.computeGeometry(pts, linearProj)!;
      expect(geom.segments.filter((s) => s.kind === 'vgrid')).toHaveLength(6);
      expect(geom.segments.filter((s) => s.kind === 'hgrid')).toHaveLength(6);
      expect(geom.segments.filter((s) => s.kind === 'fanline')).toHaveLength(3);
      expect(geom.arcs).toHaveLength(11);
      expect(gannBoxSquareTool.hitTest(200, 300, pts, linearProj, 4)).toBe(true); // 1x1 diagonal
      expect(gannBoxSquareTool.hitTest(10, 10, pts, linearProj, 4)).toBe(false);
    });

    it('gannbox_fixed enforces 1:1 fixed-ratio square of side 5*dist(p0, p1)', () => {
      const nonSquarePts: DrawingPoint[] = [
        { timeSec: 100, price: 400 }, // (100, 100)
        { timeSec: 130, price: 360 }, // (130, 140) -> dx=30, dy=40, dist=50 -> square side = 250
      ];
      const geom = gannBoxFixedTool.computeGeometry(nonSquarePts, linearProj)!;
      const outerV = geom.segments.find((s) => s.kind === 'vgrid' && s.coeff === 1)!;
      const outerH = geom.segments.find((s) => s.kind === 'hgrid' && s.coeff === 1)!;
      expect(outerV.start.x).toBeCloseTo(350, 6); // 100 + 250
      expect(outerH.start.y).toBeCloseTo(350, 6); // 100 + 250
      expect(gannBoxFixedTool.hitTest(350, 200, nonSquarePts, linearProj, 4)).toBe(true);
      expect(gannBoxFixedTool.hitTest(10, 10, nonSquarePts, linearProj, 4)).toBe(false);
    });
  });
});

describe('Degenerate input safety & Canvas2D render smoke tests across all 16 tools', () => {
  const allTools = [
    ...Object.values(CHANNEL_DRAWING_TOOLS),
    ...Object.values(FIB_GANN_DRAWING_TOOLS),
  ];

  const valid3Pts: DrawingPoint[] = [
    { timeSec: 100, price: 100 },
    { timeSec: 200, price: 250 },
    { timeSec: 300, price: 150 },
  ];

  it('handles insufficient points, NaN inputs, coincident points, and null projections safely', () => {
    const nanPts: DrawingPoint[] = [
      { timeSec: Number.NaN, price: 100 },
      { timeSec: 200, price: Number.POSITIVE_INFINITY },
      { timeSec: 300, price: 150 },
    ];
    const coincidentPts: DrawingPoint[] = [
      { timeSec: 100, price: 100 },
      { timeSec: 100, price: 100 },
      { timeSec: 100, price: 100 },
    ];

    for (const tool of allTools) {
      expect(tool.computeGeometry([], linearProj)).toBeNull();
      expect(tool.computeGeometry([valid3Pts[0]], linearProj)).toBeNull();
      expect(tool.computeGeometry(nanPts, linearProj)).toBeNull();
      expect(tool.computeGeometry(valid3Pts, nullProj)).toBeNull();
      expect(tool.hitTest(Number.NaN, 100, valid3Pts, linearProj, 5)).toBe(false);
      expect(tool.hitTest(100, 100, valid3Pts, linearProj, -1)).toBe(false);
      // Coincident points must not throw
      expect(() => tool.computeGeometry(coincidentPts, linearProj)).not.toThrow();
      expect(() => tool.hitTest(100, 400, coincidentPts, linearProj, 5)).not.toThrow();
    }
  });

  it('renders cleanly to Canvas2D in both unselected and selected states', () => {
    for (const tool of allTools) {
      const ctx = createMockCtx();
      expect(() => tool.render(ctx, valid3Pts, linearProj, undefined, false)).not.toThrow();
      expect(() => tool.render(ctx, valid3Pts, linearProj, { color: '#ff00ff' }, true)).not.toThrow();
      expect(ctx.save).toHaveBeenCalled();
      expect(ctx.restore).toHaveBeenCalled();
      expect(ctx.stroke).toHaveBeenCalled();
    }
  });
});

describe('Wave 2A drawing-registry & drawing-interaction delegation', () => {
  it('maps all 97 TradingView v29.4.0 SupportedLineTools and LineTool* class names', () => {
    expect(Object.keys(TV_SUPPORTED_LINE_TOOLS_TO_INTERNAL).length).toBeGreaterThanOrEqual(97);
    expect(ALL_DRAWING_TOOL_IDS.length).toBeGreaterThanOrEqual(85);
    expect(DRAWING_TOOLBAR_GROUPS.length).toBe(8);
    // Legacy short IDs preserved
    expect(resolveDrawingToolId('trendline')).toBe('trendline');
    expect(resolveDrawingToolId('hline')).toBe('hline');
    expect(resolveDrawingToolId('rect')).toBe('rect');
    expect(resolveDrawingToolId('fib')).toBe('fib');
    // TV SupportedLineTools aliases
    expect(resolveDrawingToolId('trend_line')).toBe('trendline');
    expect(resolveDrawingToolId('horizontal_line')).toBe('hline');
    expect(resolveDrawingToolId('fib_retracement')).toBe('fib');
    expect(resolveDrawingToolId('date_and_price_range')).toBe('date_price_range');
    // TV LineTool* class names
    expect(resolveDrawingToolId('LineToolPitchfork')).toBe('pitchfork');
    expect(resolveDrawingToolId('LineToolSchiffPitchfork2')).toBe('schiff_pitchfork_modified');
    expect(resolveDrawingToolId('LineToolGannSquare')).toBe('gannbox');
    expect(resolveDrawingToolId('LineToolGannComplex')).toBe('gannbox_square');
    expect(resolveDrawingToolId('LineToolRiskRewardLong')).toBe('long_position');
    expect(resolveDrawingToolId('LineTool5PointsPattern')).toBe('xabcd_pattern');
    expect(resolveDrawingToolId('nonexistent_tv_tool')).toBeNull();
  });

  it('delegates drawingPointCount and hitTestDrawings to drawing-registry for D03–D10 tools', () => {
    expect(drawingPointCount('pitchfork')).toBe(3);
    expect(drawingPointCount('regression_trend')).toBe(2);
    expect(drawingPointCount('fib_channel')).toBe(3);
    expect(drawingPointCount('gannbox_fixed')).toBe(2);
    expect(drawingPointCount('xabcd_pattern')).toBe(5);
    expect(drawingPointCount('head_and_shoulders')).toBe(7);
    expect(drawingPointCount('elliott_impulse_wave')).toBe(6);
    expect(drawingPointCount('anchored_vwap')).toBe(1);
    expect(drawingPointCount('long_position')).toBe(2);

    const drawings: EditableDrawing[] = [
      {
        id: 'pf-1',
        type: 'pitchfork',
        color: '#F23645',
        points: [
          { timeSec: 100, price: 100 }, // (100, 400)
          { timeSec: 200, price: 300 }, // (200, 200)
          { timeSec: 300, price: 200 }, // (300, 300)
        ],
      },
      {
        id: 'gb-1',
        type: 'gannbox',
        color: '#2962FF',
        points: [
          { timeSec: 400, price: 100 }, // (400, 400)
          { timeSec: 600, price: 300 }, // (600, 200)
        ],
      },
    ];
    // Hit median ray of pitchfork
    expect(hitTestDrawings(drawings, { x: 400, y: 100 }, linearProj, 5)).toEqual({
      id: 'pf-1',
      part: 'body',
    });
    // Hit anchor 0 of gannbox
    expect(hitTestDrawings(drawings, { x: 400, y: 400 }, linearProj, 5)).toEqual({
      id: 'gb-1',
      part: 'anchor',
      anchorIndex: 0,
    });
    // Miss far away
    expect(hitTestDrawings(drawings, { x: 10, y: 10 }, linearProj, 5)).toBeNull();
  });
});
