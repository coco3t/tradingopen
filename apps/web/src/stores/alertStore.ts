/**
 * Alert Store (Zustand)
 * Manages price & Pine alerts, Webhook dispatching, and trigger logs
 */

import { create } from 'zustand';
import type { Alert, Bar, ExchangeId, PineAlertEvent, ResolutionString, WebhookLog } from '@tradingopen/shared';
import { getPineBarCloseTime } from '@tradingopen/pine-engine';
import { api } from '../services/api';
import { useChartStore } from './chartStore';

export interface LocalAlertItem {
  id: string;
  name: string;
  symbol: string;
  exchange: ExchangeId;
  targetPrice: number;
  condition: 'crossing_up' | 'crossing_down' | 'pine_alert';
  webhookUrl?: string;
  isActive: boolean;
  lastTriggeredAt?: string;
  scriptId?: string;
  chartId?: string;
  layoutId?: string;
  userId?: string;
  resolution?: ResolutionString;
  once?: boolean;
  messageTemplate?: string;
  serverId?: string;
}

interface PineNotification extends PineAlertEvent {
  id: string;
  chartId: string;
  scriptTitle: string;
  deliveryError?: string;
}

interface PineEvaluation {
  chartId: string;
  scriptId: string;
  scriptTitle: string;
  symbol: string;
  exchange: ExchangeId;
  resolution: ResolutionString;
  events: PineAlertEvent[];
  bars: Bar[];
  /** Legacy server rules have no chart identity and are active-chart only. */
  allowLegacyServerDelivery?: boolean;
  /** Background supports only stable, once-per-bar callsites and local rules. */
  background?: boolean;
  scriptVersion?: string;
  isCurrent?: () => boolean;
}

interface PineAlertCursor {
  openTime?: number;
  evaluations: Map<number, Set<string>>;
}

const pineAlertCursors = new Map<string, Map<string, Map<string, PineAlertCursor>>>();
// Kept across chart adapter recreation, focus switches and bar-cache rewinds.
const stablePineAlerts = new Set<string>();
let nextLocalAlertId = 0;

function makeLocalAlertId(): string {
  return `${Date.now()}_${++nextLocalAlertId}`;
}

function collectPineNotifications({ chartId, scriptId, scriptTitle, symbol, exchange, resolution, events, bars,
  background = false, scriptVersion }: PineEvaluation) {
  const latest = bars.at(-1);
  if (!latest) return [];

  let chart = pineAlertCursors.get(chartId);
  if (!chart) pineAlertCursors.set(chartId, chart = new Map());
  let scripts = chart.get(scriptId);
  if (!scripts) chart.set(scriptId, scripts = new Map());
  const context = `${exchange}:${symbol}:${resolution}`;
  let cursor = scripts.get(context);
  if (!cursor) scripts.set(context, cursor = { evaluations: new Map() });

  const open = latest.isClosed === false || (latest.isClosed === undefined && getPineBarCloseTime(latest, resolution) > Date.now());
  const wasOpen = cursor.openTime === undefined ? undefined : bars.slice(-2).find((bar) => bar.time === cursor.openTime);
  const eligible = new Map<number, Bar>();
  if (open) eligible.set(latest.time, latest);
  if (wasOpen) eligible.set(wasOpen.time, wasOpen);
  cursor.openTime = open ? latest.time : undefined;
  for (const time of cursor.evaluations.keys()) {
    if (time < (bars.at(-2)?.time ?? latest.time)) cursor.evaluations.delete(time);
  }

  const notifications: Array<{ notification: PineNotification; price: number; stableKey?: string }> = [];
  const pendingStable = new Set<string>();
  const ordinals = new Map<number, number>();
  for (const event of events) {
    const bar = eligible.get(event.barTime);
    if (!bar) continue;
    const stable = typeof event.callsiteId === 'string' && event.callsiteId.length > 0 &&
      (event.freq === 'once_per_bar' || event.freq === 'once_per_bar_close');
    if (background && (!stable || scriptVersion === undefined)) continue;
    if (stable && event.freq === 'once_per_bar_close' &&
        (bar.isClosed === false || (bar.isClosed === undefined && getPineBarCloseTime(bar, resolution) > Date.now()))) continue;
    const stableKey = stable && scriptVersion !== undefined
      ? JSON.stringify([chartId, scriptId, scriptVersion, exchange, symbol, resolution, event.barTime, event.callsiteId, event.freq])
      : undefined;
    if (stableKey && (stablePineAlerts.has(stableKey) || pendingStable.has(stableKey))) continue;
    let emitted = cursor.evaluations.get(event.barTime);
    if (!emitted) cursor.evaluations.set(event.barTime, emitted = new Set());
    const ordinal = ordinals.get(event.barTime) ?? 0;
    ordinals.set(event.barTime, ordinal + 1);
    const key = event.freq === 'all'
      ? JSON.stringify([event.alertId, ordinal, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.isClosed, event.message])
      : JSON.stringify([event.alertId, event.title, event.freq]);
    if (!stableKey && emitted.has(key)) continue;
    if (stableKey) pendingStable.add(stableKey);
    else emitted.add(key);
    notifications.push({
      stableKey,
      notification: { ...event, id: makeLocalAlertId(), chartId, scriptTitle },
      price: bar.close,
    });
  }
  return notifications;
}

