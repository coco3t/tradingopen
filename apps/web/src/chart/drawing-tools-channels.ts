/**
 * D03 Drawing Tools: Channels, Pitchforks, Pitchfan & Regression Trend.
 *
 * Formulas, default levels, and styles match TradingView Charting Library v29.4.0:
 * - disjoint_angle (LineToolDisjointAngle)
 * - flat_bottom (LineToolFlatBottom)
 * - pitchfork (LineToolPitchfork - Andrews)
 * - schiff_pitchfork (LineToolSchiffPitchfork)
 * - schiff_pitchfork_modified (LineToolSchiffPitchfork2)
 * - inside_pitchfork (LineToolInsidePitchfork)
 * - pitchfan (LineToolPitchfan)
 * - regression_trend (LineToolRegressionTrend)
 */

import type { DrawingPoint } from './DrawingToolbar';
import type { DrawingProjection, ScreenPoint } from './drawing-interaction';

export interface ViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ChannelToolProjection extends DrawingProjection {
  viewport?: ViewportRect;
}

export interface RegressionBar {
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface LevelSpec {
  coeff: number;
  color: string;
  visible: boolean;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
}

export interface DrawingToolStyle {
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillBackground?: boolean;
  backgroundColor?: string;
  transparency?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
  extendLines?: boolean;
  medianColor?: string;
  levels?: readonly LevelSpec[];
  // Regression trend specific
  baseLineColor?: string;
  upLineColor?: string;
  downLineColor?: string;
  upperDeviation?: number;
  lowerDeviation?: number;
  useUpperDeviation?: boolean;
  useLowerDeviation?: boolean;
  showPearsons?: boolean;
  source?: 'open' | 'high' | 'low' | 'close';
}

export interface LineSegmentGeometry {
  kind: string;
  start: ScreenPoint;
  end: ScreenPoint;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  extendLeft?: boolean;
  extendRight?: boolean;
  coeff?: number;
}

export interface PolygonBandGeometry {
  points: ScreenPoint[];
  color: string;
  transparency: number;
}

export interface LabelGeometry {
  point: ScreenPoint;
  text: string;
  color: string;
}

export interface ChannelGeometry {
  anchors: ScreenPoint[];
  segments: LineSegmentGeometry[];
  bands: PolygonBandGeometry[];
  labels?: LabelGeometry[];
  /** Populated for regression_trend. */
  regression?: RegressionStats;
}

export interface RegressionStats {
  slope: number;
  intercept: number;
  stdDev: number;
  pearsonsR: number;
  sampleCount: number;
  startPrice: number;
  endPrice: number;
  upperStartPrice: number;
  upperEndPrice: number;
  lowerStartPrice: number;
  lowerEndPrice: number;
}

export interface DrawingToolDefinition<TGeometry = ChannelGeometry> {
  readonly id: ChannelToolId;
  readonly requiredPoints: number;
  readonly defaultStyle: DrawingToolStyle;
  computeGeometry(
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
    bars?: readonly RegressionBar[],
  ): TGeometry | null;
  hitTest(
    px: number,
    py: number,
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
    tolerance: number,
    bars?: readonly RegressionBar[],
  ): boolean;
  render(
    ctx: CanvasRenderingContext2D,
    points: readonly DrawingPoint[],
    proj: ChannelToolProjection,
    style: Partial<DrawingToolStyle> | undefined,
    selected: boolean,
    bars?: readonly RegressionBar[],
  ): void;
}

export type ChannelToolId =
  | 'disjoint_angle'
  | 'flat_bottom'
  | 'pitchfork'
  | 'schiff_pitchfork'
  | 'schiff_pitchfork_modified'
  | 'inside_pitchfork'
  | 'pitchfan'
  | 'regression_trend';

// ---------------------------------------------------------------------------
// TradingView v29.4.0 Default Level Tables
// ---------------------------------------------------------------------------

export const TV_PITCHFORK_LEVELS: readonly LevelSpec[] = [
  { coeff: 0.25, color: '#ffb74d', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#81c784', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#089981', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#64b5f6', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.75, color: '#2962FF', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.5, color: '#9575cd', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.75, color: '#f06292', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2, color: '#ef5350', visible: false, lineWidth: 2, lineStyle: 'solid' },
] as const;

export const TV_PITCHFAN_LEVELS: readonly LevelSpec[] = [
  { coeff: 0.25, color: '#ffb74d', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.382, color: '#81c784', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.5, color: '#00bcd4', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.618, color: '#64b5f6', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 0.75, color: '#2962FF', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1, color: '#2962FF', visible: true, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.5, color: '#9575cd', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 1.75, color: '#f06292', visible: false, lineWidth: 2, lineStyle: 'solid' },
  { coeff: 2, color: '#ef5350', visible: false, lineWidth: 2, lineStyle: 'solid' },
] as const;

// ---------------------------------------------------------------------------
// Shared Math & Canvas Helpers
// ---------------------------------------------------------------------------

const DEFAULT_VIEWPORT: ViewportRect = { left: 0, top: 0, right: 2000, bottom: 1200 };

function isFinitePoint(p: ScreenPoint | null): p is ScreenPoint {
  return p !== null && Number.isFinite(p.x) && Number.isFinite(p.y);
}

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

function add(a: ScreenPoint, b: ScreenPoint): ScreenPoint {
  return { x: a.x + b.x, y: a.y + b.y };
}

function sub(a: ScreenPoint, b: ScreenPoint): ScreenPoint {
  return { x: a.x - b.x, y: a.y - b.y };
}

function scale(v: ScreenPoint, s: number): ScreenPoint {
  return { x: v.x * s, y: v.y * s };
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

function resolveViewport(
  proj: ChannelToolProjection,
  ctx?: CanvasRenderingContext2D,
): ViewportRect {
  if (proj.viewport) return proj.viewport;
  if (ctx?.canvas && ctx.canvas.width > 0 && ctx.canvas.height > 0) {
    return { left: 0, top: 0, right: ctx.canvas.width, bottom: ctx.canvas.height };
  }
  return DEFAULT_VIEWPORT;
}

/** Extend a segment along its direction to the edges of a bounding box for rendering. */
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

function drawAnchors(ctx: CanvasRenderingContext2D, anchors: readonly ScreenPoint[], color: string): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  for (const pt of anchors) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function renderChannelGeometry(
  ctx: CanvasRenderingContext2D,
  geom: ChannelGeometry,
  viewport: ViewportRect,
  selected: boolean,
  anchorColor: string,
): void {
  ctx.save();
  // 1. Filled bands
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
  // 2. Segments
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
  // 3. Labels
  if (geom.labels && geom.labels.length > 0) {
    ctx.setLineDash([]);
    ctx.font = '12px sans-serif';
    ctx.textBaseline = 'top';
    for (const label of geom.labels) {
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, label.point.x, label.point.y + 4);
    }
  }
  ctx.restore();
  if (selected) {
    drawAnchors(ctx, geom.anchors, anchorColor);
  }
}

function hitTestChannelGeometry(
  px: number,
  py: number,
  geom: ChannelGeometry | null,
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
  return false;
}

// ---------------------------------------------------------------------------
// 1. Disjoint Channel (disjoint_angle)
// ---------------------------------------------------------------------------

const DISJOINT_ANGLE_DEFAULT_STYLE: DrawingToolStyle = {
  color: '#089981',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  backgroundColor: 'rgba(8, 153, 129, 0.2)',
  transparency: 20,
  extendLeft: false,
  extendRight: false,
};

export const disjointAngleTool: DrawingToolDefinition = {
  id: 'disjoint_angle',
  requiredPoints: 3,
  defaultStyle: DISJOINT_ANGLE_DEFAULT_STYLE,

  computeGeometry(points, proj) {
    const anchors = projectAll(points, 3, proj);
    if (!anchors) return null;
    const [p0, p1, p2] = anchors;
    // TV DisjointChannelPaneView: opposite side mirrors dy = p1.y - p0.y
    const r: ScreenPoint = { x: p1.x, y: p2.y };
    const t: ScreenPoint = { x: p0.x, y: r.y + (p1.y - p0.y) };
    const s = DISJOINT_ANGLE_DEFAULT_STYLE;
    return {
      anchors: [p0, p1, r],
      segments: [
        { kind: 'line1', start: p0, end: p1, color: s.color, lineWidth: s.lineWidth, lineStyle: s.lineStyle, extendLeft: s.extendLeft, extendRight: s.extendRight },
        { kind: 'line2', start: t, end: r, color: s.color, lineWidth: s.lineWidth, lineStyle: s.lineStyle, extendLeft: s.extendLeft, extendRight: s.extendRight },
      ],
      bands: s.fillBackground
        ? [{ points: [p0, p1, r, t], color: s.color, transparency: 80 }]
        : [],
    };
  },

  hitTest(px, py, points, proj, tolerance) {
    return hitTestChannelGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },

  render(ctx, points, proj, style, selected) {
    const geom = this.computeGeometry(points, proj);
    if (!geom) return;
    const merged = { ...this.defaultStyle, ...style };
    for (const seg of geom.segments) {
      seg.color = merged.color;
      seg.lineWidth = merged.lineWidth;
      seg.lineStyle = merged.lineStyle;
      seg.extendLeft = merged.extendLeft;
      seg.extendRight = merged.extendRight;
    }
    if (!merged.fillBackground) geom.bands = [];
    else for (const b of geom.bands) b.color = merged.backgroundColor ?? merged.color;
    renderChannelGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// 2. Flat Top/Bottom (flat_bottom)
// ---------------------------------------------------------------------------

const FLAT_BOTTOM_DEFAULT_STYLE: DrawingToolStyle = {
  color: '#FF9800',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  backgroundColor: 'rgba(255, 152, 0, 0.2)',
  transparency: 20,
  extendLeft: false,
  extendRight: false,
};

export const flatBottomTool: DrawingToolDefinition = {
  id: 'flat_bottom',
  requiredPoints: 3,
  defaultStyle: FLAT_BOTTOM_DEFAULT_STYLE,

  computeGeometry(points, proj) {
    const anchors = projectAll(points, 3, proj);
    if (!anchors) return null;
    const [p0, p1, p2] = anchors;
    // TV FlatBottomPaneView: flat horizontal line at p2.y spanning [p0.x, p1.x]
    const f: ScreenPoint = { x: p1.x, y: p2.y };
    const x: ScreenPoint = { x: p0.x, y: p2.y };
    const s = FLAT_BOTTOM_DEFAULT_STYLE;
    return {
      anchors: [p0, p1, f],
      segments: [
        { kind: 'sloped', start: p0, end: p1, color: s.color, lineWidth: s.lineWidth, lineStyle: s.lineStyle, extendLeft: s.extendLeft, extendRight: s.extendRight },
        { kind: 'flat', start: x, end: f, color: s.color, lineWidth: s.lineWidth, lineStyle: s.lineStyle, extendLeft: s.extendLeft, extendRight: s.extendRight },
      ],
      bands: s.fillBackground
        ? [{ points: [p0, p1, f, x], color: s.color, transparency: 80 }]
        : [],
    };
  },

  hitTest(px, py, points, proj, tolerance) {
    return hitTestChannelGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },

  render(ctx, points, proj, style, selected) {
    const geom = this.computeGeometry(points, proj);
    if (!geom) return;
    const merged = { ...this.defaultStyle, ...style };
    for (const seg of geom.segments) {
      seg.color = merged.color;
      seg.lineWidth = merged.lineWidth;
      seg.lineStyle = merged.lineStyle;
      seg.extendLeft = merged.extendLeft;
      seg.extendRight = merged.extendRight;
    }
    if (!merged.fillBackground) geom.bands = [];
    else for (const b of geom.bands) b.color = merged.backgroundColor ?? merged.color;
    renderChannelGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.color);
  },
};

// ---------------------------------------------------------------------------
// 3-6. Pitchforks: Andrews, Schiff, Modified Schiff, Inside
// ---------------------------------------------------------------------------

type PitchforkVariant = 'andrews' | 'schiff' | 'modified_schiff' | 'inside';

const PITCHFORK_DEFAULT_STYLE: DrawingToolStyle = {
  color: '#F23645',
  medianColor: '#F23645',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  extendLines: false,
  levels: TV_PITCHFORK_LEVELS,
};

function computePitchforkGeometry(
  variant: PitchforkVariant,
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: DrawingToolStyle = PITCHFORK_DEFAULT_STYLE,
): ChannelGeometry | null {
  const anchors = projectAll(points, 3, proj);
  if (!anchors) return null;
  const [p0, p1, p2] = anchors;
  const medianPoint: ScreenPoint = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  const halfSpan: ScreenPoint = scale(sub(p2, p1), 0.5);

  let origin: ScreenPoint;
  let dir: ScreenPoint;
  if (variant === 'andrews') {
    origin = p0;
    dir = sub(medianPoint, origin);
  } else if (variant === 'schiff') {
    // Classic Schiff: same X as p0, midpoint Y of p0-p1 (TV SchiffPitchfork2LinePaneView)
    origin = { x: p0.x, y: (p0.y + p1.y) * 0.5 };
    dir = sub(medianPoint, origin);
  } else if (variant === 'modified_schiff') {
    // Modified Schiff: midpoint of p0-p1 in both X & Y (TV SchiffPitchforkLinePaneView)
    origin = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
    dir = sub(medianPoint, origin);
  } else {
    // Inside Pitchfork (TV InsidePitchforkLinePaneView): origin = midpoint(p0, p1), dir = p2 - origin
    origin = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
    dir = sub(p2, origin);
  }

  const medianColor = style.medianColor ?? style.color;
  const extendLeft = Boolean(style.extendLines);
  const segments: LineSegmentGeometry[] = [];
  const bands: PolygonBandGeometry[] = [];

  if (variant !== 'andrews') {
    segments.push({
      kind: 'back-side',
      start: p0,
      end: p1,
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
    });
  }

  // Handle segment p1 -> p2
  segments.push({
    kind: 'handle',
    start: p1,
    end: p2,
    color: medianColor,
    lineWidth: style.lineWidth,
    lineStyle: style.lineStyle,
  });

  // Median ray
  if (variant === 'inside') {
    segments.push({
      kind: 'center-connector',
      start: origin,
      end: p2,
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
    });
    segments.push({
      kind: 'median',
      start: medianPoint,
      end: add(medianPoint, dir),
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
      extendLeft,
      extendRight: true,
    });
  } else {
    segments.push({
      kind: 'median',
      start: origin,
      end: medianPoint,
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
      extendLeft,
      extendRight: true,
    });
  }

  const levels = style.levels ?? TV_PITCHFORK_LEVELS;
  const transparency = style.transparency ?? 80;
  let prevCoeff = 0;

  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const upperStart = add(medianPoint, scale(halfSpan, lvl.coeff));
    const upperEnd = add(upperStart, dir);
    const lowerStart = add(medianPoint, scale(halfSpan, -lvl.coeff));
    const lowerEnd = add(lowerStart, dir);

    if (style.fillBackground !== false) {
      const prevUpper = add(medianPoint, scale(halfSpan, prevCoeff));
      const prevLower = add(medianPoint, scale(halfSpan, -prevCoeff));
      bands.push({
        points: [upperStart, upperEnd, add(prevUpper, dir), prevUpper],
        color: lvl.color,
        transparency,
      });
      bands.push({
        points: [lowerStart, lowerEnd, add(prevLower, dir), prevLower],
        color: lvl.color,
        transparency,
      });
    }
    prevCoeff = lvl.coeff;

    const lw = lvl.lineWidth ?? style.lineWidth;
    const ls = lvl.lineStyle ?? style.lineStyle;
    segments.push({
      kind: 'level-upper',
      start: upperStart,
      end: upperEnd,
      color: lvl.color,
      lineWidth: lw,
      lineStyle: ls,
      extendLeft,
      extendRight: true,
      coeff: lvl.coeff,
    });
    segments.push({
      kind: 'level-lower',
      start: lowerStart,
      end: lowerEnd,
      color: lvl.color,
      lineWidth: lw,
      lineStyle: ls,
      extendLeft,
      extendRight: true,
      coeff: -lvl.coeff,
    });
  }

  return { anchors, segments, bands };
}

function makePitchforkTool(id: ChannelToolId, variant: PitchforkVariant): DrawingToolDefinition {
  return {
    id,
    requiredPoints: 3,
    defaultStyle: PITCHFORK_DEFAULT_STYLE,
    computeGeometry(points, proj) {
      return computePitchforkGeometry(variant, points, proj, PITCHFORK_DEFAULT_STYLE);
    },
    hitTest(px, py, points, proj, tolerance) {
      return hitTestChannelGeometry(px, py, this.computeGeometry(points, proj), tolerance);
    },
    render(ctx, points, proj, style, selected) {
      const merged: DrawingToolStyle = { ...this.defaultStyle, ...style };
      const geom = computePitchforkGeometry(variant, points, proj, merged);
      if (!geom) return;
      renderChannelGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.medianColor ?? merged.color);
    },
  };
}

export const pitchforkTool = makePitchforkTool('pitchfork', 'andrews');
export const schiffPitchforkTool = makePitchforkTool('schiff_pitchfork', 'schiff');
export const schiffPitchforkModifiedTool = makePitchforkTool('schiff_pitchfork_modified', 'modified_schiff');
export const insidePitchforkTool = makePitchforkTool('inside_pitchfork', 'inside');

// ---------------------------------------------------------------------------
// 7. Pitchfan (pitchfan)
// ---------------------------------------------------------------------------

const PITCHFAN_DEFAULT_STYLE: DrawingToolStyle = {
  color: '#F23645',
  medianColor: '#F23645',
  lineWidth: 2,
  lineStyle: 'solid',
  fillBackground: true,
  transparency: 80,
  levels: TV_PITCHFAN_LEVELS,
};

function computePitchfanGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  style: DrawingToolStyle = PITCHFAN_DEFAULT_STYLE,
): ChannelGeometry | null {
  const anchors = projectAll(points, 3, proj);
  if (!anchors) return null;
  const [p0, p1, p2] = anchors;
  const medianPoint: ScreenPoint = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  const halfSpan = scale(sub(p2, p1), 0.5);
  const medianColor = style.medianColor ?? style.color;

  const segments: LineSegmentGeometry[] = [
    {
      kind: 'median',
      start: p0,
      end: medianPoint,
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
      extendRight: true,
    },
    {
      kind: 'handle',
      start: p1,
      end: p2,
      color: medianColor,
      lineWidth: style.lineWidth,
      lineStyle: style.lineStyle,
    },
  ];
  const bands: PolygonBandGeometry[] = [];
  const levels = style.levels ?? TV_PITCHFAN_LEVELS;
  const transparency = style.transparency ?? 80;
  let prevCoeff = 0;

  for (const lvl of levels) {
    if (!lvl.visible || !Number.isFinite(lvl.coeff)) continue;
    const upperTarget = add(medianPoint, scale(halfSpan, lvl.coeff));
    const lowerTarget = add(medianPoint, scale(halfSpan, -lvl.coeff));
    if (style.fillBackground !== false) {
      const prevUpper = add(medianPoint, scale(halfSpan, prevCoeff));
      const prevLower = add(medianPoint, scale(halfSpan, -prevCoeff));
      bands.push({ points: [p0, upperTarget, prevUpper], color: lvl.color, transparency });
      bands.push({ points: [p0, lowerTarget, prevLower], color: lvl.color, transparency });
    }
    prevCoeff = lvl.coeff;

    const lw = lvl.lineWidth ?? style.lineWidth;
    const ls = lvl.lineStyle ?? style.lineStyle;
    segments.push({
      kind: 'fan-upper',
      start: p0,
      end: upperTarget,
      color: lvl.color,
      lineWidth: lw,
      lineStyle: ls,
      extendRight: true,
      coeff: lvl.coeff,
    });
    segments.push({
      kind: 'fan-lower',
      start: p0,
      end: lowerTarget,
      color: lvl.color,
      lineWidth: lw,
      lineStyle: ls,
      extendRight: true,
      coeff: -lvl.coeff,
    });
  }

  return { anchors, segments, bands };
}

