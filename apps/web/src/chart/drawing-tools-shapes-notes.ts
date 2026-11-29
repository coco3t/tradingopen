/**
 * TradingView v29.4.0 Parity — D06 Shapes & Paths + D07 Annotations & Notes.
 *
 * Pure geometry, hit-testing, metadata registry, and HiDPI Canvas2D renderers for:
 * - D06 Shapes & Paths (7):
 *   `arc`, `curve`, `double_curve`, `polyline`, `path`, `brush`, `highlighter`
 * - D07 Annotations & Notes (9):
 *   `text`, `anchored_text`, `note`, `anchored_note`, `callout`, `comment`,
 *   `balloon`, `price_note`, `signpost`
 */

import type { DrawingPoint } from './DrawingToolbar';
import type { DrawingHit, DrawingProjection, ScreenPoint } from './drawing-interaction';

export const SHAPE_TOOL_IDS = [
  'arc',
  'curve',
  'double_curve',
  'polyline',
  'path',
  'brush',
  'highlighter',
] as const;

export const NOTE_TOOL_IDS = [
  'text',
  'anchored_text',
  'note',
  'anchored_note',
  'callout',
  'comment',
  'balloon',
  'price_note',
  'signpost',
] as const;

export const SHAPE_NOTE_TOOL_IDS = [
  ...SHAPE_TOOL_IDS,
  ...NOTE_TOOL_IDS,
] as const;

export type ShapeToolId = (typeof SHAPE_TOOL_IDS)[number];
export type NoteToolId = (typeof NOTE_TOOL_IDS)[number];
export type ShapeNoteToolId = (typeof SHAPE_NOTE_TOOL_IDS)[number];

export interface ShapeNoteViewport {
  x: number;
  y: number;
  width: number;
  height: number;
  dpr?: number;
}

export interface ShapeNoteDrawing {
  id: string;
  type: ShapeNoteToolId;
  points: DrawingPoint[];
  color: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  text?: string;
  locked?: boolean;
  hidden?: boolean;
  /** Optional polygon/curve fill color (defaults derived from TV v29.4 overrides). */
  fillColor?: string;
  /** Whether to fill interior (arc, curve, double_curve, polyline). */
  fillBackground?: boolean;
  /** Whether polyline connects last point back to first. */
  closed?: boolean;
  /** Font size in CSS px (scaled by DPR when rendering). */
  fontSize?: number;
  /** Text color override (TV notes expose this independently from markerColor). */
  textColor?: string;
  bold?: boolean;
  italic?: boolean;
  /** Background color for text/callout/comment/balloon/note boxes. */
  backgroundColor?: string;
  /** Border color for text/callout/comment/balloon/note boxes. */
  borderColor?: string;
  /** Opacity override in [0, 1] (used by highlighter & translucent fills). */
  opacity?: number;
  /** Emoji glyph for `signpost` (TV default: 🙂). */
  emoji?: string;
  /** Screen-percentage anchor [0..1] for `anchored_text` / `anchored_note`. */
  anchorXPercent?: number;
  anchorYPercent?: number;
}

export interface ShapeNoteToolMeta {
  id: ShapeNoteToolId;
  tvId: string;
  category: 'shapes' | 'annotations';
  minPoints: number;
  /** `Infinity` for variable-length multi-point / freehand tools. */
  maxPoints: number;
  isFreehand: boolean;
  isMultiPoint: boolean;
  defaultColor: string;
  defaultFillColor?: string;
  defaultLineWidth: number;
  defaultOpacity: number;
}

