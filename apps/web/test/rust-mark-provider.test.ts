import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/stores/pineStore', () => ({ usePineStore: { getState: () => ({}) } }));
import { createRustChartWidgetAdapter } from '../src/chart/rust-chart-adapter';
import type { BarMark, TimescaleMark } from '../src/chart/mark-session';

const bar = (id: string | number): BarMark => ({ id, time: 100, color: 'red', text: '', label: '', labelFontColor: '', minSize: 1 });
const axis = (id: string | number): TimescaleMark => ({ id, time: 101, color: '', label: '', tooltip: [] });
const request = { symbolInfo: { name: 'BTC' }, from: 100, to: 200, resolution: '1' };
const create = () => createRustChartWidgetAdapter({ getChart: () => null, getCanvas: () => null, getOverlayCanvas: () => null, getLinesStore: () => new Map(), onOverlayInvalidate: vi.fn() });

describe('Rust adapter mark providers', () => {
  it('reports only explicitly enabled methods, keeping each channel independent', () => {
    const widget = create(), cb = vi.fn();
    expect(widget.getMarkCapabilities()).toEqual({ supports_marks: false, supports_timescale_marks: false });
    expect(widget.requestBarMarks(request, new Set([100]), cb)).toBe(false);
    widget.registerMarkProvider({ getMarks: (_s, _f, _t, done) => done([bar(7)]) }, { supports_marks: true, supports_timescale_marks: true });
    expect(widget.getMarkCapabilities()).toEqual({ supports_marks: true, supports_timescale_marks: false });
    expect(widget.requestBarMarks(request, new Set([100]), cb)).toBe(true);
    expect(cb).toHaveBeenCalledWith([bar(7)]);
    expect(widget.requestTimescaleMarks(request, cb)).toBe(false);
    widget.registerMarkProvider(null, { supports_marks: true });
    expect(widget.getMarkCapabilities().supports_marks).toBe(false);
  });
  it('invalidates stale responses on cancellation, provider replacement, series changes and disposal', () => {
    const widget = create(), bars: Array<(m: BarMark[]) => void> = [], axes: Array<(m: TimescaleMark[]) => void> = [];
    const provider = { getMarks: (_s: unknown, _f: number, _t: number, cb: (m: BarMark[]) => void) => { bars.push(cb); }, getTimescaleMarks: (_s: unknown, _f: number, _t: number, cb: (m: TimescaleMark[]) => void) => { axes.push(cb); } };
    const received = vi.fn();
    widget.registerMarkProvider(provider, { supports_marks: true, supports_timescale_marks: true });
    widget.requestBarMarks(request, new Set([100]), received);
    widget.requestTimescaleMarks(request, received);
    widget.cancelMarkRequests('bar'); bars[0]([bar(1)]); axes[0]([axis(2)]);
    expect(received).toHaveBeenCalledTimes(1);
    widget.requestBarMarks(request, new Set([100]), received);
    widget.registerMarkProvider(provider, { supports_marks: true, supports_timescale_marks: true }); bars[1]([bar(2)]);
    widget.requestBarMarks(request, new Set([100]), received); widget.notifySymbolChanged(); bars[2]([bar(3)]);
    widget.requestTimescaleMarks(request, received); widget.notifyIntervalChanged(); axes[1]([axis(3)]);
    widget.requestBarMarks(request, new Set([100]), received); widget.notifyDataLoading(); bars[3]([bar(4)]);
    widget.requestTimescaleMarks(request, received); widget.dispose(); axes[2]([axis(4)]);
    expect(received).toHaveBeenCalledTimes(1);
    expect(widget.getMarkCapabilities().supports_marks).toBe(false);
    expect(() => widget.registerMarkProvider(provider, { supports_marks: true })).toThrow(/disposed/);
  });
  it('preserves click IDs and snapshots bar anchors for async responses', () => {
    const widget = create(), click = vi.fn(), received = vi.fn(); let done!: (marks: BarMark[]) => void;
    widget.registerMarkProvider({ getMarks: (_s, _f, _t, cb) => { done = cb; } }, { supports_marks: true }, click);
    const times = new Set([100]); widget.requestBarMarks(request, times, received); times.clear(); done([bar(42)]);
    expect(received).toHaveBeenCalledWith([bar(42)]);
    expect(widget.dispatchMarkClick('bar', 42)).toBe(true);
    expect(click).toHaveBeenCalledWith('bar', 42);
    expect(widget.dispatchMarkClick('timescale', 'x')).toBe(false);
    expect(widget.dispatchMarkClick('bar', NaN)).toBe(false);
    widget.dispose(); expect(widget.dispatchMarkClick('bar', 42)).toBe(false);
  });
});
import { layoutBarMarks, layoutTimescaleMarks, clickCanvasMark } from '../src/chart/canvas-marks';

describe('provider to mark geometry integration', () => {
  it('uses per-channel provider data and dispatches the visible original ID', () => {
    const widget = create(), clicked = vi.fn();
    widget.registerMarkProvider({
      getMarks: (_s, _f, _t, done) => done([bar(42), { ...bar('wrong anchor'), time: 102 }]),
      getTimescaleMarks: (_s, _f, _t, done) => done([axis('axis')]),
    }, { supports_marks: true, supports_timescale_marks: true }, clicked);
    let bars: BarMark[] = [], axes: TimescaleMark[] = [];
    widget.requestBarMarks(request, new Set([100]), data => { bars = data; });
    widget.requestTimescaleMarks(request, data => { axes = data; });
    const clip = { x: 0, y: 0, width: 100, height: 100 };
    const b = layoutBarMarks(bars, { enabled: widget.getMarkCapabilities().supports_marks, clip, project: () => ({ x: 20, y: 20 }) });
    const a = layoutTimescaleMarks(axes, { enabled: widget.getMarkCapabilities().supports_timescale_marks, clip, project: () => ({ x: 50, y: 80 }) });
    expect(b.map(x => x.mark.id)).toEqual([42]); expect(a.map(x => x.mark.id)).toEqual(['axis']);
    expect(clickCanvasMark(a, 50, 80, (channel, id) => widget.dispatchMarkClick(channel, id))).toBe(true);
    expect(clicked).toHaveBeenCalledWith('timescale', 'axis');
    widget.dispose();
  });
});
