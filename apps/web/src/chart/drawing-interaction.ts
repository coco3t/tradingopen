import type { ChartDrawing, DrawingPoint, DrawingTool } from './DrawingToolbar';
import { getToolRequiredPoints, hitTestRegisteredDrawing, type RegisteredHitTestOptions } from './drawing-registry';
import { hitTestFibFan, projectFibFanLevels } from './fib-speed-resistance-fan';
import { hitTestFlagMark } from './drawing-tools-flag-mark';

export interface ScreenPoint { x: number; y: number }
export interface DrawingProjection {
  timeToX(timeSec: number): number | null;
  priceToY(price: number): number | null;
  xToTime(x: number): number | null;
  yToPrice(y: number): number | null;
  /** Optional exact time-scale index projection for fan vertical levels. */
  timeToBarIndex?(timeSec: number): number | null;
  barIndexToX?(index: number): number | null;
}
export type EditableDrawing = ChartDrawing & { locked?: boolean; hidden?: boolean };
export interface DrawingHit { id: string; part: 'body' | 'anchor'; anchorIndex?: number }

/** Price label dimensions are an approximation; the source bundle confirms its single anchor, not its placement. */
export const PRICE_LABEL_SIZE = { width: 112, height: 24, offsetY: 7 } as const;
export function priceLabelBounds(anchor: ScreenPoint, scale = 1) {
  const width = PRICE_LABEL_SIZE.width * scale, height = PRICE_LABEL_SIZE.height * scale;
  return { left: anchor.x - width / 2, top: anchor.y - height - PRICE_LABEL_SIZE.offsetY * scale, width, height };
}

// Approximation in projected screen coordinates, not a verified TradingView scale.
export const GANN_FAN_RATIOS = [1 / 8, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 8] as const;
export function gannFanDirection(first: ScreenPoint, second: ScreenPoint, ratio: number): ScreenPoint {
  return { x: second.x - first.x, y: (second.y - first.y) * ratio };
}

/** Number of clicks required to place a drawing. */
export function drawingPointCount(tool: Exclude<DrawingTool, 'cursor' | 'eraser'>): number {
  return getToolRequiredPoints(tool);
}

/** Project the third point onto the baseline normal. This screen-space approximation changes with zoom. */
export function rotatedRectangleCorners(first: ScreenPoint, second: ScreenPoint, third: ScreenPoint): ScreenPoint[] | null {
  const dx = second.x - first.x, dy = second.y - first.y;
  const length2 = dx * dx + dy * dy;
  if (!Number.isFinite(length2) || length2 === 0) return null;
  const factor = ((third.x - first.x) * -dy + (third.y - first.y) * dx) / length2;
  const offset = { x: -dy * factor, y: dx * factor };
  return [first, second, { x: second.x + offset.x, y: second.y + offset.y }, { x: first.x + offset.x, y: first.y + offset.y }];
}

/** The third anchor is the start of the parallel copy of the baseline. */
export function parallelChannelEnd(first: ScreenPoint, second: ScreenPoint, third: ScreenPoint): ScreenPoint {
  return { x: third.x + second.x - first.x, y: third.y + second.y - first.y };
}

export const FIB_CIRCLE_LEVELS = [
  { ratio: 0.236, color: '#F23645' }, { ratio: 0.382, color: '#FF9800' },
  { ratio: 0.5, color: '#089981' }, { ratio: 0.618, color: '#4caf50' },
  { ratio: 0.786, color: '#00bcd4' }, { ratio: 1, color: '#808080' },
  { ratio: 1.618, color: '#2962FF' }, { ratio: 2.618, color: '#e91e63' },
  { ratio: 3.618, color: '#2962FF' }, { ratio: 4.236, color: '#e91e63' },
  { ratio: 4.618, color: '#F23645' },
] as const;