export const SHAPE_NOTE_TOOL_REGISTRY: Readonly<Record<ShapeNoteToolId, ShapeNoteToolMeta>> = {
  arc: {
    id: 'arc',
    tvId: 'LineToolArc',
    category: 'shapes',
    minPoints: 3,
    maxPoints: 3,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#e91e63',
    defaultFillColor: 'rgba(233, 30, 99, 0.2)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  curve: {
    id: 'curve',
    tvId: 'LineToolBezierQuadro',
    category: 'shapes',
    minPoints: 2,
    maxPoints: 2,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.2)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  double_curve: {
    id: 'double_curve',
    tvId: 'LineToolBezierCubic',
    category: 'shapes',
    minPoints: 2,
    maxPoints: 2,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#673ab7',
    defaultFillColor: 'rgba(103, 58, 183, 0.2)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  polyline: {
    id: 'polyline',
    tvId: 'LineToolPolyline',
    category: 'shapes',
    minPoints: 2,
    maxPoints: Number.POSITIVE_INFINITY,
    isFreehand: false,
    isMultiPoint: true,
    defaultColor: '#00bcd4',
    defaultFillColor: 'rgba(0, 188, 212, 0.2)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  path: {
    id: 'path',
    tvId: 'LineToolPath',
    category: 'shapes',
    minPoints: 2,
    maxPoints: Number.POSITIVE_INFINITY,
    isFreehand: false,
    isMultiPoint: true,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  brush: {
    id: 'brush',
    tvId: 'LineToolBrush',
    category: 'shapes',
    minPoints: 2,
    maxPoints: Number.POSITIVE_INFINITY,
    isFreehand: true,
    isMultiPoint: true,
    defaultColor: '#00bcd4',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  highlighter: {
    id: 'highlighter',
    tvId: 'LineToolHighlighter',
    category: 'shapes',
    minPoints: 2,
    maxPoints: Number.POSITIVE_INFINITY,
    isFreehand: true,
    isMultiPoint: true,
    defaultColor: '#f23645',
    defaultLineWidth: 20,
    defaultOpacity: 0.35,
  },
  text: {
    id: 'text',
    tvId: 'LineToolText',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#d1d4dc',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  anchored_text: {
    id: 'anchored_text',
    tvId: 'LineToolTextAbsolute',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#d1d4dc',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  note: {
    id: 'note',
    tvId: 'LineToolNote',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.92)',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  anchored_note: {
    id: 'anchored_note',
    tvId: 'LineToolNoteAbsolute',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.92)',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  callout: {
    id: 'callout',
    tvId: 'LineToolCallout',
    category: 'annotations',
    minPoints: 2,
    maxPoints: 2,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#ffffff',
    defaultFillColor: 'rgba(41, 98, 255, 0.85)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  comment: {
    id: 'comment',
    tvId: 'LineToolComment',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#ffffff',
    defaultFillColor: '#2962FF',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  balloon: {
    id: 'balloon',
    tvId: 'LineToolBalloon',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#ffffff',
    defaultFillColor: 'rgba(156, 39, 176, 0.7)',
    defaultLineWidth: 1,
    defaultOpacity: 1,
  },
  price_note: {
    id: 'price_note',
    tvId: 'LineToolPriceLabel',
    category: 'annotations',
    minPoints: 2,
    maxPoints: 2,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.9)',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
  signpost: {
    id: 'signpost',
    tvId: 'LineToolSignpost',
    category: 'annotations',
    minPoints: 1,
    maxPoints: 1,
    isFreehand: false,
    isMultiPoint: false,
    defaultColor: '#2962FF',
    defaultFillColor: '#2962FF',
    defaultLineWidth: 2,
    defaultOpacity: 1,
  },
};

const SHAPE_NOTE_SET = new Set<string>(SHAPE_NOTE_TOOL_IDS);

export function isShapeNoteTool(type: string): type is ShapeNoteToolId {
  return SHAPE_NOTE_SET.has(type);
}

export function shapeNotePointSpec(tool: ShapeNoteToolId): {
  minPoints: number;
  maxPoints: number;
  isFreehand: boolean;
  isMultiPoint: boolean;
} {
  const meta = SHAPE_NOTE_TOOL_REGISTRY[tool];
  return {
    minPoints: meta.minPoints,
    maxPoints: meta.maxPoints,
    isFreehand: meta.isFreehand,
    isMultiPoint: meta.isMultiPoint,
  };
}

// ---------------------------------------------------------------------------
// Pure Geometry Helpers
// ---------------------------------------------------------------------------

const isFiniteNum = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const dist = (a: ScreenPoint, b: ScreenPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

function segmentDist(p: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function projectPoint(p: DrawingPoint, projection: DrawingProjection): ScreenPoint | null {
  const x = projection.timeToX(p.timeSec);
  const y = projection.priceToY(p.price);
  return isFiniteNum(x) && isFiniteNum(y) ? { x, y } : null;
}

function projectAll(
  points: readonly DrawingPoint[],
  projection: DrawingProjection,
): ScreenPoint[] {
  const out: ScreenPoint[] = [];
  for (const p of points) {
    const sp = projectPoint(p, projection);
    if (sp) out.push(sp);
  }
  return out;
}

/** Resolve screen point for screen-percentage anchored tools (`anchored_text`, `anchored_note`). */
export function resolveAnchoredScreenPoint(
  drawing: ShapeNoteDrawing,
  projection: DrawingProjection,
  viewport?: ShapeNoteViewport,
): ScreenPoint | null {
  if (
    viewport &&
    isFiniteNum(drawing.anchorXPercent) &&
    isFiniteNum(drawing.anchorYPercent)
  ) {
    const px = Math.max(0, Math.min(1, drawing.anchorXPercent));
    const py = Math.max(0, Math.min(1, drawing.anchorYPercent));
    return {
      x: viewport.x + px * viewport.width,
      y: viewport.y + py * viewport.height,
    };
  }
  return drawing.points[0] ? projectPoint(drawing.points[0], projection) : null;
}

/**
 * Sample a quadratic Bezier curve (P0 -> control -> P2).
 * If only 2 points are supplied, synthesizes a smooth control point offset perpendicularly.
 */
export function sampleQuadraticBezier(
  p0: ScreenPoint,
  control: ScreenPoint,
  p2: ScreenPoint,
  steps = 32,
): ScreenPoint[] {
  const count = Math.max(4, Math.floor(steps));
  const pts: ScreenPoint[] = new Array(count + 1);
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const u = 1 - t;
    pts[i] = {
      x: u * u * p0.x + 2 * u * t * control.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * control.y + t * t * p2.y,
    };
  }
  return pts;
}

/** Derive default quadratic control point when only 2 anchors exist (curve draft or 2-pt placement). */
export function defaultQuadraticControl(p0: ScreenPoint, p1: ScreenPoint): ScreenPoint {
  const mx = (p0.x + p1.x) * 0.5;
  const my = (p0.y + p1.y) * 0.5;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: mx, y: my };
  // TradingView v29.4 LineToolBezierQuadro offsets its generated control point
  // by 0.3 * half the endpoint vector, i.e. 0.15 of the segment length.
  const bulge = len * 0.15;
  return { x: mx - (dy / len) * bulge, y: my + (dx / len) * bulge };
}

/** Sample a cubic Bezier curve (P0, C1, C2, P3). */
export function sampleCubicBezier(
  p0: ScreenPoint,
  c1: ScreenPoint,
  c2: ScreenPoint,
  p3: ScreenPoint,
  steps = 40,
): ScreenPoint[] {
  const count = Math.max(4, Math.floor(steps));
  const pts: ScreenPoint[] = new Array(count + 1);
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const u = 1 - t;
    const u2 = u * u;
    const t2 = t * t;
    pts[i] = {
      x: u2 * u * p0.x + 3 * u2 * t * c1.x + 3 * u * t2 * c2.x + t2 * t * p3.x,
      y: u2 * u * p0.y + 3 * u2 * t * c1.y + 3 * u * t2 * c2.y + t2 * t * p3.y,
    };
  }
  return pts;
}

