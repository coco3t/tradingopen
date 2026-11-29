import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from '../src/server';
import type { FastifyInstance } from 'fastify';

describe('Scripts Integration Tests', () => {
  let app: FastifyInstance;
  let token: string;
  let createdScriptId: string;

  beforeAll(async () => {
    app = await createServer();
    await app.ready();
    token = 'scriptdev';
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/scripts/templates should return built-in pine templates', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/scripts/templates',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.templates).toBeInstanceOf(Array);
    expect(body.templates.length).toBeGreaterThanOrEqual(5);
    expect(body.templates.some((t: any) => t.title.includes('EMA Ribbon'))).toBe(true);
  });

  it('POST /api/scripts should create a Pine script', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scripts',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: 'Custom Momentum Indicator',
        description: 'Test script',
        code: '//@version=5\nindicator("My Script")\nplot(close)',
        isPublic: true,
        tags: ['momentum', 'trend'],
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.id).toBeDefined();
    expect(body.title).toBe('Custom Momentum Indicator');
    expect(body.isPublic).toBe(true);
    createdScriptId = body.id;
  });

  it('GET /api/scripts should list user scripts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/scripts',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scripts).toBeInstanceOf(Array);
    expect(body.scripts.some((s: any) => s.id === createdScriptId)).toBe(true);
  });

  it('GET /api/scripts/community should return public scripts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/scripts/community?search=Momentum',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scripts).toBeInstanceOf(Array);
    expect(body.scripts.some((s: any) => s.id === createdScriptId)).toBe(true);
  });

  it('POST /api/scripts/:id/star should increment star count', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/scripts/${createdScriptId}/star`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().starsCount).toBeGreaterThanOrEqual(1);
  });
});
