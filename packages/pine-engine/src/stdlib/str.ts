/**
 * TradingOpen Pine Script Standard Library: str.*
 */

export class PineStr {
  public static tostring(val: any, format?: string): string {
    if (val === null || val === undefined || Number.isNaN(val)) return 'NaN';
    if (typeof val === 'number') {
      if (format) {
        // e.g. '#.##'
        if (format.includes('.')) {
          const decimals = format.split('.')[1].length;
          return val.toFixed(decimals);
        }
      }
      return String(val);
    }
    return String(val);
  }

  public static length(s: string): number {
    return s ? s.length : 0;
  }

  public static contains(source: string, substr: string): boolean {
    return source ? source.includes(substr) : false;
  }

  public static pos(source: string, substr: string): number {
    return source ? source.indexOf(substr) : -1;
  }

  public static substring(source: string, begin_pos: number, end_pos?: number): string {
    if (!source) return '';
    return source.substring(begin_pos, end_pos);
  }

  public static replace_all(source: string, target: string, replacement: string): string {
    if (!source) return '';
    return source.split(target).join(replacement);
  }

  public static split(source: string, separator: string): string[] {
    if (!source) return [];
    return source.split(separator);
  }

  public static lower(source: string): string {
    return source ? source.toLowerCase() : '';
  }

  public static upper(source: string): string {
    return source ? source.toUpperCase() : '';
  }

  public static startswith(source: string, prefix: string): boolean {
    return source ? source.startsWith(prefix) : false;
  }

  public static endswith(source: string, suffix: string): boolean {
    return source ? source.endsWith(suffix) : false;
  }

  public static format(formatStr: string, ...args: any[]): string {
    if (!formatStr) return '';
    let res = formatStr;
    args.forEach((arg, i) => {
      res = res.replace(`{${i}}`, String(arg));
    });
    return res;
  }

  public static tonumber(s: string): number {
    if (s === null || s === undefined) return NaN;
    const n = Number(s);
    return isNaN(n) ? NaN : n;
  }

  public static replace(source: string, target: string, replacement: string, occurrence: number = 0): string {
    if (!source || !target) return source || '';
    if (occurrence <= 0) {
      return source.replace(target, replacement);
    }
    let count = 0;
    let idx = 0;
    while ((idx = source.indexOf(target, idx)) !== -1) {
      if (count === occurrence) {
        return source.slice(0, idx) + replacement + source.slice(idx + target.length);
      }
      count++;
      idx += target.length;
    }
    return source;
  }

  public static trim(s: string): string {
    return s ? s.trim() : '';
  }

  public static repeat(s: string, count: number): string {
    if (!s || count <= 0) return '';
    return s.repeat(Math.max(0, Math.floor(count)));
  }

  public static format_time(
    timeMs: number,
    formatStr: string = 'yyyy-MM-dd HH:mm:ss',
    timezone: string = 'UTC'
  ): string {
    if (!timeMs || isNaN(timeMs)) return '';
    const date = new Date(timeMs);
    const pad = (n: number, width: number = 2) => String(n).padStart(width, '0');

    const yyyy = date.getUTCFullYear();
    const MM = pad(date.getUTCMonth() + 1);
    const dd = pad(date.getUTCDate());
    const HH = pad(date.getUTCHours());
    const mm = pad(date.getUTCMinutes());
    const ss = pad(date.getUTCSeconds());

    return formatStr
      .replace(/yyyy/g, String(yyyy))
      .replace(/yy/g, String(yyyy).slice(-2))
      .replace(/MM/g, MM)
      .replace(/dd/g, dd)
      .replace(/HH/g, HH)
      .replace(/mm/g, mm)
      .replace(/ss/g, ss);
  }
}
