import { describe, expect, it } from 'vitest';
import { DrawingTemplateService, commitDrawingTemplate, type DrawingTemplateTarget } from './drawing-template-service';
import { createDrawingHistory, undoDrawings } from './drawing-interaction';
import type { ChartDrawing } from './DrawingToolbar';

function setup() {
  const entries = new Map<string, string>();
  let history = createDrawingHistory<ChartDrawing>([{ id: 'd', type: 'trendline', points: [{ timeSec: 1, price: 2 }], color: '#123456', lineWidth: 2, text: 'keep', hidden: true }]);
  let chartId = 'a';
  const target = (): DrawingTemplateTarget => ({ chartId, drawing: history.present[0] ?? null, commit: (id, tool, style) => {
    const current = history.present.find(d => d.id === id);
    if (!current || current.locked || current.type !== tool) return false;
    history = commitDrawingTemplate(history, id, tool, style); return true;
  } });
  const adapter = {
    getDrawingTemplates: async (tool: string) => [...entries.keys()].filter(k => k.startsWith(tool + ':')).map(k => k.slice(tool.length + 1)),
    loadDrawingTemplate: async (tool: string, name: string) => { const value = entries.get(`${tool}:${name}`); if (!value) throw new Error('missing'); return value; },
    saveDrawingTemplate: async (tool: string, name: string, value: string) => { entries.set(`${tool}:${name}`, value); },
    removeDrawingTemplate: async (tool: string, name: string) => { entries.delete(`${tool}:${name}`); },
  };
  return { entries, adapter, target, service: new DrawingTemplateService(adapter, target), get history() { return history; },
    setHistory: (value: typeof history) => { history = value; }, changeChart: () => { chartId = 'b'; } };
}
describe('drawing style templates', () => {
  it.each(['dot', 'price_label'] as const)('saves and applies color-only styles for %s, preserving geometry, lock state and undo history', async type => {
    const s = setup();
    const marker: ChartDrawing = { id: 'marker', type, points: [{ timeSec: 1, price: 2 }], color: '#123456', lineWidth: 4, lineStyle: 'dotted', locked: false };
    s.setHistory(createDrawingHistory([marker]));
    await s.service.save('color');
    expect(JSON.parse(s.entries.get(`${type}:color`)!)).toEqual({ kind: 'rust-drawing-style', version: 2, tool: type, style: { color: '#123456' } });

    const moved = { ...marker, points: [{ timeSec: 8, price: 9 }], color: '#abcdef' };
    s.setHistory(createDrawingHistory([moved]));
    await s.service.apply('color');
    expect(s.history.present[0]).toMatchObject({ color: '#123456', points: moved.points, lineWidth: 4, lineStyle: 'dotted' });
    expect(undoDrawings(s.history).present[0].color).toBe('#abcdef');

    s.entries.set(`${type}:legacy`, JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: type, style: { color: '#fedcba', lineWidth: 2, lineStyle: 'dashed' } }));
    await s.service.apply('legacy');
    expect(s.history.present[0]).toMatchObject({ color: '#fedcba', lineWidth: 4, lineStyle: 'dotted' });
    expect(commitDrawingTemplate(createDrawingHistory([{ ...marker, locked: true }]), 'marker', type, { color: '#ffffff' }).present[0].color).toBe('#123456');
  });
  it('saves style only, applies to the latest geometry with undo, and deletes', async () => {
    const s = setup(); await s.service.save(' test ');
    expect(JSON.parse(s.entries.get('trendline:test')!)).toEqual({ kind: 'rust-drawing-style', version: 2, tool: 'trendline', style: { color: '#123456', lineWidth: 2 } });
    const edited = { ...s.history.present[0], points: [{ timeSec: 5, price: 7 }], color: '#ffffff' };
    s.setHistory(createDrawingHistory([edited])); await s.service.apply('test');
    expect(s.history.present[0]).toMatchObject({ color: '#123456', points: edited.points, text: 'keep', hidden: true });
    expect(undoDrawings(s.history).present[0].color).toBe('#ffffff');
    await s.service.remove('trendline', 'test'); expect(await s.service.list('trendline')).toEqual([]);
  });
  it('rejects duplicates, mismatched tools, and unsupported content while preserving legacy entries', async () => {
    const s = setup(); await s.service.save('x'); await expect(s.service.save('x')).rejects.toThrow('already exists');
    s.entries.set('trendline:legacy', JSON.stringify({ color: '#abcdef', lineStyle: 'dashed' }));
    await s.service.apply('legacy'); expect(s.history.present[0].color).toBe('#abcdef');
    s.entries.set('trendline:bad', JSON.stringify({ kind: 'rust-drawing-style', version: 1, tool: 'hline', style: { color: '#ffffff' } }));
    await expect(s.service.apply('bad')).rejects.toThrow('unsupported');
    s.entries.set('trendline:bad', JSON.stringify({ color: '#ffffff', points: [] }));
    await expect(s.service.apply('bad')).rejects.toThrow('unsupported');
    expect(s.history.present[0].color).toBe('#abcdef');
  });
  it('round trips text notes without copying geometry or identity and preserves text for older templates', async () => {
    const s = setup();
    const note: ChartDrawing = { id: 'note', type: 'text_note', points: [{ timeSec: 1, price: 2 }], color: '#123456', text: 'First\nSecond' };
    s.setHistory(createDrawingHistory([note]));
    await s.service.save('note');
    expect(JSON.parse(s.entries.get('text_note:note')!).style.text).toBe('First\nSecond');
    const changed = { ...note, points: [{ timeSec: 8, price: 9 }], text: 'Changed', hidden: true };
    s.setHistory(createDrawingHistory([changed]));
    await s.service.apply('note');
    expect(s.history.present[0]).toMatchObject({ id: 'note', points: changed.points, hidden: true, text: 'First\nSecond' });
    expect(undoDrawings(s.history).present[0].text).toBe('Changed');
    s.entries.set('text_note:old', JSON.stringify({ kind: 'rust-drawing-style', version: 1, tool: 'text_note', style: { color: '#abcdef' } }));
    await s.service.apply('old');
    expect(s.history.present[0].text).toBe('First\nSecond');
  });
  it('round trips the TradingView speed-resistance fan reverse orientation', async () => {
    const s = setup();
    const fan: ChartDrawing = { id: 'fan', type: 'fib_speed_resist_fan', points: [{ timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }], color: '#123456', reverse: true };
    s.setHistory(createDrawingHistory([fan]));
    await s.service.save('fan');
    expect(JSON.parse(s.entries.get('fib_speed_resist_fan:fan')!).style).toEqual({ color: '#123456', reverse: true });
    s.setHistory(createDrawingHistory([{ ...fan, reverse: false, points: [{ timeSec: 9, price: 10 }] }]));
    await s.service.apply('fan');
    expect(s.history.present[0]).toMatchObject({ reverse: true, points: [{ timeSec: 9, price: 10 }] });
    s.entries.set('fib_speed_resist_fan:bad', JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: 'fib_speed_resist_fan', style: { color: '#fff', reverse: 'yes' } }));
    await expect(s.service.apply('bad')).rejects.toThrow('unsupported');
  });
  it('saves the default fan orientation and applies it to a reversed fan', async () => {
    const s = setup();
    const fan: ChartDrawing = { id: 'fan', type: 'fib_speed_resist_fan', points: [{ timeSec: 1, price: 2 }, { timeSec: 2, price: 3 }], color: '#123456' };
    s.setHistory(createDrawingHistory([fan]));
    await s.service.save('default');
    expect(JSON.parse(s.entries.get('fib_speed_resist_fan:default')!).style.reverse).toBe(false);
    s.setHistory(createDrawingHistory([{ ...fan, reverse: true }]));
    await s.service.apply('default');
    expect(s.history.present[0].reverse).toBe(false);
    expect(undoDrawings(s.history).present[0].reverse).toBe(true);

    s.entries.set('fib_speed_resist_fan:legacy', JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: 'fib_speed_resist_fan', style: { color: '#abcdef' } }));
    s.setHistory(createDrawingHistory([{ ...fan, reverse: true }]));
    await s.service.apply('legacy');
    expect(s.history.present[0]).toMatchObject({ reverse: true, color: '#abcdef' });
  });
  it('rejects invalid or tool-inappropriate text and protected fields', async () => {
    const s = setup();
    for (const style of [
      { color: '#ffffff', text: 'wrong tool' },
      { color: '#ffffff', locked: false },
      { color: '#ffffff', id: 'other' },
    ]) {
      s.entries.set('trendline:bad', JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: 'trendline', style }));
      await expect(s.service.apply('bad')).rejects.toThrow('unsupported');
    }
    s.setHistory(createDrawingHistory([{ id: 'n', type: 'text_note', points: [], color: '#123456', text: 'keep' }]));
    for (const text of ['', 'x'.repeat(161), '1\n2\n3\n4\n5']) {
      s.entries.set('text_note:bad', JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: 'text_note', style: { color: '#ffffff', text } }));
      await expect(s.service.apply('bad')).rejects.toThrow('unsupported');
    }
    expect(s.history.present[0]).toMatchObject({ color: '#123456', text: 'keep' });
  });
  it('does not delete after the active chart changes during the lookup', async () => {
    const s = setup(); await s.service.save('x');
    let resolve!: (names: string[]) => void;
    s.adapter.getDrawingTemplates = () => new Promise(r => { resolve = r; });
    const pending = s.service.remove('trendline', 'x'); s.changeChart(); resolve(['x']);
    await expect(pending).rejects.toThrow('active drawing changed');
    expect(s.entries.has('trendline:x')).toBe(true);
  });
  it('rejects a chart change or a newly locked drawing during asynchronous load', async () => {
    const s = setup(); let resolve!: (value: string) => void;
    s.adapter.loadDrawingTemplate = () => new Promise(r => { resolve = r; });
    const pending = s.service.apply('x'); s.changeChart(); resolve('{"color":"#abcdef"}');
    await expect(pending).rejects.toThrow('active drawing changed');
    const pending2 = s.service.apply('x'); s.setHistory(createDrawingHistory([{ ...s.history.present[0], locked: true }])); resolve('{"color":"#abcdef"}');
    await expect(pending2).rejects.toThrow('locked'); expect(s.history.present[0].color).toBe('#123456');
  });
});
