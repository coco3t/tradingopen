import { describe, expect, it, vi } from 'vitest';
import { clickCanvasMark, drawCanvasMarks, hitCanvasMark, layoutBarMarks, layoutTimescaleMarks } from '../src/chart/canvas-marks';
import type { BarMark, TimescaleMark } from '../src/chart/mark-session';
const bar = (id: string | number, time: number, minSize = 10): BarMark => ({ id, time, color: { border: '#123', background: '#456' }, text: '', label: 'B', labelFontColor: '#fff', minSize });
const axis = (id: string | number, time: number): TimescaleMark => ({ id, time, color: '#789', label: 'A', tooltip: [] });
const clip = { x: 0, y: 0, width: 100, height: 100 };
const options = { enabled: true, clip, project: (mark: { time: number }) => ({ x: mark.time, y: 30 }) };

describe('Canvas mark geometry', () => {
  it('requires enabled channel and valid in-bounds projected CSS coordinates', () => {
    expect(layoutBarMarks([bar('a', 20)], { ...options, enabled: false })).toEqual([]);
    expect(layoutBarMarks([bar('a', 20), bar('clipped', 1), bar('bad', NaN)], options).map(x => x.mark.id)).toEqual(['a']);
    expect(layoutTimescaleMarks([axis('a', 20)], { ...options, project: () => null })).toEqual([]);
    expect(layoutTimescaleMarks([axis('a', 20)], { ...options, clip: { ...clip, width: 0 } })).toEqual([]);
  });
  it('resolves overlaps by priority then later input, independently per channel', () => {
    const marks = [bar('low', 20), bar('high', 23), bar('last', 25), bar('away', 75, 24)];
    const positions = layoutBarMarks(marks, { ...options, priority: m => m.id === 'high' ? 2 : 1 });
    expect(positions.map(p => p.mark.id)).toEqual(['away', 'high']);
    expect(positions[0].radius).toBe(12);
    expect(layoutTimescaleMarks([axis('one', 20), axis('two', 21)], options).map(p => p.mark.id)).toEqual(['two']);
  });
  it('draws in CSS pixels at DPR and restores context, using separate colors and label', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    const marks = layoutBarMarks([{ ...bar(42, 20), borderWidth: 2, hoveredBorderWidth: 3 }], options);
    drawCanvasMarks(ctx, marks, clip, 2, 42);
    expect(ctx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
    expect(ctx.arc).toHaveBeenCalledWith(20, 30, 8, 0, Math.PI * 2);
    expect(ctx.strokeStyle).toBe('#123'); expect(ctx.fillStyle).toBe('#fff'); expect(ctx.lineWidth).toBe(3);
    expect(ctx.fillText).toHaveBeenCalledWith('B', 20, 30, 12.8);
    expect(ctx.restore).toHaveBeenCalledOnce();
    drawCanvasMarks(ctx, marks, clip, 0); expect(ctx.save).toHaveBeenCalledOnce();
  });
  it('uses the timescale mark color for its label when no label color is supplied', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    const mark = { ...axis('earnings', 20), color: '#f5a623', labelFontColor: undefined };
    drawCanvasMarks(ctx, layoutTimescaleMarks([mark], options), clip, 1);
    expect(ctx.fillStyle).toBe('#f5a623');
  });
  it('hits the painted geometry and emits original ID and channel', () => {
    const marks = layoutTimescaleMarks([axis(42, 20)], options), click = vi.fn();
    expect(hitCanvasMark(marks, 27, 30)?.mark.id).toBe(42);
    expect(clickCanvasMark(marks, 20, 30, click)).toBe(true);
    expect(click).toHaveBeenCalledWith('timescale', 42);
    expect(clickCanvasMark(marks, 28, 30, click)).toBe(false);
    expect(hitCanvasMark(marks, NaN, 30)).toBeNull();
  });
});
