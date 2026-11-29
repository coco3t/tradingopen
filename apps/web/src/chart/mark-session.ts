/** Independent, injectable mark handling. Times and request ranges are Unix seconds. */
export type MarkId = string | number;
export type MarkColor = 'red' | 'green' | 'blue' | 'yellow' | { border: string; background: string };
export interface BarMark {
  id: MarkId; time: number; color: MarkColor; text: string; label: string;
  labelFontColor: string; minSize: number; borderWidth?: number; hoveredBorderWidth?: number;
  imageUrl?: string; showLabelWhenImageLoaded?: boolean;
}
export interface TimescaleMark {
  id: MarkId; time: number; color: string; label: string; tooltip: string[];
  labelFontColor?: string; shape?: 'circle' | 'earningUp' | 'earningDown' | 'earning';
  imageUrl?: string; showLabelWhenImageLoaded?: boolean;
}
export type MarkChannel = 'bar' | 'timescale';
export interface MarkRequest<S> { symbolInfo: S; from: number; to: number; resolution: string; }
export interface MarkProvider<S> {
  getMarks?: (symbol: S, from: number, to: number, callback: (marks: BarMark[]) => void, resolution: string) => void;
  getTimescaleMarks?: (symbol: S, from: number, to: number, callback: (marks: TimescaleMark[]) => void, resolution: string) => void;
}
export interface MarkCapabilities { supports_marks?: boolean; supports_timescale_marks?: boolean; }

const validId = (id: unknown): id is MarkId => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
const common = (mark: { id: MarkId; time: number }, from: number, to: number) =>
  mark && validId(mark.id) && Number.isFinite(mark.time) && mark.time >= from && mark.time <= to;

/** Filter bad anchors without coercing IDs or changing provider-owned objects. */
export function normalizeBarMarks(marks: readonly BarMark[], from: number, to: number, barTimes: ReadonlySet<number>): BarMark[] {
  const counts = new Map<number, number>();
  return marks.filter(mark => {
    if (!common(mark, from, to) || !barTimes.has(mark.time)) return false;
    const count = counts.get(mark.time) ?? 0;
    if (count >= 10) return false;
    counts.set(mark.time, count + 1);
    return true;
  });
}
export function normalizeTimescaleMarks(marks: readonly TimescaleMark[], from: number, to: number): TimescaleMark[] {
  return marks.filter(mark => common(mark, from, to));
}

/** Each request supersedes only the same channel; cancel/dispose invalidates pending callbacks. */
export class MarkSession<S> {
  private generation: Record<MarkChannel, number> = { bar: 0, timescale: 0 };
  private disposed = false;
  constructor(private readonly provider: MarkProvider<S>, private readonly capabilities: MarkCapabilities) {}
  cancel(channel?: MarkChannel): void {
    if (!channel || channel === 'bar') this.generation.bar++;
    if (!channel || channel === 'timescale') this.generation.timescale++;
  }
  dispose(): void { this.cancel(); this.disposed = true; }
  requestBar(request: MarkRequest<S>, barTimes: ReadonlySet<number>, onData: (marks: BarMark[]) => void, onError?: (error: unknown) => void): void {
    this.request('bar', request, onData, onError, marks => normalizeBarMarks(marks, request.from, request.to, barTimes));
  }
  requestTimescale(request: MarkRequest<S>, onData: (marks: TimescaleMark[]) => void, onError?: (error: unknown) => void): void {
    this.request('timescale', request, onData, onError, marks => normalizeTimescaleMarks(marks, request.from, request.to));
  }
  private request<T extends BarMark | TimescaleMark>(channel: MarkChannel, request: MarkRequest<S>, onData: (marks: T[]) => void, onError: ((error: unknown) => void) | undefined, normalize: (marks: T[]) => T[]): void {
    const token = ++this.generation[channel];
    const active = () => !this.disposed && this.generation[channel] === token;
    const method = channel === 'bar' ? this.provider.getMarks : this.provider.getTimescaleMarks;
    const supported = channel === 'bar' ? this.capabilities.supports_marks : this.capabilities.supports_timescale_marks;
    if (!active() || !supported || !method) return;
    if (!Number.isFinite(request.from) || !Number.isFinite(request.to) || request.from > request.to || !request.resolution) {
      onError?.(new Error('Invalid mark request')); return;
    }
    let settled = false;
    try {
      // The two provider functions have the same invocation shape; the channel fixes T.
      (method as (s: S, from: number, to: number, callback: (marks: T[]) => void, resolution: string) => void).call(this.provider, request.symbolInfo, request.from, request.to, marks => {
        if (settled || !active()) return;
        settled = true;
        if (!Array.isArray(marks)) { onError?.(new Error('Invalid mark response')); return; }
        onData(normalize(marks));
      }, request.resolution);
    } catch (error) {
      if (settled) throw error;
      if (active()) { settled = true; onError?.(error); }
    }
  }
}

export interface PositionedMark<T extends { id: MarkId; time: number }> {
  mark: T; x: number; y: number; radius: number; priority: number;
}
/** Coordinates are supplied by the caller so pane and time-axis transforms remain independent. */
export function positionMarks<T extends { id: MarkId; time: number }>(marks: readonly T[], project: (mark: T) => { x: number; y: number; radius: number; priority?: number } | null): PositionedMark<T>[] {
  const result: PositionedMark<T>[] = [];
  for (const mark of marks) {
    const p = project(mark);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.radius) || p.radius < 0 || (p.priority !== undefined && !Number.isFinite(p.priority))) continue;
    result.push({ mark, x: p.x, y: p.y, radius: p.radius, priority: p.priority ?? 0 });
  }
  return result;
}
/** Highest priority wins; later marks win ties, matching paint order. */
export function hitMark<T extends { id: MarkId; time: number }>(marks: readonly PositionedMark<T>[], x: number, y: number): PositionedMark<T> | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let selected: PositionedMark<T> | null = null;
  for (const item of marks) {
    if (Math.hypot(x - item.x, y - item.y) <= item.radius && (!selected || item.priority >= selected.priority)) selected = item;
  }
  return selected;
}
export function clickMark<T extends { id: MarkId; time: number }>(marks: readonly PositionedMark<T>[], x: number, y: number, onClick: (id: MarkId) => void): boolean {
  const selected = hitMark(marks, x, y);
  if (!selected) return false;
  onClick(selected.mark.id);
  return true;
}

