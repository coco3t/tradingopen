import { describe, expect, it, vi } from 'vitest';
import type { DrawingPoint } from './DrawingToolbar';
import { drawingPointCount, hitTestDrawings, moveDrawing, type EditableDrawing } from './drawing-interaction';
import { getDrawingToolMeta, resolveDrawingToolId, SHAPE_NOTE_TOOL_REGISTRY } from './drawing-registry';
import {
  defaultCubicControlPoints,
  renderShapeNoteDrawing,
  sampleCubicBezier,
} from './drawing-tools-shapes-notes';

const projection = {
  timeToX: (timeSec: number) => timeSec,
  priceToY: (price: number) => price,
  xToTime: (x: number) => x,
  yToPrice: (y: number) => y,
};
const endpoints: DrawingPoint[] = [
  { timeSec: 0, price: 0 },
  { timeSec: 90, price: 0 },
];

function mockContext() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    bezierCurveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
    setLineDash: vi.fn(), closePath: vi.fn(),
    lineWidth: 1, strokeStyle: '', fillStyle: '', lineJoin: 'round', lineCap: 'round',
  } as unknown as CanvasRenderingContext2D;
}

describe('Cubic Curve drawing tool parity', () => {
  it('creates Double Curve from two anchors and resolves the TradingView class identifier', () => {
    expect(drawingPointCount('double_curve')).toBe(2);
    expect(getDrawingToolMeta('double_curve').tvSupportedId).toBe('double_curve');
    expect(resolveDrawingToolId('LineToolBezierCubic')).toBe('double_curve');
    expect(SHAPE_NOTE_TOOL_REGISTRY.double_curve.minPoints).toBe(2);
    expect(SHAPE_NOTE_TOOL_REGISTRY.double_curve.maxPoints).toBe(2);
  });

  it('previews and draws the generated cubic path from persisted endpoints', () => {
    const [control1, control2] = defaultCubicControlPoints({ x: 0, y: 0 }, { x: 90, y: 0 });
    expect(control1).toEqual({ x: 30, y: 13.5 });
    expect(control2).toEqual({ x: 60, y: -13.5 });

    const ctx = mockContext();
    const drawing = { id: 'double-curve-1', type: 'double_curve', points: endpoints, color: '#673ab7' } as const;
    expect(renderShapeNoteDrawing(ctx, drawing, projection, { x: 0, y: 0, width: 120, height: 80, dpr: 1 }, { isDraft: true })).toBe(true);
    expect(ctx.bezierCurveTo).toHaveBeenCalledWith(30, 13.5, 60, -13.5, 90, 0);
  });

  it('hits the generated curve and supports endpoint selection, drag, and serialized restore', () => {
    const original: EditableDrawing = { id: 'double-curve-1', type: 'double_curve', points: endpoints, color: '#673ab7' };
    const restored = JSON.parse(JSON.stringify(original)) as EditableDrawing;
    const sampled = sampleCubicBezier({ x: 0, y: 0 }, { x: 30, y: 13.5 }, { x: 60, y: -13.5 }, { x: 90, y: 0 });
    const bodyPoint = sampled[10];

    expect(hitTestDrawings([restored], bodyPoint, projection, 1)).toEqual({ id: 'double-curve-1', part: 'body' });
    const endpointHit = hitTestDrawings([restored], { x: 90, y: 0 }, projection, 1);
    expect(endpointHit).toEqual({ id: 'double-curve-1', part: 'anchor', anchorIndex: 1 });
    expect(moveDrawing(restored, endpointHit!, { x: 5, y: 2 }, projection).points[1]).toEqual({ timeSec: 95, price: 2 });
  });
});
