import { afterEach, describe, expect, it, vi } from 'vitest';

describe('market API errors and source', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it('propagates failures and exposes actual source', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: 'offline' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ symbols: [], source: 'mock' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ quote: { lastPrice: 123 }, source: 'mock' }) });
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/services/api');
    await expect(api.getSymbols('BINANCE')).rejects.toThrow('offline');
    await expect(api.getSymbolsWithSource('MOCK')).resolves.toEqual({ symbols: [], source: 'mock' });
    await expect(api.getQuoteWithSource('BTCUSDT', 'MOCK')).resolves.toEqual({ quote: { lastPrice: 123 }, source: 'mock' });
  });

  it('passes the catalog cancellation signal through to fetch', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/services/api');
    const controller = new AbortController();

    await api.getSymbols('BINANCE', undefined, controller.signal);

    expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ signal: controller.signal }));
  });
});
