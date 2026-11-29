import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from '../src/server';
import type { FastifyInstance } from 'fastify';

describe('Storage Integration Tests (IExternalSaveLoadAdapter)', () => {
  let app: FastifyInstance;
  let token: string;
  let savedChartId: string;

  beforeAll(async () => {
    app = await createServer();
    await app.ready();
    token = 'chartist';
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /api/storage/charts should save a chart layout', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/storage/charts',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'BTC Swing Setup',
        symbol: 'BTCUSDT',
        resolution: '1D',
        content: JSON.stringify({ panes: [{ sources: [] }] }),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.id).toBeDefined();
    savedChartId = body.id;
  });

  it('GET /api/storage/charts should list saved charts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/storage/charts',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.data).toBeInstanceOf(Array);
    expect(body.data.some((c: any) => c.id === savedChartId)).toBe(true);
  });

  it('GET /api/storage/charts/:id should load chart content', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/storage/charts/${savedChartId}`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.content).toContain('panes');
  });

  it('POST & GET /api/storage/study-templates', async () => {
    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/storage/study-templates',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'My Custom RSI Template',
        content: JSON.stringify({ studies: ['RSI@tv-basicstudies'] }),
      },
    });
    expect(saveRes.statusCode).toBe(200);

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/storage/study-templates',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.some((t: any) => t.name === 'My Custom RSI Template')).toBe(true);
  });

  it('POST & GET /api/storage/drawing-templates/:toolName', async () => {
    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/storage/drawing-templates',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        toolName: 'LineToolTrendLine',
        templateName: 'Dashed Cyan Line',
        content: JSON.stringify({ lineColor: '#00ffff', lineStyle: 1 }),
      },
    });
    expect(saveRes.statusCode).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/storage/drawing-templates/LineToolTrendLine',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data).toContain('Dashed Cyan Line');
  });

  it('POST & GET /api/storage/line-tools', async () => {
    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/storage/line-tools',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        layoutId: savedChartId,
        chartId: 'main_chart',
        state: { sources: [{ id: 'line1', type: 'LineToolRay' }] },
      },
    });
    expect(saveRes.statusCode).toBe(200);

    const loadRes = await app.inject({
      method: 'GET',
      url: `/api/storage/line-tools?layoutId=${savedChartId}&chartId=main_chart`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(loadRes.statusCode).toBe(200);
    expect(loadRes.json().data).toBeDefined();
  });
});