/** Screen-coordinate approximation: level 1 passes through the second anchor. */
export function fibCircleRadii(first: ScreenPoint, second: ScreenPoint) {
  const dx = Math.abs(second.x - first.x), dy = Math.abs(second.y - first.y);
  return dx && dy ? { rx: dx * Math.SQRT2, ry: dy * Math.SQRT2 } : { rx: dx, ry: dy };
}

// The Rust chart's horizontal position is affine in displayed bar index, including
// projections beyond the loaded range; time differences are not used here.
export const FIB_TIME_LEVELS = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89] as const;
export function fibTimeX(firstX: number, secondX: number, ratio: number): number {
  return firstX + (secondX - firstX) * ratio;
}

// Visible default coefficients and colours from TradingView's public override reference.
export const TREND_FIB_LEVELS = [
  { ratio: 0, color: '#808080' }, { ratio: 0.236, color: '#F23645' },
  { ratio: 0.382, color: '#FF9800' }, { ratio: 0.5, color: '#4caf50' },
  { ratio: 0.618, color: '#089981' }, { ratio: 0.786, color: '#00bcd4' },
  { ratio: 1, color: '#808080' }, { ratio: 1.618, color: '#2962FF' },
  { ratio: 2.618, color: '#F23645' }, { ratio: 3.618, color: '#9c27b0' },
  { ratio: 4.236, color: '#e91e63' },
] as const;
export function trendFibPrice(first: number, second: number, third: number, ratio: number): number {
  return third + (second - first) * ratio;
}
export function trendFibBounds(first: ScreenPoint, second: ScreenPoint, third: ScreenPoint, scale = 1) {
  const left = Math.min(first.x, second.x, third.x);
  return { left, right: Math.max(first.x, second.x, third.x, left + 120 * scale) };
}

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const valid = (n: number | null): n is number => n !== null && Number.isFinite(n);
const distance = (a: ScreenPoint, b: ScreenPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function segmentDistance(p: ScreenPoint, a: ScreenPoint, b: ScreenPoint, mode: 'segment' | 'ray' | 'line' = 'segment'): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (!length2) return distance(p, a);
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
  const along = mode === 'line' ? t : mode === 'ray' ? Math.max(0, t) : Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + along * dx, y: a.y + along * dy });
}
function project(p: DrawingPoint, projection: DrawingProjection): ScreenPoint | null {
  const x = projection.timeToX(p.timeSec), y = projection.priceToY(p.price);
  return valid(x) && valid(y) ? { x, y } : null;
}