export const pitchfanTool: DrawingToolDefinition = {
  id: 'pitchfan',
  requiredPoints: 3,
  defaultStyle: PITCHFAN_DEFAULT_STYLE,
  computeGeometry(points, proj) {
    return computePitchfanGeometry(points, proj, PITCHFAN_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance) {
    return hitTestChannelGeometry(px, py, this.computeGeometry(points, proj), tolerance);
  },
  render(ctx, points, proj, style, selected) {
    const merged: DrawingToolStyle = { ...this.defaultStyle, ...style };
    const geom = computePitchfanGeometry(points, proj, merged);
    if (!geom) return;
    renderChannelGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.medianColor ?? merged.color);
  },
};

// ---------------------------------------------------------------------------
// 8. Regression Trend (regression_trend) — OLS Linear Regression + ±2σ + Pearson r
// ---------------------------------------------------------------------------

const REGRESSION_TREND_DEFAULT_STYLE: DrawingToolStyle = {
  color: 'rgba(41, 98, 255, 0.3)',
  lineWidth: 2,
  lineStyle: 'solid',
  baseLineColor: 'rgba(242, 54, 69, 0.3)',
  upLineColor: 'rgba(41, 98, 255, 0.3)',
  downLineColor: 'rgba(41, 98, 255, 0.3)',
  upperDeviation: 2,
  lowerDeviation: -2,
  useUpperDeviation: true,
  useLowerDeviation: true,
  showPearsons: true,
  extendLines: false,
  fillBackground: true,
  transparency: 70,
  source: 'close',
};

