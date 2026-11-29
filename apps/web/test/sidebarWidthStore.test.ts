import { afterEach, describe, expect, it, vi } from 'vitest';

const values = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
});

afterEach(() => { values.clear(); vi.resetModules(); });

describe('sidebar width persistence', () => {
  it('restores width independently of chart state and keeps it across layout restores', async () => {
    values.set('tradingopen_right_sidebar_width', '420');
    const { useChartStore } = await import('../src/stores/chartStore');
    const store = useChartStore.getState();
    expect(store.rightSidebarWidth).toBe(420);
    store.setChartState('pane-test', { drawings: ['line'] });
    store.setRightSidebarWidth(480);
    expect(values.get('tradingopen_right_sidebar_width')).toBe('480');
    const layout = useChartStore.getState().exportLayout();
    useChartStore.getState().restoreLayout(layout);
    expect(useChartStore.getState().rightSidebarWidth).toBe(480);
    expect(useChartStore.getState().chartStates['pane-test']).toEqual({ drawings: ['line'] });
  });

  it('falls back for invalid saved values', async () => {
    values.set('tradingopen_right_sidebar_width', 'Infinity');
    const { useChartStore } = await import('../src/stores/chartStore');
    expect(useChartStore.getState().rightSidebarWidth).toBe(300);
  });
});
