import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/engine';
import { PINE_TEMPLATES } from '../src/templates';
import { Bar } from '../src/types';

describe('Built-in Templates Test', () => {
  const sampleBars: Bar[] = Array.from({ length: 60 }, (_, i) => ({
    time: 1000 + i * 60000,
    open: 100 + i + Math.sin(i / 4) * 5,
    high: 105 + i + Math.sin(i / 4) * 5,
    low: 95 + i + Math.sin(i / 4) * 5,
    close: 102 + i + Math.sin(i / 4) * 5,
    volume: 1000 + i * 50,
  }));

  it('has at least 10 built-in templates', () => {
    expect(PINE_TEMPLATES.length).toBeGreaterThanOrEqual(10);
  });

  it('compiles and executes every built-in template without syntax error', async () => {
    for (const t of PINE_TEMPLATES) {
      const compiled = PineEngine.compile(t.code);
      expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(compiled.metaInfo._metainfoVersion).toBe(53);

      const res = await PineEngine.execute(t.code, sampleBars);
      expect(res.metaInfo).toBeDefined();
    }
  });

  it('extracts overlay=false, hlines, plot.style_columns, display.none, color.new, and table cells', async () => {
    const rsiCode = `//@version=5
indicator("Relative Strength Index", overlay=false)
len = input.int(14, "RSI Length", minval=1)
src = input.source(close, "Source")
up = ta.rma(math.max(ta.change(src), 0), len)
down = ta.rma(-math.min(ta.change(src), 0), len)
rsi = down == 0 ? 100 : up == 0 ? 0 : 100 - (100 / (1 + up / down))
plot(rsi, "RSI", color=color.new(#7e57c2, 0), linewidth=2)
h1 = hline(70, "Overbought", color=color.new(#787b86, 50))
h2 = hline(30, "Oversold", color=color.new(#787b86, 50))
fill(h1, h2, color=color.new(#7e57c2, 90), title="RSI Fill")
`;
    const rsiCompiled = PineEngine.compile(rsiCode);
    expect(rsiCompiled.overlay).toBe(false);
    expect(rsiCompiled.plots[0].color).toBe('#7e57c2');
    expect(rsiCompiled.hlines).toHaveLength(2);
    expect(rsiCompiled.hlines[0].price).toBe(70);
    expect(rsiCompiled.hlines[1].price).toBe(30);
    const rsiExec = await PineEngine.execute(rsiCode, sampleBars);
    expect(rsiExec.plotsData.plot_1.some((v) => typeof v === 'number' && !Number.isNaN(v))).toBe(true);

    const macdCode = `//@version=5
indicator("MACD", overlay=false)
fastMA = ta.ema(close, 12)
slowMA = ta.ema(close, 26)
macd = fastMA - slowMA
signal = ta.ema(macd, 9)
hist = macd - signal
plot(hist, "Histogram", style=plot.style_columns, color=hist >= 0 ? (hist[1] < hist ? #26a69a : #b2dfdb) : (hist[1] < hist ? #ffcdd2 : #ef5350))
plot(macd, "MACD", color=#2962ff, linewidth=2)
plot(signal, "Signal", color=#ff9800, linewidth=2)
`;
    const macdCompiled = PineEngine.compile(macdCode);
    expect(macdCompiled.overlay).toBe(false);
    expect(macdCompiled.plots[0].type).toBe('columns');
    expect(macdCompiled.plots[0].style).toBe(5);
    expect(macdCompiled.plots[1].color).toBe('#2962ff');
    const macdExec = await PineEngine.execute(macdCode, sampleBars);
    expect(macdExec.plotsData.plot_1.some((v) => typeof v === 'number' && !Number.isNaN(v))).toBe(true);
    const histColors = new Set((macdExec.plotColorsData?.plot_1 || []).filter(Boolean));
    expect(histColors.has('#26a69a') || histColors.has('#b2dfdb')).toBe(true);
    expect(histColors.has('#ef5350') || histColors.has('#ffcdd2')).toBe(true);

    const hiddenPlotCode = `//@version=5
indicator("Hidden Test", overlay=true)
plot((open + close) / 2, display=display.none)
plot(close, "Visible", color=color.green, style=plot.style_linebr)
`;
    const hiddenCompiled = PineEngine.compile(hiddenPlotCode);
    expect(hiddenCompiled.plots[0].display).toBe(0);
    expect(hiddenCompiled.plots[1].join).toBe(false);

    const tableCode = `//@version=5
indicator("Market HUD Table", overlay=true)
var table hud = table.new(position.top_right, columns=2, rows=2, bgcolor=color.new(#1e222d, 20))
if barstate.islast
    table.cell(hud, 0, 0, "Metric", text_color=color.gray)
    table.cell(hud, 1, 0, "Value", text_color=color.white)
`;
    const tableExec = await PineEngine.execute(tableCode, sampleBars);
    expect(tableExec.drawings.tables.length).toBe(1);
    expect(tableExec.drawings.tables[0].position).toBe('top_right');
    expect(tableExec.drawings.tables[0].cells.length).toBe(2);
  });
});
