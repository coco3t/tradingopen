import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import { config } from '../config';

export * from './schema';

export let client: ReturnType<typeof postgres> | null = null;
export let db: ReturnType<typeof drizzle<typeof schema>> | null = null;
export let isPostgresConnected = false;

export async function initDb(): Promise<boolean> {
  if (config.isTest && !process.env.USE_REAL_POSTGRES) {
    // In test mode, prefer memory store for fast and isolated test execution
    return false;
  }

  try {
    client = postgres(config.databaseUrl, {
      max: 10,
      connect_timeout: 2,
      idle_timeout: 20,
    });
    // Test connection with a quick query
    await client`SELECT 1`;
    db = drizzle(client, { schema });
    isPostgresConnected = true;
    console.log('[DB] Connected to PostgreSQL.');
    return true;
  } catch (err: any) {
    console.warn('[DB] PostgreSQL unavailable (' + (err?.message || 'unknown error') + '). Using high-performance in-memory persistence store.');
    isPostgresConnected = false;
    return false;
  }
}

export async function closeDb() {
  if (client) {
    await client.end();
    client = null;
    db = null;
    isPostgresConnected = false;
  }
}
