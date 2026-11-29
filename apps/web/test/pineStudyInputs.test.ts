import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }));
import { usePineStore, validatePineInputs } from '../src/stores/pineStore';

describe('Pine study inputs', () => {
  const defs = [{ id: 'length', name: 'Length', type: 'integer' as const, default: 14, minval: 1, maxval: 30 },
    { id: 'mode', name: 'Mode', type: 'string' as const, default: 'a', options: ['a', 'b'] }];
  it('checks IDs, types, ranges and options', () => {
    expect(() => validatePineInputs(defs, { length: 20, mode: 'b' })).not.toThrow();
    for (const values of [{ unknown: 1 }, { length: 1.5 }, { length: 0 }, { length: NaN }, { mode: 'c' }]) {
      expect(() => validatePineInputs(defs, values)).toThrow();
    }
  });
  it('does not save values or styles before successful calculation', async () => {
    const indicator = { scriptId: 'x', code: 'code', title: 'test', overlay: true, visible: true,
      inputsMeta: defs, inputValues: { length: 14, mode: 'a' }, styleOverrides: {}, plotsMeta: [], drawingsCount: 0 };
    const before = usePineStore.getState();
    usePineStore.setState({ activeIndicators: [indicator], compileAndAddToChart: vi.fn().mockResolvedValue(false) });
    try {
      expect(await usePineStore.getState().updateIndicatorInputs('x', { length: 20, mode: 'b' })).toBe(false);
      expect(usePineStore.getState().activeIndicators[0]).toEqual(indicator);
      await expect(usePineStore.getState().updateIndicatorInputs('x', { length: -1 })).rejects.toThrow();
      expect(usePineStore.getState().compileAndAddToChart).toHaveBeenCalledTimes(1);
    } finally { usePineStore.setState(before); }
  });
});
