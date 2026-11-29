/**
 * Screen geometry for the two-anchor Fibonacci Speed Resistance Fan.
 *
 * The bundled reference draws horizontal price levels and vertical bar-index levels,
 * plus rays from point 0 toward the opposite anchor's x/y boundary. Price and bar-index
 * projection stay with the caller so this module can remain a pure geometry layer.
 */
export interface FanPoint { x: number; y: number }
export interface FanRect { left: number; top: number; right: number; bottom: number }
export interface FanLevel {
  index: number;
  coefficient: number;
  coordinate: number;
  color: string;
  visible?: boolean;
}
export type FanSegmentKind = 'horizontal-fan' | 'vertical-fan' | 'horizontal-grid' | 'vertical-grid';
export interface FanSegment { kind: FanSegmentKind; level: number; start: FanPoint; end: FanPoint }
export interface FanBand { level: number; color: string; points: FanPoint[] }
export interface FibFanGeometry { segments: FanSegment[]; bands: FanBand[] }

/** Public override defaults from charting_library.d.ts. */
export const FIB_SPEED_RESISTANCE_FAN_LEVELS = [
  { coefficient: 0, color: '#808080' },
  { coefficient: 0.25, color: '#FF9800' },
  { coefficient: 0.382, color: '#00bcd4' },
  { coefficient: 0.5, color: '#4caf50' },
  { coefficient: 0.618, color: '#089981' },
  { coefficient: 0.75, color: '#2962FF' },
  { coefficient: 1, color: '#808080' },
] as const;

export interface FanDrawingPoint { timeSec: number; price: number }
export interface FanProjection {
  timeToX(timeSec: number): number | null;
  priceToY(price: number): number | null;
  timeToBarIndex?(timeSec: number): number | null;
  barIndexToX?(index: number): number | null;
}

