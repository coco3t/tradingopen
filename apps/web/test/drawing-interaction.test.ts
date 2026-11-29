import { describe, expect, it } from 'vitest';
import { commitDrawingProperties } from '../src/chart/drawing-object-bridge';
import { supportsDrawingLineProperties, supportsDrawingProperties } from '../src/chart/DrawingToolbar';
import { commitDrawingTemplate } from '../src/chart/drawing-template-service';
import { rotatedRectangleCorners } from '../src/chart/drawing-interaction';
import { commitDrawings, createDrawingHistory, deleteDrawings, eraserClickTarget, drawingPointCount, fibCircleRadii, FIB_CIRCLE_LEVELS, fibTimeX, FIB_TIME_LEVELS, trendFibPrice, TREND_FIB_LEVELS, parallelChannelEnd, hitTestDrawings, moveDrawing, redoDrawings, undoDrawings, type DrawingProjection, type EditableDrawing } from '../src/chart/drawing-interaction';

const projection: DrawingProjection = { timeToX: (x) => x, priceToY: (y) => y, xToTime: (x) => x, yToPrice: (y) => y };
const drawing = (type: EditableDrawing['type'], id: string = type): EditableDrawing => ({ id, type, color: 'blue', points: [{ timeSec: 10, price: 10 }, { timeSec: 30, price: 30 }] });
const hit = (items: EditableDrawing[], x: number, y: number, tolerance = 2) => hitTestDrawings(items, { x, y }, projection, tolerance);

