import { store } from '../db/store';
import { alertEngine } from './alert-engine';
import type { Alert, CreateAlertDto, UpdateAlertDto, WebhookLog } from '@tradingopen/shared';

function toAlertDto(raw: any): Alert {
  return {
    id: raw.id,
    userId: raw.userId,
    name: raw.name,
    symbol: raw.symbol,
    exchange: raw.exchange,
    resolution: raw.resolution,
    scriptId: raw.scriptId || undefined,
    layoutId: raw.layoutId || undefined,
    chartId: raw.chartId || undefined,
    condition: raw.condition,
    webhookUrl: raw.webhookUrl || undefined,
    emailNotification: raw.emailNotification,
    isActive: raw.isActive,
    triggeredCount: raw.triggeredCount || 0,
    lastTriggeredAt: raw.lastTriggeredAt
      ? (raw.lastTriggeredAt instanceof Date ? raw.lastTriggeredAt.toISOString() : String(raw.lastTriggeredAt))
      : undefined,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : String(raw.createdAt),
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : String(raw.updatedAt),
  };
}

export async function getUserAlerts(userId: string): Promise<Alert[]> {
  const list = await store.getUserAlerts(userId);
  return list.map(toAlertDto);
}

export async function getAlertById(id: string): Promise<Alert | null> {
  const item = await store.getAlertById(id);
  return item ? toAlertDto(item) : null;
}

export async function createAlert(userId: string, dto: CreateAlertDto): Promise<Alert> {
  const { layoutId, chartId } = dto;
  if (layoutId !== undefined || chartId !== undefined) {
    if (typeof layoutId !== 'string' || !layoutId.trim() || layoutId !== layoutId.trim() ||
        typeof chartId !== 'string' || !chartId.trim() || chartId !== chartId.trim()) {
      throw new Error('layoutId and chartId must be non-empty strings provided together');
    }
    const layout = await store.getChartLayout(layoutId);
    if (!layout || layout.userId !== userId) throw new Error('Layout not found');
  }
  const created = await store.createAlert({
    userId,
    name: dto.name,
    symbol: dto.symbol,
    exchange: dto.exchange,
    resolution: dto.resolution,
    scriptId: dto.scriptId,
    layoutId,
    chartId,
    condition: dto.condition,
    webhookUrl: dto.webhookUrl,
    emailNotification: dto.emailNotification,
    isActive: dto.isActive ?? true,
  });
  return toAlertDto(created);
}

export async function updateAlert(userId: string, id: string, dto: UpdateAlertDto): Promise<Alert> {
  if ('layoutId' in dto || 'chartId' in dto) throw new Error('Alert chart identity cannot be changed');
  const existing = await store.getAlertById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Alert not found or unauthorized');
  }

  const updated = await store.updateAlert(id, {
    name: dto.name,
    symbol: dto.symbol,
    exchange: dto.exchange,
    resolution: dto.resolution,
    scriptId: dto.scriptId,
    condition: dto.condition,
    webhookUrl: dto.webhookUrl,
    emailNotification: dto.emailNotification,
    isActive: dto.isActive,
  });

  return toAlertDto(updated);
}

export async function deleteAlert(userId: string, id: string): Promise<boolean> {
  const existing = await store.getAlertById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Alert not found or unauthorized');
  }
  return store.deleteAlert(id);
}

export async function getAlertLogs(alertId: string, limit = 50): Promise<WebhookLog[]> {
  const logs = await store.getAlertWebhookLogs(alertId, limit);
  return logs.map((l) => ({
    id: l.id,
    alertId: l.alertId,
    userId: l.userId,
    url: l.url,
    payload: l.payload,
    status: l.status,
    responseBody: l.responseBody || undefined,
    success: l.success,
    triggeredAt: l.triggeredAt instanceof Date ? l.triggeredAt.toISOString() : String(l.triggeredAt),
    durationMs: l.durationMs,
    errorMessage: l.errorMessage || undefined,
  }));
}

export async function triggerPineAlert(userId: string, data: {
  alertId: string;
  message: string;
  price?: number;
  layoutId?: string;
  chartId?: string;
}) {
  return alertEngine.triggerPineAlert({
    userId,
    ...data,
  });
}
