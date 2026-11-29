/**
 * TradingOpen Pine Script SeriesBuffer
 * Historical buffer supporting fast index [n] lookups, NaN handling, and bar rollback.
 */

export class SeriesBuffer<T = number> {
  private buffer: (T | null)[];
  private rollbackValue: T | null = null;
  private hasRollback: boolean = false;
  private defaultValue: T | null = null;

  constructor(defaultValue: T | null = null) {
    this.buffer = [];
    this.defaultValue = defaultValue;
  }

  public push(val: T | null): void {
    this.buffer.push(val);
    this.hasRollback = false;
    this.rollbackValue = null;
  }

  public update(val: T | null): void {
    if (this.buffer.length === 0) {
      this.buffer.push(val);
      return;
    }
    if (!this.hasRollback) {
      this.rollbackValue = this.buffer[this.buffer.length - 1];
      this.hasRollback = true;
    }
    this.buffer[this.buffer.length - 1] = val;
  }

  public get(offset: number = 0): T | null {
    const idx = this.buffer.length - 1 - offset;
    if (idx < 0 || idx >= this.buffer.length) {
      return this.defaultValue;
    }
    const val = this.buffer[idx];
    return val !== undefined ? val : this.defaultValue;
  }

  public getNumber(offset: number = 0): number {
    const v = this.get(offset);
    if (v === null || v === undefined || typeof v !== 'number' || Number.isNaN(v)) {
      return NaN;
    }
    return v;
  }

  public commit(): void {
    this.hasRollback = false;
    this.rollbackValue = null;
  }

  public rollback(): void {
    if (this.hasRollback && this.buffer.length > 0) {
      this.buffer[this.buffer.length - 1] = this.rollbackValue;
      this.hasRollback = false;
      this.rollbackValue = null;
    }
  }

  public toArray(): (T | null)[] {
    return [...this.buffer];
  }

  public get length(): number {
    return this.buffer.length;
  }

  public clear(): void {
    this.buffer = [];
    this.rollbackValue = null;
    this.hasRollback = false;
  }
}