/**
 * Compute Ordinary Least Squares linear regression, population residual std dev (σ),
 * and Pearson correlation coefficient (r) over a series of numeric values.
 */
export function computeOlsRegression(
  values: readonly number[],
  upperDeviation = 2,
  lowerDeviation = -2,
): RegressionStats | null {
  const n = values.length;
  if (n < 2) return null;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(values[i])) return null;
  }

  const meanX = (n - 1) / 2;
  let sumY = 0;
  for (let i = 0; i < n; i++) sumY += values[i];
  const meanY = sumY / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    const dy = values[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;

  let sse = 0;
  for (let i = 0; i < n; i++) {
    const residual = values[i] - (intercept + slope * i);
    sse += residual * residual;
  }
  const stdDev = Math.sqrt(sse / n);
  const denom = Math.sqrt(sxx * syy);
  const rawR = denom > 0 ? sxy / denom : 0;
  const pearsonsR = Math.max(-1, Math.min(1, rawR));

  const startPrice = intercept;
  const endPrice = intercept + slope * (n - 1);
  return {
    slope,
    intercept,
    stdDev,
    pearsonsR,
    sampleCount: n,
    startPrice,
    endPrice,
    upperStartPrice: startPrice + upperDeviation * stdDev,
    upperEndPrice: endPrice + upperDeviation * stdDev,
    lowerStartPrice: startPrice + lowerDeviation * stdDev,
    lowerEndPrice: endPrice + lowerDeviation * stdDev,
  };
}

