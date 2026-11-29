import { describe, it, expect, beforeEach } from 'vitest';
import { PineEngine, executeCompiled } from '../src/engine';
import { Bar } from '../src/types';

describe('Compilation Caching and executeCompiled', () => {
  const sampleBars: Bar[] = [
    { time: 1000, open: 100, high: 105, low: 95, close: 102 },
    { time: 2000, open: 102, high: 110, low: 100, close: 108 },
    { time: 3000, open: 108, high: 112, low: 105, close: 107 },
  ];

  beforeEach(() => {
    PineEngine.clearCache();
  });

  it('compiles and caches compiled scripts', () => {
    const code = `//@version=5\nindicator("Cache Test")\ns = ta.sma(close, 2)\nplot(s, "SMA")`;

    expect(PineEngine.getCacheSize()).toBe(0);

    const firstCompile = PineEngine.compile(code);
    expect(PineEngine.getCacheSize()).toBe(1);
    expect(firstCompile.name).toBe('Cache Test');

    // Compiling the exact same script returns cached result
    const secondCompile = PineEngine.compile(code);
    expect(PineEngine.getCacheSize()).toBe(1);
    expect(secondCompile.metainfoHash).toBe(firstCompile.metainfoHash);
    expect(secondCompile.name).toBe(firstCompile.name);
  });

  it('executes pre-compiled program via executeCompiled without re-parsing', async () => {
    const code = `
//@version=5
indicator("Exec Compiled Test", overlay=true)
mult = input.float(1.5, "Multiplier")
plot(close * mult, "Scaled Close")
`;
    const compiled = PineEngine.compile(code);
    expect(compiled.program).toBeDefined();
    expect(compiled.analysis).toBeDefined();

    // 1. Direct execution via PineEngine.executeCompiled
    const res1 = await PineEngine.executeCompiled(compiled, sampleBars, {
      inputs: { mult: 2.0 },
    });
    expect(res1.plotsData['plot_1']).toBeDefined();
    expect(res1.plotsData['plot_1'][0]).toBe(102 * 2.0);

    // 2. Execution via exported executeCompiled standalone function
    const res2 = await executeCompiled(compiled, sampleBars, {
      inputs: { mult: 10.0 },
    });
    expect(res2.plotsData['plot_1'][0]).toBe(102 * 10.0);

    // 3. Execution with style overrides
    const res3 = await executeCompiled(compiled, sampleBars, {
      styleOverrides: {
        plot_1: { color: '#FF0000', visible: false },
      },
    });
    expect(res3.plotStyles!['plot_1'].defaultColor).toBe('#FF0000');
    expect(res3.plotStyles!['plot_1'].visible).toBe(false);
  });

  it('evicts oldest entries when cache exceeds capacity', () => {
    // Fill up beyond cache size
    for (let i = 0; i < 140; i++) {
      PineEngine.compile(`//@version=5\nindicator("Script ${i}")\nplot(close + ${i})`);
    }

    // Cache size should be capped at 128
    expect(PineEngine.getCacheSize()).toBeLessThanOrEqual(128);
  });
});
