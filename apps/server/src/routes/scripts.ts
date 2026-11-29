import type { FastifyPluginAsync } from 'fastify';
import {
  createScript,
  getScriptById,
  getUserScripts,
  getCommunityScripts,
  updateScript,
  deleteScript,
  starScript,
  getTemplates,
} from '../services/scripts.service';
import type { CreatePineScriptDto, UpdatePineScriptDto, PineScriptQueryDto } from '@tradingopen/shared';

function getUserId(request: any): string {
  const guestHeader = request.headers['x-guest-id'] || 'default_user';
  return String(guestHeader);
}

export const scriptsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/templates', async () => {
    return { templates: getTemplates() };
  });

  fastify.get<{ Querystring: PineScriptQueryDto }>('/community', async (request) => {
    return getCommunityScripts(request.query);
  });

  fastify.get('/', async (request) => {
    const scripts = await getUserScripts(getUserId(request));
    return { scripts };
  });

  fastify.post<{ Body: CreatePineScriptDto }>('/', async (request, reply) => {
    const { title, code } = request.body || {};
    if (!title || !code) {
      return reply.status(400).send({ error: 'Title and code are required' });
    }

    try {
      const script = await createScript(getUserId(request), request.body);
      return reply.status(201).send(script);
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const script = await getScriptById(request.params.id);
    if (!script) {
      return reply.status(404).send({ error: 'Script not found' });
    }
    return script;
  });

  fastify.put<{ Params: { id: string }; Body: UpdatePineScriptDto }>('/:id', async (request, reply) => {
    try {
      const script = await updateScript(request.params.id, getUserId(request), request.body);
      return script;
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      await deleteScript(request.params.id, getUserId(request));
      return { success: true };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.post<{ Params: { id: string } }>('/:id/star', async (request, reply) => {
    try {
      const script = await starScript(request.params.id);
      return script;
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });
};
