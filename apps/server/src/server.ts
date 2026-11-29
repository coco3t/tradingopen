import Fastify, { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import sensible from '@fastify/sensible';
import { scriptsRoutes } from './routes/scripts';
import { storageRoutes } from './routes/storage';
import { watchlistsRoutes } from './routes/watchlists';
import { alertsRoutes } from './routes/alerts';
import { marketRoutes } from './routes/market';
import { wsRoutes } from './routes/ws';

export async function createServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
  });

  // Plugins
  await app.register(sensible);

  // Zero-dependency gzip compression for large JSON responses (e.g. 5000-bar K-line history)
  app.addHook('onSend', async (request, reply, payload) => {
    const ae = request.headers['accept-encoding'];
    if (
      typeof ae === 'string' &&
      ae.includes('gzip') &&
      typeof payload === 'string' &&
      payload.length >= 4096 &&
      !reply.getHeader('content-encoding')
    ) {
      reply.header('content-encoding', 'gzip');
      reply.header('vary', 'Accept-Encoding');
      return gzipSync(Buffer.from(payload, 'utf8'), { level: 6 });
    }
    return payload;
  });
  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });
  await app.register(websocket, {
    options: {
      maxPayload: 1048576, // 1MB
    },
  });

  // Healthcheck
  app.get('/health', async () => ({ status: 'ok', timestamp: Date.now() }));
  app.get('/api/health', async () => ({ status: 'ok', timestamp: Date.now() }));

  // Routes
  await app.register(scriptsRoutes, { prefix: '/api/scripts' });
  await app.register(storageRoutes, { prefix: '/api/storage' });
  await app.register(watchlistsRoutes, { prefix: '/api/watchlists' });
  await app.register(alertsRoutes, { prefix: '/api/alerts' });
  await app.register(marketRoutes, { prefix: '/api/market' });
  await app.register(wsRoutes);

  // Serve bundled frontend static files (for production / one-click package)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const staticCandidates = [
    path.resolve(__dirname, '../public'),
    path.resolve(__dirname, '../../web/dist'),
  ];
  const staticDir = staticCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  if (staticDir) {
    const mimeMap: Record<string, string> = {
      '.html': 'text/html; charset=UTF-8',
      '.js': 'application/javascript; charset=UTF-8',
      '.mjs': 'application/javascript; charset=UTF-8',
      '.css': 'text/css; charset=UTF-8',
      '.json': 'application/json; charset=UTF-8',
      '.wasm': 'application/wasm',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
    };
    app.setNotFoundHandler(async (request, reply) => {
      const reqPath = (request.url || '/').split('?')[0];
      if (reqPath.startsWith('/api/') || reqPath.startsWith('/ws')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      const rel = decodeURIComponent(reqPath).replace(/^\/+/, '');
      const candidate = path.resolve(staticDir, rel);
      const isInside = candidate === staticDir || candidate.startsWith(staticDir + path.sep);
      const targetFile = isInside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(staticDir, 'index.html');
      const ext = path.extname(targetFile).toLowerCase();
      reply.header('Content-Type', mimeMap[ext] || 'application/octet-stream');
      return reply.send(fs.createReadStream(targetFile));
    });
  }

  return app;
}
