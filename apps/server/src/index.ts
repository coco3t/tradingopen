import { createServer } from './server';
import { initDb, closeDb } from './db';
import { config } from './config';
import { alertEngine } from './services/alert-engine';
import { marketHub } from './market/market-hub';
import { klineKeeper } from './market/kline-keeper';

async function bootstrap() {
  console.log('[Server] Initializing database...');
  await initDb();

  console.log('[Server] Starting market & alert engines...');
  alertEngine.start();
  klineKeeper.start();

  const app = await createServer();

  try {
    const address = await app.listen({ port: config.port, host: config.host });
    console.log(`[Server] TradingOpen server running at ${address}`);
  } catch (err) {
    console.error('[Server] Failed to start:', err);
    process.exit(1);
  }

  // Graceful shutdown
  const shutdown = async () => {
    console.log('[Server] Shutting down...');
    klineKeeper.stop();
    alertEngine.stop();
    await marketHub.close();
    await app.close();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[Server] Bootstrap fatal error:', err);
  process.exit(1);
});
