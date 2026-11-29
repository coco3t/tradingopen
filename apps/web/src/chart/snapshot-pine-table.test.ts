import { describe, expect, it, vi } from 'vitest';
import type { PineTableModel } from '@tradingopen/shared';
import { drawPineTableSnapshot } from './snapshot-pine-table';

function context() {
  return { canvas: { width: 800, height: 600 }, save: vi.fn(), restore: vi.fn(), scale: vi.fn(), translate: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), measureText: vi.fn((s: string) => ({ width: s.length * 6 })) } as unknown as CanvasRenderingContext2D;
}
const model: PineTableModel = { id: 'table', rows: 1, columns: 1, position: 'top_left', cells: [{ row: 0, column: 0, text: 'test' }] };

describe('drawPineTableSnapshot', () => {
  it.each([
    ['top_left', 12, 12], ['top_center', 177, 12], ['top_right', 298, 12],
    ['middle_left', 12, 136], ['middle_center', 177, 136], ['middle_right', 298, 136],
    ['bottom_left', 12, 240], ['bottom_center', 177, 240], ['bottom_right', 298, 240],
  ] as const)('places %s in the chart pane', (position, x, y) => {
    const ctx = context();
    const getTableModel = vi.fn(() => ({ ...model, position }));
    drawPineTableSnapshot(ctx, { chartId: 'chart-2', getTableModel, cssWidth: 400, cssHeight: 300 });
    expect(getTableModel).toHaveBeenCalledWith('chart-2');
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.roundRect).toHaveBeenNthCalledWith(1, x, y, 46, 28, 4);
    expect(ctx.save).toHaveBeenCalledTimes(2);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
  });
  it('uses cell appearance and measures each line', () => {
    const ctx = context();
    drawPineTableSnapshot(ctx, { chartId: 'one', getTableModel: () => ({ ...model, cells: [{ row: 0, column: 0, text: 'a\nlong', textAlign: 'right', textSize: 'large', bgcolor: '#123456' }] }), cssWidth: 400, cssHeight: 300 });
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    expect(ctx.measureText).toHaveBeenCalledWith('long');
    expect(ctx.textAlign).toBe('right');
  });
  it('does nothing when no table exists', () => {
    const ctx = context();
    drawPineTableSnapshot(ctx, { chartId: 'one', getTableModel: () => null, cssWidth: 400, cssHeight: 300 });
    expect(ctx.save).not.toHaveBeenCalled();
  });
  it('positions the table relative to its pane even when the canvas excludes a toolbar', () => {
    const ctx = context();
    drawPineTableSnapshot(ctx, { chartId: 'one', getTableModel: () => model, cssWidth: 440, cssHeight: 300, canvasCssWidth: 400, canvasCssHeight: 300, offsetX: -40 });
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.rect).toHaveBeenCalledWith(0, 0, 400, 300);
    expect(ctx.translate).toHaveBeenCalledWith(-40, 0);
  });
});
