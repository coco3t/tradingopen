import { afterEach, describe, expect, it } from 'vitest';
import { decodeDisplayCandle } from './display-candle';
import { publishDataWindowCrosshair, subscribeDataWindowCrosshair } from './data-window-crosshair';
import { registerDisplayCandles, getDisplayCandlesSnapshot, subscribeDisplayCandles } from './display-candles-bridge';
import { selectAggregateDataWindow } from './data-window-aggregate';

const route = { chartId: 'pane', symbol: 'BTC', interval: '1', chartType: 4 };
const brick = (index: number) => decodeDisplayCandle([index, 10, 1, 3, 1, 2, NaN])!;
const bars = [{ time: 10000, open: 20, high: 25, low: 19, close: 24, volume: 50 }];
afterEach(() => publishDataWindowCrosshair(null));

describe('aggregate Data Window', () => {
  it('keeps same-time bricks distinct and aligns Pine to the raw bar', () => {
    const observed: number[] = [];
    const unsubscribe = subscribeDataWindowCrosshair((value) => {
      if (value?.displayCandle) observed.push(value.displayCandle.index);
    });
    const selection = (index: number) => ({ ...route, time: 10000, displayCandle: brick(index) });
    publishDataWindowCrosshair(selection(1));
    publishDataWindowCrosshair(selection(2));
    expect(observed).toEqual([1, 2]);
    expect(selectAggregateDataWindow(route, selection(2), null, bars)).toEqual({ candle: brick(2), rawBar: bars[0] });
    expect(brick(2).volume).toBeNull();
    unsubscribe();
  });
  it('shows empty space and unavailable routes as empty without substituting raw bars', () => {
    const snapshot = { ...route, lastCandle: brick(1) };
    expect(selectAggregateDataWindow(route, { ...route, time: null, displayCandle: null }, snapshot, bars).candle).toBeNull();
    expect(selectAggregateDataWindow(route, { ...route, symbol: 'ETH', time: 10000, displayCandle: brick(1) }, snapshot, bars).candle).toBeNull();
    expect(selectAggregateDataWindow(route, null, null, bars)).toEqual({ candle: null, rawBar: null });
    expect(selectAggregateDataWindow(route, null, snapshot, []).rawBar).toBeNull();
  });
  it('selects Point and Figure columns and isolates them from other styles', () => {
    const pointRoute = { ...route, chartType: 6 };
    const snapshot = { ...pointRoute, lastCandle: brick(2) };
    expect(selectAggregateDataWindow(pointRoute, null, snapshot, bars)).toEqual({ candle: brick(2), rawBar: bars[0] });
    expect(selectAggregateDataWindow(route, null, snapshot, bars).candle).toBeNull();
  });
  it('isolates routes and prevents stale owners from publishing or disposing', () => {
    const seen: (number | null)[] = [];
    const unsub = subscribeDisplayCandles('pane', 'BTC', '1', 4, (s) => seen.push(s?.lastCandle?.index ?? null));
    const old = registerDisplayCandles('pane', 'BTC', '1', 4, brick(1));
    const replacement = registerDisplayCandles('pane', 'BTC', '1', 4, brick(2));
    old.publish(brick(3)); old.dispose();
    expect(getDisplayCandlesSnapshot('pane', 'BTC', '1', 4)?.lastCandle?.index).toBe(2);
    expect(getDisplayCandlesSnapshot('pane', 'BTC', '1', 7)).toBeNull();
    replacement.dispose();
    expect(seen).toEqual([null, 1, 2, null]);
    unsub();
  });
  it('deduplicates missing volume while notifying for zero and actual changes', () => {
    const seen: Array<number | null | undefined> = [];
    const unsub = subscribeDisplayCandles('volume-test', 'BTC', '1', 4, s => seen.push(s?.lastCandle?.volume));
    const candle = { ...brick(1), volume: NaN };
    const owner = registerDisplayCandles('volume-test', 'BTC', '1', 4, candle);
    owner.publish({ ...candle });
    expect(seen).toHaveLength(2);
    owner.publish({ ...candle, volume: 0 });
    owner.publish({ ...candle, volume: 0 });
    owner.publish({ ...candle, volume: 5 });
    owner.publish({ ...candle, volume: NaN });
    expect(seen).toEqual([undefined, NaN, 0, 5, NaN]);
    owner.publish(brick(1));
    owner.publish(brick(1));
    expect(seen).toEqual([undefined, NaN, 0, 5, NaN, null]);
    owner.dispose();
    unsub();
  });
});