/** Coordinates and tolerance are physical pixels; callers should scale CSS-pixel tolerance by DPR. */
export function hitTestDrawings(
  drawings: readonly EditableDrawing[],
  point: ScreenPoint,
  projection: DrawingProjection,
  tolerance: number,
  markerScale = 1,
  options?: RegisteredHitTestOptions,
): DrawingHit | null {
  if (!valid(point.x) || !valid(point.y) || !valid(tolerance) || tolerance < 0) return null;
  for (let i = drawings.length - 1; i >= 0; i--) {
    const drawing = drawings[i];
    if (drawing.hidden) continue;
    if (!drawing.locked) {
      for (let a = 0; a < drawing.points.length; a++) {
        const sp = project(drawing.points[a], projection);
        if (sp && distance(point, sp) <= tolerance) {
          return { id: drawing.id, part: 'anchor', anchorIndex: a };
        }
      }
    }
    const first = drawing.points[0] && project(drawing.points[0], projection);
    if (!first) {
      // Allow screen-anchored tools (anchored_text / anchored_note) without price/time projection
      const registeredHit = hitTestRegisteredDrawing(drawing, point, projection, tolerance, {
        ...options,
        markerScale,
      });
      if (registeredHit) return registeredHit;
      continue;
    }
    const second = drawing.points[1] && project(drawing.points[1], projection);
    const third = drawing.points[2] && project(drawing.points[2], projection);
    const fourth = drawing.points[3] && project(drawing.points[3], projection);
    let hit = false;
    switch (drawing.type) {
      case 'text_note':
        hit = point.x >= first.x - tolerance && point.x <= first.x + 180 * markerScale + tolerance &&
          point.y >= first.y - tolerance && point.y <= first.y + 80 * markerScale + tolerance;
        break;
      case 'price_label': {
        const bounds = priceLabelBounds(first, markerScale);
        const left = bounds.left, right = bounds.left + bounds.width;
        const baseY = first.y - PRICE_LABEL_SIZE.offsetY * markerScale;
        const triangleInside = point.y >= baseY - tolerance && point.y <= first.y + tolerance &&
          Math.abs(point.x - first.x) <= 5 * markerScale * Math.max(0, (first.y - point.y) / (first.y - baseY)) + tolerance;
        hit = point.x >= left - tolerance && point.x <= right + tolerance &&
          point.y >= bounds.top - tolerance && point.y <= bounds.top + bounds.height + tolerance ||
          triangleInside;
        break;
      }
      case 'dot': hit = distance(point, first) <= 5 * markerScale + tolerance; break;
      case 'gannbox_fan':
        if (second && first.x !== second.x && first.y !== second.y) {
          hit = GANN_FAN_RATIOS.some(ratio => {
            const direction = gannFanDirection(first, second, ratio);
            return segmentDistance(point, first, { x: first.x + direction.x, y: first.y + direction.y }, 'ray') <= tolerance;
          });
        }
        break;
      case 'fib_speed_resist_fan':
        if (second && drawing.points[1]) {
          const levels = projectFibFanLevels(
            [drawing.points[0], drawing.points[1]],
            projection,
            drawing.reverse ?? false,
          );
          hit = !!levels && hitTestFibFan(point, levels.anchors, levels.horizontal, levels.vertical, tolerance) !== null;
        }
        break;
      case 'hline': hit = Math.abs(point.y - first.y) <= tolerance; break;
      case 'horizontal_ray': hit = point.x >= first.x - tolerance && Math.abs(point.y - first.y) <= tolerance; break;
      case 'vline': hit = Math.abs(point.x - first.x) <= tolerance; break;
      case 'cross_line': hit = Math.abs(point.x - first.x) <= tolerance || Math.abs(point.y - first.y) <= tolerance; break;
      case 'arrow_up':
      case 'arrow_down': {
        const sign = drawing.type === 'arrow_up' ? 1 : -1;
        const tail = { x: first.x, y: first.y + sign * 16 * markerScale };
        hit = segmentDistance(point, first, tail) <= tolerance ||
          segmentDistance(point, first, { x: first.x - 6 * markerScale, y: first.y + sign * 6 * markerScale }) <= tolerance ||
          segmentDistance(point, first, { x: first.x + 6 * markerScale, y: first.y + sign * 6 * markerScale }) <= tolerance;
        break;
      }
      case 'arrow_left':
      case 'arrow_right': {
        const sign = drawing.type === 'arrow_left' ? 1 : -1;
        hit = segmentDistance(point, first, { x: first.x + sign * 16 * markerScale, y: first.y }) <= tolerance ||
          segmentDistance(point, first, { x: first.x + sign * 6 * markerScale, y: first.y - 6 * markerScale }) <= tolerance ||
          segmentDistance(point, first, { x: first.x + sign * 6 * markerScale, y: first.y + 6 * markerScale }) <= tolerance;
        break;
      }
      case 'flag': {
        hit = hitTestFlagMark(point, first, tolerance, markerScale);
        break;
      }
      case 'fib_circles':
        if (second) {
          const { rx, ry } = fibCircleRadii(first, second);
          const inner = FIB_CIRCLE_LEVELS[0].ratio, outer = FIB_CIRCLE_LEVELS[FIB_CIRCLE_LEVELS.length - 1].ratio;
          hit = segmentDistance(point, first, second) <= tolerance;
          if (!rx || !ry) {
            hit ||= segmentDistance(point, { x: first.x - rx * outer, y: first.y - ry * outer }, { x: first.x + rx * outer, y: first.y + ry * outer }) <= tolerance;
          } else {
            const r = Math.hypot((point.x - first.x) / rx, (point.y - first.y) / ry);
            hit ||= r >= inner && r <= outer;
            // Match the tolerance near the inner and outer ellipse borders in physical pixels.
            for (const ratio of [inner, outer]) {
              let previous = { x: first.x + rx * ratio, y: first.y };
              for (let step = 1; step <= 128 && !hit; step++) {
                const angle = step * Math.PI * 2 / 128;
                const current = { x: first.x + rx * ratio * Math.cos(angle), y: first.y + ry * ratio * Math.sin(angle) };
                hit = segmentDistance(point, previous, current) <= tolerance;
                previous = current;
              }
            }
          }
        }
        break;
      case 'fib_timezone':
        hit = !!second && (segmentDistance(point, first, second) <= tolerance ||
          FIB_TIME_LEVELS.some(level => Math.abs(point.x - fibTimeX(first.x, second.x, level)) <= tolerance));
        break;
      case 'fib_trend_ext':
        if (second && third) {
          const { left, right } = trendFibBounds(first, second, third, markerScale);
          const ys = TREND_FIB_LEVELS.map(({ ratio }) => projection.priceToY(trendFibPrice(drawing.points[0].price, drawing.points[1].price, drawing.points[2].price, ratio)));
          const insideX = point.x >= left - tolerance && point.x <= right + tolerance;
          const onLevel = ys.some(y => valid(y) && Math.abs(point.y - y) <= tolerance);
          const inBand = ys.some((y, index) => {
            const next = ys[index + 1];
            return valid(y) && valid(next ?? null) && point.y >= Math.min(y, next!) - tolerance && point.y <= Math.max(y, next!) + tolerance;
          });
          hit = segmentDistance(point, first, second) <= tolerance || segmentDistance(point, second, third) <= tolerance ||
            (insideX && (onLevel || inBand));
        }
        break;
      case 'parallel_channel':
        if (second && third) {
          const end = parallelChannelEnd(first, second, third);
          hit = segmentDistance(point, first, second) <= tolerance || segmentDistance(point, third, end) <= tolerance;
        }
        break;
      case 'rotated_rectangle':
        if (second && third) {
          const corners = rotatedRectangleCorners(first, second, third);
          hit = !!corners && corners.some((corner, index) => segmentDistance(point, corner, corners[(index + 1) % 4]) <= tolerance);
        }
        break;
      case 'abcd_pattern':
        hit = !!second && !!third && !!fourth && (segmentDistance(point, first, second) <= tolerance || segmentDistance(point, second, third) <= tolerance || segmentDistance(point, third, fourth) <= tolerance);
        break;
      case 'triangle':
        hit = !!second && !!third && (segmentDistance(point, first, second) <= tolerance || segmentDistance(point, second, third) <= tolerance || segmentDistance(point, third, first) <= tolerance);
        break;
      case 'ellipse':
        if (second) {
          const cx = (first.x + second.x) / 2, cy = (first.y + second.y) / 2;
          const rx = Math.abs(second.x - first.x) / 2, ry = Math.abs(second.y - first.y) / 2;
          if (!rx || !ry) hit = segmentDistance(point, first, second) <= tolerance;
          else {
            let previous = { x: cx + rx, y: cy };
            for (let step = 1; step <= 128 && !hit; step++) {
              const angle = step * Math.PI * 2 / 128;
              const current = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
              hit = segmentDistance(point, previous, current) <= tolerance;
              previous = current;
            }
          }
        }
        break;
      case 'arrow':
        if (second) {
          const angle = Math.atan2(second.y - first.y, second.x - first.x);
          const headPoint = (offset: number) => ({ x: second.x - 10 * Math.cos(angle + offset), y: second.y - 10 * Math.sin(angle + offset) });
          hit = segmentDistance(point, first, second) <= tolerance || (distance(first, second) > 0 && (segmentDistance(point, second, headPoint(-Math.PI / 6)) <= tolerance || segmentDistance(point, second, headPoint(Math.PI / 6)) <= tolerance));
        }
        break;
      case 'info_line':
      case 'trend_angle':
      case 'trendline': hit = !!second && segmentDistance(point, first, second) <= tolerance; break;
      case 'ray':
        if (second) {
          const dx = second.x - first.x;
          const dy = second.y - first.y;
          if (Math.abs(dx) <= 0.5) {
            // The renderer switches to a vertical extension for near-vertical rays.
            // Their rendered x coordinate stays within |dx| of the first anchor.
            const rayY = dy >= 0 ? Math.max(point.y, first.y) : Math.min(point.y, first.y);
            hit = point.y === rayY && Math.abs(point.x - first.x) <= tolerance + Math.abs(dx);
          } else {
            hit = segmentDistance(point, first, second, 'ray') <= tolerance;
          }
        }
        break;
      case 'extended': hit = !!second && segmentDistance(point, first, second, 'line') <= tolerance; break;
      case 'circle': hit = !!second && Math.abs(distance(point, first) - distance(first, second)) <= tolerance; break;
      case 'rect':
      case 'measure':
      case 'date_range':
      case 'price_range':
      case 'date_price_range':
        hit = !!second && point.x >= Math.min(first.x, second.x) - tolerance && point.x <= Math.max(first.x, second.x) + tolerance && point.y >= Math.min(first.y, second.y) - tolerance && point.y <= Math.max(first.y, second.y) + tolerance;
        break;
      case 'fib':
        if (second) {
          const left = Math.min(first.x, second.x), right = Math.max(first.x, second.x, left + 120);
          const fillTop = Math.min(first.y, second.y), fillBottom = Math.max(first.y, second.y);
          const insideFilledBands = point.x >= left - tolerance && point.x <= right + tolerance &&
            point.y >= fillTop - tolerance && point.y <= fillBottom + tolerance;
          hit = segmentDistance(point, first, second) <= tolerance || insideFilledBands || FIB_LEVELS.some((ratio) => {
            const price = drawing.points[1].price - (drawing.points[1].price - drawing.points[0].price) * ratio;
            const y = projection.priceToY(price);
            return valid(y) && point.x >= left - tolerance && point.x <= right + tolerance && Math.abs(point.y - y) <= tolerance;
          });
        }
        break;
      default: {
        const registeredHit = hitTestRegisteredDrawing(drawing, point, projection, tolerance, {
          ...options,
          markerScale,
        });
        if (registeredHit) return registeredHit;
        break;
      }
    }
    if (hit) return { id: drawing.id, part: 'body' };
  }
  return null;
}

