import { describe, expect, it } from 'vitest';
import { formatSymbolPrice, symbolPricePrecision } from '../src/chart/symbol-price-format';

describe('symbol price format', () => {
  it.each([
    [{ minmov: 25, pricescale: 100 }, 12.5, '12.50'],
    [{ minmov: 1, pricescale: 100000000 }, 0.00000012, '0.00000012'],
    [{ minmov: 1, pricescale: 1000 }, 1234.5, '1,234.500'],
    [{ minmov: 10, pricescale: 100 }, 1.2, '1.20'],
  ])('formats the tick precision for %o', (metadata, value, expected) => {
    expect(formatSymbolPrice(value, metadata, 'en-US')).toBe(expected);
  });
  it('uses the charting-library scientific notation boundary for decimal prices', () => {
    const metadata = { minmov: 1, pricescale: 100 };
    expect(formatSymbolPrice(1e21, metadata, 'en-US')).toBe('1e+21');
    expect(formatSymbolPrice(-1e21, metadata, 'en-US')).toBe('−1e+21');
    expect(formatSymbolPrice(1e20, metadata, 'en-US')).toBe('100,000,000,000,000,000,000.00');
  });
  it('rounds decimal prices to the symbol tick', () => {
    const metadata = { minmov: 25, pricescale: 100 };
    expect(formatSymbolPrice(12.37, metadata, 'en-US')).toBe('12.25');
    expect(formatSymbolPrice(12.38, metadata, 'en-US')).toBe('12.50');
    expect(formatSymbolPrice(-12.38, metadata, 'en-US')).toBe('−12.50');
    expect(formatSymbolPrice(-0.01, metadata, 'en-US')).toBe('−0.00');
    expect(formatSymbolPrice(12.99, metadata, 'en-US')).toBe('13.00');
  });
  it('formats variable ticks using the price segment', () => {
    const metadata = { minmov: 1, pricescale: 100, variable_tick_size: '0.01 10 0.02 25 0.05' };
    expect(formatSymbolPrice(9.994, metadata, 'en-US')).toBe('9.99');
    expect(formatSymbolPrice(10.031, metadata, 'en-US')).toBe('10.04');
    expect(formatSymbolPrice(25.03, metadata, 'en-US')).toBe('25.05');
    expect(formatSymbolPrice(-25.03, metadata, 'en-US')).toBe('−25.05');
    const boundary = { ...metadata, variable_tick_size: '0.001 10 0.1' };
    expect(formatSymbolPrice(10, boundary, 'en-US')).toBe('10.000');
    expect(formatSymbolPrice(-10, boundary, 'en-US')).toBe('−10.000');
    expect(formatSymbolPrice(10.01, boundary, 'en-US')).toBe('10.0');
    const fractions = { minmov: 1, pricescale: 32, fractional: true, variable_tick_size: '1/32 10 1/128/4' };
    expect(formatSymbolPrice(9.5, fractions, 'en-US')).toBe("9'16");
    expect(formatSymbolPrice(10.5, fractions, 'en-US')).toBe("10'16'0");
  });
  it.each([
    [119.5, "119'16'0"],
    [119 + 16.25 / 32, "119'16'2"],
    [119 + 16.5 / 32, "119'16'5"],
    [119 + 16.75 / 32, "119'16'7"],
  ])('formats 1/32 fractions and quarter subdivisions: %s', (value, expected) => {
    const metadata = { minmov: 1, pricescale: 128, minmove2: 4, fractional: true };
    expect(formatSymbolPrice(value, metadata, 'en-US')).toBe(expected);
    expect(symbolPricePrecision(metadata)).toBeNull();
  });
  it('formats plain 1/32 prices, signs, and rounded carries', () => {
    const thirtySeconds = { minmov: 1, pricescale: 32, minmove2: 0, fractional: true };
    expect(formatSymbolPrice(0.5, thirtySeconds, 'en-US')).toBe("0'16");
    expect(formatSymbolPrice(-0.5, thirtySeconds, 'en-US')).toBe("−0'16");
    expect(formatSymbolPrice(-0, thirtySeconds, 'en-US')).toBe("0'00");
    expect(formatSymbolPrice(0.999, thirtySeconds, 'en-US')).toBe("1'00");

    const quartersOfThirtySeconds = { ...thirtySeconds, pricescale: 128, minmove2: 4 };
    expect(formatSymbolPrice(1.999, quartersOfThirtySeconds, 'en-US')).toBe("2'00'0");
    expect(formatSymbolPrice(-0.0001, quartersOfThirtySeconds, 'en-US')).toBe("−0'00'0");
  });
  it('follows the bundled fractional formatter for non-unit ticks and short fractions', () => {
    expect(formatSymbolPrice(0.25, { minmov: 2, pricescale: 8, fractional: true }, 'en-US')).toBe("0'2");
    expect(formatSymbolPrice(1 / 32, { minmov: 1, pricescale: 32, fractional: true }, 'en-US')).toBe("0'01");
    expect(formatSymbolPrice(0.5, { minmov: 1, pricescale: 2, fractional: true }, 'en-US')).toBe("0'5");
    expect(formatSymbolPrice(0.25, { minmov: 1, pricescale: 4, fractional: true }, 'en-US')).toBe("0'2");
    expect(formatSymbolPrice(0.25, { minmov: 1, pricescale: 8, minmove2: 2, fractional: true }, 'en-US')).toBe("0'1'0");
  });
  it('follows the bundled fractional integer format and falls back at floating limits', () => {
    const metadata = { minmov: 1, pricescale: 32, fractional: true };
    expect(formatSymbolPrice(1234.5, metadata, 'en-US')).toBe("1234'16");
    expect(formatSymbolPrice(Number.MAX_VALUE, metadata, 'en-US')).toBe(String(Number.MAX_VALUE));
  });
  it.each([null, { minmov: 0, pricescale: 100 }, { minmov: 1, pricescale: 0 },
    { minmov: 1, pricescale: 3 }, { minmov: 1, pricescale: 100, fractional: true },
    { minmov: 1, pricescale: 100, minmove2: 2 },
    { minmov: 1, pricescale: 30, fractional: true },
    { minmov: 3, pricescale: 32, fractional: true },
    { minmov: 1, pricescale: 128, minmove2: 3, fractional: true },
    { minmov: 1, pricescale: 128, minmove2: -1, fractional: true },
    { minmov: 1, pricescale: 4, minmove2: 4, fractional: true },
    { minmov: 1, pricescale: 128, minmove2: 4 },
    { minmov: 1, pricescale: 100, fractional: 'yes' },
  ])('preserves values for unsupported metadata %o', (metadata) => {
    expect(symbolPricePrecision(metadata)).toBeNull();
    expect(formatSymbolPrice(0.123456789, metadata, 'en-US')).toBe('0.123456789');
  });
});
