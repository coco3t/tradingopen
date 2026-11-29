import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
import { PineEngine } from '@tradingopen/pine-engine';
import { validatePineInputs } from '../stores/pineStore';
import {
  constrainRustMacdInputDefinitions,
  resolveRustBuiltinStudyId,
  restoreRustBuiltinStudy,
  RUST_MACD_LEGACY_STUDY_CODE,
  RUST_MACD_PERIOD_INPUT_STUDY_CODE,
  RUST_MACD_STUDY_CODE,
} from './rust-macd-study';

const bars = Array.from({ length: 100 }, (_, index) => {
  const close = 100 + index * 0.7 + Math.sin(index / 3) * 4;
  return {
    time: 1_700_000_000 + index * 60,
    open: close - 0.5,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000 + index,
  };
});

type MAType = 'SMA' | 'EMA' | 'WMA';
type SourceName = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4';

function sourceValues(source: SourceName): number[] {
  return bars.map(bar => {
    if (source === 'hl2') return (bar.high + bar.low) / 2;
    if (source === 'hlc3') return (bar.high + bar.low + bar.close) / 3;
    if (source === 'ohlc4') return (bar.open + bar.high + bar.low + bar.close) / 4;
    return bar[source];
  });
}

function referenceMA(values: number[], length: number, type: MAType): number[] {
  const result = Array<number>(values.length).fill(Number.NaN);
  let previous: number | undefined;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (!Number.isFinite(value)) continue;
    if (type === 'EMA') {
      if (previous === undefined) {
        const window = values.slice(index - length + 1, index + 1);
        if (window.length !== length || window.some(item => !Number.isFinite(item))) continue;
        previous = window.reduce((sum, item) => sum + item, 0) / length;
      } else {
        previous = (2 / (length + 1)) * value + (1 - 2 / (length + 1)) * previous;
      }
      result[index] = previous;
      continue;
    }
    const window = values.slice(index - length + 1, index + 1);
    if (window.length !== length || window.some(item => !Number.isFinite(item))) continue;
    result[index] = type === 'SMA'
      ? window.reduce((sum, item) => sum + item, 0) / length
      : window.reduce((sum, item, offset) => sum + item * (offset + 1), 0) / (length * (length + 1) / 2);
  }
  return result;
}

function expectSeriesClose(actual: (number | null)[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, index) => {
    if (!Number.isFinite(value)) expect(actual[index] == null || Number.isNaN(actual[index])).toBe(true);
    else expect(actual[index]).toBeCloseTo(value, 7);
  });
}

function expectedMacd(source: SourceName, oscillatorMAType: MAType, signalMAType: MAType) {
  const sourceLine = sourceValues(source);
  const fast = referenceMA(sourceLine, 12, oscillatorMAType);
  const slow = referenceMA(sourceLine, 26, oscillatorMAType);
  const macd = fast.map((value, index) => Number.isFinite(value) && Number.isFinite(slow[index]) ? value - slow[index] : Number.NaN);
  const signal = referenceMA(macd, 9, signalMAType);
  const histogram = macd.map((value, index) => Number.isFinite(value) && Number.isFinite(signal[index]) ? value - signal[index] : Number.NaN);
  return { macd, signal, histogram };
}

