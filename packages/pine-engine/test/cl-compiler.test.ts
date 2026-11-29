import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/engine';

describe('Charting Library v29 MetaInfo Compiler', () => {
  it('compiles StudyMetaInfo with _metainfoVersion 53 and deterministic hash', () => {
    const code = `
//@version=5
indicator("Custom RSI", shorttitle="RSI_Cust", overlay=false)
len = input.int(14, "Length", minval=1)
src = input.source(close, "Source")
r = ta.rsi(src, len)
plot(r, "RSI", color=color.blue)
h70 = hline(70, "Upper")
h30 = hline(30, "Lower")
fill(h70, h30, color=color.blue)
`;
    const compiled = PineEngine.compile(code);

    expect(compiled.metaInfo._metainfoVersion).toBe(53);
    expect(compiled.metaInfo.isCustomIndicator).toBe(true);
    expect(compiled.metaInfo.is_price_study).toBe(false);
    expect(compiled.metaInfo.description).toBe('Custom RSI');
    expect(compiled.metaInfo.shortDescription).toBe('RSI_Cust');

    // Inputs check
    expect(compiled.metaInfo.inputs.length).toBe(2);
    expect(compiled.metaInfo.inputs[0].id).toBe('len');
    expect(compiled.metaInfo.inputs[0].defval).toBe(14);

    // Plots check
    expect(compiled.metaInfo.plots.length).toBe(1);
    expect(compiled.metaInfo.styles).toBeDefined();

    // Bands & Fills check
    expect(compiled.metaInfo.bands?.length).toBe(2);
    expect(compiled.metaInfo.filledAreas?.length).toBe(1);

    // Hash check
    expect(compiled.metainfoHash).toBeDefined();
    expect(typeof compiled.metainfoHash).toBe('string');
    expect(compiled.metainfoHash.length).toBe(16);

    // Same compilation should produce identical hash
    const recompiled = PineEngine.compile(code);
    expect(recompiled.metainfoHash).toBe(compiled.metainfoHash);
  });

  it('compiles full style metadata and applies style overrides', async () => {
    const code = `
//@version=5
indicator("Multi-Plot Style Test", overlay=true)
p1 = plot(close, "Main Close", color=color.blue, linewidth=2)
p2 = plot(open, "Open Line", color=color.orange, style=plot.style_columns)
h1 = hline(100, "Reference Line", color=color.gray, linewidth=1)
`;
    // 1. Check default plotStyles
    const compiled = PineEngine.compile(code);
    expect(compiled.plotStyles).toBeDefined();

    const p1Style = compiled.plotStyles!['plot_1'];
    expect(p1Style).toBeDefined();
    expect(p1Style.id).toBe('plot_1');
    expect(p1Style.title).toBe('Main Close');
    expect(p1Style.type).toBe('line');
    expect(p1Style.defaultColor).toBe('#2196F3');
    expect(p1Style.defaultWidth).toBe(2);
    expect(p1Style.visible).toBe(true);

    const p2Style = compiled.plotStyles!['plot_2'];
    expect(p2Style).toBeDefined();
    expect(p2Style.type).toBe('columns');
    expect(p2Style.defaultColor).toBe('#FF9800');

    const h1Style = compiled.plotStyles!['hline_1'];
    expect(h1Style).toBeDefined();
    expect(h1Style.title).toBe('Reference Line');
    expect(h1Style.defaultColor).toBe('#787B86');

    // 2. Apply style overrides (custom color, custom width, visibility hidden)
    const overrides = {
      plot_1: {
        color: '#FF00FF',
        linewidth: 4,
        visible: false,
      },
    };

    const compiledWithOverrides = PineEngine.compile(code, overrides);
    const overriddenP1 = compiledWithOverrides.plotStyles!['plot_1'];
    expect(overriddenP1.defaultColor).toBe('#FF00FF');
    expect(overriddenP1.defaultWidth).toBe(4);
    expect(overriddenP1.visible).toBe(false);

    // Verify metaInfo defaults also reflect overrides
    expect(compiledWithOverrides.metaInfo.defaults?.styles?.['plot_1'].color).toBe('#FF00FF');
    expect(compiledWithOverrides.metaInfo.defaults?.styles?.['plot_1'].linewidth).toBe(4);
    expect(compiledWithOverrides.metaInfo.defaults?.styles?.['plot_1'].visible).toBe(false);

    // 3. Test execution with style overrides
    const dummyBars = [
      { time: 1000, open: 100, high: 105, low: 95, close: 102 },
      { time: 2000, open: 102, high: 108, low: 100, close: 106 },
    ];
    const execResult = await PineEngine.execute(code, dummyBars, { styleOverrides: overrides });
    expect(execResult.plotStyles).toBeDefined();
    expect(execResult.plotStyles!['plot_1'].defaultColor).toBe('#FF00FF');
    expect(execResult.plotStyles!['plot_1'].visible).toBe(false);
  });
});
