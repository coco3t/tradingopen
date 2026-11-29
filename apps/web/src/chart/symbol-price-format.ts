import type { ChartSymbolMetadata } from './chart-bars-bridge';

interface FractionalFormat {
  /** Smallest representable increments in one whole price unit. */
  incrementsPerUnit: number;
  /** Number of sub-fractions in each displayed fraction, or zero. */
  minmove2: number;
  priceScale: number;
  minmov: number;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function isPowerOfTwo(value: number): boolean {
  // Bitwise operators truncate to signed 32-bit integers, so use arithmetic.
  while (value > 1 && value % 2 === 0) value /= 2;
  return value === 1;
}

function fractionalFormat(metadata: ChartSymbolMetadata | null | undefined): FractionalFormat | null {
  if (!metadata || metadata.fractional !== true ||
      !isPositiveSafeInteger(metadata.minmov) || !isPositiveSafeInteger(metadata.pricescale) ||
      metadata.pricescale <= 1 || !isPowerOfTwo(metadata.pricescale) || metadata.pricescale % metadata.minmov !== 0) return null;

  const minmove2 = metadata.minmove2;
  if (minmove2 !== undefined && (!Number.isSafeInteger(minmove2) || minmove2 < 0)) return null;

  const incrementsPerUnit = metadata.pricescale / metadata.minmov;
  if (!isPowerOfTwo(incrementsPerUnit)) return null;

  const subdivisions = minmove2 ?? 0;
  if (subdivisions > 0 && (![2, 4, 8].includes(subdivisions) || incrementsPerUnit % subdivisions !== 0 ||
      metadata.pricescale / subdivisions <= 1)) return null;

  return { incrementsPerUnit, minmove2: subdivisions, priceScale: metadata.pricescale, minmov: metadata.minmov };
}

/** Decimal places required by the price scale; fractional formats have no decimal precision. */
export function symbolPricePrecision(metadata: ChartSymbolMetadata | null | undefined): number | null {
  if (!metadata || (metadata.fractional !== undefined && metadata.fractional !== false) ||
      (metadata.minmove2 !== undefined && metadata.minmove2 !== 0) ||
      !isPositiveSafeInteger(metadata.minmov) || !isPositiveSafeInteger(metadata.pricescale)) return null;
  let denominator = metadata.pricescale;
  let twos = 0;
  let fives = 0;
  while (denominator % 2 === 0) { denominator /= 2; twos++; }
  while (denominator % 5 === 0) { denominator /= 5; fives++; }
  const digits = Math.max(twos, fives);
  return denominator === 1 && digits <= 20 ? digits : null;
}

function formatFractionalPrice(value: number, format: FractionalFormat): string | null {
  const magnitude = Math.abs(value);
  const scaled = magnitude * format.incrementsPerUnit;
  // Above the safe integer range, Number has already lost enough detail that
  // computing a fractional remainder could invent or discard displayed ticks.
  if (!Number.isFinite(scaled) || scaled > Number.MAX_SAFE_INTEGER) return null;

  // Rounding the absolute value gives symmetric, half-away-from-zero prices.
  const ticks = Math.round(scaled);
  const whole = Math.floor(ticks / format.incrementsPerUnit);
  const remainder = ticks - whole * format.incrementsPerUnit;
  const negative = value < 0;
  const sign = negative ? '−' : '';
  const integer = String(whole);
  const fractionWidth = Math.ceil(Math.log10(format.priceScale / (format.minmove2 || 1)));

  if (format.minmove2 === 0) {
    const mapped = format.priceScale === 2 ? [0, 5][remainder]
      : format.priceScale === 4 ? [0, 2, 5, 7][remainder] : remainder;
    return `${sign}${integer}'${String(mapped * format.minmov).padStart(fractionWidth, '0')}`;
  }
  const fraction = Math.floor(remainder / format.minmove2);
  // TradingView writes the secondary fraction as a decimal digit. For four
  // subdivisions, the successive values are 0, 2, 5, and 7.
  const subfraction = Math.floor((remainder % format.minmove2) * 10 / format.minmove2);
  return `${sign}${integer}'${String(fraction).padStart(fractionWidth, '0')}'${subfraction}`;
}

export function formatSymbolPrice(value: number, metadata: ChartSymbolMetadata | null | undefined, locale: string): string {
  if (!Number.isFinite(value)) return String(value);

  const variable = parseVariableTickSize(metadata?.variable_tick_size);
  const rule = variable && variableTickAt(variable, value);
  const fractional = fractionalFormat(rule && metadata ? { ...metadata, minmov: rule.minmov, pricescale: rule.pricescale, minmove2: rule.minmove2 } : metadata);
  if (fractional) return formatFractionalPrice(value, fractional) ?? String(value);

  const digits = variable ? variableDecimalPrecision(variable, value) : symbolPricePrecision(metadata);
  // Preserve the actual number when the feed supplies no usable decimal format.
  if (digits === null) return String(value);
  // The bundled decimal formatter switches to Number#toString at this boundary
  // instead of expanding and grouping the full integer through Intl.
  const magnitude = Math.abs(value);
  if (magnitude >= 1e21) return `${value < 0 ? '−' : ''}${magnitude.toString()}`;
  const tick = rule ? rule.minmov / rule.pricescale : metadata!.minmov / metadata!.pricescale;
  const rounded = Math.round(magnitude * (rule?.pricescale ?? metadata!.pricescale) / (rule?.minmov ?? metadata!.minmov)) * tick;
  const formatted = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(rounded);
  return value < 0 ? `−${formatted}` : formatted;
}

export interface VariableTickRule { minmov: number; pricescale: number; minmove2: number; maxPrice: number }
export function parseVariableTickSize(raw: string | undefined): VariableTickRule[] | null {
  if (!raw?.trim()) return null;
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 3 || parts.length % 2 === 0) return null;
  const rules: VariableTickRule[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const fraction = parts[i].split('/');
    const tick = Number(parts[i]);
    const limit = i + 1 < parts.length ? Number(parts[i + 1]) : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(limit) && limit !== Infinity || (rules.length && limit <= rules.at(-1)!.maxPrice)) return null;
    const decimals = Math.max(0, (parts[i].split('.')[1] ?? '').length);
    const pricescale = fraction.length > 1 ? Number(fraction[1]) : 10 ** decimals;
    const minmov = fraction.length > 1 ? Number(fraction[0]) : Math.round(tick * pricescale);
    const minmove2 = fraction.length === 3 ? Number(fraction[2]) : 0;
    if (fraction.length > 3 || !Number.isSafeInteger(minmov) || !Number.isSafeInteger(pricescale) || minmov <= 0 || pricescale <= 0 || ![0, 2, 4, 8].includes(minmove2)) return null;
    rules.push({ minmov, pricescale, minmove2, maxPrice: limit });
  }
  return rules;
}
function variableTickAt(rules: VariableTickRule[], value: number): VariableTickRule { return rules.find(rule => Math.abs(value) <= rule.maxPrice) ?? rules[rules.length - 1]; }
function variableDecimalPrecision(rules: VariableTickRule[], value: number): number { return Math.max(0, Math.ceil(Math.log10(variableTickAt(rules, value).pricescale))); }
