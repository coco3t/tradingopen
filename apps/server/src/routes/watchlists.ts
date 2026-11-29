import type { FastifyPluginAsync } from 'fastify';
import {
  getUserWatchlists,
  createWatchlist,
  updateWatchlist,
  deleteWatchlist,
  addSymbolToWatchlist,
  removeSymbolFromWatchlist,
} from '../services/watchlists.service';
import type { CreateWatchlistDto, UpdateWatchlistDto, ExchangeId } from '@tradingopen/shared';

function getUserId(request: any): string {
  const guestHeader = request.headers['x-guest-id'] || 'default_user';
  return String(guestHeader);
}

export const watchlistsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', async (request) => {
    const list = await getUserWatchlists(getUserId(request));
    return { watchlists: list };
  });

  fastify.post<{ Body: CreateWatchlistDto }>('/', async (request, reply) => {
    const { name } = request.body || {};
    if (!name) {
      return reply.status(400).send({ error: 'Watchlist name is required' });
    }
    const created = await createWatchlist(getUserId(request), request.body);
    return reply.status(201).send(created);
  });

  fastify.put<{ Params: { id: string }; Body: UpdateWatchlistDto }>('/:id', async (request, reply) => {
    try {
      const updated = await updateWatchlist(getUserId(request), request.params.id, request.body);
      return updated;
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      await deleteWatchlist(getUserId(request), request.params.id);
      return { success: true };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });

  fastify.post<{ Params: { id: string }; Body: { symbol: string; exchange?: ExchangeId } }>(
    '/:id/symbols',
    async (request, reply) => {
      const { symbol, exchange } = request.body || {};
      if (!symbol) {
        return reply.status(400).send({ error: 'Symbol is required' });
      }
      try {
        const updated = await addSymbolToWatchlist(getUserId(request), request.params.id, symbol, exchange);
        return updated;
      } catch (err: any) {
        return reply.status(400).send({ error: err.message });
      }
    }
  );

  fastify.delete<{ Params: { id: string; symbol: string } }>('/:id/symbols/:symbol', async (request, reply) => {
    try {
      const updated = await removeSymbolFromWatchlist(getUserId(request), request.params.id, request.params.symbol);
      return updated;
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });
};
