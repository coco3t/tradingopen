import { describe, expect, it, vi } from 'vitest';
import { MarkSession, clickMark, hitMark, normalizeBarMarks, normalizeTimescaleMarks, positionMarks, type BarMark, type TimescaleMark } from '../src/chart/mark-session';

const bar = (id: string | number, time = 100): BarMark => ({ id, time, color: 'red', text: 'event', label: 'E', labelFontColor: 'white', minSize: 10 });
const axis = (id: string | number, time = 100): TimescaleMark => ({ id, time, color: '#fff', label: 'E', tooltip: ['event'] });
const request = { symbolInfo: { name: 'BTC' }, from: 100, to: 200, resolution: '1' };

describe('mark channels', () => {
  it('validates bar anchors, caps each bar at ten and keeps original IDs', () => {
    const input = [...Array.from({ length: 11 }, (_, i) => bar(i)), bar('bad', 101), bar('nan', NaN), bar('out', 201), bar('next', 200)];
    expect(normalizeBarMarks(input, 100, 200, new Set([100, 200])).map(m => m.id)).toEqual([0,1,2,3,4,5,6,7,8,9,'next']);
    expect(normalizeTimescaleMarks([axis('between', 101), axis('bad', Infinity)], 100, 200).map(m => m.id)).toEqual(['between']);
  });
  it('gates each provider independently and suppresses stale, repeated and cancelled callbacks', () => {
    const bars: Array<(marks: BarMark[]) => void> = [];
    const axes: Array<(marks: TimescaleMark[]) => void> = [];
    const provider = { getMarks: vi.fn((_s, _f, _t, cb: (m: BarMark[]) => void) => bars.push(cb)), getTimescaleMarks: vi.fn((_s, _f, _t, cb: (m: TimescaleMark[]) => void) => axes.push(cb)) };
    const session = new MarkSession(provider, { supports_marks: true, supports_timescale_marks: true });
    const b = vi.fn(), a = vi.fn();
    session.requestBar(request, new Set([100]), b);
    session.requestTimescale(request, a);
    session.requestBar(request, new Set([100]), b);
    bars[0]([bar('old')]); axes[0]([axis('axis')]); bars[1]([bar(7)]); bars[1]([bar('duplicate')]);
    expect(a).toHaveBeenCalledOnce(); expect(b).toHaveBeenCalledOnce(); expect(b).toHaveBeenCalledWith([bar(7)]);
    session.requestTimescale(request, a); session.cancel('timescale'); axes[1]([axis('cancelled')]);
    session.requestBar(request, new Set([100]), b); session.dispose(); bars[2]([bar('disposed')]);
    expect(a).toHaveBeenCalledOnce(); expect(b).toHaveBeenCalledOnce();
    const disabled = new MarkSession(provider, { supports_marks: false, supports_timescale_marks: true });
    disabled.requestBar(request, new Set([100]), b);
    expect(provider.getMarks).toHaveBeenCalledTimes(3);
  });
  it('rejects invalid requests, responses and provider failures without data delivery', () => {
    const data = vi.fn(), error = vi.fn(), getMarks = vi.fn((_s, _f, _t, cb) => cb(null));
    const session = new MarkSession({ getMarks }, { supports_marks: true });
    session.requestBar({ ...request, from: NaN }, new Set(), data, error);
    expect(getMarks).not.toHaveBeenCalled();
    session.requestBar(request, new Set(), data, error);
    expect(error).toHaveBeenCalledTimes(2); expect(data).not.toHaveBeenCalled();
    new MarkSession({ getMarks: () => { throw new Error('offline'); } }, { supports_marks: true }).requestBar(request, new Set(), data, error);
    expect(error).toHaveBeenCalledTimes(3);
  });
  it('projects, chooses overlapping marks by priority and paint order, and emits the raw ID', () => {
    const marks = [bar('first'), bar(42), bar('invalid')];
    const positioned = positionMarks(marks, m => m.id === 'invalid' ? { x: NaN, y: 1, radius: 3 } : { x: 5, y: 5, radius: 4, priority: 1 });
    expect(positioned).toHaveLength(2);
    expect(hitMark(positioned, 5, 5)?.mark.id).toBe(42);
    const click = vi.fn(); expect(clickMark(positioned, 5, 5, click)).toBe(true); expect(click).toHaveBeenCalledWith(42);
    expect(clickMark(positioned, 50, 50, click)).toBe(false);
    positioned[0].priority = 2; expect(hitMark(positioned, 5, 5)?.mark.id).toBe('first');
  });
});
