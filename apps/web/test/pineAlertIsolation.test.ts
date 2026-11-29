import { describe, expect, it, vi } from 'vitest';
import { useAlertStore } from '../src/stores/alertStore';
import type { Bar, PineAlertEvent } from '@tradingopen/shared';

vi.mock('../src/services/api', () => ({ api: { getToken: vi.fn(() => null), triggerPineAlert: vi.fn(), createAlert: vi.fn(), getAlerts: vi.fn() } }));
vi.mock('../src/stores/authStore', () => ({ useAuthStore: { getState: () => ({ user: { id: 'user-1' } }) } }));
import { useChartStore } from '../src/stores/chartStore';
import { api } from '../src/services/api';

const bar: Bar = { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10, isClosed: false };
const event: PineAlertEvent = { alertId: 'one', message: 'signal', freq: 'once_per_bar', barIndex: 0, barTime: 1000, timestamp: 1000, symbol: 'BTCUSDT' };
const evaluation = (chartId: string) => ({ chartId, scriptId: 'same', scriptTitle: 'Test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const, resolution: '1' as const, events: [event], bars: [bar] });

describe('Pine alert chart isolation', () => {
  it('deduplicates each chart independently and removes only the selected chart cursor', () => {
    const store = useAlertStore.getState();
    store.forgetPineAlertState('a', 'same');
    store.forgetPineAlertState('b', 'same');
    expect(store.recordPineAlerts(evaluation('a'))[0].chartId).toBe('a');
    expect(store.recordPineAlerts(evaluation('b'))[0].chartId).toBe('b');
    expect(store.recordPineAlerts(evaluation('a'))).toHaveLength(0);
    expect(store.recordPineAlerts(evaluation('b'))).toHaveLength(0);
    store.forgetPineAlertState('a', 'same');
    expect(store.recordPineAlerts(evaluation('b'))).toHaveLength(0);
    expect(store.recordPineAlerts(evaluation('a'))).toHaveLength(1);
    store.forgetPineAlertState('a', 'same');
    store.forgetPineAlertState('b', 'same');
  });
});

it('updates only the matching chart local rule and leaves chartless server rules untouched', () => {
  const base = { name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const, targetPrice: 0,
    condition: 'pine_alert' as const, isActive: true, scriptId: 'same', resolution: '1' as const, once: true };
  useAlertStore.setState({ alerts: [
    { ...base, id: 'a-rule', chartId: 'a' }, { ...base, id: 'b-rule', chartId: 'b' },
    { ...base, id: 'server', serverId: 'server' },
  ], pineNotifications: [] });
  useAlertStore.getState().forgetPineAlertState('a', 'same');
  useAlertStore.getState().recordPineAlerts(evaluation('a'));
  const alerts = useAlertStore.getState().alerts;
  expect(alerts.find(item => item.id === 'a-rule')?.isActive).toBe(false);
  expect(alerts.find(item => item.id === 'b-rule')?.isActive).toBe(true);
  expect(alerts.find(item => item.id === 'server')?.isActive).toBe(true);
  useAlertStore.getState().forgetPineAlertState('a', 'same');
});

it('preserves existing once-per-bar and all intra-bar alert behavior', () => {
  const store = useAlertStore.getState();
  store.forgetPineAlertState('frequencies', 'same');
  const evalWith = (e: PineAlertEvent, close: number) => ({ ...evaluation('frequencies'), events: [e], bars: [{ ...bar, close }] });
  const all = { ...event, alertId: 'all', freq: 'all' as const };
  expect(store.recordPineAlerts(evalWith(all, 1))).toHaveLength(1);
  expect(store.recordPineAlerts(evalWith(all, 1))).toHaveLength(0);
  expect(store.recordPineAlerts(evalWith(all, 2))).toHaveLength(1);
  const once = { ...event, alertId: 'once' };
  expect(store.recordPineAlerts(evalWith(once, 1))).toHaveLength(1);
  expect(store.recordPineAlerts(evalWith(once, 2))).toHaveLength(0);
  store.forgetPineAlertState('frequencies', 'same');
});

it('emits a close-only condition on the completed prior bar once, and keeps distinct IDs separate', () => {
  const store = useAlertStore.getState();
  store.forgetPineAlertState('close-test', 'same');
  store.recordPineAlerts({ ...evaluation('close-test'), events: [] });
  const close = { ...event, alertId: 'condition-a', title: 'same', freq: 'once_per_bar_close' as const };
  const next = { ...bar, time: 61_000, isClosed: false };
  const input = { ...evaluation('close-test'), bars: [{ ...bar, isClosed: true }, next],
    events: [close, { ...close, alertId: 'condition-b' }] };
  expect(store.recordPineAlerts(input)).toHaveLength(2);
  expect(store.recordPineAlerts(input)).toHaveLength(0);
  store.forgetPineAlertState('close-test', 'same');
});

it('deduplicates trusted once-per-bar callsites across focus and adapter reconstruction', () => {
  const rule = { id: 'bg-rule', chartId: 'stable-a', name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const,
    targetPrice: 0, condition: 'pine_alert' as const, isActive: true, scriptId: 'same', resolution: '1' as const };
  useAlertStore.setState({ alerts: [rule], pineNotifications: [] });
  const stable = { ...event, callsiteId: 'site-1' };
  const input = { ...evaluation('stable-a'), scriptVersion: 'version-a', events: [stable], background: true };
  expect(useAlertStore.getState().recordPineAlerts(input)).toHaveLength(1);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, background: false })).toHaveLength(0);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, events: [{ ...stable, callsiteId: 'site-2' }] })).toHaveLength(1);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, scriptVersion: 'version-b' })).toHaveLength(1);
});