function toLocalPineRule(alert: Alert): LocalAlertItem {
  return {
    id: alert.id,
    serverId: alert.id,
    userId: alert.userId,
    layoutId: alert.layoutId,
    chartId: alert.chartId,
    name: alert.name,
    scriptId: alert.scriptId,
    symbol: alert.symbol,
    exchange: alert.exchange,
    resolution: alert.resolution,
    targetPrice: alert.condition.targetValue ?? 0,
    condition: 'pine_alert',
    isActive: alert.isActive,
    once: alert.condition.frequency === 'once',
    messageTemplate: alert.condition.messageTemplate,
    webhookUrl: alert.webhookUrl,
    lastTriggeredAt: alert.lastTriggeredAt,
  };
}

interface AlertState {
  alerts: LocalAlertItem[];
  logs: WebhookLog[];
  pineNotifications: PineNotification[];
  isCreateModalOpen: boolean;
  loadPineAlerts: (userId?: string) => Promise<void>;
  recordPineAlerts: (evaluation: PineEvaluation) => PineNotification[];
  forgetPineAlertState: (chartId: string, scriptId: string) => void;

  openCreateModal: () => void;
  closeCreateModal: () => void;
  createAlert: (alert: Omit<LocalAlertItem, 'id' | 'isActive'>) => Promise<void>;
  toggleAlert: (id: string) => Promise<void>;
  deleteAlert: (id: string) => Promise<void>;
  addLog: (log: WebhookLog) => void;
  clearLogs: () => void;
}

const DEFAULT_ALERTS: LocalAlertItem[] = [
  {
    id: 'alt_1',
    name: 'BTC Breaks 92,000',
    symbol: 'BTCUSDT',
    exchange: 'BINANCE',
    targetPrice: 92000,
    condition: 'crossing_up',
    webhookUrl: 'https://webhook.site/demo-tradingopen',
    isActive: true,
  },
  {
    id: 'alt_2',
    name: 'ETH Below 3,200',
    symbol: 'ETHUSDT',
    exchange: 'BINANCE',
    targetPrice: 3200,
    condition: 'crossing_down',
    isActive: true,
  },
];

