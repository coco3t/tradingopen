import type { FastifyPluginAsync } from 'fastify';
import { marketHub } from '../market/market-hub';
import { klineStore } from '../market/kline-store';
import { PINE_MARKET_NATIVE_RESOLUTIONS, type ExchangeId, type ResolutionString } from '@tradingopen/shared';

const pineBarMarkets = new Set(['BINANCE', 'OKX', 'MOCK']);
const pineBarResolutions = new Set<string>(PINE_MARKET_NATIVE_RESOLUTIONS);

export const marketRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get<{ Querystring: { exchange?: ExchangeId } }>('/symbols', async (request) => {
    const exchange = request.query.exchange || 'BINANCE';
    const symbols = await marketHub.getSymbols(exchange);
    return { symbols, source: marketHub.getBarsSource(exchange) };
  });

  const handleBars = async (request: any, reply: any) => {
    const { symbol, resolution } = request.query || {};
    if (!symbol || !resolution) {
      return reply.status(400).send({ error: 'symbol and resolution are required' });
    }

    const exchange = (request.query.exchange || 'BINANCE') as ExchangeId;
    const nowSec = Math.floor(Date.now() / 1000);
    const rawTo = request.query.to ? parseInt(request.query.to, 10) : nowSec;
    const to = rawTo > 1e11 ? Math.floor(rawTo / 1000) : rawTo;

    const rawFrom = request.query.from ? parseInt(request.query.from, 10) : to - 86400 * 30;
    const from = rawFrom > 1e11 ? Math.floor(rawFrom / 1000) : rawFrom;

    const countBack = request.query.countBack ? parseInt(request.query.countBack, 10) : undefined;

    try {
      const bars = await marketHub.getBars(exchange, symbol, resolution, from, to, countBack);
      return { bars, source: marketHub.getBarsSource(exchange) };
    } catch (err: any) {
      return reply.status(500).send({ error: err.message });
    }
  };

  fastify.get('/bars', handleBars);
  fastify.get('/history', handleBars);

  fastify.get<{ Querystring: { exchange?: string; symbol?: string; resolution?: string; from?: string; to?: string; countBack?: string } }>('/pine-bars', async (request, reply) => {
    const { exchange, symbol, resolution, from, to, countBack } = request.query;
    const end = Number(to ?? Date.now());
    const start = Number(from ?? 0);
    const limit = Number(countBack ?? 300);
    if (!exchange || !pineBarMarkets.has(exchange) || !symbol || !/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(symbol) || !resolution ||
        !pineBarResolutions.has(resolution) || !Number.isSafeInteger(end) || !Number.isSafeInteger(start) || start < 0 || end < start ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 300) {
      return reply.status(400).send({ error: 'Unsupported Pine market or invalid candle range.' });
    }
    try {
      const bars = await marketHub.getPineBars(exchange as ExchangeId, symbol, resolution, start, end, limit);
      return { bars: bars.filter((bar) => bar.time <= end && bar.time >= start) };
    } catch (error) {
      return reply.status(502).send({ error: error instanceof Error ? error.message : 'Pine market data is unavailable.' });
    }
  });

  const handleTicker = async (request: any, reply: any) => {
    const symbol = request.query?.symbol || request.params?.symbol;
    if (!symbol) {
      return reply.status(400).send({ error: 'symbol is required' });
    }

    const exchange = (request.query?.exchange || 'BINANCE') as ExchangeId;
    try {
      const quote = await marketHub.getTicker(exchange, symbol);
      return { quote, source: marketHub.getBarsSource(exchange) };
    } catch (err: any) {
      return reply.status(500).send({ error: err.message });
    }
  };

  fastify.get('/ticker', handleTicker);
  fastify.get('/quote', handleTicker);
  fastify.get('/quote/:symbol', handleTicker);

  fastify.all<{ Querystring: { limit?: string } }>('/sync-btc', async (request) => {
    const limit = request.query?.limit ? parseInt(request.query.limit, 10) : 5000;
    const intervals = await klineStore.syncAllBitcoinIntervals(limit);
    return {
      success: true,
      symbol: 'BTCUSDT',
      intervals,
    };
  });
};
