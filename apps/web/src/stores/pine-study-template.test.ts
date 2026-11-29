import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
});
import { importPineChartStudies, usePineStore } from './pineStore';
import { pineStudyBridge } from '../chart/pine-study-bridge';

const item = (scriptId: string) => ({ scriptId, title: scriptId, version: 1, code: 'indicator("A")', overlay: true, visible: false, inputValues: {} });
describe('single-chart study import', () => {
  it('replaces only the active chart and rejects invalid or switched-chart content', () => {
    const old = usePineStore.getState();
    const oldA = { ...item('old'), inputsMeta: [], plotsMeta: [], drawingsCount: 0 };
    const other = { ...item('other'), inputsMeta: [], plotsMeta: [], drawingsCount: 0 };
    usePineStore.setState({ activeChartId: 'a', activeIndicators: [oldA], indicatorsByChart: { a: [oldA], b: [other] } });
    const clear = vi.spyOn(pineStudyBridge, 'clearStudyForChart').mockImplementation(() => {});
    try {
      expect(importPineChartStudies('b', [item('new')])).toBe(false);
      expect(importPineChartStudies('a', [{ ...item('bad'), inputValues: null }])).toBe(false);
      expect(clear).not.toHaveBeenCalled();
      expect(importPineChartStudies('a', [item('new')])).toBe(true);
      expect(usePineStore.getState().activeIndicators.map(value => value.scriptId)).toEqual(['new']);
      expect(usePineStore.getState().indicatorsByChart.b).toEqual([other]);
      expect(clear).toHaveBeenCalledWith('a', 'old', true);
      expect(clear.mock.calls.every(call => call[0] === 'a')).toBe(true);
    } finally { clear.mockRestore(); usePineStore.setState(old); }
  });
});
