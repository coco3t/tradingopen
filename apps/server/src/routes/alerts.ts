import type { FastifyPluginAsync } from 'fastify';
import {
  getUserAlerts,
  getAlertById,
  createAlert,
  updateAlert,
  deleteAlert,
  getAlertLogs,
  triggerPineAlert,
} from '../services/alerts.service';
import type { CreateAlertDto, UpdateAlertDto } from '@tradingopen/shared';

function getUserId(request: any): string {
  const guestHeader = request.headers['x-guest-id'] || 'default_user';
  return String(guestHeader);
}

export const alertsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post<{
    Body: {
      alertId: string;
      message: string;
      price?: number;
      layoutId?: string;
      chartId?: string;
    };
  }>('/trigger', async (request, reply) => {
    const userId = getUserId(request);
    const { alertId, message, price, layoutId, chartId } = request.body || {};
    if (typeof alertId !== 'string' || !alertId || typeof message !== 'string' ||
      (price !== undefined && !Number.isFinite(price)) ||
      ((layoutId !== undefined || chartId !== undefined) &&
        (typeof layoutId !== 'string' || !layoutId.trim() || layoutId !== layoutId.trim() ||
         typeof chartId !== 'string' || !chartId.trim() || chartId !== chartId.trim()))) {
      return reply.code(400).send({ error: 'A Pine alert ID, message, and optional numeric price are required' });
    }
    if (!await triggerPineAlert(userId, { alertId, message, price, layoutId, chartId })) {
      return reply.code(404).send({ error: 'Active Pine alert not found' });
    }
    return { success: true, timestamp: Date.now() };
  });

  fastify.get('/', async (request) => {
    const list = await getUserAlerts(getUserId(request));
    return { alerts: list };
  });

  fastify.post<{ Body: CreateAlertDto }>('/', async (request, reply) => {
    const { name, symbol, condition } = request.body || {};
    if (!name || !symbol || !condition) {
      return reply.status(400).send({ error: 'name, symbol, condition are required' });
    }

    try {
      const created = await createAlert(getUserId(request), request.body);
      return reply.status(201).send(created);
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const alert = await getAlertById(request.params.id);
    if (!alert || alert.userId !== getUserId(request)) {
      return reply.status(404).send({ error: 'Alert not found' });
    }
    return alert;
  });

  fastify.put<{ Params: { id: string }; Body: UpdateAlertDto }>('/:id', async (request, reply) => {
    try {
      const updated = await updateAlert(getUserId(request), request.params.id, request.body);
      return updated;
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      await deleteAlert(getUserId(request), request.params.id);
      return { success: true };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.get<{ Params: { id: string }; Querystring: { limit?: number } }>('/:id/logs', async (request, reply) => {
    const alert = await getAlertById(request.params.id);
    if (!alert || alert.userId !== getUserId(request)) {
      return reply.status(404).send({ error: 'Alert not found' });
    }
    const logs = await getAlertLogs(request.params.id, request.query.limit || 50);
    return { logs };
  });
};
