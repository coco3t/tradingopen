import { afterEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
});

async function loadModules(options: {
  drawings?: unknown[];
  otherDrawings?: unknown[];
  groups?: unknown[];
  otherGroups?: unknown[];
  indicators?: unknown[];
  activeChartIndex?: number;
  locale?: 'en' | 'zh';
} = {}) {
  storage.clear();
  storage.set('tradingopen_workspace_v1', JSON.stringify({
    schemaVersion: 1,
    engine: 'rust',
    layout: options.activeChartIndex === 1 ? '1x2' : '1x1',
    activeChartIndex: options.activeChartIndex ?? 0,
    charts: [
      { id: 'pane_object_tree', symbol: 'BTCUSDT', interval: '15', chartType: 1 },
      { id: 'pane_other', symbol: 'ETHUSDT', interval: '5', chartType: 1 },
    ],
    syncSymbol: true,
    syncInterval: false,
    theme: 'light',
    locale: options.locale ?? 'en',
    chartStates: {
      pane_object_tree: { drawings: options.drawings ?? [], drawingGroups: options.groups ?? [] },
      pane_other: { drawings: options.otherDrawings ?? [], drawingGroups: options.otherGroups ?? [] },
    },
  }));
  const indicators = options.indicators ?? [];
  const activeChartId = options.activeChartIndex === 1 ? 'pane_other' : 'pane_object_tree';
  storage.set('tradingopen_pine_workspace_v1', JSON.stringify({
    tabs: [{ id: 'tab_default', title: 'Default', code: '', isModified: false }],
    activeTabId: 'tab_default',
    activeIndicators: indicators,
    indicatorsByChart: { [activeChartId]: indicators },
  }));

  vi.resetModules();
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { ObjectTreeTab } = await import('../src/components/ObjectTreeTab');
  const bridge = await import('../src/chart/drawing-object-bridge');
  return { React, renderToStaticMarkup, ObjectTreeTab, bridge };
}

afterEach(() => {
  vi.resetModules();
  storage.clear();
});

describe('ObjectTreeTab', () => {
  it('keeps the empty state when the active pane has no objects', async () => {
    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules();
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('No active indicators or drawings.');
    expect(markup).not.toContain('Drawings (');
    expect(markup).not.toContain('Pine Indicators (');
  });

  it('lists active pane drawings and keeps Pine indicators visible', async () => {
    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules({
      drawings: [{
        id: 'line_1', type: 'trendline', color: '#2962ff',
        points: [{ timeSec: 10, price: 100 }, { timeSec: 20, price: 110 }],
      }],
      indicators: [{
        scriptId: 'pine_1', title: 'EMA', version: 5, code: 'plot(close)', overlay: true,
        visible: true, inputValues: {},
      }],
    });
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('Drawings (1)');
    expect(markup).toContain('Trend Line');
    expect(markup).toContain('Pine Indicators (1)');
    expect(markup).toContain('EMA');
  });

  it('lists a restored speed/resistance fan as approximate', async () => {
    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules({
      drawings: [{ id: 'fan-1', type: 'fib_speed_resist_fan', color: '#2962ff', reverse: false,
        points: [{ timeSec: 10, price: 20 }, { timeSec: 30, price: 40 }] }],
    });
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('Fib speed/resistance fan');
    expect(markup).toContain('approximate');
    expect(markup).toContain('2 points');
  });

  it('switches the drawing list with the active chart pane', async () => {
    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules({
      activeChartIndex: 1,
      drawings: [{
        id: 'pane_zero_line', type: 'hline', color: '#2962ff',
        points: [{ timeSec: 10, price: 100 }],
      }],
      otherDrawings: [{
        id: 'pane_one_ray', type: 'ray', color: '#2962ff',
        points: [{ timeSec: 10, price: 100 }, { timeSec: 20, price: 110 }],
      }],
    });
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('Ray');
    expect(markup).not.toContain('Horizontal Line');
  });

  it('restores groups only for the active pane and renders membership and collapse', async () => {
    const drawing = { id: 'line_1', type: 'hline', color: '#2962ff', points: [{ timeSec: 10, price: 100 }] };
    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules({
      drawings: [drawing], groups: [{ id: 'g1', name: 'Hidden group', collapsed: true, drawingIds: ['line_1'] }],
      otherGroups: [{ id: 'g2', name: 'Other pane', collapsed: false, drawingIds: [] }],
    });
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('Hidden group (1)');
    expect(markup).not.toContain('Horizontal Line');
    expect(markup).not.toContain('Other pane');
    expect(markup).toContain('Dissolve group Hidden group (keep drawings)');
    expect(markup).toContain('Delete unlocked drawings in group Hidden group (keep group)');
    expect(markup).toContain('Hide drawings in group Hidden group');
  });

  it('localizes object tree labels, empty state, and drawing actions', async () => {
    const empty = await loadModules({ locale: 'zh' });
    const emptyMarkup = empty.renderToStaticMarkup(empty.React.createElement(empty.ObjectTreeTab));
    expect(emptyMarkup).toContain('当前没有指标或绘图。');

    const { React, renderToStaticMarkup, ObjectTreeTab } = await loadModules({
      locale: 'zh',
      drawings: [{
        id: 'line_1', type: 'trendline', color: '#2962ff', locked: false, hidden: false,
        points: [{ timeSec: 10, price: 100 }, { timeSec: 20, price: 110 }],
      }],
    });
    const markup = renderToStaticMarkup(React.createElement(ObjectTreeTab));
    expect(markup).toContain('绘图 (1)');
    expect(markup).toContain('趋势线');
    expect(markup).toContain('aria-label="隐藏绘图"');
    expect(markup).toContain('aria-label="锁定绘图"');
    expect(markup).not.toContain('Drawings (1)');
  });
});