it('skips background freq_all and untrusted callsites and requires a local chart rule', () => {
  const rule = { id: 'only-a', chartId: 'safe-a', name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const,
    targetPrice: 0, condition: 'pine_alert' as const, isActive: true, scriptId: 'same', resolution: '1' as const };
  useAlertStore.setState({ alerts: [rule], pineNotifications: [] });
  const input = { ...evaluation('safe-a'), background: true, scriptVersion: 'v1' };
  expect(useAlertStore.getState().recordPineAlerts({ ...input, events: [{ ...event, callsiteId: 'site', freq: 'all' }] })).toEqual([]);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, events: [event] })).toEqual([]);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, chartId: 'safe-b', events: [{ ...event, callsiteId: 'site' }] })).toEqual([]);
  expect(useAlertStore.getState().pineNotifications).toEqual([]);
});

it('requires the tracked bar to be confirmed before a trusted close-only alert', () => {
  const rule = { id: 'close-local', chartId: 'stable-close', name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const,
    targetPrice: 0, condition: 'pine_alert' as const, isActive: true, scriptId: 'same', resolution: '1' as const };
  useAlertStore.setState({ alerts: [rule], pineNotifications: [] });
  const close = { ...event, callsiteId: 'close-site', freq: 'once_per_bar_close' as const };
  const input = { ...evaluation('stable-close'), events: [close], background: true, scriptVersion: 'v1' };
  expect(useAlertStore.getState().recordPineAlerts(input)).toEqual([]);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, bars: [{ ...bar, isClosed: true }] })).toHaveLength(1);
  expect(useAlertStore.getState().recordPineAlerts({ ...input, bars: [{ ...bar, isClosed: true }] })).toEqual([]);
});


it('never dispatches a server rule for a background local event', () => {
  vi.mocked(api.getToken).mockReturnValue('test-token');
  const base = { name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const, targetPrice: 0,
    condition: 'pine_alert' as const, isActive: true, scriptId: 'same', resolution: '1' as const, once: true };
  useAlertStore.setState({ alerts: [{ ...base, id: 'local', chartId: 'server-proof' },
    { ...base, id: 'remote', serverId: 'remote' }], pineNotifications: [] });
  const input = { ...evaluation('server-proof'), events: [{ ...event, callsiteId: 'trusted' }],
    background: true, scriptVersion: 'v1', allowLegacyServerDelivery: true };
  expect(useAlertStore.getState().recordPineAlerts(input)).toHaveLength(1);
  expect(api.triggerPineAlert).not.toHaveBeenCalled();
  expect(useAlertStore.getState().alerts.find(alert => alert.id === 'remote')?.isActive).toBe(true);
  vi.mocked(api.getToken).mockReturnValue(null);
});


