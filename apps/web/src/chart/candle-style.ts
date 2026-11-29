/** Ordinary candlestick settings, independent of other series styles. */
export interface CandleStyle {
  upBody: string; downBody: string; upBorder: string; downBorder: string; upWick: string; downWick: string;
  drawBody: boolean; drawBorder: boolean; drawWick: boolean;
}
export const DEFAULT_CANDLE_STYLE: CandleStyle = { upBody: '#089981', downBody: '#f23645', upBorder: '#089981', downBorder: '#f23645', upWick: '#089981', downWick: '#f23645', drawBody: true, drawBorder: true, drawWick: true };
export function parseCandleStyle(value: unknown): CandleStyle | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const colors = ['upBody', 'downBody', 'upBorder', 'downBorder', 'upWick', 'downWick'];
  if (!colors.every(k => typeof v[k] === 'string' && /^#[0-9a-f]{6}$/i.test(v[k] as string)) || !['drawBody', 'drawBorder', 'drawWick'].every(k => typeof v[k] === 'boolean')) return undefined;
  return { upBody: v.upBody as string, downBody: v.downBody as string, upBorder: v.upBorder as string, downBorder: v.downBorder as string, upWick: v.upWick as string, downWick: v.downWick as string, drawBody: v.drawBody as boolean, drawBorder: v.drawBorder as boolean, drawWick: v.drawWick as boolean };
}
