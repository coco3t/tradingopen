import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/engine';
import { Bar } from '../src/types';

describe('Pine Script Runtime Execution', () => {
  const sampleBars: Bar[] = [
    { time: 1000, open: 100, high: 105, low: 95, close: 102, volume: 1000 },
    { time: 2000, open: 102, high: 110, low: 101, close: 108, volume: 1500 },
    { time: 3000, open: 108, high: 112, low: 106, close: 107, volume: 1200 },
    { time: 4000, open: 107, high: 115, low: 105, close: 114, volume: 2000 },
    { time: 5000, open: 114, high: 120, low: 113, close: 118, volume: 2500 },
  ];

  it('executes simple indicator and populates plot data', async () => {
    const code = `
//@version=5
indicator("My SMA", overlay=true)
s = ta.sma(close, 3)
plot(s, "SMA")
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.metaInfo.is_price_study).toBe(true);
    const plotKey = Object.keys(res.plotsData)[0];
    expect(res.plotsData[plotKey].length).toBe(sampleBars.length);
    // 3rd bar (index 2) SMA of [102, 108, 107] = 317 / 3 = 105.666...
    expect(res.plotsData[plotKey][2]).toBeCloseTo(105.67, 1);
  });

  it('maintains var variable across bars', async () => {
    const code = `
//@version=5
indicator("Var Test")
var int counter = 0
counter := counter + 1
plot(counter, "Counter")
`;
    const res = await PineEngine.execute(code, sampleBars);
    const plotKey = Object.keys(res.plotsData)[0];
    expect(res.plotsData[plotKey]).toEqual([1, 2, 3, 4, 5]);
  });

  it('isolates call-sites for stateful functions', async () => {
    const code = `
//@version=5
indicator("Callsite Test")
s1 = ta.ema(close, 2)
s2 = ta.ema(close, 4)
plot(s1, "EMA 2")
plot(s2, "EMA 4")
`;
    const res = await PineEngine.execute(code, sampleBars);
    const plotKeys = Object.keys(res.plotsData);
    expect(plotKeys.length).toBe(2);
    // The two plots must not have identical values
    expect(res.plotsData[plotKeys[0]][4]).not.toEqual(res.plotsData[plotKeys[1]][4]);
  });

  it('creates drawing commands (lines, tables, labels)', async () => {
    const code = `
//@version=5
indicator("Drawings Test")
if bar_index == 0
    line.new(0, 100, 4, 120)
    label.new(2, 110, "Hello")
    t = table.new(position.top_right, 2, 2)
    table.cell(t, 0, 0, "Test")
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.drawings.lines.length).toBe(1);
    expect(res.drawings.labels.length).toBe(1);
    expect(res.drawings.tables.length).toBe(1);
  });

  it('preserves value plot metadata when preceded by barcolor and bgcolor', async () => {
    const code = `
//@version=5
indicator("Barcolor Offset Test", overlay=true)
barcolor(close > open ? color.green : color.red)
bgcolor(color.new(color.blue, 90))
plot(high, "Upper Band", color=color.green)
plot(low, "Lower Band", color=color.red)
`;
    const res = await PineEngine.execute(code, sampleBars);
    const linePlots = (res.plotsMeta || []).filter((p) => p.type === 'line');
    expect(linePlots.map((p) => p.title)).toEqual(['Upper Band', 'Lower Band']);
    expect(res.plotsData[linePlots[0].id][4]).toBe(120);
    expect(res.plotsData[linePlots[1].id][4]).toBe(113);
  });

  it('retains OHLC values and candle colors separately from numeric plots', async () => {
    const code = `//@version=6
indicator("OHLC plots", overlay=true)
plotcandle(bar_index == 0 ? na : open, low, high, close, "Candles", color=#FF00FF, wickcolor=#FF0000, bordercolor=#FFFF00)
plotbar(open, high, low, close, "Bars", color=#00FF00)
plot(close, "Close")
`;
    const result = await PineEngine.execute(code, sampleBars);
    const plots = result.plotsMeta ?? [];
    expect(plots.map(({ title, type }) => [title, type])).toEqual([
      ['Candles', 'candles'], ['Bars', 'bars'], ['Close', 'line'],
    ]);
    expect(new Set(plots.map(({ id }) => id)).size).toBe(3);
    expect(result.ohlcPlotsData?.[plots[0].id].slice(0, 2)).toEqual([
      null,
      { open: 102, high: 110, low: 101, close: 108, color: '#FF00FF', wickColor: '#FF0000', borderColor: '#FFFF00' },
    ]);
    expect(result.ohlcPlotsData?.[plots[1].id][0]).toMatchObject({
      open: 100, high: 105, low: 95, close: 102, color: '#00FF00',
    });
    expect(result.plotsData[plots[2].id]).toEqual([102, 108, 107, 114, 118]);
  });

  it('keeps earlier bar colors when a later call returns na and applies the call offset', async () => {
    const code = `//@version=6
indicator("Bar color precedence", overlay=true)
barcolor(#FF00FF)
barcolor(bar_index == 1 ? #FFFF00 : na, offset=1)
`;
    const result = await PineEngine.execute(code, sampleBars);
    expect(result.barColors).toEqual(['#FF00FF', '#FF00FF', '#FFFF00', '#FF00FF', '#FF00FF']);
  });
});
