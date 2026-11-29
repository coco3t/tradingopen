import { describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => {
  const values = new Map<string, string>();
  values.set('tradingopen_pine_workspace_v1', JSON.stringify({
    tabs: [{ id: 'legacy', title: 'Legacy.pine', code: 'indicator("Legacy")', isModified: false }],
    activeTabId: 'legacy',
    activeIndicators: [{ scriptId: 'legacy', title: 'Legacy', version: 5, code: 'indicator("Legacy")',
      overlay: true, visible: true, inputValues: { length: 12 }, styleOverrides: { p: { color: 'red' } } }],
  }));
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
  return values;
});

import { useChartStore } from '../src/stores/chartStore';
import { usePineStore } from '../src/stores/pineStore';

describe('legacy Pine workspace migration', () => {
  it('assigns the legacy list to the initially active chart and persists independent lists', () => {
    const [first, second] = useChartStore.getState().charts;
    expect(usePineStore.getState().activeIndicators[0]).toMatchObject({ scriptId: 'legacy', inputValues: { length: 12 } });
    useChartStore.setState({ activeChartIndex: 1 });
    expect(usePineStore.getState().activeIndicators).toEqual([]);
    const persisted = JSON.parse(storage.get('tradingopen_pine_workspace_v1')!);
    expect(persisted.indicatorsByChart[first.id][0]).toMatchObject({ scriptId: 'legacy', styleOverrides: { p: { color: 'red' } } });
    expect(persisted.indicatorsByChart[second.id]).toEqual([]);
    useChartStore.setState({ activeChartIndex: 0 });
    expect(usePineStore.getState().activeIndicators[0].scriptId).toBe('legacy');
  });
});