describe('drawing interaction', () => {
  it('edits a screen-approximate rotated rectangle at both pixel scales', () => {
    const shape: EditableDrawing = { id: 'rot', type: 'rotated_rectangle', color: '#2962ff', points: [
      { timeSec: 10, price: 10 }, { timeSec: 30, price: 10 }, { timeSec: 20, price: 30 },
    ] };
    expect(drawingPointCount(shape.type)).toBe(3);
    expect(supportsDrawingProperties(shape)).toBe(true);
    expect(supportsDrawingLineProperties(shape.type)).toBe(true);
    expect(rotatedRectangleCorners({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
    expect(rotatedRectangleCorners({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 })).toEqual([
      { x: 0, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 15 }, { x: -5, y: 5 },
    ]);
    for (const scale of [1, 2]) {
      const scaled: DrawingProjection = { ...projection, timeToX: x => x * scale, priceToY: y => y * scale };
      const at = (x: number, y: number) => hitTestDrawings([shape], { x: x * scale, y: y * scale }, scaled, 0.1 * scale, scale);
      shape.points.forEach((p, i) => expect(at(p.timeSec, p.price)).toEqual({ id: 'rot', part: 'anchor', anchorIndex: i }));
      expect(at(10, 20)?.part).toBe('body');
      expect(at(20, 20)).toBeNull();
      expect(at(9, 20)).toBeNull();
    }
    for (let index = 0; index < 3; index++) {
      const moved = moveDrawing(shape, { id: 'rot', part: 'anchor', anchorIndex: index }, { x: 2, y: 3 }, projection);
      expect(moved.points[index]).toEqual({ timeSec: shape.points[index].timeSec + 2, price: shape.points[index].price + 3 });
    }
    expect(moveDrawing(shape, { id: 'rot', part: 'anchor', anchorIndex: 1 }, { x: -20, y: 0 }, projection)).toBe(shape);
    const moved = moveDrawing(shape, { id: 'rot', part: 'body' }, { x: 2, y: 3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 2, price: p.price + 3 })));
    const history = commitDrawings(commitDrawings(createDrawingHistory(), [shape]), [moved]);
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([moved]);
    const styled = commitDrawingTemplate(history, 'rot', 'rotated_rectangle', { color: '#ff0000', lineWidth: 3, lineStyle: 'dashed' });
    expect(styled.present[0]).toMatchObject({ color: '#ff0000', lineWidth: 3, lineStyle: 'dashed', points: moved.points });
    expect(undoDrawings(styled).present).toEqual([moved]);
    expect(hit([{ ...shape, hidden: true }], 10, 20)).toBeNull();
    expect(moveDrawing({ ...shape, locked: true }, { id: 'rot', part: 'body' }, { x: 2, y: 3 }, projection).points).toEqual(shape.points);
  });
  it('matches the narrowing price label pointer at DPR 1 and 2', () => {
    const label: EditableDrawing = { id: 'label', type: 'price_label', color: 'blue', locked: true, points: [{ timeSec: 10, price: 10 }] };
    for (const scale of [1, 2]) {
      const scaled: DrawingProjection = { ...projection, timeToX: x => x * scale, priceToY: y => y * scale };
      const at = (x: number, y: number) => hitTestDrawings([label], { x: x * scale, y: y * scale }, scaled, 0, scale);
      expect(at(14, 3.5)?.part).toBe('body');
      expect(at(10.5, 9)?.part).toBe('body');
      expect(at(14, 9)).toBeNull();
    }
  });
  it('erases one visible unlocked topmost drawing per click and records one undo', () => {
    const bottom = drawing('trendline', 'bottom');
    const top = drawing('trendline', 'top');
    const at = { x: 20, y: 20 };
    expect(eraserClickTarget([bottom, top], at, at, projection, 1)).toBe('top');
    expect(eraserClickTarget([bottom, { ...top, locked: true }], at, at, projection, 1)).toBeNull();
    expect(eraserClickTarget([{ ...top, hidden: true }], at, at, projection, 1)).toBeNull();
    expect(eraserClickTarget([top], at, { x: 30, y: 30 }, projection, 1)).toBeNull();
    const scaled: DrawingProjection = { ...projection, timeToX: x => x * 2, priceToY: y => y * 2 };
    expect(eraserClickTarget([top], { x: 40, y: 40 }, { x: 44, y: 44 }, scaled, 2)).toBe('top');
    const initial = createDrawingHistory([bottom, top]);
    const deleted = deleteDrawings(initial, new Set(['top']));
    expect(deleted.present).toEqual([bottom]);
    expect(undoDrawings(deleted).present).toEqual([bottom, top]);
    expect(redoDrawings(undoDrawings(deleted)).present).toEqual([bottom]);
  });
  it('handles the four anchors and three segments of a manual ABCD pattern', () => {
    const shape: EditableDrawing = { id: 'abcd', type: 'abcd_pattern', color: 'blue', points: [
      { timeSec: 10, price: 10 }, { timeSec: 30, price: 30 }, { timeSec: 50, price: 10 }, { timeSec: 70, price: 30 },
    ] };
    expect(drawingPointCount('abcd_pattern')).toBe(4);
    shape.points.forEach((p, i) => expect(hit([shape], p.timeSec, p.price, 0.1)).toEqual({ id: 'abcd', part: 'anchor', anchorIndex: i }));
    for (const [x, y] of [[20, 20], [40, 20], [60, 20]]) expect(hit([shape], x, y, 0.1)?.part).toBe('body');
    expect(hit([shape], 40, 30, 0.1)).toBeNull();
    expect(hit([{ ...shape, hidden: true }], 20, 20)).toBeNull();
    expect(hit([{ ...shape, locked: true }], 70, 30)?.part).toBe('body');
    const edited = moveDrawing(shape, { id: 'abcd', part: 'anchor', anchorIndex: 3 }, { x: 5, y: -3 }, projection);
    expect(edited.points[3]).toEqual({ timeSec: 75, price: 27 });
    const moved = moveDrawing(shape, { id: 'abcd', part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    const history = commitDrawings(commitDrawings(createDrawingHistory(), [shape]), [edited]);
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([edited]);
    expect(undoDrawings(deleteDrawings(history, new Set(['abcd']))).present).toEqual([edited]);
  });
  it('places, hits, moves and undoes a text note', () => {
    const note: EditableDrawing = { id: 'note', type: 'text_note', color: '#2962ff', text: 'Hello\nworld', points: [{ timeSec: 10, price: 10 }] };
    expect(drawingPointCount('text_note')).toBe(1);
    expect(hit([note], 100, 50)?.part).toBe('body');
    expect(hit([note], 200, 100)).toBeNull();
    expect(hit([{ ...note, hidden: true }], 100, 50)).toBeNull();
    const moved = moveDrawing(note, { id: note.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual([{ timeSec: 15, price: 7 }]);
    expect(moveDrawing({ ...note, locked: true }, { id: note.id, part: 'body' }, { x: 5, y: 5 }, projection).points).toEqual(note.points);
    let history = commitDrawings(createDrawingHistory(), [note]);
    history = commitDrawings(history, [{ ...moved, text: 'Edited' }]);
    expect(undoDrawings(history).present).toEqual([note]);
    expect(undoDrawings(deleteDrawings(history, new Set([note.id]))).present[0].text).toBe('Edited');
  });
  it('places, hits, moves and undoes a single-click dot marker', () => {
    const dot: EditableDrawing = { id: 'dot', type: 'dot', color: '#2962ff', points: [{ timeSec: 10, price: 10 }] };
    expect(drawingPointCount('dot')).toBe(1);
    expect(hit([dot], 10, 10, 0)).toEqual({ id: 'dot', part: 'anchor', anchorIndex: 0 });
    expect(hit([dot], 14, 10, 0)?.part).toBe('body');
    expect(hit([dot], 16, 10, 0)).toBeNull();
    expect(hit([{ ...dot, locked: true }], 14, 10, 0)?.part).toBe('body');
    expect(hit([{ ...dot, hidden: true }], 10, 10, 2)).toBeNull();
    const moved = moveDrawing(dot, { id: dot.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual([{ timeSec: 15, price: 7 }]);
    const history = commitDrawings(createDrawingHistory(), [dot]);
    expect(undoDrawings(commitDrawings(history, [moved])).present).toEqual([dot]);
  });
  it('creates, hits, edits and undoes a screen-approximate Gann fan', () => {
    const shape: EditableDrawing = { id: 'fan', type: 'gannbox_fan', color: 'blue', points: [{ timeSec: 10, price: 10 }, { timeSec: 30, price: 30 }] };
    expect(drawingPointCount('gannbox_fan')).toBe(2);
    expect(hit([shape], 50, 15, 0.01)).toEqual({ id: 'fan', part: 'body' }); // 1/8 ray
    expect(hit([shape], 50, 50, 0.01)?.part).toBe('body');
    expect(hit([shape], 0, 0, 0.01)).toBeNull(); // rays do not extend backward
    expect(hit([shape], 30, 30, 0.01)).toEqual({ id: 'fan', part: 'anchor', anchorIndex: 1 });
    expect(hit([{ ...shape, hidden: true }], 50, 50)).toBeNull();
    expect(hit([{ ...shape, locked: true }], 30, 30)?.part).toBe('body');
    const edited = moveDrawing(shape, { id: 'fan', part: 'anchor', anchorIndex: 1 }, { x: 5, y: 5 }, projection);
    expect(edited.points[1]).toEqual({ timeSec: 35, price: 35 });
    expect(moveDrawing(shape, { id: 'fan', part: 'anchor', anchorIndex: 1 }, { x: -20, y: 0 }, projection)).toBe(shape);
    expect(moveDrawing(shape, { id: 'fan', part: 'anchor', anchorIndex: 1 }, { x: 0, y: -20 }, projection)).toBe(shape);
    const moved = moveDrawing(shape, { id: 'fan', part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual([{ timeSec: 15, price: 7 }, { timeSec: 35, price: 27 }]);
    let history = commitDrawings(createDrawingHistory(), [shape]);
    history = commitDrawings(history, [edited]);
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([edited]);
    expect(undoDrawings(deleteDrawings(history, new Set(['fan']))).present).toEqual([edited]);
    const reversed = { ...shape, points: [...shape.points].reverse() };
    expect(hit([reversed], -10, -10, 0.01)?.part).toBe('body');
  });
  it('hits Fibonacci elliptical rings and moves both anchors', () => {
    const shape: EditableDrawing = { id: 'circles', type: 'fib_circles', color: 'blue', points: [{ timeSec: 10, price: 10 }, { timeSec: 30, price: 20 }] };
    expect(drawingPointCount('fib_circles')).toBe(2);
    const { rx, ry } = fibCircleRadii({ x: 10, y: 10 }, { x: 30, y: 20 });
    expect(Math.hypot(20 / rx, 10 / ry)).toBeCloseTo(1);
    expect(FIB_CIRCLE_LEVELS.map(l => l.ratio)).toEqual([0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236, 4.618]);
    expect(hit([shape], 30, 10, 0.1)?.part).toBe('body');
    expect(hit([shape], 10, 20, 0.1)?.part).toBe('body');
    expect(hit([shape], 200, 100, 0.1)).toBeNull();
    expect(hit([shape], 10, 10, 0.1)).toEqual({ id: 'circles', part: 'anchor', anchorIndex: 0 });
    expect(hit([shape], 30, 20, 0.1)).toEqual({ id: 'circles', part: 'anchor', anchorIndex: 1 });
    const edited = moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: 1 }, { x: 3, y: 4 }, projection);
    expect(edited.points).toEqual([shape.points[0], { timeSec: 33, price: 24 }]);
    const moved = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    const history = deleteDrawings(commitDrawings(createDrawingHistory(), [shape]), new Set([shape.id]));
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
    const flat = { ...shape, points: [{ timeSec: 10, price: 10 }, { timeSec: 30, price: 10 }] };
    expect(hit([flat], 50, 10, 1)?.part).toBe('body');
    expect(hit([flat], 50, 20, 1)).toBeNull();
  });
  it('projects Fibonacci time zones by chart position across irregular trading gaps', () => {
    const times = [0, 10, 100, 110]; // the 90-second gap occupies one bar, not nine
    const irregular: DrawingProjection = {
      timeToX: t => { const i = times.indexOf(t); return i < 0 ? null : i * 10; },
      priceToY: y => y, xToTime: x => times[Math.round(x / 10)] ?? null, yToPrice: y => y,
    };
    const shape: EditableDrawing = { id: 'tz', type: 'fib_timezone', color: 'blue', points: [{ timeSec: 10, price: 10 }, { timeSec: 100, price: 20 }] };
    expect(drawingPointCount('fib_timezone')).toBe(2);
    expect(FIB_TIME_LEVELS).toEqual([0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]);
    expect(fibTimeX(10, 20, 2)).toBe(30);
    expect(fibTimeX(20, 10, 3)).toBe(-10);
    expect(hitTestDrawings([shape], { x: 30, y: 80 }, irregular, 1)).toEqual({ id: 'tz', part: 'body' });
    expect(hitTestDrawings([shape], { x: 35, y: 80 }, irregular, 1)).toBeNull();
    expect(hitTestDrawings([shape], { x: 20, y: 20 }, irregular, 1)).toEqual({ id: 'tz', part: 'anchor', anchorIndex: 1 });
    expect(moveDrawing(shape, { id: 'tz', part: 'anchor', anchorIndex: 1 }, { x: -10, y: 0 }, irregular)).toBe(shape);
    const moved = moveDrawing(shape, { id: 'tz', part: 'body' }, { x: 10, y: 5 }, irregular);
    expect(moved.points).toEqual([{ timeSec: 100, price: 15 }, { timeSec: 110, price: 25 }]);
    const history = deleteDrawings(commitDrawings(createDrawingHistory(), [shape]), new Set(['tz']));
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
  });
  it('projects and edits three-point Fibonacci extensions in either price direction', () => {
    const shape: EditableDrawing = { id: 'extension', type: 'fib_trend_ext', color: 'blue', points: [
      { timeSec: 10, price: 10 }, { timeSec: 40, price: 30 }, { timeSec: 60, price: 20 },
    ] };
    expect(drawingPointCount('fib_trend_ext')).toBe(3);
    expect(TREND_FIB_LEVELS.map(l => l.ratio)).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236]);
    expect(trendFibPrice(10, 30, 20, 1.618)).toBeCloseTo(52.36);
    expect(trendFibPrice(30, 10, 20, 1.618)).toBeCloseTo(-12.36);
    expect(hit([shape], 100, 52.36, 0.01)?.part).toBe('body');
    expect(hit([shape], 100, 55, 0.01)?.part).toBe('body');
    expect(hit([shape], 200, 52.36, 0.01)).toBeNull();
    shape.points.forEach((point, index) => {
      expect(hit([shape], point.timeSec, point.price, 1)).toEqual({ id: shape.id, part: 'anchor', anchorIndex: index });
      expect(moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: index }, { x: 3, y: 4 }, projection).points[index]).toEqual({ timeSec: point.timeSec + 3, price: point.price + 4 });
    });
    const moved = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    let history = commitDrawings(createDrawingHistory(), [shape]);
    history = commitDrawings(history, [moved]);
    history = deleteDrawings(history, new Set([shape.id]));
    expect(undoDrawings(history).present).toEqual([moved]);
    expect(undoDrawings(undoDrawings(history)).present).toEqual([shape]);
  });
  it.each(['info_line', 'trend_angle'] as const)('selects and edits %s like a two-anchor line', type => {
    const shape = drawing(type);
    expect(drawingPointCount(type)).toBe(2);
    expect(hit([shape], 20, 20)?.part).toBe('body');
    expect(hit([shape], 10, 10)).toEqual({ id: type, part: 'anchor', anchorIndex: 0 });
    expect(moveDrawing(shape, { id: type, part: 'anchor', anchorIndex: 1 }, { x: 3, y: 4 }, projection).points[1]).toEqual({ timeSec: 33, price: 34 });
    const moved = moveDrawing(shape, { id: type, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    const history = deleteDrawings(commitDrawings(createDrawingHistory(), [shape]), new Set([type]));
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
  });
  it('hits both parallel channel lines, edits all three anchors and moves the channel as one operation', () => {
    const shape: EditableDrawing = { id: 'channel', type: 'parallel_channel', color: 'blue', points: [
      { timeSec: 10, price: 10 }, { timeSec: 50, price: 30 }, { timeSec: 20, price: 40 },
    ] };
    expect(drawingPointCount('parallel_channel')).toBe(3);
    expect(parallelChannelEnd({ x: 10, y: 10 }, { x: 50, y: 30 }, { x: 20, y: 40 })).toEqual({ x: 60, y: 60 });
    expect(hit([shape], 30, 20, 1)?.part).toBe('body');
    expect(hit([shape], 40, 50, 1)?.part).toBe('body');
    expect(hit([shape], 30, 35, 1)).toBeNull();
    shape.points.forEach((point, index) => {
      expect(hit([shape], point.timeSec, point.price, 1)).toEqual({ id: shape.id, part: 'anchor', anchorIndex: index });
      const edited = moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: index }, { x: 3, y: 4 }, projection);
      expect(edited.points[index]).toEqual({ timeSec: point.timeSec + 3, price: point.price + 4 });
      expect(edited.points.filter((_, i) => i !== index)).toEqual(shape.points.filter((_, i) => i !== index));
    });
    const moved = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    expect(moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: 1 }, { x: -40, y: -20 }, projection)).toBe(shape);
    let history = commitDrawings(createDrawingHistory(), [shape]);
    history = commitDrawings(history, [moved]);
    history = deleteDrawings(history, new Set([shape.id]));
    expect(undoDrawings(history).present).toEqual([moved]);
    expect(undoDrawings(undoDrawings(history)).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
  });
  it('places, hits, moves and deletes each single-point directional marker', () => {
    for (const [type, body, miss] of [
      ['arrow_left', { x: 24, y: 10 }, { x: -5, y: 10 }],
      ['arrow_right', { x: -4, y: 10 }, { x: 25, y: 10 }],
      ['flag', { x: 22, y: -9 }, { x: 35, y: 10 }],
    ] as const) {
      const shape = { ...drawing(type), points: [{ timeSec: 10, price: 10 }] };
      expect(drawingPointCount(type)).toBe(1);
      const scaledProjection = { timeToX: (x: number) => x * 2, priceToY: (y: number) => y * 2, xToTime: (x: number) => x / 2, yToPrice: (y: number) => y / 2 };
      expect(hitTestDrawings([shape], { x: body.x * 2, y: body.y * 2 }, scaledProjection, 2, 2)?.part).toBe('body');
      expect(hit([shape], 10, 10)).toEqual({ id: type, part: 'anchor', anchorIndex: 0 });
      expect(hit([shape], body.x, body.y, 1)?.part).toBe('body');
      expect(hit([shape], miss.x, miss.y, 1)).toBeNull();
      for (const part of [{ id: type, part: 'body' as const }, { id: type, part: 'anchor' as const, anchorIndex: 0 }]) {
        expect(moveDrawing(shape, part, { x: 5, y: -3 }, projection).points).toEqual([{ timeSec: 15, price: 7 }]);
      }
      let history = commitDrawings(createDrawingHistory(), [shape]);
      history = deleteDrawings(history, new Set([type]));
      expect(history.present).toEqual([]);
      expect(undoDrawings(history).present).toEqual([shape]);
      expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
      expect(undoDrawings(undoDrawings(history)).present).toEqual([]);
    }
  });
  it('scales vertical arrow hit geometry with physical-pixel marker size', () => {
    const scaledProjection: DrawingProjection = {
      ...projection,
      timeToX: time => time * 2,
      priceToY: price => price * 2,
    };
    const arrowUp = { ...drawing('arrow_up'), points: [{ timeSec: 10, price: 10 }] };
    const arrowDown = { ...drawing('arrow_down'), points: [{ timeSec: 10, price: 10 }] };

    expect(hitTestDrawings([arrowUp], { x: 20, y: 48 }, scaledProjection, 0.1, 2)?.part).toBe('body');
    expect(hitTestDrawings([arrowDown], { x: 20, y: -8 }, scaledProjection, 0.1, 2)?.part).toBe('body');
    // A point beyond the rendered shaft and arrow head remains outside the hit area.
    expect(hitTestDrawings([arrowUp], { x: 20, y: 56 }, scaledProjection, 0.1, 2)).toBeNull();
  });
  it('places, hits, drags, undoes and redoes a single-point price label', () => {
    const label: EditableDrawing = { id: 'price-label', type: 'price_label', color: '#2962ff', points: [{ timeSec: 10, price: 10 }] };
    expect(drawingPointCount('price_label')).toBe(1);
    expect(hit([label], 10, 10)).toEqual({ id: label.id, part: 'anchor', anchorIndex: 0 });
    expect(hit([label], 10, -20)?.part).toBe('body');
    expect(hit([label], 90, -20)).toBeNull();
    expect(hit([{ ...label, hidden: true }], 10, -20)).toBeNull();
    expect(hit([{ ...label, locked: true }], 10, 10)?.part).toBe('body');

    const movedAnchor = moveDrawing(label, { id: label.id, part: 'anchor', anchorIndex: 0 }, { x: 5, y: -3 }, projection);
    expect(movedAnchor.points).toEqual([{ timeSec: 15, price: 7 }]);
    const movedBody = moveDrawing(label, { id: label.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(movedBody.points).toEqual([{ timeSec: 15, price: 7 }]);
    expect(moveDrawing({ ...label, locked: true }, { id: label.id, part: 'body' }, { x: 5, y: -3 }, projection)).toMatchObject({ points: label.points });

    let history = commitDrawings(createDrawingHistory<EditableDrawing>(), [label]);
    history = commitDrawings(history, [movedBody]);
    history = deleteDrawings(history, new Set([label.id]));
    expect(history.present).toEqual([]);
    expect(undoDrawings(history).present).toEqual([movedBody]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([]);
    expect(undoDrawings(undoDrawings(history)).present).toEqual([label]);
  });
  it('hits and edits cross lines, arrow markers, ellipses and three-point triangles', () => {
    const single = (type: 'cross_line' | 'arrow_up' | 'arrow_down') => ({ ...drawing(type), points: [{ timeSec: 10, price: 10 }] });
    expect(hit([single('cross_line')], 60, 10)?.part).toBe('body');
    expect(hit([single('cross_line')], 10, 60)?.part).toBe('body');
    expect(hit([single('arrow_up')], 10, 24)?.part).toBe('body');
    expect(hit([single('arrow_up')], 10, -4)).toBeNull();
    expect(hit([single('arrow_down')], 10, -4)?.part).toBe('body');
    const ellipse = drawing('ellipse');
    expect(hit([ellipse], 20, 10)?.part).toBe('body');
    expect(hit([ellipse], 20, 20)).toBeNull();
    const triangle = { ...drawing('triangle'), points: [{ timeSec: 0, price: 0 }, { timeSec: 40, price: 0 }, { timeSec: 20, price: 30 }] };
    expect(hit([triangle], 30, 15)?.part).toBe('body');
    expect(hit([triangle], 20, 30)).toEqual({ id: 'triangle', part: 'anchor', anchorIndex: 2 });
    expect(hit([triangle], 20, 10)).toBeNull();
    const moved = moveDrawing(triangle, { id: triangle.id, part: 'anchor', anchorIndex: 2 }, { x: 3, y: 4 }, projection);
    expect(moved.points[2]).toEqual({ timeSec: 23, price: 34 });
    for (const shape of [single('cross_line'), single('arrow_up'), single('arrow_down'), ellipse, triangle]) {
      expect(moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection).points)
        .toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
    }
  });
  it('hits each rendered geometry and rejects points behind a ray', () => {
    expect(hit([drawing('trendline')], 20, 20)?.part).toBe('body');
    expect(hit([drawing('hline')], 80, 11)?.id).toBe('hline');
    expect(hit([drawing('vline')], 11, 80)?.id).toBe('vline');
    expect(hit([drawing('ray')], 100, 100)?.id).toBe('ray');
    expect(hit([drawing('ray')], 0, 0)).toBeNull();
    const nearVerticalRay = { ...drawing('ray'), points: [{ timeSec: 100, price: 100 }, { timeSec: 100.4, price: 110 }] };
    expect(hit([nearVerticalRay], 100.2, 500, 0)?.part).toBe('body');
    expect(hit([nearVerticalRay], 100.2, 50, 0)).toBeNull();
    expect(hit([drawing('rect')], 20, 24)?.id).toBe('rect');
    expect(hit([drawing('measure')], 20, 24)?.id).toBe('measure');
    expect(hit([drawing('fib')], 100, 20)?.id).toBe('fib');
    // The rendered Fibonacci retracement fills the bands between levels.
    expect(hit([drawing('fib')], 80, 18.8, 1)?.id).toBe('fib');
    expect(hit([drawing('fib')], 140, 20)).toBeNull();
  });
  it('hits and moves the new geometries', () => {
    const horizontal = { ...drawing('horizontal_ray'), points: [{ timeSec: 10, price: 10 }] };
    expect(hit([horizontal], 50, 10)?.part).toBe('body');
    expect(hit([horizontal], 0, 10)).toBeNull();
    expect(hit([drawing('extended')], 0, 0)?.part).toBe('body');
    expect(hit([drawing('extended')], 50, 50)?.part).toBe('body');
    expect(hit([drawing('arrow')], 20, 20)?.part).toBe('body');
    expect(hit([drawing('arrow')], 50, 50)).toBeNull();
    const circle = drawing('circle');
    expect(hit([circle], 10 + Math.sqrt(800), 10)?.part).toBe('body');
    expect(hit([circle], 15, 15)).toBeNull();
    for (const shape of [horizontal, drawing('extended'), drawing('arrow'), circle]) {
      const moved = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection);
      expect(moved.points).toEqual(shape.points.map(p => ({ timeSec: p.timeSec + 5, price: p.price - 3 })));
      const adjusted = moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: 0 }, { x: 5, y: -3 }, projection);
      expect(adjusted.points[0]).toEqual({ timeSec: 15, price: 7 });
    }
  });
  it('picks topmost visible object and editable anchor, while locked objects only select', () => {
    const lower = drawing('trendline', 'lower'), upper = drawing('trendline', 'upper');
    expect(hit([lower, upper], 10, 10)).toEqual({ id: 'upper', part: 'anchor', anchorIndex: 0 });
    expect(hit([lower, { ...upper, hidden: true }], 10, 10)?.id).toBe('lower');
    expect(hit([{ ...upper, locked: true }], 10, 10)).toEqual({ id: 'upper', part: 'body' });
  });
  it('moves a handle or the whole drawing in screen coordinates, without editing locked shapes', () => {
    const shape = drawing('rect');
    const moved = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: 5, y: -3 }, projection);
    expect(moved.points).toEqual([{ timeSec: 15, price: 7 }, { timeSec: 35, price: 27 }]);
    const anchor = moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: 1 }, { x: 5, y: -3 }, projection);
    expect(anchor.points).toEqual([shape.points[0], { timeSec: 35, price: 27 }]);
    const locked = { ...shape, locked: true };
    expect(moveDrawing(locked, { id: shape.id, part: 'body' }, { x: 5, y: 5 }, projection)).toBe(locked);
    expect(shape.points[0]).toEqual({ timeSec: 10, price: 10 });
  });
  it('moves horizontal and vertical lines only along their visible axis', () => {
    const horizontal = { ...drawing('hline'), points: [{ timeSec: 10, price: 10 }] };
    const vertical = { ...drawing('vline'), points: [{ timeSec: 10, price: 10 }] };

    expect(moveDrawing(horizontal, { id: horizontal.id, part: 'body' }, { x: 5, y: -3 }, projection).points)
      .toEqual([{ timeSec: 10, price: 7 }]);
    expect(moveDrawing(horizontal, { id: horizontal.id, part: 'body' }, { x: 5, y: 0 }, projection)).toBe(horizontal);
    expect(moveDrawing(vertical, { id: vertical.id, part: 'body' }, { x: 5, y: -3 }, projection).points)
      .toEqual([{ timeSec: 15, price: 10 }]);
    expect(moveDrawing(vertical, { id: vertical.id, part: 'body' }, { x: 0, y: -3 }, projection)).toBe(vertical);
  });
  it('creates, hits, edits, cancels by discard, and undoes a two-anchor speed/resistance fan', () => {
    const shape: EditableDrawing = {
      id: 'fib-fan', type: 'fib_speed_resist_fan', color: '#2962ff', reverse: false,
      points: [{ timeSec: 10, price: 10 }, { timeSec: 30, price: 30 }],
    };
    expect(drawingPointCount('fib_speed_resist_fan')).toBe(2);
    // The second anchor is the 0 level when reverse=false; the fan rays begin at point 0.
    expect(hit([shape], 20, 20, 0.01)).toEqual({ id: 'fib-fan', part: 'body' });
    expect(hit([shape], 10, 10, 0.01)).toEqual({ id: 'fib-fan', part: 'anchor', anchorIndex: 0 });
    const movedAnchor = moveDrawing(shape, { id: shape.id, part: 'anchor', anchorIndex: 1 }, { x: 4, y: -2 }, projection);
    expect(movedAnchor.points).toEqual([shape.points[0], { timeSec: 34, price: 28 }]);
    const movedBody = moveDrawing(shape, { id: shape.id, part: 'body' }, { x: -3, y: 5 }, projection);
    expect(movedBody.points).toEqual(shape.points.map(point => ({ timeSec: point.timeSec - 3, price: point.price + 5 })));
    expect(movedBody.reverse).toBe(false);

    let history = commitDrawings(createDrawingHistory<EditableDrawing>(), [shape]);
    history = commitDrawings(history, [movedBody]);
    expect(undoDrawings(history).present).toEqual([shape]);
    expect(redoDrawings(undoDrawings(history)).present).toEqual([movedBody]);
    // A pending two-point draft is not committed; the same empty history represents Escape/right-click cancel.
    expect(createDrawingHistory<EditableDrawing>().present).toEqual([]);
  });

  it('uses reverse for price and bar-index levels and supports irregular time projections', () => {
    const timeBars = [0, 10, 30, 60];
    const irregular: DrawingProjection = {
      ...projection,
      timeToX: time => time,
      timeToBarIndex: time => {
        const exact = timeBars.indexOf(time);
        if (exact >= 0) return exact;
        return null;
      },
      barIndexToX: index => timeBars[Math.floor(index + 0.5)] ?? null,
    };
    const shape: EditableDrawing = {
      id: 'reversed-fan', type: 'fib_speed_resist_fan', color: 'blue', reverse: true,
      points: [{ timeSec: 0, price: 10 }, { timeSec: 30, price: 30 }],
    };
    expect(hitTestDrawings([shape], { x: 10, y: 15 }, irregular, 0.01, 1)).toEqual({ id: shape.id, part: 'body' });
  });
  it('undoes and redoes whole operations including deletion, and clears the redo branch on new edits', () => {
    const a = drawing('rect'), b = drawing('ray');
    let h = createDrawingHistory<EditableDrawing>();
    h = commitDrawings(h, [a, b]);
    h = deleteDrawings(h, new Set([a.id, b.id]));
    expect(h.present).toHaveLength(0);
    h = undoDrawings(h);
    expect(h.present.map((x) => x.id)).toEqual([a.id, b.id]);
    expect(redoDrawings(h).present).toHaveLength(0);
    h = commitDrawings(h, [a]);
    expect(h.future).toHaveLength(0);
    expect(commitDrawings(h, h.present)).toBe(h);
    expect(deleteDrawings(createDrawingHistory([{ ...a, locked: true }]), new Set([a.id])).present).toHaveLength(1);
  });
});



