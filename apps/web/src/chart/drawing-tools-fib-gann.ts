/**
 * D04 Remaining Fibonacci Tools & D05 Remaining Gann Tools.
 *
 * Formulas, default levels, and styles match TradingView Charting Library v29.4.0:
 * D04 Fibonacci:
 * - fib_trend_time (LineToolTrendBasedFibTime)
 * - fib_spiral (LineToolFibSpiral)
 * - fib_speed_resist_arcs (LineToolFibSpeedResistanceArcs)
 * - fib_channel (LineToolFibChannel)
 * - fib_wedge (LineToolFibWedge)
 * D05 Gann:
 * - gannbox (LineToolGannSquare -> "Gann Box")
 * - gannbox_square (LineToolGannComplex -> "Gann Square")
 * - gannbox_fixed (LineToolGannFixed -> "Gann Square Fixed")
 */

import type { DrawingPoint } from './DrawingToolbar';
import type { DrawingProjection, ScreenPoint } from './drawing-interaction';
import type {
  ChannelToolProjection,
  DrawingToolStyle,
  LabelGeometry,
  LevelSpec,
  LineSegmentGeometry,
  PolygonBandGeometry,
  ViewportRect,
} from './drawing-tools-channels';

export type FibGannToolId =
  | 'fib_trend_time'
  | 'fib_spiral'
  | 'fib_speed_resist_arcs'
  | 'fib_channel'
  | 'fib_wedge'
  | 'gannbox'
  | 'gannbox_square'
  | 'gannbox_fixed';

export interface ArcGeometry {
  kind: string;
  center: ScreenPoint;
  rx: number;
  ry: number;
  startAngle: number;
  endAngle: number;
  anticlockwise?: boolean;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  coeff?: number;
}

export interface PolylineGeometry {
  kind: string;
  points: ScreenPoint[];
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
}

export interface FibGannGeometry {
  anchors: ScreenPoint[];
  segments: LineSegmentGeometry[];
  arcs: ArcGeometry[];
  polylines: PolylineGeometry[];
  bands: PolygonBandGeometry[];
  labels: LabelGeometry[];
}

export interface FibGannToolStyle extends DrawingToolStyle {
  counterclockwise?: boolean;
  fullCircles?: boolean;
  reverse?: boolean;
  showCoeffs?: boolean;
  showLabels?: boolean;
  trendlineColor?: string;
  trendlineVisible?: boolean;
  hLevels?: readonly LevelSpec[];
  vLevels?: readonly LevelSpec[];
  fanLines?: readonly GannRatioSpec[];
  gannArcs?: readonly GannRatioSpec[];
}

export interface GannRatioSpec {
  x: number;
  y: number;
  color: string;
  visible: boolean;
  lineWidth?: number;
}

export interface FibGannToolDefinition {
  readonly id: FibGannToolId;
  readonly requiredPoints: number;
  readonly defaultStyle: FibGannToolStyle;
  computeGeometry(
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
  ): FibGannGeometry | null;
  hitTest(
    px: number,
    py: number,
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
    tolerance: number,
  ): boolean;
  render(
    ctx: CanvasRenderingContext2D,
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
    style: Partial<FibGannToolStyle> | undefined,
    selected: boolean,
  ): void;
}

// ---------------------------------------------------------------------------
// TradingView v29.4.0 Default Level Tables
// ---------------------------------------------------------------------------