/** Generate the two screen-space controls used by the two-click Double Curve tool. */
export function defaultCubicControlPoints(
  start: ScreenPoint,
  end: ScreenPoint,
): [ScreenPoint, ScreenPoint] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const normal = length === 0 ? { x: 0, y: 0 } : { x: -dy / length * length * 0.15, y: dx / length * length * 0.15 };
  return [
    { x: start.x + dx / 3 + normal.x, y: start.y + dy / 3 + normal.y },
    { x: start.x + dx * 2 / 3 - normal.x, y: start.y + dy * 2 / 3 - normal.y },
  ];
}

/**
 * Compute quadratic control point so that the curve passes through `mid` at t = 0.5:
 * B(0.5) = 0.25*P0 + 0.5*C + 0.25*P2 = mid  =>  C = 2*mid - 0.5*(P0 + P2).
 * Used by TradingView `LineToolArc` (3 points: start, end, arc apex).
 */
export function computeArcControlPoint(
  start: ScreenPoint,
  end: ScreenPoint,
  apex: ScreenPoint,
): ScreenPoint {
  return {
    x: 2 * apex.x - 0.5 * (start.x + end.x),
    y: 2 * apex.y - 0.5 * (start.y + end.y),
  };
}

/** Ramer-Douglas-Peucker simplification for freehand brush/highlighter strokes. */
export function simplifyFreehandPoints(
  points: readonly ScreenPoint[],
  epsilon = 1.5,
): ScreenPoint[] {
  if (points.length <= 2 || epsilon <= 0) return points.slice();
  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = segmentDist(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyFreehandPoints(points.slice(0, index + 1), epsilon);
    const right = simplifyFreehandPoints(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function pointInPolygon(p: ScreenPoint, poly: readonly ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polylineDistance(
  p: ScreenPoint,
  pts: readonly ScreenPoint[],
  closed = false,
): number {
  if (pts.length === 0) return Number.POSITIVE_INFINITY;
  if (pts.length === 1) return dist(p, pts[0]);
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segmentDist(p, pts[i], pts[i + 1]);
    if (d < min) min = d;
  }
  if (closed && pts.length >= 3) {
    const d = segmentDist(p, pts[pts.length - 1], pts[0]);
    if (d < min) min = d;
  }
  return min;
}

interface TextBoxLayout {
  left: number;
  top: number;
  width: number;
  height: number;
  lines: string[];
  fontSize: number;
  paddingX: number;
  paddingY: number;
}

function measureTextBox(
  anchor: ScreenPoint,
  text: string,
  fontSizeCss: number,
  dpr: number,
  align: 'left-top' | 'center-above' | 'center' = 'left-top',
): TextBoxLayout {
  const fontSize = Math.max(10, fontSizeCss) * dpr;
  const paddingX = 8 * dpr;
  const paddingY = 5 * dpr;
  const lines = (text || 'Text').split('\n');
  const maxChars = lines.reduce((m, l) => Math.max(m, l.length), 1);
  const estCharW = fontSize * 0.6;
  const width = Math.max(48 * dpr, maxChars * estCharW + paddingX * 2);
  const lineH = fontSize * 1.3;
  const height = Math.max(24 * dpr, lines.length * lineH + paddingY * 2);
  let left = anchor.x;
  let top = anchor.y;
  if (align === 'center-above') {
    left = anchor.x - width * 0.5;
    top = anchor.y - height - 10 * dpr;
  } else if (align === 'center') {
    left = anchor.x - width * 0.5;
    top = anchor.y - height * 0.5;
  }
  return { left, top, width, height, lines, fontSize, paddingX, paddingY };
}

function hitBox(p: ScreenPoint, box: { left: number; top: number; width: number; height: number }, tol: number): boolean {
  return (
    p.x >= box.left - tol &&
    p.x <= box.left + box.width + tol &&
    p.y >= box.top - tol &&
    p.y <= box.top + box.height + tol
  );
}

// ---------------------------------------------------------------------------
// Hit Testing
// ---------------------------------------------------------------------------

export function hitTestShapeNoteDrawing(
  drawing: ShapeNoteDrawing,
  point: ScreenPoint,
  projection: DrawingProjection,
  tolerance: number,
  viewport?: ShapeNoteViewport,
  markerScale = 1,
): DrawingHit | null {
  if (drawing.hidden || !isFiniteNum(point.x) || !isFiniteNum(point.y) || !isFiniteNum(tolerance) || tolerance < 0) {
    return null;
  }
  const dpr = viewport?.dpr ?? markerScale;
  const isAnchored = drawing.type === 'anchored_text' || drawing.type === 'anchored_note';
  const screenPts = isAnchored
    ? (() => {
        const sp = resolveAnchoredScreenPoint(drawing, projection, viewport);
        return sp ? [sp] : [];
      })()
    : projectAll(drawing.points, projection);

  if (screenPts.length === 0) return null;

  // Check editable anchor handles first (unless freehand brush/highlighter with many points or locked).
  const isFreehand = drawing.type === 'brush' || drawing.type === 'highlighter';
  if (!drawing.locked && !isFreehand) {
    for (let i = 0; i < screenPts.length; i++) {
      if (dist(point, screenPts[i]) <= tolerance) {
        return { id: drawing.id, part: 'anchor', anchorIndex: i };
      }
    }
  }

  let hit = false;
  switch (drawing.type) {
    case 'arc': {
      if (screenPts.length >= 2) {
        const [p0, p1, p2] = screenPts;
        const ctrl = p2 ? computeArcControlPoint(p0, p1, p2) : defaultQuadraticControl(p0, p1);
        const sampled = sampleQuadraticBezier(p0, ctrl, p1, 32);
        hit =
          polylineDistance(point, sampled, false) <= tolerance ||
          segmentDist(point, p0, p1) <= tolerance ||
          (drawing.fillBackground !== false && pointInPolygon(point, sampled));
      }
      break;
    }
    case 'curve': {
      if (screenPts.length >= 2) {
        const p0 = screenPts[0];
        const p2 = screenPts.length >= 3 ? screenPts[2] : screenPts[1];
        const ctrl = screenPts.length >= 3 ? screenPts[1] : defaultQuadraticControl(p0, p2);
        const sampled = sampleQuadraticBezier(p0, ctrl, p2, 32);
        hit =
          polylineDistance(point, sampled, false) <= tolerance ||
          (Boolean(drawing.fillBackground) && pointInPolygon(point, sampled));
      }
      break;
    }
    case 'double_curve': {
      if (screenPts.length >= 2) {
        const [p0, p3] = [screenPts[0], screenPts[screenPts.length - 1]];
        const [c1, c2] = screenPts.length >= 4
          ? [screenPts[1], screenPts[2]]
          : defaultCubicControlPoints(p0, p3);
        const sampled = sampleCubicBezier(p0, c1, c2, p3, 40);
        hit =
          polylineDistance(point, sampled, false) <= tolerance ||
          (Boolean(drawing.fillBackground) && pointInPolygon(point, sampled));
      } else if (screenPts.length >= 2) {
        hit = polylineDistance(point, screenPts, false) <= tolerance;
      }
      break;
    }
    case 'polyline': {
      const closed = Boolean(drawing.closed);
      hit =
        polylineDistance(point, screenPts, closed) <= tolerance ||
        (closed && drawing.fillBackground !== false && screenPts.length >= 3 && pointInPolygon(point, screenPts));
      break;
    }
    case 'path': {
      hit = polylineDistance(point, screenPts, false) <= tolerance;
      break;
    }
    case 'brush': {
      const lw = (drawing.lineWidth ?? SHAPE_NOTE_TOOL_REGISTRY.brush.defaultLineWidth) * dpr * 0.5;
      hit = polylineDistance(point, screenPts, false) <= tolerance + lw;
      break;
    }
    case 'highlighter': {
      const lw = (drawing.lineWidth ?? SHAPE_NOTE_TOOL_REGISTRY.highlighter.defaultLineWidth) * dpr * 0.5;
      hit = polylineDistance(point, screenPts, false) <= tolerance + lw;
      break;
    }
    case 'text':
    case 'anchored_text': {
      const box = measureTextBox(screenPts[0], drawing.text ?? 'Text', drawing.fontSize ?? 14, dpr, 'left-top');
      hit = hitBox(point, box, tolerance);
      break;
    }
    case 'note':
    case 'anchored_note': {
      const anchor = screenPts[0];
      const pinHit = dist(point, anchor) <= 10 * dpr + tolerance;
      const box = measureTextBox(
        { x: anchor.x + 14 * dpr, y: anchor.y - 12 * dpr },
        drawing.text ?? 'Note',
        drawing.fontSize ?? 12,
        dpr,
        'left-top',
      );
      hit = pinHit || hitBox(point, box, tolerance);
      break;
    }
    case 'callout': {
      const tip = screenPts[0];
      const boxAnchor = screenPts[1] ?? { x: tip.x + 60 * dpr, y: tip.y - 40 * dpr };
      const box = measureTextBox(boxAnchor, drawing.text ?? 'Callout', drawing.fontSize ?? 13, dpr, 'center');
      hit =
        hitBox(point, box, tolerance) ||
        segmentDist(point, tip, { x: box.left + box.width * 0.5, y: box.top + box.height * 0.5 }) <= tolerance;
      break;
    }
    case 'comment':
    case 'balloon': {
      const box = measureTextBox(screenPts[0], drawing.text ?? (drawing.type === 'balloon' ? 'Balloon' : 'Comment'), drawing.fontSize ?? 14, dpr, 'center-above');
      hit = hitBox(point, box, tolerance) || dist(point, screenPts[0]) <= 8 * dpr + tolerance;
      break;
    }
    case 'price_note': {
      const p0 = screenPts[0];
      const p1 = screenPts[1] ?? { x: p0.x + 56 * dpr, y: p0.y - 28 * dpr };
      const label = drawing.text
        ? `${formatCompactPrice(drawing.points[0]?.price ?? 0)} ${drawing.text}`
        : formatCompactPrice(drawing.points[0]?.price ?? 0);
      const box = measureTextBox(p1, label, drawing.fontSize ?? 12, dpr, 'left-top');
      hit =
        dist(point, p0) <= 6 * dpr + tolerance ||
        segmentDist(point, p0, p1) <= tolerance ||
        hitBox(point, box, tolerance);
      break;
    }
    case 'signpost': {
      const anchor = screenPts[0];
      const poleTop = { x: anchor.x, y: anchor.y - 24 * dpr };
      const label = `${drawing.emoji ?? '🙂'}${drawing.text ? ' ' + drawing.text : ''}`;
      const box = measureTextBox(poleTop, label, drawing.fontSize ?? 12, dpr, 'center-above');
      hit =
        segmentDist(point, anchor, poleTop) <= tolerance ||
        hitBox(point, box, tolerance);
      break;
    }
  }

  return hit ? { id: drawing.id, part: 'body' } : null;
}

// ---------------------------------------------------------------------------
// Canvas2D Renderer
// ---------------------------------------------------------------------------

export interface ShapeNoteRenderOptions {
  selected?: boolean;
  isDraft?: boolean;
  theme?: 'dark' | 'light';
}

function applyLineStyle(
  ctx: CanvasRenderingContext2D,
  style: ShapeNoteDrawing['lineStyle'],
  dpr: number,
): void {
  if (style === 'dashed') ctx.setLineDash([6 * dpr, 4 * dpr]);
  else if (style === 'dotted') ctx.setLineDash([2 * dpr, 3 * dpr]);
  else ctx.setLineDash([]);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: ScreenPoint,
  to: ScreenPoint,
  size: number,
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(angle - Math.PI / 6), to.y - size * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(angle + Math.PI / 6), to.y - size * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

function drawAnchorHandles(
  ctx: CanvasRenderingContext2D,
  pts: readonly ScreenPoint[],
  color: string,
  dpr: number,
): void {
  ctx.save();
  ctx.setLineDash([]);
  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

function formatCompactPrice(price: number): string {
  if (!Number.isFinite(price)) return '0';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(5);
}

function drawBoxText(
  ctx: CanvasRenderingContext2D,
  box: TextBoxLayout,
  color: string,
  bold?: boolean,
  italic?: boolean,
): void {
  ctx.fillStyle = color;
  ctx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '500 '}${box.fontSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const lineH = box.fontSize * 1.3;
  for (let i = 0; i < box.lines.length; i++) {
    ctx.fillText(box.lines[i], box.left + box.paddingX, box.top + box.paddingY + i * lineH);
  }
}

export function renderShapeNoteDrawing(
  ctx: CanvasRenderingContext2D,
  drawing: ShapeNoteDrawing,
  projection: DrawingProjection,
  viewport: ShapeNoteViewport,
  options: ShapeNoteRenderOptions = {},
): boolean {
  if (drawing.hidden) return false;
  const meta = SHAPE_NOTE_TOOL_REGISTRY[drawing.type];
  if (!meta) return false;

  const dpr = viewport.dpr ?? 1;
  const isAnchored = drawing.type === 'anchored_text' || drawing.type === 'anchored_note';
  const screenPts = isAnchored
    ? (() => {
        const sp = resolveAnchoredScreenPoint(drawing, projection, viewport);
        return sp ? [sp] : [];
      })()
    : projectAll(drawing.points, projection);

  if (screenPts.length === 0) return false;

  const strokeColor = drawing.color || meta.defaultColor;
  const lineWidth = (drawing.lineWidth ?? meta.defaultLineWidth) * dpr;
  const fillColor = drawing.fillColor ?? meta.defaultFillColor ?? 'rgba(41, 98, 255, 0.18)';

  ctx.save();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = strokeColor;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  applyLineStyle(ctx, drawing.lineStyle, dpr);

  switch (drawing.type) {
    case 'arc': {
      if (screenPts.length >= 2) {
        const [p0, p1, p2] = screenPts;
        const ctrl = p2 ? computeArcControlPoint(p0, p1, p2) : defaultQuadraticControl(p0, p1);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, p1.x, p1.y);
        if (drawing.fillBackground !== false) {
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
        ctx.stroke();
      }
      break;
    }
    case 'curve': {
      if (screenPts.length >= 2) {
        const p0 = screenPts[0];
        const p2 = screenPts.length >= 3 ? screenPts[2] : screenPts[1];
        const ctrl = screenPts.length >= 3 ? screenPts[1] : defaultQuadraticControl(p0, p2);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, p2.x, p2.y);
        if (drawing.fillBackground) {
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
        ctx.stroke();
      }
      break;
    }
    case 'double_curve': {
      if (screenPts.length >= 2) {
        const [p0, p3] = [screenPts[0], screenPts[screenPts.length - 1]];
        const [c1, c2] = screenPts.length >= 4
          ? [screenPts[1], screenPts[2]]
          : defaultCubicControlPoints(p0, p3);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
        if (drawing.fillBackground) {
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
        ctx.stroke();
        if (options.selected || options.isDraft) {
          ctx.save();
          ctx.setLineDash([3 * dpr, 3 * dpr]);
          ctx.lineWidth = 1 * dpr;
          ctx.globalAlpha = 0.65;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(c1.x, c1.y);
          ctx.moveTo(p3.x, p3.y);
          ctx.lineTo(c2.x, c2.y);
          ctx.stroke();
          ctx.restore();
        }
      } else if (screenPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        ctx.stroke();
      }
      break;
    }
    case 'polyline': {
      if (screenPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        if (drawing.closed) {
          ctx.closePath();
          if (drawing.fillBackground !== false) {
            ctx.fillStyle = fillColor;
            ctx.fill();
          }
        }
        ctx.stroke();
      }
      break;
    }
    case 'path': {
      if (screenPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        ctx.stroke();
        drawArrowhead(ctx, screenPts[screenPts.length - 2], screenPts[screenPts.length - 1], 10 * dpr);
      }
      break;
    }
    case 'brush':
    case 'highlighter': {
      if (screenPts.length >= 2) {
        ctx.globalAlpha = drawing.opacity ?? meta.defaultOpacity;
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length - 1; i++) {
          const midX = (screenPts[i].x + screenPts[i + 1].x) * 0.5;
          const midY = (screenPts[i].y + screenPts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(screenPts[i].x, screenPts[i].y, midX, midY);
        }
        const last = screenPts[screenPts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      break;
    }
    case 'text':
    case 'anchored_text': {
      const box = measureTextBox(screenPts[0], drawing.text ?? 'Text', drawing.fontSize ?? 14, dpr, 'left-top');
      if (drawing.backgroundColor) {
        drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 4 * dpr);
        ctx.fillStyle = drawing.backgroundColor;
        ctx.fill();
      }
      if (drawing.borderColor) {
        drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 4 * dpr);
        ctx.strokeStyle = drawing.borderColor;
        ctx.lineWidth = 1 * dpr;
        ctx.stroke();
      }
      drawBoxText(ctx, box, drawing.textColor ?? strokeColor, drawing.bold, drawing.italic);
      break;
    }
    case 'note':
    case 'anchored_note': {
      const anchor = screenPts[0];
      // Pin badge
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 7 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = drawing.backgroundColor ?? meta.defaultFillColor ?? '#2962FF';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();

      const box = measureTextBox(
        { x: anchor.x + 14 * dpr, y: anchor.y - 12 * dpr },
        drawing.text ?? 'Note',
        drawing.fontSize ?? 12,
        dpr,
        'left-top',
      );
      drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 5 * dpr);
      ctx.fillStyle = drawing.backgroundColor ?? 'rgba(30, 34, 45, 0.92)';
      ctx.fill();
      ctx.strokeStyle = drawing.borderColor ?? strokeColor;
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();
      drawBoxText(ctx, box, drawing.textColor ?? '#ffffff', drawing.bold, drawing.italic);
      break;
    }
    case 'callout': {
      const tip = screenPts[0];
      const boxAnchor = screenPts[1] ?? { x: tip.x + 60 * dpr, y: tip.y - 40 * dpr };
      const box = measureTextBox(boxAnchor, drawing.text ?? 'Callout', drawing.fontSize ?? 13, dpr, 'center');
      const cx = box.left + box.width * 0.5;
      const cy = box.top + box.height * 0.5;
      const bg = drawing.backgroundColor ?? meta.defaultFillColor ?? 'rgba(41, 98, 255, 0.85)';

      // Pointer triangle from box center toward tip
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(cx - 6 * dpr, cy);
      ctx.lineTo(cx + 6 * dpr, cy);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();

      drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 5 * dpr);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = drawing.borderColor ?? '#2962FF';
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      drawBoxText(ctx, box, drawing.textColor ?? drawing.color ?? '#ffffff', drawing.bold, drawing.italic);
      break;
    }
    case 'comment':
    case 'balloon': {
      const anchor = screenPts[0];
      const isBalloon = drawing.type === 'balloon';
      const box = measureTextBox(
        anchor,
        drawing.text ?? (isBalloon ? 'Balloon' : 'Comment'),
        drawing.fontSize ?? (isBalloon ? 14 : 15),
        dpr,
        'center-above',
      );
      const bg = drawing.backgroundColor ?? meta.defaultFillColor ?? '#2962FF';
      const radius = isBalloon ? box.height * 0.45 : 6 * dpr;
      drawRoundedRect(ctx, box.left, box.top, box.width, box.height, radius);
      ctx.fillStyle = bg;
      ctx.fill();
      if (drawing.borderColor) {
        ctx.strokeStyle = drawing.borderColor;
        ctx.lineWidth = 1 * dpr;
        ctx.stroke();
      }
      // Tail down to anchor
      ctx.beginPath();
      ctx.moveTo(anchor.x - 5 * dpr, box.top + box.height);
      ctx.lineTo(anchor.x, anchor.y);
      ctx.lineTo(anchor.x + 5 * dpr, box.top + box.height);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();

      drawBoxText(ctx, box, drawing.textColor ?? drawing.color ?? '#ffffff', drawing.bold, drawing.italic);
      break;
    }
    case 'price_note': {
      const p0 = screenPts[0];
      const p1 = screenPts[1] ?? { x: p0.x + 56 * dpr, y: p0.y - 28 * dpr };
      // Connector line + anchor dot
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 4 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = strokeColor;
      ctx.fill();

      const priceText = formatCompactPrice(drawing.points[0]?.price ?? 0);
      const label = drawing.text ? `${priceText}  ${drawing.text}` : priceText;
      const box = measureTextBox(p1, label, drawing.fontSize ?? 12, dpr, 'left-top');
      drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 4 * dpr);
      ctx.fillStyle = drawing.backgroundColor ?? meta.defaultFillColor ?? 'rgba(41, 98, 255, 0.9)';
      ctx.fill();
      drawBoxText(ctx, box, drawing.textColor ?? '#ffffff', drawing.bold, drawing.italic);
      break;
    }
    case 'signpost': {
      const anchor = screenPts[0];
      const poleTop = { x: anchor.x, y: anchor.y - 24 * dpr };
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(poleTop.x, poleTop.y);
      ctx.stroke();

      const label = `${drawing.emoji ?? '🙂'}${drawing.text ? ' ' + drawing.text : ''}`;
      const box = measureTextBox(poleTop, label, drawing.fontSize ?? 12, dpr, 'center-above');
      drawRoundedRect(ctx, box.left, box.top, box.width, box.height, 5 * dpr);
      ctx.fillStyle = drawing.backgroundColor ?? meta.defaultFillColor ?? '#2962FF';
      ctx.fill();
      drawBoxText(ctx, box, drawing.textColor ?? '#ffffff', drawing.bold, drawing.italic);
      break;
    }
  }

  if ((options.selected || options.isDraft) && !meta.isFreehand) {
    drawAnchorHandles(ctx, screenPts, strokeColor, dpr);
  }

  ctx.restore();
  return true;
}
