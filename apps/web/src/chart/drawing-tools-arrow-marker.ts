import type { DrawingPoint } from './DrawingToolbar';
import type { DrawingProjection, ScreenPoint } from './drawing-interaction';

export const ARROW_MARKER_DEFAULT_COLOR = '#1E53E5';

export interface ArrowMarkerViewport { dpr?: number }

function projectPoints(points: readonly DrawingPoint[], projection: DrawingProjection): ScreenPoint[] {
  const projected: ScreenPoint[] = [];
  for (const point of points) {
    const x = projection.timeToX(point.timeSec);
    const y = projection.priceToY(point.price);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return [];
    projected.push({ x, y });
  }
  return projected;
}

/** Filled arrow body geometry; dimensions follow the published Arrow Marker renderer proportions. */
export function arrowMarkerPolygon(start: ScreenPoint, end: ScreenPoint, dpr = 1): ScreenPoint[] | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  let length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length === 0) return null;

  const ux = dx / length;
  const uy = dy / length;
  const minimumLength = 22 * dpr;
  let tail = start;
  if (length < minimumLength) {
    tail = { x: end.x - ux * minimumLength, y: end.y - uy * minimumLength };
    length = minimumLength;
  }

  const headLength = Math.min(Math.max(18 * dpr, length * 0.25), 106 * dpr, length * 0.9);
  const shaftHalfWidth = Math.max(1, Math.min(5, Math.round(0.02 * length))) * dpr * 0.5;
  const headHalfWidth = headLength * 1.22 * 0.25;
  const nx = -uy;
  const ny = ux;
  const base = { x: end.x - ux * headLength, y: end.y - uy * headLength };
  const offset = (point: ScreenPoint, amount: number): ScreenPoint => ({ x: point.x + nx * amount, y: point.y + ny * amount });

  return [
    offset(tail, shaftHalfWidth),
    offset(base, shaftHalfWidth),
    offset(base, headHalfWidth),
    end,
    offset(base, -headHalfWidth),
    offset(base, -shaftHalfWidth),
    offset(tail, -shaftHalfWidth),
  ];
}

function distanceToSegment(point: ScreenPoint, start: ScreenPoint, end: ScreenPoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length2));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function insidePolygon(point: ScreenPoint, polygon: readonly ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function hitTestArrowMarker(
  point: ScreenPoint,
  points: readonly DrawingPoint[],
  projection: DrawingProjection,
  tolerance: number,
  dpr = 1,
): boolean {
  if (points.length < 2 || !Number.isFinite(tolerance) || tolerance < 0) return false;
  const [start, end] = projectPoints(points.slice(0, 2), projection);
  if (!start || !end) return false;
  const polygon = arrowMarkerPolygon(start, end, dpr);
  if (!polygon) return false;
  if (insidePolygon(point, polygon)) return true;
  return polygon.some((vertex, index) => distanceToSegment(point, vertex, polygon[(index + 1) % polygon.length]) <= tolerance);
}

export function renderArrowMarker(
  ctx: CanvasRenderingContext2D,
  points: readonly DrawingPoint[],
  projection: DrawingProjection,
  color = ARROW_MARKER_DEFAULT_COLOR,
  viewport: ArrowMarkerViewport = {},
): boolean {
  if (points.length < 2) return false;
  const [start, end] = projectPoints(points.slice(0, 2), projection);
  if (!start || !end) return false;
  const polygon = arrowMarkerPolygon(start, end, viewport.dpr ?? 1);
  if (!polygon) return false;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(polygon[0].x, polygon[0].y);
  for (let i = 1; i < polygon.length; i++) ctx.lineTo(polygon[i].x, polygon[i].y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  return true;
}