/** Exact TV v29.4.0 Trend-Based Fib Time levels (10/11 visible by default). */
export const TV_FIB_TREND_TIME_LEVELS: readonly LevelSpec[] = [
  { coeff: 0, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#FF9800', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.382, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.618, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2.382, color: '#e91e63', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2.618, color: '#9c27b0', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 3, color: '#673ab7', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Fib Spiral Fibonacci radii sequence. */
export const TV_FIB_SPIRAL_SEQUENCE = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89] as const;

/** Exact TV v29.4.0 Fib Speed Resistance Arcs levels (11/11 visible). */
export const TV_FIB_SPEED_RESIST_ARCS_LEVELS: readonly LevelSpec[] = [
  { coeff: 0.236, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#FF9800', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.786, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.618, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2.618, color: '#e91e63', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 3.618, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 4.236, color: '#e91e63', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 4.618, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Fib Channel visible default levels. */
export const TV_FIB_CHANNEL_LEVELS: readonly LevelSpec[] = [
  { coeff: 0, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.236, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#FF9800', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.786, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.618, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2.618, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 3.618, color: '#9c27b0', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 4.236, color: '#e91e63', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Fib Wedge visible default levels (6/11 visible). */
export const TV_FIB_WEDGE_LEVELS: readonly LevelSpec[] = [
  { coeff: 0.236, color: '#F23645', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#FF9800', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.786, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Gann Box (LineToolGannSquare) horizontal & vertical levels. */
export const TV_GANNBOX_LEVELS: readonly LevelSpec[] = [
  { coeff: 0, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.25, color: '#FF9800', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.75, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Gann Square & Gann Square Fixed 5-division levels (index / 5). */
export const TV_GANN_SQUARE_GRID_LEVELS: readonly LevelSpec[] = [
  { coeff: 0, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.2, color: '#FF9800', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.4, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.6, color: '#4caf50', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.8, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#808080', visible: true, lineWidth: 2, lineStyle: 'solid' },
] as const;

/** Exact TV v29.4.0 Gann Square / Fixed fanlines (visible defaults: 2x1, 1x1, 1x2). */
export const TV_GANN_SQUARE_FANLINES: readonly GannRatioSpec[] = [
  { x: 8, y: 1, color: '#808080', visible: false, lineWidth: 2 },
  { x: 5, y: 1, color: '#808080', visible: false, lineWidth: 2 },
  { x: 4, y: 1, color: '#808080', visible: false, lineWidth: 2 },
  { x: 3, y: 1, color: '#FF9800', visible: false, lineWidth: 2 },
  { x: 2, y: 1, color: '#00bcd4', visible: true, lineWidth: 2 },
  { x: 1, y: 1, color: '#4caf50', visible: true, lineWidth: 2 },
  { x: 1, y: 2, color: '#089981', visible: true, lineWidth: 2 },
  { x: 1, y: 3, color: '#089981', visible: false, lineWidth: 2 },
  { x: 1, y: 4, color: '#2962FF', visible: false, lineWidth: 2 },
  { x: 1, y: 5, color: '#9575cd', visible: false, lineWidth: 2 },
  { x: 1, y: 8, color: '#e91e63', visible: false, lineWidth: 2 },
] as const;

/** Exact TV v29.4.0 Gann Square / Fixed arcs (11 visible quarter-ellipses). */
export const TV_GANN_SQUARE_ARCS: readonly GannRatioSpec[] = [
  { x: 1, y: 0, color: '#FF9800', visible: true, lineWidth: 2 },
  { x: 1, y: 1, color: '#FF9800', visible: true, lineWidth: 2 },
  { x: 1.5, y: 0, color: '#FF9800', visible: true, lineWidth: 2 },
  { x: 2, y: 0, color: '#00bcd4', visible: true, lineWidth: 2 },
  { x: 2, y: 1, color: '#00bcd4', visible: true, lineWidth: 2 },
  { x: 3, y: 0, color: '#4caf50', visible: true, lineWidth: 2 },
  { x: 3, y: 1, color: '#4caf50', visible: true, lineWidth: 2 },
  { x: 4, y: 0, color: '#089981', visible: true, lineWidth: 2 },
  { x: 4, y: 1, color: '#089981', visible: true, lineWidth: 2 },
  { x: 5, y: 0, color: '#2962FF', visible: true, lineWidth: 2 },
  { x: 5, y: 1, color: '#2962FF', visible: true, lineWidth: 2 },
] as const;

// ---------------------------------------------------------------------------
// Shared Math & Canvas Helpers
// ---------------------------------------------------------------------------

const DEFAULT_VIEWPORT: ViewportRect = { left: 0, top: 0, right: 2000, bottom: 1200 };

function projectPoint(pt: DrawingPoint | undefined, proj: DrawingProjection): ScreenPoint | null {
  if (!pt || !Number.isFinite(pt.timeSec) || !Number.isFinite(pt.price)) return null;
  const x = proj.timeToX(pt.timeSec);
  const y = proj.priceToY(pt.price);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function projectAll(
  points: readonly DrawingPoint[],
  count: number,
  proj: DrawingProjection,
): ScreenPoint[] | null {
  if (points.length < count) return null;
  const out: ScreenPoint[] = [];
  for (let i = 0; i < count; i++) {
    const sp = projectPoint(points[i], proj);
    if (!sp) return null;
    out.push(sp);
  }
  return out;
}

function resolveViewport(proj: ChannelToolProjection, ctx?: CanvasRenderingContext2D): ViewportRect {
  if (proj.viewport) return proj.viewport;
  if (ctx?.canvas && ctx.canvas.width > 0 && ctx.canvas.height > 0) {
    return { left: 0, top: 0, right: ctx.canvas.width, bottom: ctx.canvas.height };
  }
  return DEFAULT_VIEWPORT;
}

function distToLine(
  px: number,
  py: number,
  a: ScreenPoint,
  b: ScreenPoint,
  extendLeft = false,
  extendRight = false,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - a.x, py - a.y);
  let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
  if (!extendLeft) t = Math.max(0, t);
  if (!extendRight) t = Math.min(1, t);
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function distToArc(px: number, py: number, arc: ArcGeometry, steps = 64): number {
  if (arc.rx <= 0 || arc.ry <= 0) {
    return Math.hypot(px - arc.center.x, py - arc.center.y);
  }
  const span = arc.endAngle - arc.startAngle;
  let minDist = Infinity;
  let prev: ScreenPoint = {
    x: arc.center.x + Math.cos(arc.startAngle) * arc.rx,
    y: arc.center.y + Math.sin(arc.startAngle) * arc.ry,
  };
  for (let i = 1; i <= steps; i++) {
    const angle = arc.startAngle + (span * i) / steps;
    const curr: ScreenPoint = {
      x: arc.center.x + Math.cos(angle) * arc.rx,
      y: arc.center.y + Math.sin(angle) * arc.ry,
    };
    const d = distToLine(px, py, prev, curr);
    if (d < minDist) minDist = d;
    prev = curr;
  }
  return minDist;
}

function distToPolyline(px: number, py: number, pts: readonly ScreenPoint[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(px - pts[0].x, py - pts[0].y);
  let minDist = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = distToLine(px, py, pts[i - 1], pts[i]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function applyLineStyle(ctx: CanvasRenderingContext2D, style: 'solid' | 'dashed' | 'dotted'): void {
  if (style === 'dashed') ctx.setLineDash([6, 4]);
  else if (style === 'dotted') ctx.setLineDash([2, 3]);
  else ctx.setLineDash([]);
}

function colorWithAlpha(color: string, transparencyPct: number): string {
  const alpha = Math.max(0, Math.min(1, 1 - transparencyPct / 100));
  if (color.startsWith('rgba(') || color.startsWith('rgb(')) {
    const nums = color.match(/[\d.]+/g);
    if (nums && nums.length >= 3) {
      return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${alpha.toFixed(3)})`;
    }
  }
  const hex = color.replace('#', '');
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    }
  }
  return color;
}

function extendSegmentToRect(
  start: ScreenPoint,
  end: ScreenPoint,
  extendLeft: boolean,
  extendRight: boolean,
  rect: ViewportRect,
): [ScreenPoint, ScreenPoint] {
  if (!extendLeft && !extendRight) return [start, end];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return [start, end];
  const diag = Math.hypot(rect.right - rect.left, rect.bottom - rect.top) * 2 + 1000;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const p0 = extendLeft ? { x: start.x - ux * diag, y: start.y - uy * diag } : start;
  const p1 = extendRight ? { x: end.x + ux * diag, y: end.y + uy * diag } : end;
  return [p0, p1];
}

function hitTestFibGannGeometry(
  px: number,
  py: number,
  geom: FibGannGeometry | null,
  tolerance: number,
): boolean {
  if (!geom || !Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(tolerance) || tolerance < 0) {
    return false;
  }
  for (const anchor of geom.anchors) {
    if (Math.hypot(px - anchor.x, py - anchor.y) <= tolerance) return true;
  }
  for (const seg of geom.segments) {
    if (distToLine(px, py, seg.start, seg.end, seg.extendLeft, seg.extendRight) <= tolerance) {
      return true;
    }
  }
  for (const arc of geom.arcs) {
    if (distToArc(px, py, arc) <= tolerance) return true;
  }
  for (const poly of geom.polylines) {
    if (distToPolyline(px, py, poly.points) <= tolerance) return true;
  }
  return false;
}

function renderFibGannGeometry(
  ctx: CanvasRenderingContext2D,
  geom: FibGannGeometry,
  viewport: ViewportRect,
  selected: boolean,
  anchorColor: string,
): void {
  ctx.save();
  for (const band of geom.bands) {
    if (band.points.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(band.points[0].x, band.points[0].y);
    for (let i = 1; i < band.points.length; i++) {
      ctx.lineTo(band.points[i].x, band.points[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = colorWithAlpha(band.color, band.transparency);
    ctx.fill();
  }
  for (const seg of geom.segments) {
    const [p0, p1] = extendSegmentToRect(
      seg.start,
      seg.end,
      Boolean(seg.extendLeft),
      Boolean(seg.extendRight),
      viewport,
    );
    ctx.beginPath();
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = seg.lineWidth;
    applyLineStyle(ctx, seg.lineStyle);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  for (const arc of geom.arcs) {
    if (arc.rx <= 0 || arc.ry <= 0) continue;
    ctx.beginPath();
    ctx.strokeStyle = arc.color;
    ctx.lineWidth = arc.lineWidth;
    applyLineStyle(ctx, arc.lineStyle);
    if (typeof ctx.ellipse === 'function') {
      ctx.ellipse(
        arc.center.x,
        arc.center.y,
        arc.rx,
        arc.ry,
        0,
        arc.startAngle,
        arc.endAngle,
        Boolean(arc.anticlockwise),
      );
    } else {
      ctx.arc(arc.center.x, arc.center.y, arc.rx, arc.startAngle, arc.endAngle, Boolean(arc.anticlockwise));
    }
    ctx.stroke();
  }
  for (const poly of geom.polylines) {
    if (poly.points.length < 2) continue;
    ctx.beginPath();
    ctx.strokeStyle = poly.color;
    ctx.lineWidth = poly.lineWidth;
    applyLineStyle(ctx, poly.lineStyle);
    ctx.moveTo(poly.points[0].x, poly.points[0].y);
    for (let i = 1; i < poly.points.length; i++) {
      ctx.lineTo(poly.points[i].x, poly.points[i].y);
    }
    ctx.stroke();
  }
  if (geom.labels.length > 0) {
    ctx.setLineDash([]);
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'bottom';
    for (const lbl of geom.labels) {
      ctx.fillStyle = lbl.color;
      ctx.fillText(lbl.text, lbl.point.x + 3, lbl.point.y - 2);
    }
  }
  ctx.restore();
  if (selected) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = anchorColor;
    ctx.lineWidth = 1.5;
    for (const pt of geom.anchors) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// D04-1. Trend-Based Fib Time (fib_trend_time)
// ---------------------------------------------------------------------------

const FIB_TREND_TIME_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#808080',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  showCoeffs: true,
  trendlineColor: '#808080',
  trendlineVisible: true,
  levels: TV_FIB_TREND_TIME_LEVELS,
};

function computeFibTrendTimeGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = FIB_TREND_TIME_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 3, proj);
  if (!anchors) return null;
  const [p0, p1, p2] = anchors;
  const vp = resolveViewport(proj);

  const idx0 = proj.timeToBarIndex?.(points[0].timeSec) ?? null;
  const idx1 = proj.timeToBarIndex?.(points[1].timeSec) ?? null;
  const idx2 = proj.timeToBarIndex?.(points[2].timeSec) ?? null;
  const useBarIndex =
    idx0 !== null && idx1 !== null && idx2 !== null &&
    Number.isFinite(idx0) && Number.isFinite(idx1) && Number.isFinite(idx2) &&
    typeof proj.barIndexToX === 'function';

  const segments: LineSegmentGeometry[] = [];
  const bands: PolygonBandGeometry[] = [];
  const labels: LabelGeometry[] = [];

  if (style.trendlineVisible !== false) {
    const tc = style.trendlineColor ?? '#808080';
    segments.push(
      { kind: 'trendline-12', start: p0, end: p1, color: tc, lineWidth: 2, lineStyle: 'dashed' },
      { kind: 'trendline-23', start: p1, end: p2, color: tc, lineWidth: 2, lineStyle: 'dashed' },
    );
  }

  const levels = style.levels ?? TV_FIB_TREND_TIME_LEVELS;
  const transparency = style.transparency ?? 80;
  let prevX: number | null = null;

  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    let x: number | null;
    if (useBarIndex) {
      const targetBar = Math.round(idx2! + lvl.coeff * (idx1! - idx0!));
      x = proj.barIndexToX!(targetBar);
    } else {
      x = p2.x + lvl.coeff * (p1.x - p0.x);
    }
    if (x === null || !Number.isFinite(x)) continue;

    if (style.fillBackground !== false && prevX !== null) {
      bands.push({
        points: [
          { x: prevX, y: vp.top },
          { x, y: vp.top },
          { x, y: vp.bottom },
          { x: prevX, y: vp.bottom },
        ],
        color: lvl.color,
        transparency,
      });
    }
    prevX = x;

    segments.push({
      kind: 'time-level',
      start: { x, y: vp.top },
      end: { x, y: vp.bottom },
      color: lvl.color,
      lineWidth: lvl.lineWidth ?? style.lineWidth,
      lineStyle: lvl.lineStyle ?? style.lineStyle,
      coeff: lvl.coeff,
    });
    if (style.showCoeffs !== false) {
      labels.push({ point: { x, y: vp.bottom - 4 }, text: String(lvl.coeff), color: lvl.color });
    }
  }

  return { anchors, segments, arcs: [], polylines: [], bands, labels };
}

export const fibTrendTimeTool: FibGannToolDefinition = {
  id: 'fib_trend_time',
  requiredPoints: 3,
  defaultStyle: FIB_TREND_TIME_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeFibTrendTimeGeometry(points, proj, FIB_TREND_TIME_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeFibTrendTimeGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D04-2. Fib Spiral (fib_spiral)
// ---------------------------------------------------------------------------

const FIB_SPIRAL_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#2962FF',
  lineWidth: 2,
  lineStyle: 'solid',
  counterclockwise: false,
};

/** Exact TV v29.4.0 continuous Fibonacci interpolation: M[t] + (M[ceil] - M[t]) * (e - t)^1.15. */
export function continuousFibSpiralRadius(quarterTurns: number): number | null {
  if (!Number.isFinite(quarterTurns) || quarterTurns < 0) return null;
  const floorIdx = Math.floor(quarterTurns);
  const ceilIdx = Math.ceil(quarterTurns);
  if (ceilIdx >= TV_FIB_SPIRAL_SEQUENCE.length) return null;
  const frac = Math.pow(quarterTurns - floorIdx, 1.15);
  return (
    TV_FIB_SPIRAL_SEQUENCE[floorIdx] +
    (TV_FIB_SPIRAL_SEQUENCE[ceilIdx] - TV_FIB_SPIRAL_SEQUENCE[floorIdx]) * frac
  );
}

function computeFibSpiralGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = FIB_SPIRAL_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 2, proj);
  if (!anchors) return null;
  const [p0, p1] = anchors;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const baseLen = Math.hypot(dx, dy);

  const segments: LineSegmentGeometry[] = [
    {
      kind: 'trendline',
      start: p0,
      end: p1,
      color: style.color,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
      extendRight: true,
    },
  ];

  const spiralPoints: ScreenPoint[] = [];
  if (baseLen > 0) {
    const baseAngle = Math.atan2(dy, dx);
    const dir = style.counterclockwise ? -1 : 1;
    const stepAngle = Math.PI / 100; // 50 steps per quarter turn (TV exact)
    const totalSteps = 50 * (TV_FIB_SPIRAL_SEQUENCE.length - 1);
    const scaleFactor = baseLen / 5;

    for (let step = 0; step <= totalSteps; step++) {
      const fibR = continuousFibSpiralRadius(step / 50);
      if (fibR === null) break;
      const r = fibR * scaleFactor;
      const theta = baseAngle + dir * step * stepAngle;
      spiralPoints.push({
        x: p0.x + Math.cos(theta) * r,
        y: p0.y + Math.sin(theta) * r,
      });
    }
  }

  return {
    anchors,
    segments,
    arcs: [],
    polylines:
      spiralPoints.length >= 2
        ? [{ kind: 'spiral', points: spiralPoints, color: style.color, lineWidth: style.lineWidth, lineStyle: style.lineStyle }]
        : [],
    bands: [],
    labels: [],
  };
}

export const fibSpiralTool: FibGannToolDefinition = {
  id: 'fib_spiral',
  requiredPoints: 2,
  defaultStyle: FIB_SPIRAL_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeFibSpiralGeometry(points, proj, FIB_SPIRAL_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeFibSpiralGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D04-3. Fib Speed Resistance Arcs (fib_speed_resist_arcs)
// ---------------------------------------------------------------------------

const FIB_SPEED_RESIST_ARCS_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#808080',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  fullCircles: false,
  showCoeffs: true,
  trendlineColor: '#808080',
  trendlineVisible: true,
  levels: TV_FIB_SPEED_RESIST_ARCS_LEVELS,
};

function computeFibSpeedResistArcsGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = FIB_SPEED_RESIST_ARCS_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 2, proj);
  if (!anchors) return null;
  const [p0, p1] = anchors;
  const baseLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const dir = p1.y >= p0.y ? 1 : -1;
  const startAngle = style.fullCircles ? 0 : dir >= 0 ? 0 : Math.PI;
  const endAngle = style.fullCircles ? Math.PI * 2 : dir >= 0 ? Math.PI : Math.PI * 2;

  const segments: LineSegmentGeometry[] = [];
  if (style.trendlineVisible !== false) {
    segments.push({
      kind: 'trendline',
      start: p0,
      end: p1,
      color: style.trendlineColor ?? '#808080',
      lineWidth: 2,
      lineStyle: 'dashed',
    });
  }

  const arcs: ArcGeometry[] = [];
  const labels: LabelGeometry[] = [];
  const levels = style.levels ?? TV_FIB_SPEED_RESIST_ARCS_LEVELS;

  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const radius = Math.abs(baseLen * lvl.coeff);
    arcs.push({
      kind: 'fib-arc',
      center: p0,
      rx: radius,
      ry: radius,
      startAngle,
      endAngle,
      color: lvl.color,
      lineWidth: lvl.lineWidth ?? style.lineWidth,
      lineStyle: lvl.lineStyle ?? style.lineStyle,
      coeff: lvl.coeff,
    });
    if (style.showCoeffs !== false) {
      labels.push({
        point: { x: p0.x, y: p0.y + dir * radius },
        text: String(lvl.coeff),
        color: lvl.color,
      });
    }
  }

  return { anchors, segments, arcs, polylines: [], bands: [], labels };
}

export const fibSpeedResistArcsTool: FibGannToolDefinition = {
  id: 'fib_speed_resist_arcs',
  requiredPoints: 2,
  defaultStyle: FIB_SPEED_RESIST_ARCS_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeFibSpeedResistArcsGeometry(points, proj, FIB_SPEED_RESIST_ARCS_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeFibSpeedResistArcsGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D04-4. Fib Channel (fib_channel)
// ---------------------------------------------------------------------------

const FIB_CHANNEL_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#808080',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  extendLeft: false,
  extendRight: false,
  showCoeffs: true,
  levels: TV_FIB_CHANNEL_LEVELS,
};

function computeFibChannelGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = FIB_CHANNEL_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 3, proj);
  if (!anchors) return null;
  const [p0, p1, p2] = anchors;
  // TV FibChannelPaneView: norm = p2 - p0
  const normX = p2.x - p0.x;
  const normY = p2.y - p0.y;

  const segments: LineSegmentGeometry[] = [];
  const bands: PolygonBandGeometry[] = [];
  const labels: LabelGeometry[] = [];
  const levels = style.levels ?? TV_FIB_CHANNEL_LEVELS;
  const transparency = style.transparency ?? 80;

  let prevStart: ScreenPoint | null = null;
  let prevEnd: ScreenPoint | null = null;

  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const start: ScreenPoint = { x: p0.x + normX * lvl.coeff, y: p0.y + normY * lvl.coeff };
    const end: ScreenPoint = { x: p1.x + normX * lvl.coeff, y: p1.y + normY * lvl.coeff };

    if (style.fillBackground !== false && prevStart && prevEnd) {
      bands.push({
        points: [prevStart, prevEnd, end, start],
        color: lvl.color,
        transparency,
      });
    }
    prevStart = start;
    prevEnd = end;

    segments.push({
      kind: 'fib-channel-level',
      start,
      end,
      color: lvl.color,
      lineWidth: lvl.lineWidth ?? style.lineWidth,
      lineStyle: lvl.lineStyle ?? style.lineStyle,
      extendLeft: style.extendLeft,
      extendRight: style.extendRight,
      coeff: lvl.coeff,
    });
    if (style.showCoeffs !== false) {
      labels.push({ point: start, text: String(lvl.coeff), color: lvl.color });
    }
  }

  return { anchors, segments, arcs: [], polylines: [], bands, labels };
}

export const fibChannelTool: FibGannToolDefinition = {
  id: 'fib_channel',
  requiredPoints: 3,
  defaultStyle: FIB_CHANNEL_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeFibChannelGeometry(points, proj, FIB_CHANNEL_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeFibChannelGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D04-5. Fib Wedge (fib_wedge)
// ---------------------------------------------------------------------------

const FIB_WEDGE_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#808080',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  showCoeffs: true,
  trendlineColor: '#808080',
  trendlineVisible: true,
  levels: TV_FIB_WEDGE_LEVELS,
};

function computeFibWedgeGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = FIB_WEDGE_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 3, proj);
  if (!anchors) return null;
  const [p0, p1, p2] = anchors;
  const v1x = p1.x - p0.x;
  const v1y = p1.y - p0.y;
  const v2x = p2.x - p0.x;
  const v2y = p2.y - p0.y;
  const baseLen = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);

  const segments: LineSegmentGeometry[] = [];
  const arcs: ArcGeometry[] = [];
  const labels: LabelGeometry[] = [];

  const tc = style.trendlineColor ?? '#808080';
  if (style.trendlineVisible !== false) {
    segments.push({ kind: 'edge-1', start: p0, end: p1, color: tc, lineWidth: 2, lineStyle: 'solid' });
    const edge2End: ScreenPoint =
      len2 > 0
        ? { x: p0.x + (v2x / len2) * baseLen, y: p0.y + (v2y / len2) * baseLen }
        : p2;
    segments.push({ kind: 'edge-2', start: p0, end: edge2End, color: tc, lineWidth: 2, lineStyle: 'solid' });
  }

  if (baseLen > 0 && len2 > 0) {
    const u1x = v1x / baseLen;
    const u1y = v1y / baseLen;
    const u2x = v2x / len2;
    const u2y = v2y / len2;

    // Exact TV minor-arc angle normalization in [0, 2π)
    let a1 = Math.atan2(u1y, u1x);
    if (a1 < 0) a1 += Math.PI * 2;
    let a2 = Math.atan2(u2y, u2x);
    if (a2 < 0) a2 += Math.PI * 2;
    if (a2 < a1) [a1, a2] = [a2, a1];
    if (a2 - a1 > Math.PI) {
      const minA = a1;
      a1 = a2;
      a2 = minA + Math.PI * 2;
    }

    const midAngle = (a1 + a2) * 0.5;
    const levels = style.levels ?? TV_FIB_WEDGE_LEVELS;
    for (const lvl of levels) {
      if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
      const radius = Math.abs(baseLen * lvl.coeff);
      arcs.push({
        kind: 'wedge-arc',
        center: p0,
        rx: radius,
        ry: radius,
        startAngle: a1,
        endAngle: a2,
        color: lvl.color,
        lineWidth: lvl.lineWidth ?? style.lineWidth,
        lineStyle: lvl.lineStyle ?? style.lineStyle,
        coeff: lvl.coeff,
      });
      if (style.showCoeffs !== false) {
        labels.push({
          point: { x: p0.x + Math.cos(midAngle) * radius, y: p0.y + Math.sin(midAngle) * radius },
          text: String(lvl.coeff),
          color: lvl.color,
        });
      }
    }
  }

  return { anchors, segments, arcs, polylines: [], bands: [], labels };
}

export const fibWedgeTool: FibGannToolDefinition = {
  id: 'fib_wedge',
  requiredPoints: 3,
  defaultStyle: FIB_WEDGE_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeFibWedgeGeometry(points, proj, FIB_WEDGE_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeFibWedgeGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D05-1. Gann Box (gannbox — TV LineToolGannSquare)
// ---------------------------------------------------------------------------

const GANNBOX_DEFAULT_STYLE: FibGannToolStyle = {
  color: 'rgba(21, 56, 153, 0.8)',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  reverse: false,
  showLabels: true,
  hLevels: TV_GANNBOX_LEVELS,
  vLevels: TV_GANNBOX_LEVELS,
};

function computeGannBoxGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = GANNBOX_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 2, proj);
  if (!anchors) return null;
  const [p0, p1] = anchors;
  const rev = Boolean(style.reverse);
  const priceBase = rev ? points[1].price : points[0].price;
  const priceSpan = rev ? points[0].price - points[1].price : points[1].price - points[0].price;

  const idx0 = proj.timeToBarIndex?.(points[0].timeSec) ?? null;
  const idx1 = proj.timeToBarIndex?.(points[1].timeSec) ?? null;
  const useBarIndex =
    idx0 !== null && idx1 !== null && Number.isFinite(idx0) && Number.isFinite(idx1) &&
    typeof proj.barIndexToX === 'function';

  const hLevels = style.hLevels ?? TV_GANNBOX_LEVELS;
  const vLevels = style.vLevels ?? TV_GANNBOX_LEVELS;
  const transparency = style.transparency ?? 80;

  const segments: LineSegmentGeometry[] = [];
  const bands: PolygonBandGeometry[] = [];
  const labels: LabelGeometry[] = [];

  const minX = Math.min(p0.x, p1.x);
  const maxX = Math.max(p0.x, p1.x);
  const minY = Math.min(p0.y, p1.y);
  const maxY = Math.max(p0.y, p1.y);

  let prevY: number | null = null;
  for (const lvl of hLevels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const y = proj.priceToY(priceBase + lvl.coeff * priceSpan);
    if (y === null || !Number.isFinite(y)) continue;
    if (style.fillBackground !== false && prevY !== null) {
      bands.push({
        points: [
          { x: minX, y: prevY },
          { x: maxX, y: prevY },
          { x: maxX, y },
          { x: minX, y },
        ],
        color: lvl.color,
        transparency,
      });
    }
    prevY = y;
    segments.push({
      kind: 'hlevel',
      start: { x: minX, y },
      end: { x: maxX, y },
      color: lvl.color,
      lineWidth: lvl.lineWidth ?? style.lineWidth,
      lineStyle: lvl.lineStyle ?? style.lineStyle,
      coeff: lvl.coeff,
    });
    if (style.showLabels !== false) {
      labels.push({ point: { x: maxX, y }, text: String(lvl.coeff), color: lvl.color });
    }
  }

  let prevX: number | null = null;
  const xBase = rev ? p1.x : p0.x;
  const xSpan = rev ? p0.x - p1.x : p1.x - p0.x;
  const idxBase = rev ? idx1 : idx0;
  const idxSpan = useBarIndex ? (rev ? idx0! - idx1! : idx1! - idx0!) : 0;

  for (const lvl of vLevels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    let x: number | null;
    if (useBarIndex) {
      x = proj.barIndexToX!(Math.round(idxBase! + lvl.coeff * idxSpan));
    } else {
      x = xBase + lvl.coeff * xSpan;
    }
    if (x === null || !Number.isFinite(x)) continue;
    if (style.fillBackground !== false && prevX !== null) {
      bands.push({
        points: [
          { x: prevX, y: minY },
          { x, y: minY },
          { x, y: maxY },
          { x: prevX, y: maxY },
        ],
        color: lvl.color,
        transparency,
      });
    }
    prevX = x;
    segments.push({
      kind: 'vlevel',
      start: { x, y: minY },
      end: { x, y: maxY },
      color: lvl.color,
      lineWidth: lvl.lineWidth ?? style.lineWidth,
      lineStyle: lvl.lineStyle ?? style.lineStyle,
      coeff: lvl.coeff,
    });
    if (style.showLabels !== false) {
      labels.push({ point: { x, y: minY }, text: String(lvl.coeff), color: lvl.color });
    }
  }

  return { anchors, segments, arcs: [], polylines: [], bands, labels };
}

export const gannBoxTool: FibGannToolDefinition = {
  id: 'gannbox',
  requiredPoints: 2,
  defaultStyle: GANNBOX_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeGannBoxGeometry(points, proj, GANNBOX_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeGannBoxGeometry(points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// D05-2 & D05-3. Gann Square (gannbox_square) & Gann Square Fixed (gannbox_fixed)
// ---------------------------------------------------------------------------

const GANN_SQUARE_DEFAULT_STYLE: FibGannToolStyle = {
  color: '#4caf50',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: false,
  transparency: 80,
  reverse: false,
  showLabels: true,
  levels: TV_GANN_SQUARE_GRID_LEVELS,
  fanLines: TV_GANN_SQUARE_FANLINES,
  gannArcs: TV_GANN_SQUARE_ARCS,
};

function computeGannSquareGeometry(
  fixedAspect: boolean,
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: FibGannToolStyle = GANN_SQUARE_DEFAULT_STYLE,
): FibGannGeometry | null {
  const anchors = projectAll(points, 2, proj);
  if (!anchors) return null;
  let [startPt, endPt] = anchors;
  if (style.reverse && !fixedAspect) {
    [startPt, endPt] = [endPt, startPt];
  }

  // Exact TV GannFixed getScreenPoints: fixed 1:1 square of side 5 * dist(p0, p1)
  if (fixedAspect) {
    const dx = endPt.x - startPt.x;
    const dy = endPt.y - startPt.y;
    const dist = Math.hypot(dx, dy);
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    endPt = { x: startPt.x + 5 * dist * sx, y: startPt.y + 5 * dist * sy };
  }

  const rangeX = endPt.x - startPt.x;
  const rangeY = endPt.y - startPt.y;

  const segments: LineSegmentGeometry[] = [];
  const arcs: ArcGeometry[] = [];
  const labels: LabelGeometry[] = [];

  // 1. 5x5 grid levels (coeff = index / 5)
  const levels = style.levels ?? TV_GANN_SQUARE_GRID_LEVELS;
  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const x = startPt.x + lvl.coeff * rangeX;
    const y = startPt.y + lvl.coeff * rangeY;
    segments.push(
      {
        kind: 'vgrid',
        start: { x, y: startPt.y },
        end: { x, y: endPt.y },
        color: lvl.color,
        lineWidth: lvl.lineWidth ?? style.lineWidth,
        lineStyle: 'solid',
        coeff: lvl.coeff,
      },
      {
        kind: 'hgrid',
        start: { x: startPt.x, y },
        end: { x: endPt.x, y },
        color: lvl.color,
        lineWidth: lvl.lineWidth ?? style.lineWidth,
        lineStyle: 'solid',
        coeff: lvl.coeff,
      },
    );
  }

  // 2. Fan lines (exact TV _prepareFanLines)
  const fanLines = style.fanLines ?? TV_GANN_SQUARE_FANLINES;
  for (const fan of fanLines) {
    if (!fan.visible || fan.x <= 0 || fan.y <= 0) continue;
    let fx: number;
    let fy: number;
    if (fan.x > fan.y) {
      fx = endPt.x;
      fy = startPt.y + (fan.y / fan.x) * rangeY;
    } else {
      fy = endPt.y;
      fx = startPt.x + (fan.x / fan.y) * rangeX;
    }
    segments.push({
      kind: 'fanline',
      start: startPt,
      end: { x: fx, y: fy },
      color: fan.color,
      lineWidth: fan.lineWidth ?? style.lineWidth,
      lineStyle: 'solid',
    });
  }

  // 3. Concentric Gann arcs (exact TV _prepareArcs: quarter ellipses clipped to quadrant of endPt)
  const gannArcs = style.gannArcs ?? TV_GANN_SQUARE_ARCS;
  const quadStart =
    rangeX >= 0 && rangeY >= 0 ? 0
    : rangeX < 0 && rangeY >= 0 ? Math.PI * 0.5
    : rangeX < 0 && rangeY < 0 ? Math.PI
    : Math.PI * 1.5;
  const quadEnd = quadStart + Math.PI * 0.5;

  for (const arcSpec of gannArcs) {
    if (!arcSpec.visible) continue;
    const rx = Math.abs((arcSpec.x / 5) * rangeX);
    const ry = Math.abs((arcSpec.y / 5) * rangeY);
    const rad = Math.hypot(rx, ry);
    if (rad <= 0) continue;
    arcs.push({
      kind: 'gann-arc',
      center: startPt,
      rx: Math.abs(rangeX) > 0 ? (rad * Math.abs(rangeX)) / Math.max(Math.abs(rangeX), Math.abs(rangeY), 1e-9) : rad,
      ry: Math.abs(rangeY) > 0 ? (rad * Math.abs(rangeY)) / Math.max(Math.abs(rangeX), Math.abs(rangeY), 1e-9) : rad,
      startAngle: quadStart,
      endAngle: quadEnd,
      color: arcSpec.color,
      lineWidth: arcSpec.lineWidth ?? style.lineWidth,
      lineStyle: 'solid',
    });
  }

  return { anchors, segments, arcs, polylines: [], bands: [], labels };
}

export const gannBoxSquareTool: FibGannToolDefinition = {
  id: 'gannbox_square',
  requiredPoints: 2,
  defaultStyle: GANN_SQUARE_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeGannSquareGeometry(false, points, proj, GANN_SQUARE_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeGannSquareGeometry(false, points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

export const gannBoxFixedTool: FibGannToolDefinition = {
  id: 'gannbox_fixed',
  requiredPoints: 2,
  defaultStyle: GANN_SQUARE_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computeGannSquareGeometry(true, points, proj, GANN_SQUARE_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestFibGannGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: FibGannToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeGannSquareGeometry(true, points, proj, merged);
    if (!geom) return;
    renderFibGannGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// Registry Helper for Wave 2 Integration
// ---------------------------------------------------------------------------

export const FIB_GANN_DRAWING_TOOLS: Record<FibGannToolId, FibGannToolDefinition> = {
  fib_trend_time: fibTrendTimeTool,
  fib_spiral: fibSpiralTool,
  fib_speed_resist_arcs: fibSpeedResistArcsTool,
  fib_channel: fibChannelTool,
  fib_wedge: fibWedgeTool,
  gannbox: gannBoxTool,
  gannbox_square: gannBoxSquareTool,
  gannbox_fixed: gannBoxFixedTool,
};

export const FIB_GANN_TOOL_IDS: readonly FibGannToolId[] = Object.keys(
  FIB_GANN_DRAWING_TOOLS,
) as FibGannToolId[];

export function getFibGannDrawingTool(id: string): FibGannToolDefinition | undefined {
  return (FIB_GANN_DRAWING_TOOLS as Record<string, FibGannToolDefinition | undefined>)[id];
}
