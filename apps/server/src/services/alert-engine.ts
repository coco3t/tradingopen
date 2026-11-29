import { EventEmitter } from 'node:events';
import { store } from '../db/store';
import { marketHub, PriceUpdateEvent } from '../market/market-hub';
import { dispatchWebhook } from './webhook';
import type { Alert, PineAlertEvent } from '@tradingopen/shared';

export interface AlertTriggerEvent {
  alert: Alert;
  price: number;
  timestamp: number;
  message: string;
}

export class AlertEngine extends EventEmitter {
  private lastPrices = new Map<string, number>();
  private isRunning = false;
  private pendingPineTriggers = new Map<string, Promise<boolean>>();

  constructor() {
    super();
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    marketHub.on('price_update', (event) => this.onPriceUpdate(event));
  }

  private getKey(exchange: string, symbol: string): string {
    return `${exchange.toUpperCase()}:${symbol.toUpperCase().replace(/[-_/]/g, '')}`;
  }

  async onPriceUpdate(event: PriceUpdateEvent) {
    const key = this.getKey(event.exchange, event.symbol);
    const prevPrice = this.lastPrices.get(key);
    const currentPrice = event.price;
    this.lastPrices.set(key, currentPrice);

    if (prevPrice === undefined) {
      // First tick seen for this symbol, store and wait for next tick
      return;
    }

    try {
      const activeAlerts = await store.getActiveAlerts();
      const symbolAlerts = activeAlerts.filter((a) => {
        const aEx = (a.exchange || 'BINANCE').toUpperCase();
        const aSym = a.symbol.toUpperCase().replace(/[-_/]/g, '');
        return aEx === event.exchange.toUpperCase() && aSym === event.symbol.toUpperCase().replace(/[-_/]/g, '');
      });

      for (const alert of symbolAlerts) {
        await this.evaluatePriceAlert(alert, prevPrice, currentPrice, event.timestamp);
      }
    } catch (err) {
      console.error('[AlertEngine] Error evaluating alerts:', err);
    }
  }

  private async evaluatePriceAlert(
    alert: any,
    prevPrice: number,
    currentPrice: number,
    timestamp: number
  ) {
    const cond = alert.condition;
    if (!cond) return;

    const conditionType = cond.conditionType;
    const target = cond.targetValue;
    let triggered = false;
    let reason = '';

    switch (conditionType) {
      case 'greater_than':
        if (currentPrice >= target) {
          triggered = true;
          reason = `Price (${currentPrice}) is greater than or equal to ${target}`;
        }
        break;
      case 'less_than':
        if (currentPrice <= target) {
          triggered = true;
          reason = `Price (${currentPrice}) is less than or equal to ${target}`;
        }
        break;
      case 'cross':
        if ((prevPrice < target && currentPrice >= target) || (prevPrice > target && currentPrice <= target)) {
          triggered = true;
          reason = `Price (${currentPrice}) crossed target level ${target}`;
        }
        break;
      case 'cross_over':
        if (prevPrice < target && currentPrice >= target) {
          triggered = true;
          reason = `Price (${currentPrice}) crossed above target level ${target}`;
        }
        break;
      case 'cross_under':
        if (prevPrice > target && currentPrice <= target) {
          triggered = true;
          reason = `Price (${currentPrice}) crossed below target level ${target}`;
        }
        break;
      default:
        break;
    }

    if (triggered) {
      await this.triggerAlert(alert, currentPrice, timestamp, reason);
    }
  }

  async triggerAlert(alert: any, price: number, timestamp: number, defaultMessage?: string, pine = false) {
    const template = alert.condition?.messageTemplate || defaultMessage || `Alert '${alert.name}' triggered on ${alert.symbol}`;
    const message = template
      .replace('{{price}}', String(price))
      .replace('{{symbol}}', alert.symbol)
      .replace('{{time}}', new Date(timestamp).toISOString())
      .replace('{{message}}', () => defaultMessage ?? '');

    // Update alert stats
    const triggeredCount = (alert.triggeredCount || 0) + 1;
    const isOnce = alert.condition?.frequency === 'once';
    const isActive = isOnce ? false : alert.isActive;

    await store.updateAlert(alert.id, {
      triggeredCount,
      lastTriggeredAt: new Date(timestamp),
      isActive,
    });

    const triggerEvent: AlertTriggerEvent = {
      alert,
      price,
      timestamp,
      message,
    };

    // Emit event for WebSocket broadcasting
    if (!pine) this.emit('alert_triggered', triggerEvent);

    // Dispatch webhook if configured
    if (alert.webhookUrl) {
      dispatchWebhook({
        alertId: alert.id,
        userId: alert.userId,
        url: alert.webhookUrl,
        payload: {
          alertId: alert.id,
          alertName: alert.name,
          symbol: alert.symbol,
          exchange: alert.exchange,
          price,
          message,
          timestamp,
        },
      }).catch((err) => {
        console.error('[AlertEngine] Webhook dispatch error:', err);
      });
    }
  }

  // Pine script alert trigger endpoint handler
  async triggerPineAlert(data: {
    alertId: string;
    userId: string;
    message: string;
    price?: number;
    layoutId?: string;
    chartId?: string;
  }): Promise<boolean> {
    const key = `${data.userId}:${data.alertId}`;
    const previous = this.pendingPineTriggers.get(key);
    const pending = Promise.resolve(previous).catch(() => false).then(async () => {
      const alert = await store.getAlertById(data.alertId);
      if (!alert || alert.userId !== data.userId || !alert.isActive ||
        !alert.scriptId || alert.condition?.conditionType !== 'alertcondition') return false;
      // Legacy alerts have no chart identity. Never interpret a partial identity or
      // a scoped event as belonging to one; scoped alerts require the full pair.
      if (alert.layoutId || alert.chartId) {
        if (!alert.layoutId || !alert.chartId || alert.layoutId !== data.layoutId || alert.chartId !== data.chartId) return false;
        const layout = await store.getChartLayout(alert.layoutId);
        if (!layout || layout.userId !== data.userId) return false;
      } else if (data.layoutId !== undefined || data.chartId !== undefined) return false;

      const price = data.price ?? marketHub.getLatestPrice(alert.exchange, alert.symbol) ?? 0;
      await this.triggerAlert(alert, price, Date.now(), data.message, true);
      return true;
    });
    this.pendingPineTriggers.set(key, pending);
    try {
      return await pending;
    } finally {
      if (this.pendingPineTriggers.get(key) === pending) this.pendingPineTriggers.delete(key);
    }
  }

  stop() {
    this.isRunning = false;
    this.removeAllListeners();
  }
}

export const alertEngine = new AlertEngine();
