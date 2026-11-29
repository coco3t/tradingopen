import type { FastifyPluginAsync } from 'fastify';
import type { WebSocket } from 'ws';
import { marketHub } from '../market/market-hub';
import { alertEngine } from '../services/alert-engine';
import type {
  WsClientMessage,
  WsBarUpdateMessage,
  WsTickerUpdateMessage,
  WsPongMessage,
  WsErrorMessage,
  Bar,
  TickerQuote,
  ExchangeId,
  ResolutionString,
} from '@tradingopen/shared';

// Active connected clients for broadcasting
const connectedClients = new Set<WebSocket>();

// Listen to alertEngine triggers and broadcast
alertEngine.on('alert_triggered', (event) => {
  const payload = JSON.stringify({
    type: 'alert_triggered',
    alert: event.alert,
    price: event.price,
    timestamp: event.timestamp,
    message: event.message,
  });

  for (const client of connectedClients) {
    if (client.readyState === 1 /* OPEN */) {
      try {
        client.send(payload);
      } catch {}
    }
  }
});

export const wsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/ws/market', { websocket: true }, (socket: WebSocket, req) => {
    connectedClients.add(socket);

    // Track active unsubscriptions for this specific connection
    const unsubs = new Map<string, () => void>();

    function sendSafe(msg: any) {
      if (socket.readyState === 1 /* OPEN */) {
        try {
          socket.send(JSON.stringify(msg));
        } catch {}
      }
    }

    socket.on('message', (raw: Buffer | string) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString();
        const msg = JSON.parse(text) as WsClientMessage;

        switch (msg.action) {
          case 'ping': {
            const pong: WsPongMessage = { type: 'pong', timestamp: Date.now() };
            sendSafe(pong);
            break;
          }

          case 'subscribe_upstream_status': {
            const ex = (msg.exchange || 'BINANCE') as ExchangeId;
            const subKey = `upstream:${ex}`;
            if (!unsubs.has(subKey)) {
              const unsub = marketHub.subscribeUpstreamStatus(ex, (status) => sendSafe({ type: 'upstream_status', ...status }));
              unsubs.set(subKey, unsub);
            }
            break;
          }

          case 'unsubscribe_upstream_status': {
            const ex = (msg.exchange || 'BINANCE') as ExchangeId;
            const subKey = `upstream:${ex}`;
            unsubs.get(subKey)?.();
            unsubs.delete(subKey);
            break;
          }

          case 'subscribe_bars':
          case 'sub_bars': {
            const { symbol, resolution, exchange } = msg;
            if (!symbol || !resolution) {
              const err: WsErrorMessage = { type: 'error', message: 'Missing symbol or resolution' };
              sendSafe(err);
              return;
            }

            const ex = (exchange || 'BINANCE') as ExchangeId;
            const subKey = `bars:${ex}:${symbol}:${resolution}`;

            if (!unsubs.has(subKey)) {
              const unsub = marketHub.subscribeBars(ex, symbol, resolution, (bar: Bar) => {
                const update: WsBarUpdateMessage = {
                  type: 'bar_update',
                  symbol,
                  resolution,
                  exchange: ex,
                  bar,
                };
                sendSafe(update);
              });
              unsubs.set(subKey, unsub);
            }
            break;
          }

          case 'unsubscribe_bars':
          case 'unsub_bars': {
            const { symbol, resolution, exchange } = msg;
            const ex = (exchange || 'BINANCE') as ExchangeId;
            const subKey = `bars:${ex}:${symbol}:${resolution}`;
            const unsub = unsubs.get(subKey);
            if (unsub) {
              unsub();
              unsubs.delete(subKey);
            }
            break;
          }

          case 'subscribe_ticker':
          case 'sub_ticker': {
            const { symbol, exchange } = msg;
            if (!symbol) {
              const err: WsErrorMessage = { type: 'error', message: 'Missing symbol' };
              sendSafe(err);
              return;
            }

            const ex = (exchange || 'BINANCE') as ExchangeId;
            const subKey = `ticker:${ex}:${symbol}`;

            if (!unsubs.has(subKey)) {
              const unsub = marketHub.subscribeTicker(ex, symbol, (quote: TickerQuote) => {
                const update: WsTickerUpdateMessage = {
                  type: 'ticker_update',
                  symbol,
                  exchange: ex,
                  quote,
                };
                sendSafe(update);
              });
              unsubs.set(subKey, unsub);
            }
            break;
          }

          case 'unsubscribe_ticker':
          case 'unsub_ticker': {
            const { symbol, exchange } = msg;
            const ex = (exchange || 'BINANCE') as ExchangeId;
            const subKey = `ticker:${ex}:${symbol}`;
            const unsub = unsubs.get(subKey);
            if (unsub) {
              unsub();
              unsubs.delete(subKey);
            }
            break;
          }

          default:
            break;
        }
      } catch (err: any) {
        const errObj: WsErrorMessage = { type: 'error', message: err.message || 'Invalid JSON message' };
        sendSafe(errObj);
      }
    });

    socket.on('close', () => {
      connectedClients.delete(socket);
      for (const unsub of unsubs.values()) {
        try {
          unsub();
        } catch {}
      }
      unsubs.clear();
    });

    socket.on('error', () => {
      connectedClients.delete(socket);
    });
  });
};
