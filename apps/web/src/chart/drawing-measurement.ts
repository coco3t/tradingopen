import type { DrawingPoint } from './DrawingToolbar';
import type { ScreenPoint } from './drawing-interaction';

/** Visual angle changes when the chart scale or viewport changes. */
export function screenAngle(first: ScreenPoint, second: ScreenPoint): number | null {
  const dx = second.x - first.x, dy = second.y - first.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return null;
  return Math.atan2(-dy, dx) * 180 / Math.PI;
}

/** Only count bars when both anchors lie inside the loaded range. */
export function loadedBarDistance(first: number, second: number, barTimes: readonly number[]): number | null {
  if (!Number.isFinite(first) || !Number.isFinite(second) || !barTimes.length || barTimes.some(t => !Number.isFinite(t))) return null;
  const times = [...barTimes].sort((a, b) => a - b);
  if (Math.min(first, second) < times[0] || Math.max(first, second) > times[times.length - 1]) return null;
  const nearest = (value: number) => times.reduce((best, t, i) => Math.abs(t - value) < Math.abs(times[best] - value) ? i : best, 0);
  return Math.abs(nearest(first) - nearest(second));
}

export function infoLineLabel(first: DrawingPoint, second: DrawingPoint, start: ScreenPoint, end: ScreenPoint, barTimes: readonly number[]): string {
  const delta = second.price - first.price;
  const percent = first.price === 0 ? '—' : `${(delta / first.price * 100).toFixed(2)}%`;
  const bars = loadedBarDistance(first.timeSec, second.timeSec, barTimes);
  const angle = screenAngle(start, end);
  return `Δ ${delta.toPrecision(6)} (${percent}) · ${bars === null ? '—' : bars} bars · ${Math.abs(second.timeSec - first.timeSec).toFixed(0)}s · screen ${angle === null ? '—' : angle.toFixed(1) + '°'}`;
}

/** Elapsed seconds are absolute UTC duration, not an exchange-session calendar. */
export function rangeLabel(type: 'date_range' | 'price_range' | 'date_price_range', first: DrawingPoint, second: DrawingPoint, barTimes: readonly number[]): string {
  const parts: string[] = [];
  if (type !== 'date_range') {
    const delta = second.price - first.price;
    const percent = first.price === 0 ? '—' : `${(delta / first.price * 100).toFixed(2)}%`;
    parts.push(`Δ ${delta.toPrecision(6)} (${percent})`);
  }
  if (type !== 'price_range') {
    const bars = loadedBarDistance(first.timeSec, second.timeSec, barTimes);
    parts.push(`${bars === null ? '—' : bars} bars`, `${Math.abs(second.timeSec - first.timeSec).toFixed(0)}s`);
  }
  return parts.join(' · ');
}
