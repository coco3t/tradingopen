import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/engine';
import { Bar } from '../src/types';

describe('Pine Script Method Calls and Extended Standard Indicators', () => {
  const sampleBars: Bar[] = [
    { time: 1000, open: 100, high: 105, low: 95, close: 102, volume: 500 },
    { time: 2000, open: 102, high: 110, low: 100, close: 108, volume: 800 },
    { time: 3000, open: 108, high: 112, low: 105, close: 107, volume: 600 },
    { time: 4000, open: 107, high: 115, low: 104, close: 114, volume: 900 },
    { time: 5000, open: 114, high: 120, low: 112, close: 118, volume: 1100 },
  ];

  it('supports array method calls: arr.push(), arr.get(), arr.size()', async () => {
    const code = `
//@version=5
indicator("Array Method Call Test")
var a = array.new_float()
a.push(close)
plot(a.size(), "Size")
plot(a.get(0), "First")
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.plotsData['plot_1']).toBeDefined();
    // Size should grow 1, 2, 3, 4, 5
    expect(res.plotsData['plot_1']).toEqual([1, 2, 3, 4, 5]);
    // First element pushed at bar 0 was 102
    expect(res.plotsData['plot_2']).toEqual([102, 102, 102, 102, 102]);
  });

  it('supports table method calls: tbl.cell(...)', async () => {
    const code = `
//@version=5
indicator("Table Method Call Test")
var t = table.new(position.top_right, 2, 2)
if barstate.islast
    t.cell(0, 0, "Price")
    t.cell(1, 0, str.tostring(close))
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.drawings.tables.length).toBe(1);
    const table = res.drawings.tables[0];
    expect(table.cells.length).toBe(2);
    expect(table.cells[0].text).toBe('Price');
    expect(table.cells[1].text).toBe('118');
  });

  it('computes ta.adx, ta.dmi, ta.cog, ta.tsi', async () => {
    const code = `
//@version=5
indicator("Extended Indicators Test")
adxVal = ta.adx(14, 14)
cogVal = ta.cog(close, 3)
tsiVal = ta.tsi(close, 13, 25)
plot(adxVal, "ADX")
plot(cogVal, "COG")
plot(tsiVal, "TSI")
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.plotsData['plot_1']).toBeDefined();
    expect(res.plotsData['plot_2']).toBeDefined();
    expect(res.plotsData['plot_3']).toBeDefined();

    // COG should be calculated for length 3
    const cogVals = res.plotsData['plot_2'];
    expect(cogVals[2]).toBeDefined();
    expect(typeof cogVals[2]).toBe('number');
  });

  it('supports default arguments for ta.highest and ta.lowest', async () => {
    const code = `
//@version=5
indicator("Default Args Test")
h = ta.highest(5)
l = ta.lowest(5)
plot(h, "Highest")
plot(l, "Lowest")
`;
    const res = await PineEngine.execute(code, sampleBars);
    expect(res.plotsData['plot_1'][4]).toBe(120);
    expect(res.plotsData['plot_2'][4]).toBe(95);
  });
});
