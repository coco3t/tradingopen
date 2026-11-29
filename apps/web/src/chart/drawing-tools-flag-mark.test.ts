import { describe, expect, it, vi } from 'vitest';
import type { DrawingPoint } from './DrawingToolbar';
import { hitTestDrawings, moveDrawing, type EditableDrawing } from './drawing-interaction';
import { FLAG_MARK_DEFAULT_COLOR, hitTestFlagMark, renderFlagMark } from './drawing-tools-flag-mark';

const projection = {
  timeToX: (timeSec: number) => timeSec,
  priceToY: (price: number) => price,
  xToTime: (x: number) => x,
  yToPrice: (y: number) => y,
};

function mockContext() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    arcTo: vi.fn(), bezierCurveTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), translate: vi.fn(),
    fillStyle: '',
  } as unknown as CanvasRenderingContext2D;
}

describe('Flag Mark drawing tool', () => {
  it('renders the single-anchor pole and filled, rounded flag using the supplied color', () => {
    const ctx = mockContext();
    renderFlagMark(ctx, { x: 40, y: 80 }, '#0f766e');

    expect(ctx.translate).toHaveBeenCalledWith(39.5, 57.5);
    expect(ctx.bezierCurveTo).toHaveBeenCalledTimes(13);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    expect(ctx.fillStyle).toBe('#0f766e');
    expect(FLAG_MARK_DEFAULT_COLOR).toBe('#318757');
  });

  it('hits the complete icon bounds and supports anchor dragging after serialization', () => {
    expect(hitTestFlagMark({ x: 59, y: 59 }, { x: 40, y: 80 })).toBe(true);
    expect(hitTestFlagMark({ x: 61, y: 59 }, { x: 40, y: 80 })).toBe(false);
    const original: EditableDrawing = {
      id: 'flag-1', type: 'flag', points: [{ timeSec: 40, price: 80 }], color: FLAG_MARK_DEFAULT_COLOR,
    };
    const restored = JSON.parse(JSON.stringify(original)) as EditableDrawing;
    expect(hitTestDrawings([restored], { x: 59, y: 59 }, projection, 0)).toEqual({
      id: 'flag-1', part: 'body',
    });
    const anchor = hitTestDrawings([restored], { x: 40, y: 80 }, projection, 0);
    expect(anchor).toEqual({ id: 'flag-1', part: 'anchor', anchorIndex: 0 });
    expect(moveDrawing(restored, anchor!, { x: 3, y: -4 }, projection).points[0]).toEqual({ timeSec: 43, price: 76 });
  });
});
