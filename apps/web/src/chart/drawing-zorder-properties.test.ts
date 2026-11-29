import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof globalThis.localStorage === 'undefined') {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, String(v)); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      },
    });
  }
  globalThis.localStorage.setItem(
    'tradingopen_workspace_v1',
    JSON.stringify({
      schemaVersion: 1,
      engine: 'rust',
      layout: '1x1',
      activeChartIndex: 0,
      charts: [{ id: 'pane_0', symbol: 'BTCUSDT', interval: '15', chartType: 1 }],
      chartStates: {
        pane_0: {
          drawings: [
            { id: 'first', type: 'dot', color: '#2962ff', points: [{ timeSec: 100, price: 10 }] },
            { id: 'second', type: 'price_label', color: '#089981', points: [{ timeSec: 200, price: 20 }] },
          ],
        },
      },
    }),
  );
});

import { cloneDrawing, createDrawingHistory, redoDrawings, undoDrawings } from './drawing-interaction';
import {
  applyDrawingObjectEdit,
  commitDrawingProperties,
  publishDrawingObjectsSelection,
  getSelectedDrawingObjects,
  getSelectedDrawingObject,
  subscribeDrawingObjectsSelection,
  subscribeDrawingObjectCommands,
} from './drawing-object-bridge';
import {
  supportsDrawingLineProperties,
  supportsDrawingProperties,
  type ChartDrawing,
} from './DrawingToolbar';
import { ObjectTreeTab } from '../components/ObjectTreeTab';
import { useChartStore } from '../stores/chartStore';

const makeDrawing = (id: string, type: ChartDrawing['type'], extra: Partial<ChartDrawing> = {}): ChartDrawing => ({
  id,
  type,
  color: '#2962ff',
  points:
    type === 'rotated_rectangle'
      ? [{ timeSec: 100, price: 10 }, { timeSec: 200, price: 20 }, { timeSec: 200, price: 30 }]
      : [{ timeSec: 100, price: 10 }],
  ...extra,
});

describe('drawing z-order (bring to front / send to back)', () => {
  it('publishes deduplicated multi-selection while preserving single-selection compatibility', () => {
    const seen: string[][] = [];
    const unsubscribe = subscribeDrawingObjectsSelection('multi-test', ids => seen.push(ids));
    publishDrawingObjectsSelection('multi-test', ['a', 'b', 'a']);
    expect(getSelectedDrawingObjects('multi-test')).toEqual(['a', 'b']);
    expect(getSelectedDrawingObject('multi-test')).toBeNull();
    publishDrawingObjectsSelection('multi-test', ['b']);
    expect(getSelectedDrawingObject('multi-test')).toBe('b');
    expect(seen).toEqual([[], ['a', 'b'], ['b']]);
    unsubscribe();
  });

  it('applies a valid color to unlocked group members in one history entry', () => {
    const a = makeDrawing('a', 'hline');
    const b = makeDrawing('b', 'dot', { locked: true });
    const h0 = createDrawingHistory([a, b]);
    const h1 = applyDrawingObjectEdit(h0, { type: 'set-group-color', drawingIds: ['a', 'b'], color: '#ff0000' });
    expect(h1.present.map(d => d.color)).toEqual(['#ff0000', '#2962ff']);
    expect(h1.past).toHaveLength(1);
    expect(applyDrawingObjectEdit(h1, { type: 'set-group-color', drawingIds: ['a'], color: 'red' })).toBe(h1);
  });

  it('reorders drawings with single-step undo and redo', () => {
    const a = makeDrawing('a', 'hline');
    const b = makeDrawing('b', 'dot');
    const c = makeDrawing('c', 'price_label');
    const h0 = createDrawingHistory([a, b, c]);

    // Bring 'a' to front -> [b, c, a]
    const h1 = applyDrawingObjectEdit(h0, { type: 'bring-to-front', drawingId: 'a' });
    expect(h1.present.map((d) => d.id)).toEqual(['b', 'c', 'a']);
    expect(h1.past).toHaveLength(1);

    // No-op when already at front
    expect(applyDrawingObjectEdit(h1, { type: 'bring-to-front', drawingId: 'a' })).toBe(h1);

    // Single-step undo restores [a, b, c]; redo restores [b, c, a]
    const h1Undo = undoDrawings(h1);
    expect(h1Undo.present.map((d) => d.id)).toEqual(['a', 'b', 'c']);
    expect(redoDrawings(h1Undo).present.map((d) => d.id)).toEqual(['b', 'c', 'a']);

    // Send 'a' to back -> [a, b, c]
    const h2 = applyDrawingObjectEdit(h1, { type: 'send-to-back', drawingId: 'a' });
    expect(h2.present.map((d) => d.id)).toEqual(['a', 'b', 'c']);
    expect(applyDrawingObjectEdit(h2, { type: 'send-to-back', drawingId: 'a' })).toBe(h2);
    expect(undoDrawings(h2).present.map((d) => d.id)).toEqual(['b', 'c', 'a']);
  });

  it('moves one layer at a time and keeps the selected object in place for undo/redo', () => {
    const h0 = createDrawingHistory(['a', 'b', 'c'].map(id => makeDrawing(id, 'hline')));
    const forward = applyDrawingObjectEdit(h0, { type: 'bring-forward', drawingId: 'b' });
    expect(forward.present.map(d => d.id)).toEqual(['a', 'c', 'b']);
    expect(undoDrawings(forward).present.map(d => d.id)).toEqual(['a', 'b', 'c']);
    expect(redoDrawings(undoDrawings(forward)).present.map(d => d.id)).toEqual(['a', 'c', 'b']);

    const backward = applyDrawingObjectEdit(forward, { type: 'send-backward', drawingId: 'b' });
    expect(backward.present.map(d => d.id)).toEqual(['a', 'b', 'c']);
    expect(applyDrawingObjectEdit(h0, { type: 'send-backward', drawingId: 'a' })).toBe(h0);
    expect(applyDrawingObjectEdit(h0, { type: 'bring-forward', drawingId: 'c' })).toBe(h0);
  });

  it('ignores unknown drawing IDs without dirtying history', () => {
    const h0 = createDrawingHistory([makeDrawing('a', 'hline')]);
    expect(applyDrawingObjectEdit(h0, { type: 'bring-to-front', drawingId: 'missing' })).toBe(h0);
    expect(applyDrawingObjectEdit(h0, { type: 'send-to-back', drawingId: 'missing' })).toBe(h0);
  });
});