describe('drawing property commits', () => {
  it('makes one undoable edit without changing geometry or the original draft', () => {
    const original = { ...drawing('trendline'), color: '#2962ff' };
    const history = createDrawingHistory([original]);
    const draft = { ...original, color: '#ff0000', lineWidth: 3, lineStyle: 'dashed' as const, points: [] };
    const edited = commitDrawingProperties(history, draft);
    expect(edited.past).toHaveLength(1);
    expect(edited.present[0]).toMatchObject({ color: '#ff0000', lineWidth: 3, lineStyle: 'dashed', points: original.points });
    expect(undoDrawings(edited).present).toEqual(history.present);
    expect(redoDrawings(undoDrawings(edited)).present).toEqual(edited.present);
    expect(history.present[0].color).toBe('#2962ff');
  });
  it('ignores missing, locked, unsupported and invalid edits', () => {
    const original = { ...drawing('trendline'), color: '#2962ff' };
    const history = createDrawingHistory([original]);
    expect(commitDrawingProperties(history, { ...original, id: 'missing' })).toBe(history);
    expect(commitDrawingProperties(history, { ...original, color: 'invalid' })).toBe(history);
    const locked = createDrawingHistory([{ ...original, locked: true }]);
    expect(commitDrawingProperties(locked, { ...original, color: '#ff0000' })).toBe(locked);
    const unsupported = createDrawingHistory([{ ...original, type: 'fib' as const }]);
    expect(commitDrawingProperties(unsupported, { ...original, color: '#ff0000' })).toBe(unsupported);
  });
  it.each(['dot', 'price_label'] as const)('supports color-only property edits for %s', type => {
    expect(supportsDrawingProperties({ ...drawing(type), color: '#2962ff' })).toBe(true);
    expect(supportsDrawingLineProperties(type)).toBe(false);
    const original = { ...drawing(type), color: '#2962ff', lineWidth: 4, lineStyle: 'dotted' as const };
    const history = createDrawingHistory([original]);
    const edited = commitDrawingProperties(history, { ...original, color: '#ff0000', lineWidth: 2, lineStyle: 'dashed' });
    expect(edited.present[0]).toMatchObject({ color: '#ff0000', lineWidth: 4, lineStyle: 'dotted', points: original.points });
    expect(undoDrawings(edited).present).toEqual(history.present);
    expect(redoDrawings(undoDrawings(edited)).present).toEqual(edited.present);
  });
});