it('creates a scoped server rule only for a saved server layout', async () => {
  vi.mocked(api.getToken).mockReturnValue('token');
  const chart = useChartStore.getState();
  const chartId = chart.charts[chart.activeChartIndex].id;
  const dto = { name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const, targetPrice: 0,
    condition: 'pine_alert' as const, scriptId: 'same', resolution: '1' as const };
  vi.mocked(api.createAlert).mockImplementation(async (input) => ({ ...input, id: 'saved', userId: 'default_user',
    isActive: true, triggeredCount: 0, createdAt: '', updatedAt: '' }));
  useChartStore.setState({ savedLayoutSource: 'server', savedLayoutId: 'layout-1' });
  await useAlertStore.getState().createAlert(dto);
  expect(api.createAlert).toHaveBeenLastCalledWith(expect.objectContaining({ layoutId: 'layout-1', chartId }));
  expect(useAlertStore.getState().alerts[0]).toMatchObject({ layoutId: 'layout-1', chartId, userId: 'default_user' });
  useChartStore.setState({ savedLayoutSource: 'local', savedLayoutId: 'local-layout' });
  await useAlertStore.getState().createAlert(dto);
  expect(api.createAlert).toHaveBeenLastCalledWith(expect.not.objectContaining({ layoutId: expect.anything() }));
  expect(api.createAlert).toHaveBeenLastCalledWith(expect.not.objectContaining({ chartId: expect.anything() }));
  useChartStore.setState({ savedLayoutSource: undefined, savedLayoutId: undefined });
  vi.mocked(api.getToken).mockReturnValue(null);
});

it('restores and sends only the matching scoped rule and active-chart legacy rule', async () => {
  vi.mocked(api.getToken).mockReturnValue('token');
  vi.mocked(api.triggerPineAlert).mockResolvedValue(undefined);
  vi.mocked(api.triggerPineAlert).mockClear();
  const chartId = useChartStore.getState().charts[useChartStore.getState().activeChartIndex].id;
  const base = { name: 'test', symbol: 'BTCUSDT', exchange: 'BINANCE' as const, resolution: '1' as const,
    scriptId: 'same', userId: 'default_user', condition: { conditionType: 'alertcondition' as const,
      messageTemplate: '{{message}}', frequency: 'all' as const }, isActive: true, triggeredCount: 0, createdAt: '', updatedAt: '' };
  vi.mocked(api.getAlerts).mockResolvedValue([
    { ...base, id: 'matched', layoutId: 'layout-1', chartId },
    { ...base, id: 'other-layout', layoutId: 'layout-2', chartId },
    { ...base, id: 'other-chart', layoutId: 'layout-1', chartId: 'elsewhere' },
    { ...base, id: 'other-user', userId: 'user-2', layoutId: 'layout-1', chartId },
    { ...base, id: 'legacy' },
  ]);
  useChartStore.setState({ savedLayoutSource: 'server', savedLayoutId: 'layout-1' });
  await useAlertStore.getState().loadPineAlerts('default_user');
  useAlertStore.getState().forgetPineAlertState(chartId, 'same');
  useAlertStore.getState().recordPineAlerts({ ...evaluation(chartId), allowLegacyServerDelivery: true, isCurrent: () => true });
  expect(api.triggerPineAlert).toHaveBeenCalledTimes(2);
  expect(api.triggerPineAlert).toHaveBeenCalledWith('matched', 'signal', 2, { layoutId: 'layout-1', chartId });
  expect(api.triggerPineAlert).toHaveBeenCalledWith('legacy', 'signal', 2, undefined);
  vi.mocked(api.triggerPineAlert).mockClear();
  useAlertStore.setState(state => ({ alerts: state.alerts.filter(alert => alert.id === 'matched') }));
  useChartStore.setState({ savedLayoutSource: 'local' });
  useAlertStore.getState().forgetPineAlertState(chartId, 'same');
  useAlertStore.getState().recordPineAlerts({ ...evaluation(chartId), allowLegacyServerDelivery: true, isCurrent: () => true });
  expect(api.triggerPineAlert).not.toHaveBeenCalled();
  useChartStore.setState({ savedLayoutSource: 'server' });
  useAlertStore.getState().forgetPineAlertState(chartId, 'same');
  useAlertStore.getState().recordPineAlerts({ ...evaluation(chartId), allowLegacyServerDelivery: true, isCurrent: () => true,
    background: true, scriptVersion: 'v1', events: [{ ...event, callsiteId: 'background' }] });
  expect(api.triggerPineAlert).not.toHaveBeenCalled();
  useChartStore.setState({ savedLayoutSource: undefined, savedLayoutId: undefined });
  vi.mocked(api.getToken).mockReturnValue(null);
});
