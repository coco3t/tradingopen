import { describe, expect, it, vi } from 'vitest';
import type { WasmChart } from '../src/wasm/rust_charts/rust_charts.js';
vi.mock('../src/stores/pineStore', () => ({ usePineStore: { getState: () => ({ removeActiveIndicator: vi.fn() }) } }));
import { createRustChartWidgetAdapter } from '../src/chart/rust-chart-adapter';

function setup(style = 1, visible = true, epoch = false) {
  const bars = [
    { time: 100000, open: 1, high: 2, low: 0, close: 1.5, volume: 9 },
    { time: 200000, open: 2, high: NaN, low: 1, close: 3, volume: 8 },
    { time: 300000, open: 3, high: 4, low: 2, close: 3.5, volume: 7 },
  ];
  if (epoch) bars.splice(0, bars.length, { time: 0, open: 1, high: 2, low: 0, close: 1, volume: 1 });
  const widget = createRustChartWidgetAdapter({
    getChart: () => ({ has_visible_data: () => visible, visible_from_time: () => epoch ? 0 : 150, visible_to_time: () => epoch ? 0 : 300 } as WasmChart),
    getCanvas: () => null, getOverlayCanvas: () => null, getLinesStore: () => new Map(),
    onOverlayInvalidate: vi.fn(), getBars: () => bars, getSymbol: () => 'BTC', getChartType: () => style,
  });
  return widget.activeChart();
}

describe('Rust raw bar export', () => {
  it('distinguishes an empty viewport from a visible epoch-zero bar', async () => {
    await expect(setup(1, false, true).exportData({ range: 'visible', includedStudies: [] })).rejects.toThrow('Visible range is unavailable');
    const result = await setup(1, true, true).exportData({ range: 'visible', includedStudies: [] });
    expect(result.data).toHaveLength(1);
    expect(result.data[0][0]).toBe(0);
  });
  it('returns rows in seconds, preserving missing numeric values as NaN', async () => {
    const result = await setup().exportData({ includedStudies: [] });
    expect(result.schema.map(x => x.type === 'value' ? x.plotTitle : x.type)).toEqual(['time', 'open', 'high', 'low', 'close', 'volume']);
    expect(Array.from(result.data[0])).toEqual([100, 1, 2, 0, 1.5, 9]);
    expect(Number.isNaN(result.data[1][2])).toBe(true);
    expect(result.displayedData).toEqual([]);
    expect(result.metadata.values).toBe('raw');
  });
  it('intersects visible range and inclusive bounds and omits HLC open', async () => {
    const result = await setup(21).exportData({ range: 'visible', to: 200, includedStudies: [] });
    expect(result.schema.map(x => x.type === 'value' ? x.plotTitle : x.type)).toEqual(['time', 'high', 'low', 'close', 'volume']);
    expect(result.data).toHaveLength(1);
    expect(result.data[0][0]).toBe(200);
  });
  it('honors single-value plots and OHLC override', async () => {
    expect((await setup(2).exportData({ includeTime: false, includedStudies: [] })).schema).toHaveLength(2);
    expect((await setup(2).exportData({ includeOHLCValuesForSingleValuePlots: true, includedStudies: [] })).schema).toHaveLength(6);
    expect((await setup().exportData({ includeTime: false, includeSeries: false, includedStudies: [] })).data).toEqual([]);
  });
  it('rejects unsupported requests and invalid bounds', async () => {
    const api = setup(4);
    const displayed = await api.exportData({ includeDisplayedValues: true, includedStudies: [] });
    expect(displayed.displayedData).toHaveLength(displayed.data.length);
    expect(displayed.displayedData[0]).toHaveLength(displayed.schema.length);
    const userTime = await api.exportData({ includeUserTime: true, includedStudies: [] });
    expect(userTime.schema.map(x => x.type === 'value' ? x.plotTitle : x.type)).toEqual(['time', 'userTime', 'open', 'high', 'low', 'close', 'volume']);
    expect(userTime.data[0][1]).toBe(100);
    await expect(api.exportData({ includedStudies: ['id'] })).rejects.toThrow('Study data export');
    await expect(api.exportData({ from: 300, to: 100 })).rejects.toThrow('bounds');
    expect((await api.exportData({ includedStudies: [] })).metadata.unsupported).toContain('synthetic display candles');
  });
});
