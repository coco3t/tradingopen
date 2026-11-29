/** Convert an exchange decimal increment to an exact TradingView fraction. */
export function parsePriceIncrement(value: unknown): { minmov: number; pricescale: number } | null {
  if (typeof value !== 'string' || value.length > 1024) return null;
  const match = /^\+?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(value);
  if (!match) return null;
  const fraction = match[2] ?? match[3] ?? '';
  let digits = `${match[1] ?? ''}${fraction}`.replace(/^0+/, '');
  if (!digits) return null;
  const exponent = Number(match[4] ?? '0');
  if (!Number.isSafeInteger(exponent)) return null;
  const trailingZeros = /0*$/.exec(digits)![0].length;
  digits = digits.slice(0, digits.length - trailingZeros);
  const power = exponent - fraction.length + trailingZeros;
  if (!Number.isSafeInteger(power) || power < -15 || power > 15) return null;
  if (power > 0) digits += '0'.repeat(power);
  if (digits.length > 16) return null;
  const minmov = Number(digits);
  const pricescale = 10 ** Math.max(0, -power);
  return Number.isSafeInteger(minmov) && minmov > 0 && Number.isSafeInteger(pricescale)
    ? { minmov, pricescale } : null;
}