describe('Rust built-in MACD inputs', () => {
  const rawCompiled = PineEngine.compile(RUST_MACD_STUDY_CODE);
  const builtinStudy = resolveRustBuiltinStudyId('builtin_macd_test', RUST_MACD_STUDY_CODE);
  const compiled = { ...rawCompiled, inputs: constrainRustMacdInputDefinitions(builtinStudy, rawCompiled.inputs) };

  it('exposes documented defaults and valid period, source, and MA choices', () => {
    expect(compiled.inputs.map(({ id, default: value, minval, maxval, options }) => ({ id, value, minval, maxval, options }))).toEqual([
      { id: 'fastLength', value: 12, minval: 1, maxval: 2000, options: undefined },
      { id: 'slowLength', value: 26, minval: 1, maxval: 2000, options: undefined },
      { id: 'signalLength', value: 9, minval: 1, maxval: 50, options: undefined },
      { id: 'source', value: 'close', minval: undefined, maxval: undefined, options: ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'] },
      { id: 'oscillatorMAType', value: 'EMA', minval: undefined, maxval: undefined, options: ['SMA', 'EMA', 'WMA'] },
      { id: 'signalMAType', value: 'EMA', minval: undefined, maxval: undefined, options: ['SMA', 'EMA', 'WMA'] },
    ]);
    expect(() => validatePineInputs(compiled.inputs, {
      fastLength: 1, slowLength: 2000, signalLength: 50, source: 'ohlc4', oscillatorMAType: 'WMA', signalMAType: 'SMA',
    })).not.toThrow();
  });

  it('rejects invalid period bounds, non-integers, and unsupported options', () => {
    for (const inputs of [
      { fastLength: 0 },
      { slowLength: 2001 },
      { signalLength: 51 },
      { signalLength: 2.5 },
      { source: 'volume' },
      { source: 'hlcc4' },
      { oscillatorMAType: 'RMA' },
      { signalMAType: 'WEMA' },
    ]) {
      expect(() => validatePineInputs(compiled.inputs, inputs)).toThrow();
    }
  });

  it('restricts the built-in source menu without changing ordinary Pine source inputs', () => {
    expect(rawCompiled.inputs.find(input => input.id === 'source')?.options).toContain('hlcc4');
    expect(compiled.inputs.find(input => input.id === 'source')?.options).toEqual(['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4']);

    const sameSourceAsOrdinaryPine = resolveRustBuiltinStudyId('pine_tab_macd_copy', RUST_MACD_STUDY_CODE);
    expect(sameSourceAsOrdinaryPine).toBeUndefined();
    const ordinaryInputs = constrainRustMacdInputDefinitions(sameSourceAsOrdinaryPine, rawCompiled.inputs);
    expect(ordinaryInputs.find(input => input.id === 'source')?.options).toContain('hlcc4');
    expect(() => validatePineInputs(ordinaryInputs, { source: 'hlcc4' })).not.toThrow();
    expect(() => validatePineInputs(compiled.inputs, { source: 'hlcc4' })).toThrow();
  });

  it('recognizes and upgrades a legacy built-in workspace record only by reserved id and exact old source', () => {
    expect(restoreRustBuiltinStudy('builtin_macd_old', RUST_MACD_LEGACY_STUDY_CODE)).toEqual({
      code: RUST_MACD_STUDY_CODE,
      builtinStudy: 'macd',
    });
    expect(restoreRustBuiltinStudy('pine_tab_macd_copy', RUST_MACD_LEGACY_STUDY_CODE)).toEqual({
      code: RUST_MACD_LEGACY_STUDY_CODE,
      builtinStudy: undefined,
    });
    expect(resolveRustBuiltinStudyId('builtin_macd_old', `${RUST_MACD_LEGACY_STUDY_CODE}\n// user edit`)).toBeUndefined();
    expect(restoreRustBuiltinStudy('builtin_macd_old', RUST_MACD_PERIOD_INPUT_STUDY_CODE)).toEqual({
      code: RUST_MACD_STUDY_CODE,
      builtinStudy: 'macd',
    });
  });

  it('recomputes outputs when each period changes', async () => {
    const defaults = await PineEngine.execute(RUST_MACD_STUDY_CODE, bars);
    const cases = [
      { inputs: { fastLength: 5 }, affectedPlots: ['plot_1', 'plot_2'] },
      { inputs: { slowLength: 20 }, affectedPlots: ['plot_1', 'plot_2'] },
      { inputs: { signalLength: 4 }, affectedPlots: ['plot_1', 'plot_3'] },
    ];
    for (const { inputs, affectedPlots } of cases) {
      const changed = await PineEngine.execute(RUST_MACD_STUDY_CODE, bars, { inputs });
      for (const plotId of affectedPlots) {
        expect(changed.plotsData[plotId].some((value, index) =>
          Number.isFinite(value) && Number.isFinite(defaults.plotsData[plotId][index]) && value !== defaults.plotsData[plotId][index],
        )).toBe(true);
      }
    }
  });

  it('computes each declared source and MA choice consistently across fixed bars', async () => {
    const defaults = await PineEngine.execute(RUST_MACD_STUDY_CODE, bars);
    const sourceChoices: SourceName[] = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'];
    for (const source of sourceChoices) {
      const result = source === 'close' ? defaults : await PineEngine.execute(RUST_MACD_STUDY_CODE, bars, { inputs: { source } });
      const expected = expectedMacd(source, 'EMA', 'EMA');
      expectSeriesClose(result.plotsData.plot_1, expected.histogram);
      expectSeriesClose(result.plotsData.plot_2, expected.macd);
      expectSeriesClose(result.plotsData.plot_3, expected.signal);
    }

    for (const oscillatorMAType of ['SMA', 'EMA', 'WMA'] as const) {
      for (const signalMAType of ['SMA', 'EMA', 'WMA'] as const) {
        const result = await PineEngine.execute(RUST_MACD_STUDY_CODE, bars, {
          inputs: { source: 'hlc3', oscillatorMAType, signalMAType },
        });
        const expected = expectedMacd('hlc3', oscillatorMAType, signalMAType);
        expectSeriesClose(result.plotsData.plot_1, expected.histogram);
        expectSeriesClose(result.plotsData.plot_2, expected.macd);
        expectSeriesClose(result.plotsData.plot_3, expected.signal);
      }
    }
  });
});
