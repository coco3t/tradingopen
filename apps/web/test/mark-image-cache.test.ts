import { describe, expect, it, vi } from 'vitest';
import { MarkImageCache } from '../src/chart/mark-image-cache';
import { drawCanvasMarks, layoutBarMarks, layoutTimescaleMarks } from '../src/chart/canvas-marks';

class MockImage {
  crossOrigin: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 10; naturalHeight = 10;
  private source = '';
  assignedCrossOrigin: string | null = null;
  set src(value: string) { this.assignedCrossOrigin = this.crossOrigin; this.source = value; }
  get src() { return this.source; }
  removeAttribute(name: string) { if (name === 'src') this.source = ''; }
}
const setup = (options: { maxEntries?: number; maxPixels?: number } = {}) => {
  const made: MockImage[] = [], onChange = vi.fn();
  const cache = new MarkImageCache({ ...options, onChange, createImage: () => { const image = new MockImage(); made.push(image); return image as unknown as HTMLImageElement; } });
  return { cache, made, onChange };
};
const clip = { x: 0, y: 0, width: 100, height: 100 };
const options = { enabled: true, clip, project: () => ({ x: 20, y: 30 }) };
const context = () => ({ save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D;

describe('mark image cache', () => {
  it('sets anonymous CORS before src, deduplicates and only returns loaded safe images', () => {
    const { cache, made, onChange } = setup();
    expect(cache.get('https://example.test/a')).toBeUndefined();
    expect(cache.get('https://example.test/a')).toBeUndefined();
    expect(made).toHaveLength(1); expect(made[0].assignedCrossOrigin).toBe('anonymous');
    made[0].onload?.();
    expect(cache.get('https://example.test/a')).toBe(made[0]); expect(onChange).toHaveBeenCalledOnce();
    expect(cache.get('data:image/png;base64,abc')).toBeUndefined();
  });
  it('keeps CORS failures and oversized images out of the canvas until invalidated', () => {
    const { cache, made } = setup({ maxPixels: 50 });
    cache.get('https://example.test/a'); made[0].onerror?.();
    expect(cache.get('https://example.test/a')).toBeUndefined(); expect(made).toHaveLength(1);
    cache.invalidate('https://example.test/a'); cache.get('https://example.test/a'); made[1].onload?.();
    expect(cache.get('https://example.test/a')).toBeUndefined();
  });
  it('evicts least recently used entries, cancels loads and ignores late callbacks after eviction or disposal', () => {
    const { cache, made, onChange } = setup({ maxEntries: 2 });
    cache.get('/a'); cache.get('/b'); cache.get('/a');
    const late = made[1].onload!;
    cache.get('/c'); expect(made[1].src).toBe(''); late(); expect(onChange).not.toHaveBeenCalled();
    const afterDispose = made[2].onload!;
    cache.dispose(); afterDispose(); expect(onChange).not.toHaveBeenCalled();
    expect(cache.get('/d')).toBeUndefined(); expect(made).toHaveLength(3);
  });
  it('draws images for both channels and applies label policy, with fallback on failure', () => {
    const { cache, made } = setup();
    const bar = { id: 'b', time: 1, color: 'red' as const, text: '', label: 'B', labelFontColor: '#fff', minSize: 10, imageUrl: '/a' };
    const axis = { id: 'a', time: 1, color: 'red', label: 'A', tooltip: [], imageUrl: '/a', showLabelWhenImageLoaded: true };
    const ctx = context();
    drawCanvasMarks(ctx, layoutBarMarks([bar], options), clip, 1, undefined, cache);
    expect(ctx.fillText).toHaveBeenCalledOnce(); expect(ctx.drawImage).not.toHaveBeenCalled();
    made[0].onload?.(); vi.mocked(ctx.fillText).mockClear();
    drawCanvasMarks(ctx, layoutBarMarks([bar], options), clip, 1, undefined, cache);
    expect(ctx.drawImage).toHaveBeenCalledOnce(); expect(ctx.fillText).not.toHaveBeenCalled();
    drawCanvasMarks(ctx, layoutTimescaleMarks([axis], options), clip, 1, undefined, cache);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2); expect(ctx.fillText).toHaveBeenCalledOnce();
    vi.mocked(ctx.drawImage).mockImplementation(() => { throw new Error('bad image'); }); vi.mocked(ctx.fillText).mockClear();
    drawCanvasMarks(ctx, layoutBarMarks([bar], options), clip, 1, undefined, cache);
    expect(ctx.fillText).toHaveBeenCalledOnce();
  });
});
