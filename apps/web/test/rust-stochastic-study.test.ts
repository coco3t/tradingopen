import { describe, expect, it } from 'vitest';
import { PineEngine } from '@tradingopen/pine-engine';
import { RUST_STOCHASTIC_STUDY_CODE as code } from '../src/chart/rust-stochastic-study';

const closes = [1, 2, 2, 4, 5, 5];
const bars = closes.map((close, i) => ({ time: 1000 + i * 60, open: close, high: i + 2, low: i, close, volume: 1 }));

describe('Rust Stochastic inputs and values', () => {
  it('exposes the bundled study defaults and bounds', () => {
    const result = PineEngine.compile(code);
    expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(result.inputs.map(i => [i.title, i.default, i.minval, i.maxval])).toEqual([
      ['%K Length', 14, 1, 10000], ['%K Smoothing', 1, 1, 10000], ['%D Smoothing', 3, 1, 10000],
    ]);
  });

  it('recalculates both lines for non-default periods', async () => {
    const result = await PineEngine.execute(code, bars, { inputs: { kLength: 3, kSmoothing: 2, dSmoothing: 2 } });
    // Raw %K over three bars: 50, 75, 75, 50. Two-bar SMA gives 62.5, 75, 62.5.
    expect(result.plotsData.plot_1.slice(3)).toEqual([62.5, 75, 62.5]);
    expect(result.plotsData.plot_2.slice(4)).toEqual([68.75, 68.75]);
  });
});
