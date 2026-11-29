import type { BarMark, MarkChannel, MarkId, TimescaleMark } from './mark-session';

/** All geometry, clipping and pointer coordinates use CSS pixels. Times use Unix seconds. */
export interface MarkRect { x: number; y: number; width: number; height: number }
export interface CanvasMark<T extends BarMark | TimescaleMark> {
  channel: MarkChannel; mark: T; x: number; y: number; radius: number; priority: number;
}
export interface MarkLayoutOptions<T extends BarMark | TimescaleMark> {
  /** Must be the effective provider capability; absent provider means false. */
  enabled: boolean;
  clip: MarkRect;
  project: (mark: T) => { x: number; y: number } | null;
  priority?: (mark: T) => number;
  /** Radius for time-scale marks, or minimum radius for bar marks. */
  radius?: number;
  gap?: number;
}
const finiteRect = (r: MarkRect) => Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width > 0 && r.height > 0;
const positive = (n: number | undefined, fallback: number) => n !== undefined && Number.isFinite(n) && n > 0 ? n : fallback;

/** Suppress overlaps deterministically: higher priority wins, then later input wins. */
function layout<T extends BarMark | TimescaleMark>(channel: MarkChannel, marks: readonly T[], options: MarkLayoutOptions<T>): CanvasMark<T>[] {
  if (!options.enabled || !finiteRect(options.clip)) return [];
  const radius = positive(options.radius, channel === 'bar' ? 8 : 7);
  const gap = options.gap !== undefined && Number.isFinite(options.gap) && options.gap >= 0 ? options.gap : 2;
  const candidates: Array<CanvasMark<T> & { order: number }> = [];
  marks.forEach((mark, order) => {
    const p = options.project(mark);
    const priority = options.priority?.(mark) ?? 0;
    const size = channel === 'bar' ? (mark as BarMark).minSize : 0;
    const r = Math.max(radius, typeof size === 'number' && Number.isFinite(size) && size > 0 ? size / 2 : 0);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(priority)) return;
    const clip = options.clip;
    // Only fully visible marks are interactive; no invisible clipped hit area.
    if (p.x - r < clip.x || p.x + r > clip.x + clip.width || p.y - r < clip.y || p.y + r > clip.y + clip.height) return;
    candidates.push({ channel, mark, x: p.x, y: p.y, radius: r, priority, order });
  });
  candidates.sort((a, b) => b.priority - a.priority || b.order - a.order);
  const chosen: typeof candidates = [];
  for (const item of candidates) {
    if (chosen.some(other => Math.hypot(item.x - other.x, item.y - other.y) < item.radius + other.radius + gap)) continue;
    chosen.push(item);
  }
  return chosen.sort((a, b) => a.priority - b.priority || a.order - b.order).map(({ order: _order, ...item }) => item);
}
export function layoutBarMarks(marks: readonly BarMark[], options: MarkLayoutOptions<BarMark>): CanvasMark<BarMark>[] { return layout('bar', marks, options); }
export function layoutTimescaleMarks(marks: readonly TimescaleMark[], options: MarkLayoutOptions<TimescaleMark>): CanvasMark<TimescaleMark>[] { return layout('timescale', marks, options); }

/** The image source must return only canvas-safe images (e.g. MarkImageCache). */
export interface MarkImageSource { get(url?: string): HTMLImageElement | undefined }
/** Draw one channel on its own overlay. The optional image source owns loading and cleanup. */
export function drawCanvasMarks<T extends BarMark | TimescaleMark>(ctx: CanvasRenderingContext2D, marks: readonly CanvasMark<T>[], clip: MarkRect, dpr: number, hoveredId?: MarkId, images?: MarkImageSource): void {
  if (!marks.length || !finiteRect(clip) || !Number.isFinite(dpr) || dpr <= 0) return;
  ctx.save();
  try {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.width, clip.height); ctx.clip();
    for (const item of marks) {
      const mark = item.mark;
      const bar = item.channel === 'bar' ? mark as BarMark : null;
      const axis = item.channel === 'timescale' ? mark as TimescaleMark : null;
      const color = mark.color;
      const background = typeof color === 'string' ? color : color.background;
      const border = typeof color === 'string' ? color : color.border;
      const width = bar && hoveredId === mark.id ? bar.hoveredBorderWidth ?? bar.borderWidth : bar?.borderWidth;
      ctx.fillStyle = background; ctx.strokeStyle = border;
      ctx.lineWidth = typeof width === 'number' && Number.isFinite(width) && width >= 0 ? width : hoveredId === mark.id ? 2 : 1;
      ctx.beginPath(); ctx.arc(item.x, item.y, item.radius, 0, Math.PI * 2); ctx.fill();
      if (ctx.lineWidth > 0) ctx.stroke();
      const image = images?.get(mark.imageUrl);
      let imageDrawn = false;
      if (image) {
        const r = Math.max(0, item.radius - ctx.lineWidth / 2);
        if (r > 0) {
          ctx.save();
          try {
            ctx.beginPath(); ctx.arc(item.x, item.y, r, 0, Math.PI * 2); ctx.clip();
            ctx.drawImage(image, item.x - r, item.y - r, r * 2, r * 2);
            imageDrawn = true;
          } catch { /* Keep the label fallback if the image cannot be drawn. */ }
          finally { ctx.restore(); }
        }
      }
      // TradingView's datafeed contract defaults a timescale label to the mark's
      // color when labelFontColor is omitted. Bar marks always provide it.
      ctx.fillStyle = mark.labelFontColor || (axis ? axis.color : '#ffffff');
      ctx.font = `${Math.max(8, Math.min(12, item.radius * 1.2))}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // Earning shapes use text fallback until dedicated image/shape rendering is wired.
      const label = mark.label || (axis?.shape === 'earningUp' ? '↑' : axis?.shape === 'earningDown' ? '↓' : axis?.shape === 'earning' ? 'E' : '');
      if (label && (!imageDrawn || mark.showLabelWhenImageLoaded)) ctx.fillText(label, item.x, item.y, item.radius * 1.6);
    }
  } finally { ctx.restore(); }
}
/** Hit order follows paint order, preserving the provider's original ID. */
export function hitCanvasMark<T extends BarMark | TimescaleMark>(marks: readonly CanvasMark<T>[], x: number, y: number): CanvasMark<T> | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  for (let i = marks.length - 1; i >= 0; i--) {
    const item = marks[i];
    if (Math.hypot(x - item.x, y - item.y) <= item.radius) return item;
  }
  return null;
}
export function clickCanvasMark<T extends BarMark | TimescaleMark>(marks: readonly CanvasMark<T>[], x: number, y: number, onClick: (channel: MarkChannel, id: MarkId) => void): boolean {
  const hit = hitCanvasMark(marks, x, y);
  if (!hit) return false;
  onClick(hit.channel, hit.mark.id); return true;
}
