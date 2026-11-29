import { describe, expect, it } from 'vitest';
import { parseRustPaneState, parseWorkspaceLayout, setDrawingsCollapsed } from './workspace-layout';

describe('drawing tree view preference', () => {
  it('defaults legacy and malformed values to expanded and preserves legacy data on toggle', () => {
    const legacy = { drawings: [], customLegacyField: { value: 7 } };
    expect(parseRustPaneState(legacy).drawingsCollapsed).toBeUndefined();
    expect(parseRustPaneState({ drawingsCollapsed: 'true' }).drawingsCollapsed).toBeUndefined();
    expect(setDrawingsCollapsed(legacy, true)).toEqual({ ...legacy, drawingsCollapsed: true });
  });

  it('round trips per pane and survives the canvas parsing used before subsequent writes', () => {
    const first = setDrawingsCollapsed({ drawings: [] }, true);
    const second = setDrawingsCollapsed({ drawings: [] }, false);
    const workspace = parseWorkspaceLayout(JSON.stringify({
      charts: [{ id: 'first', symbol: 'BTCUSDT', interval: '15' }, { id: 'second', symbol: 'ETHUSDT', interval: '5' }],
      chartStates: { first, second },
    }));
    const parsedFirst = parseRustPaneState(workspace.chartStates.first);
    expect(parsedFirst.drawingsCollapsed).toBe(true);
    expect(parseRustPaneState(workspace.chartStates.second).drawingsCollapsed).toBe(false);
    expect(parseRustPaneState({ ...parsedFirst, drawings: [] }).drawingsCollapsed).toBe(true);
    expect(setDrawingsCollapsed(first, false).drawings).toEqual(first.drawings);
    expect(second.drawingsCollapsed).toBe(false);
  });
});

it('restores valid text notes and rejects malformed input', () => {
  const note = { id: 'n', type: 'text_note', color: '#2962ff', text: 'Hello\nworld', points: [{ timeSec: 1, price: 2 }] };
  expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [note] }))).drawings).toEqual([note]);
  for (const text of ['', '   ', 'a\nb\nc\nd\ne', 'x'.repeat(161)]) {
    expect(parseRustPaneState({ drawings: [{ ...note, text }] }).drawings).toEqual([]);
  }
});

it('restores only finite four-point ABCD patterns', () => {
  const shape = { id: 'abcd', type: 'abcd_pattern', color: 'blue', points: [
    { timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }, { timeSec: 3, price: 2 }, { timeSec: 4, price: 4 },
  ] };
  expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings: [shape] }))).drawings).toEqual([shape]);
  expect(parseRustPaneState({ drawings: [{ ...shape, points: shape.points.slice(0, 3) }, { ...shape, points: [...shape.points.slice(0, 3), { timeSec: NaN, price: 1 }] }] }).drawings).toEqual([]);
});

it('preserves the registered D03-D10 drawings across pane parsing', () => {
  const drawings = [
    { id: 'curve', type: 'curve', color: '#2962ff', points: [{ timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }] },
    { id: 'anchored', type: 'anchored_text', color: '#2962ff', text: 'A', points: [{ timeSec: 1, price: 2 }] },
    { id: 'risk', type: 'long_position', color: '#089981', points: [{ timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }] },
    { id: 'cycle', type: 'time_cycles', color: '#f23645', points: [{ timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }] },
  ];
  expect(parseRustPaneState(JSON.parse(JSON.stringify({ drawings }))).drawings.map(item => item.type)).toEqual(drawings.map(item => item.type));
});