function computeRegressionGeometry(
  points: readonly DrawingPoint[],
  proj: ChannelToolProjection,
  bars: readonly RegressionBar[] | undefined,
  style: DrawingToolStyle = REGRESSION_TREND_DEFAULT_STYLE,
): ChannelGeometry | null {
  if (points.length < 2) return null;
  const [rawA, rawB] = points;
  if (!Number.isFinite(rawA.timeSec) || !Number.isFinite(rawB.timeSec)) return null;
  const startTime = Math.min(rawA.timeSec, rawB.timeSec);
  const endTime = Math.max(rawA.timeSec, rawB.timeSec);

  const upperDev = style.upperDeviation ?? 2;
  const lowerDev = style.lowerDeviation ?? -2;
  const source = style.source ?? 'close';

  let stats: RegressionStats | null = null;
  let xStartTime = startTime;
  let xEndTime = endTime;

  if (bars && bars.length >= 2) {
    const inRange = bars
      .filter(b => Number.isFinite(b.timeSec) && b.timeSec >= startTime && b.timeSec <= endTime)
      .sort((a, b) => a.timeSec - b.timeSec);
    if (inRange.length >= 2) {
      stats = computeOlsRegression(
        inRange.map(b => b[source]),
        upperDev,
        lowerDev,
      );
      xStartTime = inRange[0].timeSec;
      xEndTime = inRange[inRange.length - 1].timeSec;
    }
  }

  // Fallback when bars are absent or fewer than 2 bars exist in range
  if (!stats) {
    const pStart = rawA.timeSec <= rawB.timeSec ? rawA : rawB;
    const pEnd = rawA.timeSec <= rawB.timeSec ? rawB : rawA;
    if (!Number.isFinite(pStart.price) || !Number.isFinite(pEnd.price)) return null;
    stats = computeOlsRegression([pStart.price, pEnd.price], upperDev, lowerDev);
    if (!stats) return null;
  }

  const x0 = proj.timeToX(xStartTime);
  const x1 = proj.timeToX(xEndTime);
  const yBase0 = proj.priceToY(stats.startPrice);
  const yBase1 = proj.priceToY(stats.endPrice);
  const yUp0 = proj.priceToY(stats.upperStartPrice);
  const yUp1 = proj.priceToY(stats.upperEndPrice);
  const yDown0 = proj.priceToY(stats.lowerStartPrice);
  const yDown1 = proj.priceToY(stats.lowerEndPrice);

  if (
    x0 === null || x1 === null ||
    yBase0 === null || yBase1 === null ||
    yUp0 === null || yUp1 === null ||
    yDown0 === null || yDown1 === null
  ) {
    return null;
  }

  const baseStart: ScreenPoint = { x: x0, y: yBase0 };
  const baseEnd: ScreenPoint = { x: x1, y: yBase1 };
  const upStart: ScreenPoint = { x: x0, y: yUp0 };
  const upEnd: ScreenPoint = { x: x1, y: yUp1 };
  const downStart: ScreenPoint = { x: x0, y: yDown0 };
  const downEnd: ScreenPoint = { x: x1, y: yDown1 };

  if (![baseStart, baseEnd, upStart, upEnd, downStart, downEnd].every(isFinitePoint)) {
    return null;
  }

  const extendRight = Boolean(style.extendLines);
  const baseColor = style.baseLineColor ?? 'rgba(242, 54, 69, 0.3)';
  const upColor = style.upLineColor ?? 'rgba(41, 98, 255, 0.3)';
  const downColor = style.downLineColor ?? 'rgba(41, 98, 255, 0.3)';
  const transparency = style.transparency ?? 70;

  const segments: LineSegmentGeometry[] = [
    {
      kind: 'base',
      start: baseStart,
      end: baseEnd,
      color: baseColor,
      lineWidth: 1,
      lineStyle: 'dashed',
      extendRight,
    },
  ];
  const bands: PolygonBandGeometry[] = [];

  if (style.useUpperDeviation !== false) {
    segments.push({
      kind: 'upper',
      start: upStart,
      end: upEnd,
      color: upColor,
      lineWidth: style.lineWidth,
      lineStyle: 'solid',
      extendRight,
    });
    if (style.fillBackground !== false) {
      bands.push({ points: [baseStart, baseEnd, upEnd, upStart], color: upColor, transparency });
    }
  }

  if (style.useLowerDeviation !== false) {
    segments.push({
      kind: 'lower',
      start: downStart,
      end: downEnd,
      color: downColor,
      lineWidth: style.lineWidth,
      lineStyle: 'solid',
      extendRight,
    });
    if (style.fillBackground !== false) {
      bands.push({ points: [baseStart, baseEnd, downEnd, downStart], color: baseColor, transparency });
    }
  }

  const labels: LabelGeometry[] = style.showPearsons !== false
    ? [{ point: downStart, text: stats.pearsonsR.toFixed(4), color: downColor }]
    : [];

  return {
    anchors: [baseStart, baseEnd],
    segments,
    bands,
    labels,
    regression: stats,
  };
}

