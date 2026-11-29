/**
 * TradingOpen Pine Script Standard Library: math.*
 */

export class PineMath {
  public static abs(x: number): number {
    return Math.abs(x);
  }

  public static round(x: number, precision: number = 0): number {
    if (precision === 0) return Math.round(x);
    const factor = Math.pow(10, precision);
    return Math.round(x * factor) / factor;
  }

  public static round_to_mintick(x: number): number {
    if (!Number.isFinite(x)) return NaN;
    const mintick = Math.abs(x) >= 1000 ? 0.1 : Math.abs(x) >= 1 ? 0.01 : 0.0001;
    const decimals = Math.abs(x) >= 1000 ? 1 : Math.abs(x) >= 1 ? 2 : 4;
    return Number((Math.round(x / mintick) * mintick).toFixed(decimals));
  }

  public static ceil(x: number): number {
    return Math.ceil(x);
  }

  public static floor(x: number): number {
    return Math.floor(x);
  }

  public static max(...args: number[]): number {
    return Math.max(...args);
  }

  public static min(...args: number[]): number {
    return Math.min(...args);
  }

  public static pow(base: number, exp: number): number {
    return Math.pow(base, exp);
  }

  public static sqrt(x: number): number {
    return Math.sqrt(x);
  }

  public static log(x: number): number {
    return Math.log(x);
  }

  public static log10(x: number): number {
    return Math.log10(x);
  }

  public static exp(x: number): number {
    return Math.exp(x);
  }

  public static sign(x: number): number {
    return Math.sign(x);
  }

  public static sin(x: number): number {
    return Math.sin(x);
  }

  public static cos(x: number): number {
    return Math.cos(x);
  }

  public static tan(x: number): number {
    return Math.tan(x);
  }

  public static asin(x: number): number {
    return Math.asin(x);
  }

  public static acos(x: number): number {
    return Math.acos(x);
  }

  public static atan(x: number): number {
    return Math.atan(x);
  }

  public static todegrees(radians: number): number {
    return radians * (180 / Math.PI);
  }

  public static toradians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }

  public static random(min: number = 0, max: number = 1): number {
    return min + Math.random() * (max - min);
  }

  public static avg(...args: number[]): number {
    if (args.length === 0) return NaN;
    const sum = args.reduce((a, b) => a + b, 0);
    return sum / args.length;
  }

  public static sum(values: number[]): number {
    return values.reduce((a, b) => a + b, 0);
  }
}
