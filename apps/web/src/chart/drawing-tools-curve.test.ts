import { describe, expect, it, vi } from 'vitest';
import type { DrawingPoint } from './DrawingToolbar';
import { drawingPointCount, hitTestDrawings, moveDrawing, type EditableDrawing } from './drawing-interaction';
import { getDrawingToolMeta, resolveDrawingToolId, SHAPE_NOTE_TOOL_REGISTRY } from './drawing-registry';
import { defaultQuadraticControl, renderShapeNoteDrawing, sampleQuadraticBezier } from './drawing-tools-shapes-notes';

const projection = {
  timeToX: (timeSec: number) => timeSec,
  priceToY: (price: number) => price,
  xToTime: (x: number) => x,
  yToPrice: (y: number) => y,
};

const endpoints: DrawingPoint[] = [
  { timeSec: 0, price: 0 },
  { timeSec: 100, price: 0 },
];

function mockContext() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
    setLineDash: vi.fn(), closePath: vi.fn(),
    lineWidth: 1, strokeStyle: '', fillStyle: '', lineJoin: 'round', lineCap: 'round',
  } as unknown as CanvasRenderingContext2D;
}

describe('Curve drawing tool parity', () => {
  it('creates a Curve from two user anchors and resolves TradingView identifiers', () => {
    expect(drawingPointCount('curve')).toBe(2);
    expect(getDrawingToolMeta('curve').tvSupportedId).toBe('curve');
    expect(resolveDrawingToolId('LineToolBezierQuadro')).toBe('curve');
    expect(SHAPE_NOTE_TOOL_REGISTRY.curve.minPoints).toBe(2);
    expect(SHAPE_NOTE_TOOL_REGISTRY.curve.maxPoints).toBe(2);
  });

  it('uses the TradingView-derived quadratic control point for preview and final rendering', () => {
    const control = defaultQuadraticControl({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(control).toEqual({ x: 50, y: 15 });
    expect(sampleQuadraticBezier({ x: 0, y: 0 }, control, { x: 100, y: 0 }, 2)).toHaveLength(5);

    const ctx = mockContext();
    const drawing = { id: 'curve-1', type: 'curve', points: endpoints, color: '#2962FF' } as const;
    expect(renderShapeNoteDrawing(ctx, drawing, projection, { x: 0, y: 0, width: 200, height: 100, dpr: 1 })).toBe(true);
    expect(ctx.quadraticCurveTo).toHaveBeenCalledWith(50, 15, 100, 0);
  });

  it('hits and drags endpoint handles, including after persisted data is restored', () => {
    const original: EditableDrawing = { id: 'curve-1', type: 'curve', points: endpoints, color: '#2962FF' };
    const restored = JSON.parse(JSON.stringify(original)) as EditableDrawing;

    expect(hitTestDrawings([restored], { x: 50, y: 7.5 }, projection, 1)).toEqual({ id: 'curve-1', part: 'body' });
    const endpointHit = hitTestDrawings([restored], { x: 100, y: 0 }, projection, 1);
    expect(endpointHit).toEqual({ id: 'curve-1', part: 'anchor', anchorIndex: 1 });
    expect(moveDrawing(restored, endpointHit!, { x: 5, y: 2 }, projection).points[1]).toEqual({ timeSec: 105, price: 2 });
  });
});
