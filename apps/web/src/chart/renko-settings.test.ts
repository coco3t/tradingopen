import { describe, expect, it } from 'vitest';
import { applyRenkoSettings, resolveRenkoBrickSize, type RenkoSettings } from './renko-settings';

function target(initial: RenkoSettings, fail?: string) {
  const state = { ...initial };
  const calls: string[] = [];
  return {
    state, calls,
    getRenkoFixedSizePreference() { return initial.size; },
    restoreRenkoFixedSizePreference(_size: number | null) {},
    setRenkoBrickSize(size: number) {
      calls.push(`size:${size}`);
      if (fail === `size:${size}`) throw new Error('rebuild failed');
      state.size = size;
    },
    setRenkoAtrLength(length: number) {
      calls.push(`atr:${length}`);
      if (fail === `atr:${length}`) throw new Error('rebuild failed');
      state.atrLength = length;
    },
  };
}

describe('Renko settings transitions', () => {
  it('restores ATR before the old size when switching to fixed is rolled back', () => {
    const old = { size: 1, atrLength: 14 };
    const chart = target(old);
    const undo = applyRenkoSettings(chart, old, { size: 2, atrLength: 0 });
    expect(chart.calls).toEqual(['size:2', 'atr:0']);
    expect(chart.state).toEqual({ size: 2, atrLength: 0 });
    undo();
    expect(chart.calls).toEqual(['size:2', 'atr:0', 'atr:14', 'size:1']);
    expect(chart.state).toEqual(old);
  });
  it('rolls back a size change when switching to fixed fails', () => {
    const old = { size: 1, atrLength: 14 };
    const chart = target(old, 'atr:0');
    expect(() => applyRenkoSettings(chart, old, { size: 2, atrLength: 0 })).toThrow('rebuild failed');
    expect(chart.calls).toEqual(['size:2', 'atr:0', 'size:1']);
    expect(chart.state).toEqual(old);
  });
  it('rolls back ATR when the subsequent size change fails', () => {
    const old = { size: 1, atrLength: 0 };
    const chart = target(old, 'size:2');
    expect(() => applyRenkoSettings(chart, old, { size: 2, atrLength: 14 })).toThrow('rebuild failed');
    expect(chart.calls).toEqual(['atr:14', 'size:2', 'atr:0']);
    expect(chart.state).toEqual(old);
  });
});

it('resolves a valid fallback independently of nonpositive or missing ATR prices', () => {
  for (const price of [0, -3, undefined, NaN, Infinity, Number.MIN_VALUE]) {
    expect(resolveRenkoBrickSize(undefined, price, 14)).toEqual({ size: 1, persistSize: false });
  }
  expect(resolveRenkoBrickSize(2, -3, 14)).toEqual({ size: 2, persistSize: true });
  expect(resolveRenkoBrickSize(undefined, 120, 14)).toEqual({ size: 1, persistSize: false });
});

it('requires a saved or derivable positive brick size in fixed mode', () => {
  for (const price of [0, -3, undefined, NaN, Infinity, Number.MIN_VALUE]) {
    expect(() => resolveRenkoBrickSize(undefined, price, 0)).toThrow();
  }
  expect(resolveRenkoBrickSize(2, -3, 0)).toEqual({ size: 2, persistSize: true });
  expect(resolveRenkoBrickSize(undefined, 120, 0)).toEqual({ size: 1.2, persistSize: true });
});

it('persists an explicitly selected fixed fallback and removes it on rollback', () => {
  let preference: number | null = null;
  const state = { size: 1, atrLength: 14 };
  const chart = {
    getRenkoFixedSizePreference: () => preference,
    restoreRenkoFixedSizePreference: (size: number | null) => { preference = size; },
    setRenkoBrickSize: (size: number) => { state.size = size; preference = size; },
    setRenkoAtrLength: (length: number) => { state.atrLength = length; },
  };
  const undo = applyRenkoSettings(chart, { ...state }, { size: 1, atrLength: 0 });
  expect(preference).toBe(1);
  expect(resolveRenkoBrickSize(chart.getRenkoFixedSizePreference() ?? undefined, 0, 0)).toEqual({ size: 1, persistSize: true });
  undo();
  expect(state).toEqual({ size: 1, atrLength: 14 });
  expect(preference).toBeNull();
});

it('removes the temporary fixed preference when activation fails', () => {
  let preference: number | null = null;
  const chart = {
    getRenkoFixedSizePreference: () => preference,
    restoreRenkoFixedSizePreference: (size: number | null) => { preference = size; },
    setRenkoBrickSize: (size: number) => { preference = size; },
    setRenkoAtrLength: (length: number) => { if (length === 0) throw new Error('rebuild failed'); },
  };
  expect(() => applyRenkoSettings(chart, { size: 1, atrLength: 14 }, { size: 1, atrLength: 0 })).toThrow('rebuild failed');
  expect(preference).toBeNull();
});

