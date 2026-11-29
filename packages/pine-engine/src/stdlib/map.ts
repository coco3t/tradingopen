/**
 * TradingOpen Pine Script Standard Library: map.*
 */

export class PineMap {
  public static new<K = any, V = any>(): Map<K, V> {
    return new Map<K, V>();
  }

  public static put<K = any, V = any>(map: Map<K, V>, key: K, value: V): V {
    if (map && map instanceof Map) {
      map.set(key, value);
    }
    return value;
  }

  public static get<K = any, V = any>(map: Map<K, V>, key: K): V | undefined {
    if (!map || !(map instanceof Map)) return undefined;
    return map.get(key);
  }

  public static remove<K = any, V = any>(map: Map<K, V>, key: K): V | undefined {
    if (!map || !(map instanceof Map)) return undefined;
    const val = map.get(key);
    map.delete(key);
    return val;
  }

  public static contains<K = any, V = any>(map: Map<K, V>, key: K): boolean {
    if (!map || !(map instanceof Map)) return false;
    return map.has(key);
  }

  public static keys<K = any, V = any>(map: Map<K, V>): K[] {
    if (!map || !(map instanceof Map)) return [];
    return Array.from(map.keys());
  }

  public static values<K = any, V = any>(map: Map<K, V>): V[] {
    if (!map || !(map instanceof Map)) return [];
    return Array.from(map.values());
  }

  public static size<K = any, V = any>(map: Map<K, V>): number {
    if (!map || !(map instanceof Map)) return 0;
    return map.size;
  }

  public static clear<K = any, V = any>(map: Map<K, V>): void {
    if (map && map instanceof Map) {
      map.clear();
    }
  }

  public static copy<K = any, V = any>(map: Map<K, V>): Map<K, V> {
    if (!map || !(map instanceof Map)) return new Map<K, V>();
    return new Map<K, V>(map);
  }
}
