import { store } from '../db/store';
import type { Watchlist, WatchlistItem, CreateWatchlistDto, UpdateWatchlistDto, ExchangeId } from '@tradingopen/shared';

function toWatchlistDto(raw: any): Watchlist {
  return {
    id: raw.id,
    userId: raw.userId,
    name: raw.name,
    isDefault: raw.isDefault,
    items: Array.isArray(raw.items) ? raw.items : [],
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : String(raw.createdAt),
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : String(raw.updatedAt),
  };
}

export async function getUserWatchlists(userId: string): Promise<Watchlist[]> {
  let list = await store.getUserWatchlists(userId);
  if (list.length === 0) {
    const def = await store.createWatchlist({
      userId,
      name: 'Main Watchlist',
      isDefault: true,
      items: [
        { symbol: 'BTCUSDT', exchange: 'BINANCE', order: 0 },
        { symbol: 'ETHUSDT', exchange: 'BINANCE', order: 1 },
        { symbol: 'SOLUSDT', exchange: 'BINANCE', order: 2 },
      ],
    });
    list = [def];
  }
  return list.map(toWatchlistDto);
}

export async function createWatchlist(userId: string, dto: CreateWatchlistDto): Promise<Watchlist> {
  const created = await store.createWatchlist({
    userId,
    name: dto.name,
    isDefault: dto.isDefault ?? false,
    items: dto.items || [],
  });
  return toWatchlistDto(created);
}

export async function updateWatchlist(userId: string, id: string, dto: UpdateWatchlistDto): Promise<Watchlist> {
  const existing = await store.getWatchlistById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Watchlist not found or unauthorized');
  }

  const updated = await store.updateWatchlist(id, {
    name: dto.name,
    isDefault: dto.isDefault,
    items: dto.items,
  });
  return toWatchlistDto(updated);
}

export async function deleteWatchlist(userId: string, id: string): Promise<boolean> {
  const existing = await store.getWatchlistById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Watchlist not found or unauthorized');
  }
  return store.deleteWatchlist(id);
}

export async function addSymbolToWatchlist(
  userId: string,
  id: string,
  symbol: string,
  exchange: ExchangeId = 'BINANCE'
): Promise<Watchlist> {
  const existing = await store.getWatchlistById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Watchlist not found or unauthorized');
  }

  const items: WatchlistItem[] = Array.isArray(existing.items) ? [...existing.items] : [];
  const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
  if (!items.some((i) => i.symbol.toUpperCase().replace(/[-_/]/g, '') === cleanSym)) {
    items.push({
      symbol: cleanSym,
      exchange,
      order: items.length,
    });
  }

  const updated = await store.updateWatchlist(id, { items });
  return toWatchlistDto(updated);
}

export async function removeSymbolFromWatchlist(
  userId: string,
  id: string,
  symbol: string
): Promise<Watchlist> {
  const existing = await store.getWatchlistById(id);
  if (!existing || existing.userId !== userId) {
    throw new Error('Watchlist not found or unauthorized');
  }

  let items: WatchlistItem[] = Array.isArray(existing.items) ? [...existing.items] : [];
  const cleanSym = symbol.toUpperCase().replace(/[-_/]/g, '');
  items = items.filter((i) => i.symbol.toUpperCase().replace(/[-_/]/g, '') !== cleanSym);

  const updated = await store.updateWatchlist(id, { items });
  return toWatchlistDto(updated);
}