export const regressionTrendTool: DrawingToolDefinition = {
  id: 'regression_trend',
  requiredPoints: 2,
  defaultStyle: REGRESSION_TREND_DEFAULT_STYLE,
  computeGeometry(points, proj, bars) {
    return computeRegressionGeometry(points, proj, bars, REGRESSION_TREND_DEFAULT_STYLE);
  },
  hitTest(px, py, points, proj, tolerance, bars) {
    return hitTestChannelGeometry(px, py, this.computeGeometry(points, proj, bars), tolerance);
  },
  render(ctx, points, proj, style, selected, bars) {
    const merged: DrawingToolStyle = { ...this.defaultStyle, ...style };
    const geom = computeRegressionGeometry(points, proj, bars, merged);
    if (!geom) return;
    renderChannelGeometry(ctx, geom, resolveViewport(proj, ctx), selected, merged.upLineColor ?? merged.color);
  },
};

// ---------------------------------------------------------------------------
// Registry Helper for Wave 2 Integration
// ---------------------------------------------------------------------------

export const CHANNEL_DRAWING_TOOLS: Record<ChannelToolId, DrawingToolDefinition> = {
  disjoint_angle: disjointAngleTool,
  flat_bottom: flatBottomTool,
  pitchfork: pitchforkTool,
  schiff_pitchfork: schiffPitchforkTool,
  schiff_pitchfork_modified: schiffPitchforkModifiedTool,
  inside_pitchfork: insidePitchforkTool,
  pitchfan: pitchfanTool,
  regression_trend: regressionTrendTool,
};

export const CHANNEL_TOOL_IDS: readonly ChannelToolId[] = Object.keys(
  CHANNEL_DRAWING_TOOLS,
) as ChannelToolId[];

export function getChannelDrawingTool(id: string): DrawingToolDefinition | undefined {
  return (CHANNEL_DRAWING_TOOLS as Record<string, DrawingToolDefinition | undefined>)[id];
}
