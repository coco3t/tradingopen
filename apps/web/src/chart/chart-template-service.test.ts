import { describe, expect, it, vi } from 'vitest';
import { ChartTemplateService } from './chart-template-service';
import { DEFAULT_CANDLE_STYLE } from './candle-style';

function setup() {
  const entries = new Map<string, any>([['legacy', { content: { chartProperties: { paneProperties: {}, scalesProperties: {} } } }]]);
  const adapter = {
    getAllChartTemplates: vi.fn(async () => [...entries.keys()]),
    getChartTemplateContent: vi.fn(async (name: string) => entries.get(name)),
    saveChartTemplate: vi.fn(async (name: string, content: any) => { entries.set(name, { content }); }),
    removeChartTemplate: vi.fn(async (name: string) => { entries.delete(name); }),
  };
  const chart = { chartType: () => 2, setChartType: vi.fn(), getCandleStyle: () => ({ ...DEFAULT_CANDLE_STYLE, upBody: '#123456', drawWick: false }), setCandleStyle: vi.fn() };
  let target = { chartId: 'a', chart };
  const service = new ChartTemplateService(adapter, () => target);
  return { entries, adapter, chart, service, change: () => { target = { chartId: 'b', chart }; } };
}

describe('chart style templates', () => {
  it('stores candle appearance separately from unrelated templates, applies and deletes', async () => {
    const { entries, chart, service } = setup();
    await service.save(' line ');
    expect(await service.list()).toEqual(['line']);
    expect([...entries.values()][1]).toEqual({ content: { kind: 'rust-chart-style', version: 2, mainSourceProperties: { style: 2, candleStyle: { ...DEFAULT_CANDLE_STYLE, upBody: '#123456', drawWick: false } } } });
    await service.apply('line');
    expect(chart.setChartType).toHaveBeenCalledWith(2);
    expect(chart.setCandleStyle).toHaveBeenCalledWith({ ...DEFAULT_CANDLE_STYLE, upBody: '#123456', drawWick: false });
    await service.remove('line');
    expect(entries.has('legacy')).toBe(true);
    expect(await service.list()).toEqual([]);
  });
  it('continues to apply v1 templates without changing candle appearance', async () => {
    const { entries, chart, service } = setup();
    entries.set('__rust_chart_style_v1__:old', { content: { kind: 'rust-chart-style', version: 1, mainSourceProperties: { style: 1 } } });
    await service.apply('old');
    expect(chart.setChartType).toHaveBeenCalledWith(1);
    expect(chart.setCandleStyle).not.toHaveBeenCalled();
  });
  it('saves and restores the line price source along with candle appearance', async () => {
    const { adapter, entries } = setup();
    const chart = { chartType: () => 2, setChartType: vi.fn(), getCandleStyle: () => DEFAULT_CANDLE_STYLE, setCandleStyle: vi.fn(), getLinePriceSource: () => 'high' as const, setLinePriceSource: vi.fn() };
    const service = new ChartTemplateService(adapter, () => ({ chartId: 'a', chart }));
    await service.save('source');
    expect(entries.get('__rust_chart_style_v1__:source').content.mainSourceProperties.priceSource).toBe('high');
    await service.apply('source');
    expect(chart.setLinePriceSource).toHaveBeenCalledWith('high');
    chart.setLinePriceSource.mockImplementationOnce(() => { throw new Error('source failed'); });
    await expect(service.apply('source')).rejects.toThrow('source failed');
    expect(chart.setLinePriceSource).toHaveBeenLastCalledWith('high');
  });
  it('stores and restores the Baseline waterline percentage in v5 templates', async () => {
    const { adapter, entries } = setup();
    const chart = { chartType: () => 10, setChartType: vi.fn(), getCandleStyle: () => DEFAULT_CANDLE_STYLE, setCandleStyle: vi.fn(), getLinePriceSource: () => 'close' as const, setLinePriceSource: vi.fn(), getBaselineBaseLevelPercentage: () => 27.5, setBaselineBaseLevelPercentage: vi.fn() };
    const service = new ChartTemplateService(adapter, () => ({ chartId: 'a', chart }));
    await service.save('baseline');
    expect(entries.get('__rust_chart_style_v1__:baseline').content).toMatchObject({ version: 5, mainSourceProperties: { style: 10, baselineBaseLevelPercentage: 27.5 } });
    await service.apply('baseline');
    expect(chart.setBaselineBaseLevelPercentage).toHaveBeenCalledWith(27.5);
  });
  it('stores and restores all style-specific source slots in v5 templates', async () => {
    const { adapter, entries } = setup();
    const initial = { line: 'high' as const, baseline: 'low' as const, stepline: 'open' as const, area: 'high' as const, column: 'low' as const, lineWithMarkers: 'open' as const };
    const chart = { chartType: () => 3, setChartType: vi.fn(), getCandleStyle: () => DEFAULT_CANDLE_STYLE, setCandleStyle: vi.fn(), getLinePriceSource: () => 'high' as const, setLinePriceSource: vi.fn(), getMainSeriesPriceSources: () => initial, setMainSeriesPriceSources: vi.fn() };
    const service = new ChartTemplateService(adapter, () => ({ chartId: 'a', chart }));
    await service.save('all-sources');
    expect(entries.get('__rust_chart_style_v1__:all-sources').content.mainSourceProperties.priceSources).toEqual(initial);
    await service.apply('all-sources');
    expect(chart.setMainSeriesPriceSources).toHaveBeenCalledWith(initial);
  });
  it('stores and restores the time scale right offset in v6 chartProperties', async () => {
    const { adapter, entries } = setup();
    const timeScale = { rightOffset: vi.fn(() => 12.5), setRightOffset: vi.fn() };
    const chart = { chartType: () => 2, setChartType: vi.fn(), getTimeScale: () => timeScale };
    const service = new ChartTemplateService(adapter, () => ({ chartId: 'a', chart }));
    await service.save('spacing');
    expect(entries.get('__rust_chart_style_v1__:spacing').content).toMatchObject({ version: 6, chartProperties: { paneProperties: {}, scalesProperties: { rightOffset: 12.5 } } });
    await service.apply('spacing');
    expect(timeScale.setRightOffset).toHaveBeenCalledWith(12.5);
  });
  it('rejects an invalid v6 right offset before changing the chart', async () => {
    const { entries, chart, service } = setup();
    entries.set('__rust_chart_style_v1__:bad-offset', { content: { kind: 'rust-chart-style', version: 6, mainSourceProperties: { style: 2 }, chartProperties: { paneProperties: {}, scalesProperties: { rightOffset: Infinity } } } });
    await expect(service.apply('bad-offset')).rejects.toThrow('invalid or unsupported');
    expect(chart.setChartType).not.toHaveBeenCalled();
  });
  it('saves a type-only template when the chart has no candle appearance API', async () => {
    const { adapter, entries } = setup();
    const chart = { chartType: () => 1, setChartType: vi.fn() };
    const service = new ChartTemplateService(adapter, () => ({ chartId: 'backup', chart }));
    await service.save('backup');
    expect(entries.get('__rust_chart_style_v1__:backup')).toEqual({ content: { kind: 'rust-chart-style', version: 1, mainSourceProperties: { style: 1 } } });
    entries.set('__rust_chart_style_v1__:rust', { content: { kind: 'rust-chart-style', version: 2, mainSourceProperties: { style: 1, candleStyle: DEFAULT_CANDLE_STYLE } } });
    await expect(service.apply('rust')).rejects.toThrow('unavailable');
    expect(chart.setChartType).not.toHaveBeenCalled();
  });
  it('rejects a malformed candle appearance before making changes', async () => {
    const { entries, chart, service } = setup();
    entries.set('__rust_chart_style_v1__:bad', { content: { kind: 'rust-chart-style', version: 2, mainSourceProperties: { style: 1, candleStyle: { ...DEFAULT_CANDLE_STYLE, upBody: 'red' } } } });
    await expect(service.apply('bad')).rejects.toThrow('invalid or unsupported');
    expect(chart.setChartType).not.toHaveBeenCalled();
  });
  it('restores prior settings if applying candle appearance fails', async () => {
    const { chart, service } = setup();
    await service.save('line');
    chart.setCandleStyle.mockImplementationOnce(() => { throw new Error('render failure'); });
    await expect(service.apply('line')).rejects.toThrow('render failure');
    expect(chart.setChartType).toHaveBeenCalledTimes(2);
    expect(chart.setCandleStyle).toHaveBeenLastCalledWith(chart.getCandleStyle());
  });
  it('does not reapply the previous type when the new type is rejected', async () => {
    const { chart, service } = setup();
    await service.save('line');
    chart.setChartType.mockImplementationOnce(() => { throw new Error('unavailable'); });
    await expect(service.apply('line')).rejects.toThrow('unavailable');
    expect(chart.setChartType).toHaveBeenCalledTimes(1);
    expect(chart.setCandleStyle).not.toHaveBeenCalled();
  });
  it('still attempts to restore appearance when restoring the chart type fails', async () => {
    const { chart, service } = setup();
    await service.save('line');
    chart.setChartType.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error('restore failure'); });
    chart.setCandleStyle.mockImplementationOnce(() => { throw new Error('render failure'); });
    await expect(service.apply('line')).rejects.toThrow('could not be fully restored');
    expect(chart.setCandleStyle).toHaveBeenCalledTimes(2);
    expect(chart.setCandleStyle).toHaveBeenLastCalledWith(chart.getCandleStyle());
  });
  it('rejects duplicate and malformed templates without changing the chart', async () => {
    const { entries, chart, service } = setup();
    await service.save('line');
    await expect(service.save('line')).rejects.toThrow('already exists');
    entries.set('__rust_chart_style_v1__:line', { content: { kind: 'rust-chart-style', version: 1, mainSourceProperties: { style: 2 }, indicators: [] } });
    await expect(service.apply('line')).rejects.toThrow('invalid or unsupported');
    expect(chart.setChartType).not.toHaveBeenCalled();
  });
  it('does not apply to a different chart after an asynchronous load', async () => {
    const { adapter, service, change, chart } = setup();
    let resolve!: (value: any) => void;
    adapter.getChartTemplateContent.mockImplementation(() => new Promise(r => { resolve = r; }));
    const applying = service.apply('line');
    change();
    resolve({ content: { kind: 'rust-chart-style', version: 1, mainSourceProperties: { style: 2 } } });
    await expect(applying).rejects.toThrow('active chart changed');
    expect(chart.setChartType).not.toHaveBeenCalled();
  });
  it('surfaces storage failures', async () => {
    const { adapter, service } = setup();
    adapter.getAllChartTemplates.mockRejectedValueOnce(new Error('offline'));
    await expect(service.save('line')).rejects.toThrow('offline');
  });
});
