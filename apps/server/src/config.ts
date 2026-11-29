import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
const localEnv = path.resolve('.env');
dotenv.config({ path: localEnv === workspaceEnv ? localEnv : [localEnv, workspaceEnv] });

const nodeEnv = process.env.NODE_ENV || 'development';
const configuredJwtSecret = process.env.JWT_SECRET?.trim();
if (nodeEnv === 'production' && (configuredJwtSecret?.length ?? 0) < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production.');
}

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  host: process.env.HOST || '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/tradingopen',
  jwtSecret: configuredJwtSecret || randomBytes(32).toString('hex'),
  httpProxy: process.env.HTTP_PROXY || process.env.http_proxy,
  httpsProxy: process.env.HTTPS_PROXY || process.env.https_proxy,
  noProxy: process.env.NO_PROXY || process.env.no_proxy,
  nodeEnv,
  isTest: nodeEnv === 'test',
  useMockMarket: process.env.USE_MOCK_MARKET === 'true',
  initialPaperBalance: parseFloat(process.env.INITIAL_PAPER_BALANCE || '100000'),
};
