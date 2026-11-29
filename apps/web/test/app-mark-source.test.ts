import { describe, expect, it, vi } from 'vitest';
import type { DatafeedConfiguration } from 'datafeed-api';
import { discoverAppMarkSource, type AppMarkFeed } from '../src/chart/app-mark-source';
import { RustMarkController } from '../src/chart/rust-mark-controller';
import type { BarMark, TimescaleMark } from '../src/chart/mark-session';

describe('application mark feed discovery', () => {
  it('requires both explicit capability and method for each channel', () => {
    const receive = vi.fn();
    const feed: AppMarkFeed = { onReady: cb => cb({ supports_marks: true, supports_timescale_marks: true } as DatafeedConfiguration), getMarks: vi.fn() };
    discoverAppMarkSource(feed, receive);
    expect(receive).toHaveBeenCalledWith({ provider: feed, capabilities: { supports_marks: true, supports_timescale_marks: false } });
    discoverAppMarkSource({ onReady: cb => cb({} as DatafeedConfiguration), getMarks: vi.fn() }, receive);
    expect(receive).toHaveBeenLastCalledWith(undefined);
  });
  it('isolates two panes and ignores late callbacks after disposal', () => {
    const configs: Array<(config: DatafeedConfiguration) => void> = [];
    const callbacks: Array<(marks: BarMark[]) => void> = [];
    const axisCallbacks: Array<(marks: TimescaleMark[]) => void> = [];
    const feed: AppMarkFeed = { onReady: cb => configs.push(cb), getMarks: (_s, _f, _t, cb) => callbacks.push(cb), getTimescaleMarks: (_s, _f, _t, cb) => axisCallbacks.push(cb) };
    const first = new RustMarkController(), second = new RustMarkController();
    const stopFirst = discoverAppMarkSource(feed, s => first.register(s?.provider ?? null, s?.capabilities));
    const stopSecond = discoverAppMarkSource(feed, s => second.register(s?.provider ?? null, s?.capabilities));
    const config = { supports_marks: true, supports_timescale_marks: true } as DatafeedConfiguration;
    configs.forEach(cb => cb(config));
    const request = { symbolInfo: { name: 'A' }, from: 1, to: 2, resolution: '1' };
    const one = vi.fn(), two = vi.fn();
    first.requestBar(request, new Set([1]), one); second.requestBar(request, new Set([1]), two);
    second.requestTimescale(request, two);
    stopFirst(); first.dispose(); callbacks[0]([]); callbacks[1]([]); axisCallbacks[0]([]);
    expect(one).not.toHaveBeenCalled(); expect(two).toHaveBeenCalledTimes(2);
    expect(() => configs[0](config)).not.toThrow();
    stopSecond(); second.dispose();
  });
});