describe('drawing 45-degree alignment', () => {
  it('aligns a two-anchor drawing in data coordinates as one undoable edit', () => {
    const source = makeDrawing('line', 'trendline', {
      points: [{ timeSec: 10, price: 100 }, { timeSec: 16, price: 103 }],
    });
    const h0 = createDrawingHistory([source]);
    const h1 = applyDrawingObjectEdit(h0, { type: 'align-to-45', drawingId: 'line' });
    expect(h1.present[0].points).toEqual([{ timeSec: 10, price: 100 }, { timeSec: 16, price: 106 }]);
    expect(h1.past).toHaveLength(1);
    expect(undoDrawings(h1).present[0].points).toEqual(source.points);
  });

  it('leaves unsupported or degenerate drawings unchanged', () => {
    const onePoint = makeDrawing('dot', 'dot');
    const vertical = makeDrawing('vertical', 'trendline', { points: [{ timeSec: 10, price: 100 }, { timeSec: 10, price: 103 }] });
    const h0 = createDrawingHistory([onePoint, vertical]);
    expect(applyDrawingObjectEdit(h0, { type: 'align-to-45', drawingId: 'dot' })).toBe(h0);
    expect(applyDrawingObjectEdit(h0, { type: 'align-to-45', drawingId: 'vertical' })).toBe(h0);
  });
});

describe('drawing clone', () => {
  it('deep-copies geometry, creates one undo step, and makes the copy editable', () => {
    const source = makeDrawing('source', 'trendline', { locked: true, hidden: true, text: 'keep style' });
    const history = createDrawingHistory([source]);
    const next = cloneDrawing(history, 'source', 'source-copy');

    expect(next.present).toHaveLength(2);
    expect(next.present[1]).toMatchObject({ id: 'source-copy', locked: false, hidden: false, text: 'keep style' });
    expect(next.present[1].points).not.toBe(source.points);
    expect(next.present[1].points).toEqual(source.points);
    expect(next.past).toHaveLength(1);
    expect(cloneDrawing(next, 'source', 'source-copy')).toBe(next);
    expect(cloneDrawing(next, 'missing', 'another-copy')).toBe(next);
  });
});

