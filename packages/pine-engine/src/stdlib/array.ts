/**
 * TradingOpen Pine Script Standard Library: array.*
 */

export class PineArray {
  public static new<T = any>(size: number = 0, initial_value: any = null): T[] {
    return new Array(size).fill(initial_value);
  }

  public static new_float(size: number = 0, initial_value: number = 0): number[] {
    return new Array(size).fill(initial_value);
  }

  public static new_int(size: number = 0, initial_value: number = 0): number[] {
    return new Array(size).fill(initial_value);
  }

  public static new_bool(size: number = 0, initial_value: boolean = false): boolean[] {
    return new Array(size).fill(initial_value);
  }

  public static new_color(size: number = 0, initial_value: string = '#2196F3'): string[] {
    return new Array(size).fill(initial_value);
  }

  public static new_string(size: number = 0, initial_value: string = ''): string[] {
    return new Array(size).fill(initial_value);
  }

  public static new_line(size: number = 0, initial_value: any = null): any[] {
    return new Array(size).fill(initial_value);
  }

  public static new_label(size: number = 0, initial_value: any = null): any[] {
    return new Array(size).fill(initial_value);
  }

  public static new_box(size: number = 0, initial_value: any = null): any[] {
    return new Array(size).fill(initial_value);
  }

  public static new_table(size: number = 0, initial_value: any = null): any[] {
    return new Array(size).fill(initial_value);
  }

  public static fill<T>(arr: T[], value: T): void {
    if (arr && Array.isArray(arr)) {
      arr.fill(value);
    }
  }

  public static push<T>(arr: T[], value: T): void {
    arr.push(value);
  }

  public static pop<T>(arr: T[]): T | undefined {
    return arr.pop();
  }

  public static shift<T>(arr: T[]): T | undefined {
    return arr.shift();
  }

  public static unshift<T>(arr: T[], value: T): void {
    arr.unshift(value);
  }

  public static get<T>(arr: T[], index: number): T {
    if (!arr) return undefined as any;
    return arr[index];
  }

  public static set<T>(arr: T[], index: number, value: T): void {
    arr[index] = value;
  }

  public static size<T>(arr: T[]): number {
    return arr.length;
  }

  public static clear<T>(arr: T[]): void {
    arr.length = 0;
  }

  public static slice<T>(arr: T[], start: number, end?: number): T[] {
    return arr.slice(start, end);
  }

  public static concat<T>(arr1: T[], arr2: T[]): T[] {
    return arr1.concat(arr2);
  }

  public static indexof<T>(arr: T[], value: T): number {
    return arr.indexOf(value);
  }

  public static lastindexof<T>(arr: T[], value: T): number {
    return arr.lastIndexOf(value);
  }

  public static includes<T>(arr: T[], value: T): boolean {
    return arr.includes(value);
  }

  public static reverse<T>(arr: T[]): void {
    arr.reverse();
  }

  public static sort(arr: number[], order: 'asc' | 'desc' = 'asc'): void {
    arr.sort((a, b) => (order === 'asc' ? a - b : b - a));
  }

  public static min(arr: number[]): number {
    if (arr.length === 0) return NaN;
    return Math.min(...arr);
  }

  public static max(arr: number[]): number {
    if (arr.length === 0) return NaN;
    return Math.max(...arr);
  }

  public static sum(arr: number[]): number {
    return arr.reduce((a, b) => a + b, 0);
  }

  public static avg(arr: number[]): number {
    if (arr.length === 0) return NaN;
    return PineArray.sum(arr) / arr.length;
  }

  public static variance(arr: number[]): number {
    if (arr.length <= 1) return NaN;
    const mean = PineArray.avg(arr);
    let s = 0;
    for (const v of arr) {
      const d = v - mean;
      s += d * d;
    }
    return s / arr.length;
  }

  public static stdev(arr: number[]): number {
    const v = PineArray.variance(arr);
    return Number.isNaN(v) ? NaN : Math.sqrt(v);
  }

  public static median(arr: number[]): number {
    if (arr.length === 0) return NaN;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  public static range(arr: number[]): number {
    if (arr.length === 0) return NaN;
    return PineArray.max(arr) - PineArray.min(arr);
  }

  public static insert<T>(arr: T[], index: number, value: T): void {
    if (arr && Array.isArray(arr)) {
      arr.splice(index, 0, value);
    }
  }

  public static remove<T>(arr: T[], index: number): T | undefined {
    if (arr && Array.isArray(arr) && index >= 0 && index < arr.length) {
      return arr.splice(index, 1)[0];
    }
    return undefined;
  }

  public static from<T>(...elements: any[]): T[] {
    if (elements.length === 1 && Array.isArray(elements[0])) {
      return [...elements[0]];
    }
    return [...elements];
  }

  public static copy<T>(arr: T[]): T[] {
    return arr ? [...arr] : [];
  }

  public static first<T>(arr: T[]): T | undefined {
    return arr && arr.length > 0 ? arr[0] : undefined;
  }

  public static last<T>(arr: T[]): T | undefined {
    return arr && arr.length > 0 ? arr[arr.length - 1] : undefined;
  }

  public static join<T>(arr: T[], separator: string = ','): string {
    return arr ? arr.join(separator) : '';
  }

  public static sort_indices(arr: number[], order: 'asc' | 'desc' = 'asc'): number[] {
    if (!arr) return [];
    const indices = arr.map((_, i) => i);
    indices.sort((i1, i2) => {
      const v1 = arr[i1];
      const v2 = arr[i2];
      return order === 'asc' ? v1 - v2 : v2 - v1;
    });
    return indices;
  }
}