/** Translate from the original drawing on every move, avoiding cumulative rounding drift. */
export function moveDrawing<T extends EditableDrawing>(drawing: T, hit: DrawingHit, delta: ScreenPoint, projection: DrawingProjection): T {
  if (drawing.locked || drawing.id !== hit.id || !valid(delta.x) || !valid(delta.y)) return drawing;
  if (hit.part === 'anchor' && (hit.anchorIndex === undefined || hit.anchorIndex < 0 || hit.anchorIndex >= drawing.points.length)) return drawing;
  // Infinite horizontal/vertical lines only have one meaningful screen axis.
  // Ignore movement along the axis that does not affect their rendered geometry.
  const moveDelta = drawing.type === 'hline' ? { x: 0, y: delta.y }
    : drawing.type === 'vline' ? { x: delta.x, y: 0 }
      : delta;
  if (moveDelta.x === 0 && moveDelta.y === 0) return drawing;
  const points = drawing.points.map((point, index) => {
    if (hit.part === 'anchor' && index !== hit.anchorIndex) return point;
    const screen = project(point, projection);
    if (!screen) return null;
    const timeSec = projection.xToTime(screen.x + moveDelta.x), price = projection.yToPrice(screen.y + moveDelta.y);
    return valid(timeSec) && valid(price) ? { timeSec, price } : null;
  });
  if (points.some((point) => point === null)) return drawing;
  if (drawing.type === 'fib_timezone' && points[0] && points[1] && points[0].timeSec === points[1].timeSec) return drawing;
  if (drawing.type === 'gannbox_fan' && points[0] && points[1] && (points[0].timeSec === points[1].timeSec || points[0].price === points[1].price)) return drawing;
  if ((drawing.type === 'parallel_channel' || drawing.type === 'rotated_rectangle') && points[0] && points[1] && points[0].timeSec === points[1].timeSec && points[0].price === points[1].price) return drawing;
  return { ...drawing, points: points as DrawingPoint[] };
}

