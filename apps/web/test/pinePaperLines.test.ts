import { describe, expect, it, vi } from 'vitest';
import { PineStudyBridge } from '../src/chart/pine-study-bridge';

const widget = (chart: object) => ({ activeChart: () => chart }) as any;
const order = (id = 'same', price = 10) => ({ id, price, status: 'pending', side: 'buy', type: 'limit', quantity: 1 }) as any;
const position = (id = 'same', entryPrice = 10) => ({ id, entryPrice, size: 1, side: 'long', symbol: 'BTC' }) as any;
function line() {
  const result: any = { remove: vi.fn() };
  for (const method of ['setPrice', 'setText', 'setQuantity', 'setLineColor', 'setLineStyle', 'setBodyBorderColor', 'setBodyBackgroundColor']) result[method] = vi.fn(() => result);
  return result;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

describe.each(['orders', 'positions'] as const)('paper %s lines', kind => {
  const method = kind === 'orders' ? 'syncPaperOrders' : 'syncPaperPositions';
  const factory = kind === 'orders' ? 'createOrderLine' : 'createPositionLine';
  const item = kind === 'orders' ? order : position;

  it('deduplicates IDs and clears every created line', async () => {
    const bridge = new PineStudyBridge(), created: any[] = [];
    const chart = { [factory]: vi.fn(async () => { const l = line(); created.push(l); return l; }) };
    bridge.setWidget(widget(chart), 'a');
    await bridge[method]([item('same', 10), item('same', 20)]);
    expect(created).toHaveLength(1);
    expect(created[0].setPrice).toHaveBeenCalledWith(20);
    await bridge[method]([]);
    expect(created[0].remove).toHaveBeenCalledOnce();
  });

  it('discards stale asynchronous creation after a newer sync', async () => {
    const bridge = new PineStudyBridge(), pending = deferred<any>(), oldLine = line(), newLine = line();
    const chart = { [factory]: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(newLine) };
    bridge.setWidget(widget(chart), 'a');
    const old = bridge[method]([item()]);
    await bridge[method]([item('new')]);
    pending.resolve(oldLine); await old;
    expect(oldLine.remove).toHaveBeenCalledOnce();
    await bridge[method]([]);
    expect(newLine.remove).toHaveBeenCalledOnce();
  });

  it('keeps focus changes isolated and cleans up on release and replacement', async () => {
    const bridge = new PineStudyBridge(), pending = deferred<any>(), aLine = line(), bLine = line();
    const chartA = { [factory]: vi.fn(() => pending.promise) }, chartB = { [factory]: vi.fn(async () => bLine) };
    const a = widget(chartA), b = widget(chartB);
    bridge.setWidget(a, 'a');
    const task = bridge[method]([item()]);
    bridge.setWidget(b, 'b');
    await bridge[method]([item()]);
    pending.resolve(aLine); await task;
    expect(aLine.remove).not.toHaveBeenCalled();
    bridge.releaseChart('a', a);
    expect(aLine.remove).toHaveBeenCalledOnce();
    const replacement = widget({ [factory]: vi.fn() });
    bridge.setWidget(replacement, 'b');
    expect(bLine.remove).toHaveBeenCalledOnce();
  });

  it('removes a late result after chart release and a partially configured line on error', async () => {
    const bridge = new PineStudyBridge(), pending = deferred<any>(), late = line(), broken = line();
    broken.setPrice.mockImplementation(() => { throw new Error('bad setter'); });
    const chart = { [factory]: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(broken) };
    const w = widget(chart); bridge.setWidget(w, 'a');
    const task = bridge[method]([item()]);
    bridge.releaseChart('a', w);
    pending.resolve(late); await task;
    expect(late.remove).toHaveBeenCalledOnce();
    bridge.setWidget(w, 'a');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await bridge[method]([item()]); expect(broken.remove).toHaveBeenCalledOnce(); }
    finally { warn.mockRestore(); }
  });

  it('removes stale fallback shapes using their original chart', async () => {
    const bridge = new PineStudyBridge(), pending = deferred<string>();
    const chart = { createShape: vi.fn(() => pending.promise), removeEntity: vi.fn() };
    const w = widget(chart); bridge.setWidget(w, 'a');
    const task = bridge[method]([item()]);
    await bridge[method]([]);
    pending.resolve('shape'); await task;
    expect(chart.removeEntity).toHaveBeenCalledWith('shape');
  });
});

describe('paper duplicate state', () => {
  it('uses the latest duplicate before filtering inactive records', async () => {
    const bridge = new PineStudyBridge();
    const chart = { createOrderLine: vi.fn(async () => line()), createPositionLine: vi.fn(async () => line()) };
    bridge.setWidget(widget(chart), 'a');
    await bridge.syncPaperOrders([order(), { ...order(), status: 'filled' }]);
    await bridge.syncPaperPositions([position(), { ...position(), size: 0 }]);
    expect(chart.createOrderLine).not.toHaveBeenCalled();
    expect(chart.createPositionLine).not.toHaveBeenCalled();
  });
});

describe('paper chart replacement', () => {
  it('cleans up an inactive chart and discards late results when its widget is replaced', async () => {
    const bridge = new PineStudyBridge(), pending = deferred<any>();
    const tracked = line(), late = line(), newer = line();
    const oldChart = { createOrderLine: vi.fn().mockResolvedValueOnce(tracked).mockReturnValueOnce(pending.promise) };
    const oldWidget = widget(oldChart), replacement = widget({ createOrderLine: vi.fn(async () => newer) });
    bridge.setWidget(oldWidget, 'a');
    await bridge.syncPaperOrders([order()]);
    // Keep one tracked line and a second in-flight creation in separate categories.
    (oldChart as any).createPositionLine = vi.fn(() => pending.promise);
    const pendingPosition = bridge.syncPaperPositions([position()]);
    bridge.setWidget(widget({}), 'b');
    bridge.registerChart('a', replacement);
    expect(tracked.remove).toHaveBeenCalledOnce();
    pending.resolve(late); await pendingPosition;
    expect(late.remove).toHaveBeenCalledOnce();
    bridge.releaseChart('a', oldWidget);
    bridge.setWidget(replacement, 'a');
    await bridge.syncPaperOrders([order()]);
    expect(newer.remove).not.toHaveBeenCalled();
    bridge.releaseChart('a', replacement);
    expect(newer.remove).toHaveBeenCalledOnce();
  });
});
