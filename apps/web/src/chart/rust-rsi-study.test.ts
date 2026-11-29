import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});
import { PineEngine } from '@tradingopen/pine-engine';
import { validatePineInputs } from '../stores/pineStore';
import { RUST_RSI_STUDY_CODE } from './rust-rsi-study';

const closes = [10, 12, 11, 13, 12, 10, 13];
const rsi = [NaN, NaN, NaN, 80, 800 / 13, 400 / 11, 11300 / 169];
const bars = closes.map((close, i) => ({ time: 1700000000 + i * 60, open: close, high: close + 1, low: close - 1, close, volume: 100 }));

describe('Rust built-in RSI', () => {
  const compiled = PineEngine.compile(RUST_RSI_STUDY_CODE);
  it('exposes documented inputs and validates boundaries', () => {
    expect(compiled.inputs.map(({ id, default: value, minval, maxval, options }) => ({ id, value, minval, maxval, options }))).toEqual([
      { id: 'len', value: 14, minval: 1, maxval: 2000, options: undefined },
      { id: 'smoothingLine', value: 'SMA', minval: undefined, maxval: undefined, options: ['SMA', 'EMA', 'WMA'] },
      { id: 'smoothingLength', value: 14, minval: 1, maxval: 10000, options: undefined },
    ]);
    expect(() => validatePineInputs(compiled.inputs, { len: 2000, smoothingLength: 10000, smoothingLine: 'WMA' })).not.toThrow();
    for (const input of [{ len: 0 }, { len: 2001 }, { len: 1.5 }, { smoothingLength: 0 }, { smoothingLength: 10001 }, { smoothingLine: 'RMA' }]) {
      expect(() => validatePineInputs(compiled.inputs, input)).toThrow();
    }
  });

  it('calculates each smoothing line after the RSI warm-up and honors visibility overrides', async () => {
    const first = (rsi[3] + rsi[4] + rsi[5]) / 3;
    for (const type of ['SMA', 'EMA', 'WMA']) {
      const inputs = { len: 3, smoothingLine: type, smoothingLength: 3 };
      const result = await PineEngine.execute(RUST_RSI_STUDY_CODE, bars, { inputs, styleOverrides: { plot_2: { visible: true } } });
      rsi.forEach((value, i) => Number.isNaN(value) ? expect(result.plotsData.plot_1[i] == null || Number.isNaN(result.plotsData.plot_1[i])).toBe(true) : expect(result.plotsData.plot_1[i]).toBeCloseTo(value, 8));
      for (let i = 0; i < 5; i++) expect(result.plotsData.plot_2[i] == null || Number.isNaN(result.plotsData.plot_2[i])).toBe(true);
      const expected = type === 'WMA' ? (rsi[3] + 2 * rsi[4] + 3 * rsi[5]) / 6 : first;
      expect(result.plotsData.plot_2[5]).toBeCloseTo(expected, 8);
      const last = type === 'EMA' ? (first + rsi[6]) / 2 : type === 'WMA' ? (rsi[4] + 2 * rsi[5] + 3 * rsi[6]) / 6 : (rsi[4] + rsi[5] + rsi[6]) / 3;
      expect(result.plotsData.plot_2[6]).toBeCloseTo(last, 8);
      const hidden = await PineEngine.execute(RUST_RSI_STUDY_CODE, bars, { inputs, styleOverrides: { plot_2: { visible: false } } });
      expect(hidden.plotsData.plot_2.every(v => v == null)).toBe(true);
    }
  });

  it('includes the visible dashed 50 reference without changing plot ordering', async () => {
    const result = await PineEngine.execute(RUST_RSI_STUDY_CODE, bars, { styleOverrides: { plot_2: { visible: false } } });
    expect(result.plotsMeta?.map(p => p.title)).toEqual(['RSI', 'Smoothed MA']);
    expect(result.hlines?.map(h => ({ price: h.price, color: h.color, linestyle: h.linestyle, display: h.display }))).toEqual([
      expect.objectContaining({ price: 70, color: '#787b86', linestyle: 'dashed' }),
      expect.objectContaining({ price: 50, color: '#787b86', linestyle: 'dashed' }),
      expect.objectContaining({ price: 30, color: '#787b86', linestyle: 'dashed' }),
    ]);
    expect(result.hlines?.every(h => h.display !== 0)).toBe(true);
  });
});
