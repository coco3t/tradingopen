import { expect, it } from 'vitest';
import { createServer } from '../src/server';
import { store } from '../src/db/store';

it('keeps chart identities paired, owned, and isolated across layouts', async () => {
  const app = await createServer();
  try {
    const register = async (username: string) => ({
      headers: { 'x-guest-id': username },
      userId: username,
    });
    const owner = await register('chartscopeowner');
    const other = await register('chartscopeother');
    const layout = await store.saveChartLayout({ userId: owner.userId, name: 'owner', symbol: 'BTCUSDT', resolution: '15', content: '{}' });
    const otherLayout = await store.saveChartLayout({ userId: other.userId, name: 'other', symbol: 'BTCUSDT', resolution: '15', content: '{}' });
    const secondLayout = await store.saveChartLayout({ userId: owner.userId, name: 'second', symbol: 'BTCUSDT', resolution: '15', content: '{}' });
    const base = { name: 'Pine', scriptId: 'study-1', symbol: 'BTCUSDT', exchange: 'BINANCE', resolution: '15',
      condition: { conditionType: 'alertcondition', frequency: 'all', messageTemplate: '{{message}}' } };
    const create = (scope: object) => app.inject({ method: 'POST', url: '/api/alerts', headers: owner.headers, payload: { ...base, ...scope } });
    expect((await create({ chartId: 'pane-1' })).statusCode).toBe(400);
    expect((await create({ layoutId: otherLayout, chartId: 'pane-1' })).statusCode).toBe(400);
    const saved = await create({ layoutId: layout, chartId: 'pane-1' });
    expect(saved.statusCode).toBe(201);
    expect(saved.json()).toMatchObject({ layoutId: layout, chartId: 'pane-1' });
    const id = saved.json().id;
    const trigger = (scope: object, headers = owner.headers) => app.inject({ method: 'POST', url: '/api/alerts/trigger', headers, payload: { alertId: id, message: 'signal', ...scope } });
    expect((await trigger({})).statusCode).toBe(404);
    expect((await trigger({ chartId: 'pane-1' })).statusCode).toBe(400);
    expect((await trigger({ layoutId: secondLayout, chartId: 'pane-1' })).statusCode).toBe(404);
    expect((await trigger({ layoutId: otherLayout, chartId: 'pane-1' })).statusCode).toBe(404);
    expect((await trigger({ layoutId: layout, chartId: 'pane-1' }, other.headers)).statusCode).toBe(404);
    expect((await trigger({ layoutId: layout, chartId: 'pane-1' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: `/api/alerts/${id}`, headers: owner.headers, payload: { layoutId: otherLayout, chartId: 'pane-1' } })).statusCode).toBe(400);
    const legacy = await create({});
    expect(legacy.statusCode).toBe(201);
    const legacyScoped = await app.inject({ method: 'POST', url: '/api/alerts/trigger', headers: owner.headers, payload: { alertId: legacy.json().id, message: 'signal', layoutId: layout, chartId: 'pane-1' } });
    expect(legacyScoped.statusCode).toBe(404);
    await store.deleteChartLayout(layout);
    expect((await trigger({ layoutId: layout, chartId: 'pane-1' })).statusCode).toBe(404);
  } finally {
    await app.close();
  }
});
