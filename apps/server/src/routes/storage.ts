import type { FastifyPluginAsync } from 'fastify';
import {
  getAllCharts,
  getChartContent,
  saveChart,
  removeChart,
  getAllStudyTemplates,
  getStudyTemplateContent,
  saveStudyTemplate,
  removeStudyTemplate,
  getDrawingTemplates,
  loadDrawingTemplate,
  saveDrawingTemplate,
  removeDrawingTemplate,
  getAllChartTemplates,
  getChartTemplateContent,
  saveChartTemplate,
  removeChartTemplate,
  saveLineToolsAndGroups,
  loadLineToolsAndGroups,
} from '../services/storage.service';

function getUserId(request: any): string {
  if (request.user?.id) return request.user.id;
  const guestHeader = request.headers['x-guest-id'] || 'default_user';
  return String(guestHeader);
}

export const storageRoutes: FastifyPluginAsync = async (fastify) => {
  // --------------------------------------------------------------------------
  // Chart Layouts
  // --------------------------------------------------------------------------
  fastify.get('/charts', async (request) => {
    const userId = getUserId(request);
    const data = await getAllCharts(userId);
    return { status: 'ok', data };
  });

  fastify.get<{ Params: { id: string } }>('/charts/:id', async (request, reply) => {
    const userId = getUserId(request);
    const content = await getChartContent(userId, request.params.id);
    if (content === null) {
      return reply.status(404).send({ status: 'error', message: 'Chart layout not found' });
    }
    return { status: 'ok', content };
  });

  fastify.post<{
    Body: {
      id?: string;
      name: string;
      symbol: string;
      resolution: string;
      content: string;
    };
  }>('/charts', async (request, reply) => {
    const userId = getUserId(request);
    const { name, symbol, resolution, content, id } = request.body || {};
    if (!name || !symbol || !content) {
      return reply.status(400).send({ status: 'error', message: 'name, symbol, content are required' });
    }

    try {
      const savedId = await saveChart(userId, {
        id,
        name,
        symbol,
        resolution: resolution || '1D',
        content,
      });
      return { status: 'ok', id: savedId };
    } catch (err: any) {
      return reply.status(500).send({ status: 'error', message: err.message });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/charts/:id', async (request, reply) => {
    const userId = getUserId(request);
    const success = await removeChart(userId, request.params.id);
    return { status: success ? 'ok' : 'error' };
  });

  // --------------------------------------------------------------------------
  // Study Templates
  // --------------------------------------------------------------------------
  fastify.get('/study-templates', async (request) => {
    const userId = getUserId(request);
    const data = await getAllStudyTemplates(userId);
    return { status: 'ok', data };
  });

  fastify.get<{ Params: { name: string } }>('/study-templates/:name', async (request, reply) => {
    const userId = getUserId(request);
    const content = await getStudyTemplateContent(userId, request.params.name);
    if (content === null) {
      return reply.status(404).send({ status: 'error', message: 'Study template not found' });
    }
    return { status: 'ok', content };
  });

  fastify.post<{ Body: { name: string; content: string } }>('/study-templates', async (request, reply) => {
    const userId = getUserId(request);
    const { name, content } = request.body || {};
    if (!name || !content) {
      return reply.status(400).send({ status: 'error', message: 'name and content are required' });
    }

    await saveStudyTemplate(userId, name, content);
    return { status: 'ok' };
  });

  fastify.delete<{ Params: { name: string } }>('/study-templates/:name', async (request) => {
    const userId = getUserId(request);
    await removeStudyTemplate(userId, request.params.name);
    return { status: 'ok' };
  });

  // --------------------------------------------------------------------------
  // Drawing Templates
  // --------------------------------------------------------------------------
  fastify.get<{ Params: { toolName: string } }>('/drawing-templates/:toolName', async (request) => {
    const userId = getUserId(request);
    const data = await getDrawingTemplates(userId, request.params.toolName);
    return { status: 'ok', data };
  });

  fastify.get<{ Params: { toolName: string; templateName: string } }>(
    '/drawing-templates/:toolName/:templateName',
    async (request, reply) => {
      const userId = getUserId(request);
      const content = await loadDrawingTemplate(userId, request.params.toolName, request.params.templateName);
      if (content === null) {
        return reply.status(404).send({ status: 'error', message: 'Drawing template not found' });
      }
      return { status: 'ok', content };
    }
  );

  fastify.post<{ Body: { toolName: string; templateName: string; content: string } }>(
    '/drawing-templates',
    async (request, reply) => {
      const userId = getUserId(request);
      const { toolName, templateName, content } = request.body || {};
      if (!toolName || !templateName || !content) {
        return reply.status(400).send({ status: 'error', message: 'toolName, templateName, content are required' });
      }

      await saveDrawingTemplate(userId, toolName, templateName, content);
      return { status: 'ok' };
    }
  );

  fastify.delete<{ Params: { toolName: string; templateName: string } }>(
    '/drawing-templates/:toolName/:templateName',
    async (request) => {
      const userId = getUserId(request);
      await removeDrawingTemplate(userId, request.params.toolName, request.params.templateName);
      return { status: 'ok' };
    }
  );

  // --------------------------------------------------------------------------
  // Chart Templates
  // --------------------------------------------------------------------------
  fastify.get('/chart-templates', async (request) => {
    const userId = getUserId(request);
    const data = await getAllChartTemplates(userId);
    return { status: 'ok', data };
  });

  fastify.get<{ Params: { templateName: string } }>('/chart-templates/:templateName', async (request, reply) => {
    const userId = getUserId(request);
    const content = await getChartTemplateContent(userId, request.params.templateName);
    if (content === null) {
      return reply.status(404).send({ status: 'error', message: 'Chart template not found' });
    }
    return { status: 'ok', content };
  });

  fastify.post<{ Body: { templateName: string; content: string } }>('/chart-templates', async (request, reply) => {
    const userId = getUserId(request);
    const { templateName, content } = request.body || {};
    if (!templateName || !content) {
      return reply.status(400).send({ status: 'error', message: 'templateName and content are required' });
    }

    await saveChartTemplate(userId, templateName, content);
    return { status: 'ok' };
  });

  fastify.delete<{ Params: { templateName: string } }>('/chart-templates/:templateName', async (request) => {
    const userId = getUserId(request);
    await removeChartTemplate(userId, request.params.templateName);
    return { status: 'ok' };
  });

  // --------------------------------------------------------------------------
  // Line Tools & Groups State
  // --------------------------------------------------------------------------
  fastify.post<{
    Body: {
      layoutId?: string;
      chartId: string;
      state: any;
    };
  }>('/line-tools', async (request, reply) => {
    const userId = getUserId(request);
    const { layoutId, chartId, state } = request.body || {};
    if (!chartId || !state) {
      return reply.status(400).send({ status: 'error', message: 'chartId and state are required' });
    }

    await saveLineToolsAndGroups(userId, layoutId, chartId, state);
    return { status: 'ok' };
  });

  fastify.get<{
    Querystring: {
      layoutId?: string;
      chartId: string;
      requestType?: string;
    };
  }>('/line-tools', async (request, reply) => {
    const userId = getUserId(request);
    const { layoutId, chartId, requestType } = request.query || {};
    if (!chartId) {
      return reply.status(400).send({ status: 'error', message: 'chartId is required' });
    }

    const state = await loadLineToolsAndGroups(userId, layoutId, chartId, requestType);
    return { status: 'ok', data: state };
  });
};
