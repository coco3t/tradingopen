/**
 * TradingOpen Pine Script Standard Library: color.*
 */

export class PineColor {
  // Built-in color constants
  public static readonly red = '#FF5252';
  public static readonly green = '#4CAF50';
  public static readonly blue = '#2196F3';
  public static readonly yellow = '#FFEB3B';
  public static readonly orange = '#FF9800';
  public static readonly purple = '#9C27B0';
  public static readonly teal = '#009688';
  public static readonly navy = '#1A237E';
  public static readonly maroon = '#880E4F';
  public static readonly olive = '#827717';
  public static readonly lime = '#00E676';
  public static readonly aqua = '#00E5FF';
  public static readonly fuchsia = '#E040FB';
  public static readonly black = '#000000';
  public static readonly white = '#FFFFFF';
  public static readonly gray = '#787B86';
  public static readonly silver = '#B2B5BE';

  public static rgb(r: number, g: number, b: number, t: number = 0): string {
    const alpha = Math.max(0, Math.min(100, t));
    const a = (1 - alpha / 100).toFixed(2);
    return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
  }

  public static r(colorStr: string): number {
    const parsed = PineColor.parseToRgba(colorStr);
    return parsed.r;
  }

  public static g(colorStr: string): number {
    const parsed = PineColor.parseToRgba(colorStr);
    return parsed.g;
  }

  public static b(colorStr: string): number {
    const parsed = PineColor.parseToRgba(colorStr);
    return parsed.b;
  }

  public static t(colorStr: string): number {
    const parsed = PineColor.parseToRgba(colorStr);
    return Math.round((1 - parsed.a) * 100);
  }

  public static new(colorStr: string, transp: number = 0): string {
    const parsed = PineColor.parseToRgba(colorStr);
    const alpha = Math.max(0, Math.min(100, transp));
    const a = (1 - alpha / 100).toFixed(2);
    return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${a})`;
  }

  public static from_gradient(
    value: number,
    bottomValue: number,
    topValue: number,
    bottomColor: string,
    topColor: string
  ): string {
    if (topValue === bottomValue) return bottomColor;
    const factor = Math.max(0, Math.min(1, (value - bottomValue) / (topValue - bottomValue)));
    const c1 = PineColor.parseToRgba(bottomColor);
    const c2 = PineColor.parseToRgba(topColor);

    const r = Math.round(c1.r + factor * (c2.r - c1.r));
    const g = Math.round(c1.g + factor * (c2.g - c1.g));
    const b = Math.round(c1.b + factor * (c2.b - c1.b));
    const a = (c1.a + factor * (c2.a - c1.a)).toFixed(2);

    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  private static parseToRgba(c: string): { r: number; g: number; b: number; a: number } {
    if (!c) return { r: 0, g: 0, b: 0, a: 1 };

    if (c.startsWith('#')) {
      const hex = c.slice(1);
      if (hex.length === 6) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
          a: 1,
        };
      }
      if (hex.length === 8) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
          a: parseInt(hex.slice(6, 8), 16) / 255,
        };
      }
    }

    const rgbaMatch = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (rgbaMatch) {
      return {
        r: parseInt(rgbaMatch[1], 10),
        g: parseInt(rgbaMatch[2], 10),
        b: parseInt(rgbaMatch[3], 10),
        a: rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1,
      };
    }

    return { r: 33, g: 150, b: 243, a: 1 };
  }
}