describe('drawing object command bridge', () => {
  it('routes commands and selection by pane and reports Canvas availability', async () => {
    const { bridge } = await loadModules();
    const paneA: Array<{ type: string }> = [];
    const paneB: Array<{ type: string }> = [];
    const unsubscribeA = bridge.subscribeDrawingObjectCommands('pane_a', (command) => paneA.push(command));
    const unsubscribeB = bridge.subscribeDrawingObjectCommands('pane_b', (command) => paneB.push(command));

    expect(bridge.getDrawingObjectBridgeStatus('pane_a')).toBe(true);
    bridge.dispatchDrawingObjectCommand('pane_a', { type: 'select', drawingId: 'draw_a' });
    bridge.dispatchDrawingObjectCommand('pane_a', { type: 'delete', drawingId: 'draw_a' });
    bridge.dispatchDrawingObjectCommand('pane_a', { type: 'delete-group-drawings', drawingIds: ['draw_a'] });

    expect(paneA.map((command) => command.type)).toEqual(['select', 'delete', 'delete-group-drawings']);
    expect(paneB).toEqual([]);
    // Selection is cleared by the Canvas only if deletion actually succeeds.
    expect(bridge.getSelectedDrawingObject('pane_a')).toBe('draw_a');
    expect(bridge.getSelectedDrawingObject('pane_b')).toBeNull();

    unsubscribeA();
    unsubscribeB();
    expect(bridge.getDrawingObjectBridgeStatus('pane_a')).toBe(false);
  });

  it('commits group edits once, skips missing IDs and locked deletion, and restores membership on undo', async () => {
    const { bridge } = await loadModules();
    const { createDrawingHistory, undoDrawings, redoDrawings } = await import('../src/chart/drawing-interaction');
    const { parseRustPaneState } = await import('../src/chart/workspace-layout');
    const drawing = (id: string, locked = false) => ({ id, type: 'hline' as const, color: '#000', points: [{ timeSec: 1, price: 2 }], locked });
    const pane = { drawings: [drawing('a'), drawing('b', true), drawing('other')], drawingGroups: [{ id: 'g', name: 'Group', collapsed: false, drawingIds: ['a', 'b', 'missing'] }], legacy: 'preserved' };
    const ids = pane.drawingGroups[0].drawingIds;
    let history = createDrawingHistory(pane.drawings);
    history = bridge.applyDrawingObjectEdit(history, { type: 'set-group-visibility', drawingIds: ids, hidden: true });
    expect(history.past).toHaveLength(1);
    expect(history.present.map(d => !!d.hidden)).toEqual([true, true, false]);
    history = undoDrawings(history);
    expect(history.present.map(d => !!d.hidden)).toEqual([false, false, false]);
    history = redoDrawings(history);
    history = bridge.applyDrawingObjectEdit(history, { type: 'delete-group-drawings', drawingIds: ids });
    expect(history.past).toHaveLength(2);
    expect(history.present.map(d => d.id)).toEqual(['b', 'other']);
    const restored = parseRustPaneState({ ...pane, drawings: undoDrawings(history).present });
    expect(restored.drawingGroups?.[0].drawingIds).toEqual(ids);
    expect(restored.drawings.map(d => d.id)).toEqual(['a', 'b', 'other']);
    const noChange = bridge.applyDrawingObjectEdit(history, { type: 'delete-group-drawings', drawingIds: ids });
    expect(noChange).toBe(history);
    const unlocked = bridge.applyDrawingObjectEdit(history, { type: 'set-group-lock', drawingIds: ids, locked: false });
    expect(unlocked.past).toHaveLength(3);
    expect(unlocked.present.find(d => d.id === 'b')?.locked).toBe(false);
    expect(undoDrawings(unlocked).present.find(d => d.id === 'b')?.locked).toBe(true);
  });
});
