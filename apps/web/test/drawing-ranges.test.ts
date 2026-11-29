import { describe, expect, it } from 'vitest';
import { rangeLabel } from '../src/chart/drawing-measurement';
import { drawingPointCount, hitTestDrawings, moveDrawing, commitDrawings, createDrawingHistory, undoDrawings, redoDrawings } from '../src/chart/drawing-interaction';
import { parseRustPaneState } from '../src/chart/workspace-layout';
import type { ChartDrawing } from '../src/chart/DrawingToolbar';

const projection = { timeToX: (n: number) => n, priceToY: (n: number) => n, xToTime: (n: number) => n, yToPrice: (n: number) => n };
const types = ['date_range', 'price_range', 'date_price_range'] as const;
const points = [{ timeSec: 10, price: 10 }, { timeSec: 50, price: 15 }];

describe('range drawings', () => {
  it('places, hits, moves, locks, undoes and restores each kind', () => {
    for (const type of types) {
      const d: ChartDrawing = { id: type, type, points, color: '#2962ff' };
      expect(drawingPointCount(type)).toBe(2);
      expect(hitTestDrawings([d], { x: 30, y: 12 }, projection, 0)?.part).toBe('body');
      expect(hitTestDrawings([d], { x: 50, y: 15 }, projection, 0)?.anchorIndex).toBe(1);
      expect(hitTestDrawings([{ ...d, hidden: true }], { x: 30, y: 12 }, projection, 0)).toBeNull();
      const moved = moveDrawing(d, { id: type, part: 'body' }, { x: 5, y: -2 }, projection);
      expect(moved.points).toEqual([{ timeSec: 15, price: 8 }, { timeSec: 55, price: 13 }]);
      const locked = { ...d, locked: true };
      expect(moveDrawing(locked, { id: type, part: 'body' }, { x: 5, y: 5 }, projection)).toBe(locked);
      const h = commitDrawings(commitDrawings(createDrawingHistory<ChartDrawing>(), [d]), [moved]);
      expect(undoDrawings(h).present).toEqual([d]);
      expect(redoDrawings(undoDrawings(h)).present).toEqual([moved]);
      expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [locked] }))).drawings).toEqual([locked]);
      expect(parseRustPaneState({ drawings: [{ ...d, points: [points[0]] }] }).drawings).toEqual([]);
    }
  });
  it('labels measured values without inventing bars or volume', () => {
    expect(rangeLabel('date_range', points[0], points[1], [10, 20, 50])).toBe('2 bars · 40s');
    expect(rangeLabel('price_range', points[0], points[1], [])).toBe('Δ 5.00000 (50.00%)');
    expect(rangeLabel('date_price_range', points[0], points[1], [20, 50])).toBe('Δ 5.00000 (50.00%) · — bars · 40s');
    expect(rangeLabel('date_price_range', { timeSec: 50, price: 0 }, { timeSec: 10, price: 5 }, [])).toBe('Δ 5.00000 (—) · — bars · 40s');
  });
});
