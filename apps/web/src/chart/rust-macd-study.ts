import type { PineInputDef } from '@tradingopen/shared';

export type RustBuiltinStudyId = 'macd';

/** Pine source used by the Rust chart's built-in MACD study. */
export const RUST_MACD_STUDY_CODE = `//@version=5
indicator("MACD", overlay=false)
fastLength = input.int(12, "Fast Length", minval=1, maxval=2000)
slowLength = input.int(26, "Slow Length", minval=1, maxval=2000)
signalLength = input.int(9, "Signal Length", minval=1, maxval=50)
source = input.source(close, "Source")
oscillatorMAType = input.string("EMA", "Oscillator MA Type", options=["SMA", "EMA", "WMA"])
signalMAType = input.string("EMA", "Signal Line MA Type", options=["SMA", "EMA", "WMA"])
fastMA = oscillatorMAType == "SMA" ? ta.sma(source, fastLength) : oscillatorMAType == "WMA" ? ta.wma(source, fastLength) : ta.ema(source, fastLength)
slowMA = oscillatorMAType == "SMA" ? ta.sma(source, slowLength) : oscillatorMAType == "WMA" ? ta.wma(source, slowLength) : ta.ema(source, slowLength)
macdLine = fastMA - slowMA
signalLine = signalMAType == "SMA" ? ta.sma(macdLine, signalLength) : signalMAType == "WMA" ? ta.wma(macdLine, signalLength) : ta.ema(macdLine, signalLength)
hist = macdLine - signalLine
plot(hist, "Histogram", color=hist >= 0 ? #089981 : #f23645, style=plot.style_columns)
plot(macdLine, "MACD", color=#2962ff, linewidth=2)
plot(signalLine, "Signal", color=#ff6d00, linewidth=2)
hline(0, "Zero", color=#787b86)`;

/** MACD sources persisted before the study received a durable built-in identity. */
export const RUST_MACD_LEGACY_STUDY_CODE = `//@version=5
indicator("MACD", overlay=false)
[macdLine, signalLine, hist] = ta.macd(close, 12, 26, 9)
plot(hist, "Histogram", color=hist >= 0 ? #089981 : #f23645, style=plot.style_columns)
plot(macdLine, "MACD", color=#2962ff, linewidth=2)
plot(signalLine, "Signal", color=#ff6d00, linewidth=2)
hline(0, "Zero", color=#787b86)`;

/** MACD source saved during the period-input-only version of the Rust indicator. */
export const RUST_MACD_PERIOD_INPUT_STUDY_CODE = `//@version=5
indicator("MACD", overlay=false)
fastLength = input.int(12, "Fast Length", minval=1, maxval=2000)
slowLength = input.int(26, "Slow Length", minval=1, maxval=2000)
signalLength = input.int(9, "Signal Length", minval=1, maxval=50)
[macdLine, signalLine, hist] = ta.macd(close, fastLength, slowLength, signalLength)
plot(hist, "Histogram", color=hist >= 0 ? #089981 : #f23645, style=plot.style_columns)
plot(macdLine, "MACD", color=#2962ff, linewidth=2)
plot(signalLine, "Signal", color=#ff6d00, linewidth=2)
hline(0, "Zero", color=#787b86)`;

const LEGACY_MACD_CODES = new Set([RUST_MACD_LEGACY_STUDY_CODE, RUST_MACD_PERIOD_INPUT_STUDY_CODE]);

/** Resolve only reserved Rust MACD entities, including layouts written before the identity field existed. */
export function resolveRustBuiltinStudyId(
  scriptId: string,
  code: string,
  persistedIdentity?: RustBuiltinStudyId,
): RustBuiltinStudyId | undefined {
  if (!scriptId.startsWith('builtin_macd_')) return undefined;
  if (persistedIdentity !== undefined && persistedIdentity !== 'macd') return undefined;
  return code === RUST_MACD_STUDY_CODE || LEGACY_MACD_CODES.has(code) ? 'macd' : undefined;
}

/** Upgrade recognized legacy MACD workspace records while leaving ordinary Pine source untouched. */
export function restoreRustBuiltinStudy(
  scriptId: string,
  code: string,
  persistedIdentity?: RustBuiltinStudyId,
): { code: string; builtinStudy?: RustBuiltinStudyId } {
  const builtinStudy = resolveRustBuiltinStudyId(scriptId, code, persistedIdentity);
  return {
    code: builtinStudy === 'macd' && LEGACY_MACD_CODES.has(code) ? RUST_MACD_STUDY_CODE : code,
    builtinStudy,
  };
}

/** Apply the Rust built-in MACD's narrower source menu without changing Pine's global input.source contract. */
export function constrainRustMacdInputDefinitions(
  builtinStudy: RustBuiltinStudyId | undefined,
  definitions: PineInputDef[],
): PineInputDef[] {
  if (builtinStudy !== 'macd') return definitions;
  const sourceOptions = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'];
  return definitions.map(input => input.id === 'source' ? { ...input, options: [...sourceOptions] } : input);
}