export interface DrawingHistory<T extends EditableDrawing = EditableDrawing> {
  past: T[][];
  present: T[];
  future: T[][];
}
function copy<T extends EditableDrawing>(drawings: readonly T[]): T[] {
  return drawings.map((drawing) => ({ ...drawing, points: drawing.points.map((point) => ({ ...point })) }));
}
export function createDrawingHistory<T extends EditableDrawing>(drawings: readonly T[] = []): DrawingHistory<T> {
  return { past: [], present: copy(drawings), future: [] };
}
/** Commit on pointer-up, not every pointer-move. New edits discard the redo branch. */
export function commitDrawings<T extends EditableDrawing>(history: DrawingHistory<T>, drawings: readonly T[]): DrawingHistory<T> {
  if (JSON.stringify(history.present) === JSON.stringify(drawings)) return history;
  return { past: [...history.past, copy(history.present)], present: copy(drawings), future: [] };
}
/** Clone a drawing with a caller-provided unique ID and keep the new copy editable. */
export function cloneDrawing<T extends EditableDrawing>(history: DrawingHistory<T>, drawingId: string, newDrawingId: string): DrawingHistory<T> {
  if (!newDrawingId || history.present.some((drawing) => drawing.id === newDrawingId)) return history;
  const source = history.present.find((drawing) => drawing.id === drawingId);
  if (!source) return history;
  const clone = {
    ...source,
    id: newDrawingId,
    locked: false,
    hidden: false,
    points: source.points.map((point) => ({ ...point })),
  } as T;
  return commitDrawings(history, [...history.present, clone]);
}
export function undoDrawings<T extends EditableDrawing>(history: DrawingHistory<T>): DrawingHistory<T> {
  if (!history.past.length) return history;
  return { past: history.past.slice(0, -1), present: copy(history.past[history.past.length - 1]), future: [copy(history.present), ...history.future] };
}
export function redoDrawings<T extends EditableDrawing>(history: DrawingHistory<T>): DrawingHistory<T> {
  if (!history.future.length) return history;
  return { past: [...history.past, copy(history.present)], present: copy(history.future[0]), future: history.future.slice(1) };
}
export function deleteDrawings<T extends EditableDrawing>(history: DrawingHistory<T>, ids: ReadonlySet<string>): DrawingHistory<T> {
  return commitDrawings(history, history.present.filter((drawing) => !ids.has(drawing.id) || drawing.locked));
}

/** Resolve a click only when both ends hit the same unlocked, visible topmost drawing. */
export function eraserClickTarget(
  drawings: readonly EditableDrawing[], start: ScreenPoint, end: ScreenPoint, projection: DrawingProjection, dpr: number,
): string | null {
  if (!Number.isFinite(dpr) || dpr <= 0 || distance(start, end) > 6 * dpr) return null;
  const first = hitTestDrawings(drawings, start, projection, 8 * dpr, dpr);
  const last = hitTestDrawings(drawings, end, projection, 8 * dpr, dpr);
  if (!first || first.id !== last?.id) return null;
  const drawing = drawings.find(item => item.id === first.id);
  return drawing && !drawing.locked && !drawing.hidden ? drawing.id : null;
}
