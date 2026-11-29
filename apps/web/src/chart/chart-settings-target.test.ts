import { describe, expect, it } from 'vitest';
import { sameChartSettingsTarget } from './chart-settings-target';

describe('chart settings target', () => {
  it('rejects stale drafts when focus, instance, symbol or interval changes', () => {
    const target = { chartId: 'one', widget: {}, chart: {}, symbol: 'BTC', interval: '15', layoutRevision: 0 };
    expect(sameChartSettingsTarget(target, { ...target })).toBe(true);
    for (const changed of [{ chartId: 'two' }, { widget: {} }, { chart: {} }, { symbol: 'ETH' }, { interval: '60' }, { layoutRevision: 1 }]) {
      expect(sameChartSettingsTarget(target, { ...target, ...changed })).toBe(false);
    }
    expect(sameChartSettingsTarget(target, null)).toBe(false);
  });
});