export const useAlertStore = create<AlertState>((set, get) => ({
  alerts: DEFAULT_ALERTS,
  logs: [
    {
      id: 'log_1',
      alertId: 'alt_1',
      userId: 'demo',
      url: 'https://webhook.site/demo-tradingopen',
      payload: { symbol: 'BTCUSDT', price: 92050, event: 'crossing_up' },
      status: 200,
      responseBody: '{"ok":true}',
      success: true,
      triggeredAt: new Date(Date.now() - 3600000).toISOString(),
      durationMs: 142,
    },
  ],
  pineNotifications: [],
  isCreateModalOpen: false,

  loadPineAlerts: async (userId = 'default_user') => {
    set((state) => ({ alerts: state.alerts.filter((alert) => !alert.serverId), pineNotifications: [] }));
    try {
      const alerts = await api.getAlerts();
      set((state) => ({ alerts: [
        ...alerts.filter((alert) => alert.userId === userId && alert.scriptId && alert.condition.conditionType === 'alertcondition').map(toLocalPineRule),
        ...state.alerts.filter((alert) => !alert.serverId),
      ] }));
    } catch (error) {
      console.warn('Failed to load Pine alerts', error);
    }
  },

  recordPineAlerts: (evaluation) => {
    const { chartId, scriptId, symbol, exchange, resolution, background = false, allowLegacyServerDelivery = false } = evaluation;
    const localRule = (alert: LocalAlertItem) => !alert.serverId && alert.chartId === chartId && alert.isActive &&
      alert.condition === 'pine_alert' && alert.scriptId === scriptId && alert.exchange === exchange &&
      alert.symbol === symbol && alert.resolution === resolution;
    if ((evaluation.isCurrent && !evaluation.isCurrent()) || (background && !get().alerts.some(localRule))) return [];
    const notifications = collectPineNotifications(evaluation);
    for (const { notification, price, stableKey } of notifications) {
      if (evaluation.isCurrent && !evaluation.isCurrent()) break;
      const chart = useChartStore.getState();
      const userId = 'default_user';
      const isActiveChart = chart.charts[chart.activeChartIndex]?.id === chartId;
      const serverRule = (alert: LocalAlertItem) => {
        if (background || !allowLegacyServerDelivery || !evaluation.isCurrent || !evaluation.isCurrent() || !isActiveChart ||
            alert.userId !== userId) return false;
        if (alert.layoutId !== undefined || alert.chartId !== undefined) {
          return !!alert.layoutId && !!alert.chartId && chart.savedLayoutSource === 'server' &&
            alert.layoutId === chart.savedLayoutId && alert.chartId === chartId;
        }
        return true;
      };
      const rules = get().alerts.filter((alert) => alert.isActive && alert.condition === 'pine_alert' &&
        alert.scriptId === scriptId && alert.exchange === exchange && alert.symbol === symbol && alert.resolution === resolution &&
        (alert.serverId ? serverRule(alert) : alert.chartId === chartId));
      if (background && !rules.length) continue;
      if (stableKey) {
        if (stablePineAlerts.has(stableKey)) continue;
        stablePineAlerts.add(stableKey);
      }
      set((state) => ({
        pineNotifications: [notification, ...state.pineNotifications].slice(0, 100),
        alerts: state.alerts.map((alert) => rules.includes(alert) ? {
          ...alert,
          isActive: !alert.once,
          lastTriggeredAt: new Date(notification.timestamp).toISOString(),
        } : alert),
      }));
      for (const rule of rules) {
        const token = api.getToken();
        if (!rule.serverId || !token) continue;
        void api.triggerPineAlert(rule.serverId, notification.message, price,
          rule.layoutId && rule.chartId ? { layoutId: rule.layoutId, chartId: rule.chartId } : undefined).catch((error: unknown) => {
          if (api.getToken() !== token || rule.userId !== 'default_user') return;
          const deliveryError = error instanceof Error ? error.message : String(error);
          set((state) => ({
            pineNotifications: state.pineNotifications.map((item) => item.id === notification.id ? { ...item, deliveryError } : item),
            alerts: state.alerts.map((item) => item.id === rule.id && rule.once ? { ...item, isActive: true } : item),
          }));
        });
      }
    }
    return notifications.filter(({ notification }) => get().pineNotifications.some(item => item.id === notification.id))
      .map(({ notification }) => notification);
  },

  forgetPineAlertState: (chartId, scriptId) => {
    const chart = pineAlertCursors.get(chartId);
    chart?.delete(scriptId);
    if (chart?.size === 0) pineAlertCursors.delete(chartId);
  },

  openCreateModal: () => set({ isCreateModalOpen: true }),
  closeCreateModal: () => set({ isCreateModalOpen: false }),

  createAlert: async (dto) => {
    const chart = useChartStore.getState();
    const chartId = dto.chartId ?? chart.charts[chart.activeChartIndex]?.id;
    let newAlert: LocalAlertItem = { ...dto, ...(dto.condition === 'pine_alert' ? { chartId } : {}),
      id: `alt_${makeLocalAlertId()}`, isActive: true };
    if (dto.condition === 'pine_alert' && dto.scriptId && dto.resolution) {
      const userId = 'default_user';
      const activeChartId = chart.charts[chart.activeChartIndex]?.id;
      const scope = chart.savedLayoutSource === 'server' && chart.savedLayoutId && chartId && chartId === activeChartId
        ? { layoutId: chart.savedLayoutId, chartId } : {};
      const saved = await api.createAlert({
        name: dto.name,
        symbol: dto.symbol,
        exchange: dto.exchange,
        resolution: dto.resolution,
        scriptId: dto.scriptId,
        ...scope,
        condition: {
          conditionType: 'alertcondition',
          frequency: dto.once ? 'once' : 'all',
          messageTemplate: dto.messageTemplate || '{{message}}',
        },
        webhookUrl: dto.webhookUrl,
      });
      if (saved.userId !== userId) return;
      newAlert = toLocalPineRule(saved);
    }
    set((state) => ({ alerts: [newAlert, ...state.alerts], isCreateModalOpen: false }));
  },

  toggleAlert: async (id: string) => {
    const alert = get().alerts.find((item) => item.id === id);
    if (alert?.serverId) await api.updateAlert(alert.serverId, { isActive: !alert.isActive });
    set((state) => ({
      alerts: state.alerts.map((a) => (a.id === id ? { ...a, isActive: !a.isActive } : a)),
    }));
  },

  deleteAlert: async (id: string) => {
    const alert = get().alerts.find((item) => item.id === id);
    if (alert?.serverId) await api.deleteAlert(alert.serverId);
    set((state) => ({
      alerts: state.alerts.filter((a) => a.id !== id),
    }));
  },

  addLog: (log: WebhookLog) => {
    set((state) => ({ logs: [log, ...state.logs] }));
  },

  clearLogs: () => set({ logs: [] }),
}));
