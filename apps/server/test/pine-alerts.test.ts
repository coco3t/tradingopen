import { expect, it } from 'vitest';
import { createServer } from '../src/server';

it('records a saved single-use Pine alert when its owner delivers an event', async () => {
  const app = await createServer();
  try {
    const headers = { 'x-guest-id': 'pinealert' };
    const create = await app.inject({
      method: 'POST',
      url: '/api/alerts',
      headers,
      payload: {
        name: 'Pine signal', scriptId: 'study-1', symbol: 'BTCUSDT', exchange: 'BINANCE', resolution: '15',
        condition: { conditionType: 'alertcondition', frequency: 'once', messageTemplate: '{{message}}' },
      },
    });
    expect(create.statusCode).toBe(201);
    const id = create.json().id;
    const trigger = () => app.inject({
      method: 'POST', url: '/api/alerts/trigger', headers,
      payload: { alertId: id, message: 'Test Pine signal', price: 101 },
    });
    const concurrently = await Promise.all([trigger(), trigger()]);
    expect(concurrently.map((response) => response.statusCode).sort()).toEqual([200, 404]);
    const list = await app.inject({ method: 'GET', url: '/api/alerts', headers });
    expect(list.json().alerts).toMatchObject([{ id, isActive: false, triggeredCount: 1 }]);
  } finally {
    await app.close();
  }
});