/** Project all seven source price and bar-index levels through the caller's chart scales. */
export function projectFibFanLevels(
  points: [FanDrawingPoint, FanDrawingPoint],
  projection: FanProjection,
  reverse: boolean,
): { anchors: [FanPoint, FanPoint]; horizontal: FanLevel[]; vertical: FanLevel[] } | null {
  const anchors = points.map(point => ({ x: projection.timeToX(point.timeSec), y: projection.priceToY(point.price) }));
  if (anchors.some(point => point.x === null || point.y === null || !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
  const screenAnchors: [FanPoint, FanPoint] = anchors as [FanPoint, FanPoint];
  const firstIndex = projection.timeToBarIndex?.(points[0].timeSec) ?? null;
  const secondIndex = projection.timeToBarIndex?.(points[1].timeSec) ?? null;
  const horizontal = FIB_SPEED_RESISTANCE_FAN_LEVELS.flatMap((level, index) => {
    const price = fibFanPriceLevel(points[0].price, points[1].price, level.coefficient, reverse);
    const coordinate = price === null ? null : projection.priceToY(price);
    return coordinate === null || !Number.isFinite(coordinate) ? [] : [{ index: index + 1, coefficient: level.coefficient, coordinate, color: level.color }];
  });
  const vertical = FIB_SPEED_RESISTANCE_FAN_LEVELS.flatMap((level, index) => {
    let coordinate: number | null;
    if (firstIndex !== null && secondIndex !== null && projection.barIndexToX) {
      const barIndex = fibFanBarIndex(firstIndex, secondIndex, level.coefficient, reverse);
      coordinate = barIndex === null ? null : projection.barIndexToX(barIndex);
    } else {
      // Fallback for consumers without bar-index projection: interpolate the projected x
      // coordinates. This is only exact for a linear/uniform time scale.
      const base = reverse ? screenAnchors[0].x : screenAnchors[1].x;
      const span = reverse ? screenAnchors[1].x - screenAnchors[0].x : screenAnchors[0].x - screenAnchors[1].x;
      coordinate = base + level.coefficient * span;
    }
    return coordinate === null || !Number.isFinite(coordinate) ? [] : [{ index: index + 1, coefficient: level.coefficient, coordinate, color: level.color }];
  });
  return { anchors: screenAnchors, horizontal, vertical };
}

/** Resolve a price level before the caller applies its possibly nonlinear price scale. */
export function fibFanPriceLevel(first: number, second: number, coefficient: number, reverse: boolean): number | null {
  if (![first, second, coefficient].every(Number.isFinite)) return null;
  const base = reverse ? first : second;
  const span = reverse ? second - first : first - second;
  const value = base + coefficient * span;
  return Number.isFinite(value) ? value : null;
}

/** Resolve a rounded source bar index; ties follow JavaScript Math.round. */
export function fibFanBarIndex(first: number, second: number, coefficient: number, reverse: boolean): number | null {
  if (![first, second, coefficient].every(Number.isFinite)) return null;
  const base = reverse ? first : second;
  const span = reverse ? second - first : first - second;
  const value = base + coefficient * span;
  if (!Number.isFinite(value)) return null;
  return Math.floor(value + 0.5);
}

/** Create clipped fan rays, axis grid segments, and filled wedges between adjacent levels. */
export function buildFibFanGeometry(
  anchors: [FanPoint, FanPoint],
  horizontalLevels: readonly FanLevel[],
  verticalLevels: readonly FanLevel[],
  viewport: FanRect,
): FibFanGeometry {
  if (!validRect(viewport) || !anchors.every(validPoint)) return { segments: [], bands: [] };
  const [first, second] = anchors;
  const segments: FanSegment[] = [];
  const horizontal = horizontalLevels.filter(validLevel).sort((a, b) => a.index - b.index);
  const vertical = verticalLevels.filter(validLevel).sort((a, b) => a.index - b.index);

  for (const level of horizontal) {
    const grid = clipSegment({ x: Math.min(first.x, second.x), y: level.coordinate }, { x: Math.max(first.x, second.x), y: level.coordinate }, viewport);
    if (grid) segments.push({ kind: 'horizontal-grid', level: level.index, ...grid });
    const ray = clipRay(first, { x: second.x, y: level.coordinate }, viewport);
    if (ray) segments.push({ kind: 'horizontal-fan', level: level.index, ...ray });
  }
  for (const level of vertical) {
    const grid = clipSegment({ x: level.coordinate, y: Math.min(first.y, second.y) }, { x: level.coordinate, y: Math.max(first.y, second.y) }, viewport);
    if (grid) segments.push({ kind: 'vertical-grid', level: level.index, ...grid });
    const ray = clipRay(first, { x: level.coordinate, y: second.y }, viewport);
    if (ray) segments.push({ kind: 'vertical-fan', level: level.index, ...ray });
  }

  const bands: FanBand[] = [];
  for (let index = 1; index < horizontal.length; index++) {
    const previous = { x: second.x, y: horizontal[index - 1].coordinate };
    const current = { x: second.x, y: horizontal[index].coordinate };
    const points = clipWedge(first, previous, current, viewport);
    if (points.length >= 3) bands.push({ level: horizontal[index].index, color: horizontal[index].color, points });
  }
  for (let index = 1; index < vertical.length; index++) {
    const previous = { x: vertical[index - 1].coordinate, y: second.y };
    const current = { x: vertical[index].coordinate, y: second.y };
    const points = clipWedge(first, previous, current, viewport);
    if (points.length >= 3) bands.push({ level: vertical[index].index, color: vertical[index].color, points });
  }
  return { segments, bands };
}

/** Hit-test un-clipped grid segments and forward fan rays in screen pixels. */
export function hitTestFibFan(
  point: FanPoint,
  anchors: [FanPoint, FanPoint],
  horizontalLevels: readonly FanLevel[],
  verticalLevels: readonly FanLevel[],
  tolerance: number,
): FanSegment | null {
  if (!validPoint(point) || !anchors.every(validPoint) || !Number.isFinite(tolerance) || tolerance < 0) return null;
  const [first, second] = anchors;
  const candidates: FanSegment[] = [];
  for (const level of horizontalLevels.filter(validLevel)) {
    candidates.push({ kind: 'horizontal-grid', level: level.index,
      start: { x: Math.min(first.x, second.x), y: level.coordinate }, end: { x: Math.max(first.x, second.x), y: level.coordinate } });
    candidates.push({ kind: 'horizontal-fan', level: level.index,
      start: first, end: { x: second.x, y: level.coordinate } });
  }
  for (const level of verticalLevels.filter(validLevel)) {
    candidates.push({ kind: 'vertical-grid', level: level.index,
      start: { x: level.coordinate, y: Math.min(first.y, second.y) }, end: { x: level.coordinate, y: Math.max(first.y, second.y) } });
    candidates.push({ kind: 'vertical-fan', level: level.index,
      start: first, end: { x: level.coordinate, y: second.y } });
  }
  let closest: FanSegment | null = null;
  let closestDistance = Infinity;
  for (const segment of candidates) {
    const ray = segment.kind === 'horizontal-fan' || segment.kind === 'vertical-fan';
    const distance = distanceToSegment(point, segment.start, segment.end, ray);
    if (distance <= tolerance && distance < closestDistance) {
      closest = segment;
      closestDistance = distance;
    }
  }
  return closest;
}

function validPoint(point: FanPoint): boolean { return Number.isFinite(point.x) && Number.isFinite(point.y); }
function validRect(rect: FanRect): boolean {
  return [rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
    && rect.left <= rect.right && rect.top <= rect.bottom;
}
function validLevel(level: FanLevel): boolean {
  return level.visible !== false && Number.isFinite(level.coefficient) && Number.isFinite(level.coordinate);
}
function cross(a: FanPoint, b: FanPoint): number { return a.x * b.y - a.y * b.x; }
function subtract(a: FanPoint, b: FanPoint): FanPoint { return { x: a.x - b.x, y: a.y - b.y }; }
function distanceToSegment(point: FanPoint, start: FanPoint, end: FanPoint, ray: boolean): number {
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  if (!length) return Math.hypot(point.x - start.x, point.y - start.y);
  const projected = ((point.x - start.x) * dx + (point.y - start.y) * dy) / length;
  const t = ray ? Math.max(0, projected) : Math.max(0, Math.min(1, projected));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}
function clipSegment(start: FanPoint, end: FanPoint, rect: FanRect): { start: FanPoint; end: FanPoint } | null {
  const dx = end.x - start.x, dy = end.y - start.y;
  let low = 0, high = 1;
  for (const [p, q] of [[-dx, start.x - rect.left], [dx, rect.right - start.x], [-dy, start.y - rect.top], [dy, rect.bottom - start.y]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const ratio = q / p;
    if (p < 0) low = Math.max(low, ratio); else high = Math.min(high, ratio);
    if (low > high) return null;
  }
  return { start: { x: start.x + low * dx, y: start.y + low * dy }, end: { x: start.x + high * dx, y: start.y + high * dy } };
}
function clipRay(start: FanPoint, through: FanPoint, rect: FanRect): { start: FanPoint; end: FanPoint } | null {
  const dx = through.x - start.x, dy = through.y - start.y;
  if (dx === 0 && dy === 0) return null;
  let low = 0, high = Infinity;
  for (const [origin, delta, min, max] of [[start.x, dx, rect.left, rect.right], [start.y, dy, rect.top, rect.bottom]] as const) {
    if (delta === 0) { if (origin < min || origin > max) return null; continue; }
    let a = (min - origin) / delta, b = (max - origin) / delta;
    if (a > b) [a, b] = [b, a];
    low = Math.max(low, a); high = Math.min(high, b);
    if (low > high) return null;
  }
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < 0) return null;
  return { start: { x: start.x + low * dx, y: start.y + low * dy }, end: { x: start.x + high * dx, y: start.y + high * dy } };
}
function clipWedge(origin: FanPoint, firstThrough: FanPoint, secondThrough: FanPoint, rect: FanRect): FanPoint[] {
  const firstDirection = subtract(firstThrough, origin), secondDirection = subtract(secondThrough, origin);
  const orientation = cross(firstDirection, secondDirection);
  if (!orientation) return [];
  const sign = Math.sign(orientation);
  let polygon: FanPoint[] = [
    { x: rect.left, y: rect.top }, { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom }, { x: rect.left, y: rect.bottom },
  ];
  polygon = clipHalfPlane(polygon, origin, firstDirection, sign);
  return clipHalfPlane(polygon, origin, secondDirection, -sign);
}
function clipHalfPlane(polygon: FanPoint[], origin: FanPoint, direction: FanPoint, sign: number): FanPoint[] {
  const result: FanPoint[] = [];
  if (!polygon.length) return result;
  const side = (point: FanPoint) => sign * cross(direction, subtract(point, origin));
  let previous = polygon[polygon.length - 1], previousSide = side(previous);
  for (const current of polygon) {
    const currentSide = side(current);
    if ((currentSide >= 0) !== (previousSide >= 0)) {
      const ratio = previousSide / (previousSide - currentSide);
      result.push({ x: previous.x + (current.x - previous.x) * ratio, y: previous.y + (current.y - previous.y) * ratio });
    }
    if (currentSide >= 0) result.push(current);
    previous = current; previousSide = currentSide;
  }
  return result;
}
