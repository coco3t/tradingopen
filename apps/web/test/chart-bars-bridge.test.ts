import { describe, expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import { getChartBarsSnapshot, registerChartBars, subscribeChartBars } from '../src/chart/chart-bars-bridge';

const bar = (time: number): Bar => ({ time, open: 10, high: 12, low: 9, close: 11, volume: 3 });

describe('chart bars bridge', () => {
  it('routes snapshots by chart, symbol, and interval and sends current state to subscribers', () => {
    const registration = registerChartBars('pane-a', 'BTCUSDT', '5', [bar(1)]);
    const listener = vi.fn();
    const unsubscribe = subscribeChartBars('pane-a', 'BTCUSDT', '5', listener);

    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ bars: [bar(1)] }));
    expect(getChartBarsSnapshot('pane-a', 'BTCUSDT', '5')?.bars).toEqual([bar(1)]);
    expect(getChartBarsSnapshot('pane-b', 'BTCUSDT', '5')).toBeNull();
    expect(getChartBarsSnapshot('pane-a', 'BTCUSDT', '15')).toBeNull();

    registration.publish([bar(2)]);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ bars: [bar(2)] }));
    unsubscribe();
    registration.dispose();
  });

  it('preserves an explicitly empty snapshot instead of treating it as missing', () => {
    const registration = registerChartBars('pane-a', 'BTCUSDT', '5', []);
    expect(getChartBarsSnapshot('pane-a', 'BTCUSDT', '5')).toEqual({
      chartId: 'pane-a', symbol: 'BTCUSDT', interval: '5', bars: [], metadata: null,
    });
    registration.dispose();
  });

  it('prevents an old registration from publishing or cleaning up its replacement', () => {
    const oldRegistration = registerChartBars('pane-a', 'BTCUSDT', '5', [bar(1)]);
    const newRegistration = registerChartBars('pane-a', 'BTCUSDT', '5', [bar(2)]);
    const listener = vi.fn();
    const unsubscribe = subscribeChartBars('pane-a', 'BTCUSDT', '5', listener);

    oldRegistration.publish([bar(3)]);
    oldRegistration.dispose();
    expect(getChartBarsSnapshot('pane-a', 'BTCUSDT', '5')?.bars).toEqual([bar(2)]);
    expect(listener).toHaveBeenCalledTimes(1);

    newRegistration.dispose();
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(getChartBarsSnapshot('pane-a', 'BTCUSDT', '5')).toBeNull();
    unsubscribe();
  });
});
  it('isolates metadata by route and replacement session', () => {
    const old = registerChartBars('meta-a', 'X', '1');
    const other = registerChartBars('meta-b', 'X', '1');
    old.publishMetadata({ minmov: 25, pricescale: 100, variable_tick_size: '0.01 10 0.05' });
    other.publishMetadata({ minmov: 1, pricescale: 100000000 });
    old.publish([bar(1)]);
    expect(getChartBarsSnapshot('meta-a', 'X', '1')?.metadata?.minmov).toBe(25);
    expect(getChartBarsSnapshot('meta-a', 'X', '1')?.metadata?.variable_tick_size).toBe('0.01 10 0.05');
    expect(getChartBarsSnapshot('meta-b', 'X', '1')?.metadata?.pricescale).toBe(100000000);
    const replacement = registerChartBars('meta-a', 'X', '1');
    old.publishMetadata({ minmov: 1, pricescale: 10 });
    old.dispose();
    expect(getChartBarsSnapshot('meta-a', 'X', '1')?.metadata).toBeNull();
    replacement.dispose();
    other.dispose();
  });