describe('drawing visibility bridge', () => {
  it('toggles one drawing visibility without changing its geometry', () => {
    const source = makeDrawing('source', 'trendline');
    const history = createDrawingHistory([source]);
    const hidden = applyDrawingObjectEdit(history, { type: 'toggle-visibility', drawingId: 'source' });
    expect(hidden.present[0]).toMatchObject({ id: 'source', hidden: true, points: source.points });
    expect(undoDrawings(hidden).present[0].hidden).toBeUndefined();
  });
});

describe('drawing property editing for dot, price_label, and rotated_rectangle', () => {
  it('supports color-only editing for dot/price_label and full line styling for rotated_rectangle', () => {
    const dot = makeDrawing('d1', 'dot');
    const priceLabel = makeDrawing('p1', 'price_label');
    const rotRect = makeDrawing('r1', 'rotated_rectangle');

    expect(supportsDrawingProperties(dot)).toBe(true);
    expect(supportsDrawingProperties(priceLabel)).toBe(true);
    expect(supportsDrawingProperties(rotRect)).toBe(true);
    expect(supportsDrawingLineProperties('dot')).toBe(false);
    expect(supportsDrawingLineProperties('price_label')).toBe(false);
    expect(supportsDrawingLineProperties('rotated_rectangle')).toBe(true);

    const h0 = createDrawingHistory([dot, priceLabel, rotRect]);
    const h1 = commitDrawingProperties(h0, { ...dot, color: '#089981', lineWidth: 4, lineStyle: 'dashed' });
    expect(h1.present[0].color).toBe('#089981');
    expect(h1.present[0].lineWidth).toBeUndefined();

    const h2 = commitDrawingProperties(h1, { ...priceLabel, color: '#f23645' });
    expect(h2.present[1].color).toBe('#f23645');

    const h3 = commitDrawingProperties(h2, { ...rotRect, color: '#ff9800', lineWidth: 3, lineStyle: 'dotted' });
    expect(h3.present[2]).toMatchObject({ color: '#ff9800', lineWidth: 3, lineStyle: 'dotted' });
    expect(undoDrawings(h3).present[2]).toMatchObject({ color: '#2962ff' });
  });

  it('rejects edits on locked drawings or invalid colors/widths', () => {
    const lockedDot = makeDrawing('d1', 'dot', { locked: true });
    const h0 = createDrawingHistory([lockedDot]);
    expect(commitDrawingProperties(h0, { ...lockedDot, color: '#089981' })).toBe(h0);

    const rotRect = makeDrawing('r1', 'rotated_rectangle');
    const h1 = createDrawingHistory([rotRect]);
    expect(commitDrawingProperties(h1, { ...rotRect, color: 'not-a-hex' })).toBe(h1);
    expect(commitDrawingProperties(h1, { ...rotRect, lineWidth: 99 })).toBe(h1);
    expect(commitDrawingProperties(h1, { ...rotRect, backgroundColor: 'not-a-hex' })).toBe(h1);
    expect(commitDrawingProperties(h1, { ...rotRect, backgroundOpacity: 1.5 })).toBe(h1);
  });

  it('commits backgroundColor and backgroundOpacity for rect drawings', () => {
    const rect = makeDrawing('rect1', 'rect');
    const h0 = createDrawingHistory([rect]);
    const h1 = commitDrawingProperties(h0, { ...rect, color: '#089981', backgroundColor: '#ff9800', backgroundOpacity: 0.35 });
    expect(h1.present[0]).toMatchObject({ color: '#089981', backgroundColor: '#ff9800', backgroundOpacity: 0.35 });
  });
});

describe('ObjectTreeTab z-order controls', () => {
  it('renders Bring to front and Send to back controls for drawings', () => {
    const state = useChartStore.getState();
    const chartId = state.charts[state.activeChartIndex]?.id ?? 'pane_0';
    const unsub = subscribeDrawingObjectCommands(chartId, vi.fn());
    try {
      const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
      expect(markup).toMatch(/Bring to front|置于顶层/);
      expect(markup).toMatch(/Send to back|置于底层/);
    } finally {
      unsub();
    }
  });
});
