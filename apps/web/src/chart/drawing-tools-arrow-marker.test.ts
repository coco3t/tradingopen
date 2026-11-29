import { describe, expect, it, vi } from 'vitest';
import type { DrawingPoint } from './DrawingToolbar';
import { drawingPointCount, hitTestDrawings, moveDrawing, type EditableDrawing } from './drawing-interaction';
import { DRAWING_TOOLBAR_GROUPS, getDrawingToolMeta, resolveDrawingToolId } from './drawing-registry';
import { arrowMarkerPolygon, hitTestArrowMarker, renderArrowMarker } from './drawing-tools-arrow-marker';

const projection = {
  timeToX: (timeSec: number) => timeSec,
  priceToY: (price: number) => price,
  xToTime: (x: number) => x,
  yToPrice: (y: number) => y,
};
const points: DrawingPoint[] = [
  { timeSec: 20, price: 30 },
  { timeSec: 120, price: 30 },
];

function mockContext() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
    fillStyle: '', strokeStyle: '', lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe('Arrow Marker drawing tool', () => {
  it('registers a two-point tool under both TradingView identifiers', () => {
    expect(drawingPointCount('arrow_marker')).toBe(2);
    expect(getDrawingToolMeta('arrow_marker').tvSupportedId).toBe('arrow_marker');
    expect(resolveDrawingToolId('LineToolArrowMarker')).toBe('arrow_marker');
    expect(DRAWING_TOOLBAR_GROUPS.flatMap(group => group.sections.flatMap(section => section.tools))).toContain('arrow_marker');
  });

  it('draws the directional filled marker and scales its geometry with DPR', () => {
    const polygon = arrowMarkerPolygon({ x: 20, y: 30 }, { x: 120, y: 30 });
    expect(polygon).toHaveLength(7);
    expect(polygon?.[3]).toEqual({ x: 120, y: 30 });
    expect(polygon?.[1].x).toBeLessThan(120);
    expect(arrowMarkerPolygon({ x: 20, y: 30 }, { x: 120, y: 30 }, 2)?.[1].x).toBeLessThan(polygon![1].x);

    const ctx = mockContext();
    expect(renderArrowMarker(ctx, points, projection, '#123456')).toBe(true);
    expect(ctx.fill).toHaveBeenCalledOnce();
    expect(ctx.closePath).toHaveBeenCalledOnce();
  });

  it('hits the arrow body, selects endpoint anchors, and preserves data when restored and dragged', () => {
    const drawing: EditableDrawing = { id: 'arrow-marker-1', type: 'arrow_marker', points, color: '#1E53E5' };
    const restored = JSON.parse(JSON.stringify(drawing)) as EditableDrawing;
    expect(hitTestArrowMarker({ x: 80, y: 30 }, restored.points, projection, 2)).toBe(true);
    expect(hitTestDrawings([restored], { x: 120, y: 30 }, projection, 1)).toEqual({ id: drawing.id, part: 'anchor', anchorIndex: 1 });
    const moved = moveDrawing(restored, { id: drawing.id, part: 'anchor', anchorIndex: 1 }, { x: 4, y: -3 }, projection);
    expect(moved.points[1]).toEqual({ timeSec: 124, price: 27 });
  });
});
