/**
 * Extended Built-in Technical Studies Catalog for Rust Chart Engine (STUDY01 / STUDY07 / STUDY08).
 *
 * Aligns canonical names, aliases, default inputs, bounds, and plot colors with
 * TradingView Charting Library v29.4.0 (`library.6ef314468a2a940f40f4.js`).
 *
 * Every Pine v5 template is validated against `@tradingopen/pine-engine`.
 */

export type RustBuiltinStudyCategory =
  | 'moving_average'
  | 'bands_channels'
  | 'volume'
  | 'momentum_oscillator';

export interface RustExtendedBuiltinStudy {
  /** Display title used by PineStore / chart legend. */
  title: string;
  /** Pine Script v5 source compiled & executed by `@tradingopen/pine-engine`. */
  code: string;
  /** Canonical TradingView v29.4.0 study name. */
  canonicalName: string;
  /** Short description matching TV v29.4.0 `shortDescription`. */
  shortDescription: string;
  /** Whether the study overlays the main price pane (`is_price_study`). */
  overlay: boolean;
  /** Functional grouping for picker/catalog organization. */
  category: RustBuiltinStudyCategory;
  /** True when this map key is an alias pointing to `canonicalName`. */
  isAlias?: boolean;
  /** True when study depends on volume and must emit NaN safely on missing-volume bars. */
  requiresVolume?: boolean;
}

export type RustStudyCatalogStatus = 'implemented' | 'alias' | 'platform_conditional';

export interface RustStudyCatalogEntry {
  /** Exact static name extracted from TV v29.4.0 bundle. */
  tvName: string;
  /** Character offset in `library.6ef314468a2a940f40f4.js` (per parity audit). */
  tvOffset: number;
  /** Parity status in the Rust chart engine. */
  status: RustStudyCatalogStatus;
  /** Key in `BUILTIN_TECHNICAL_CODES` or `RUST_EXTENDED_BUILTIN_STUDIES` when implemented/aliased. */
  rustKey?: string;
  /** Canonical TV study name when `status === 'alias'`. */
  aliasOf?: string;
  /** Optional scope/platform note for `platform_conditional` entries. */
  notes?: string;
}

type CanonicalStudyDef = Omit<RustExtendedBuiltinStudy, 'canonicalName' | 'isAlias'> & {
  aliases?: readonly string[];
};

const CANONICAL_EXTENDED_STUDIES: Record<string, CanonicalStudyDef> = {
  // =========================================================================
  // Moving Averages (10)
  // =========================================================================
  'Moving Average Weighted': {
    title: 'Moving Average Weighted (WMA)',
    shortDescription: 'WMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['WMA', 'Weighted Moving Average'],
    code: `//@version=5
indicator("Moving Average Weighted", shorttitle="WMA", overlay=true)
len = input.int(9, "Length", minval=1, maxval=10000)
src = input.source(close, "Source")
plot(ta.wma(src, len), "WMA", color=#2196F3, linewidth=2)`,
  },
  'Double Exponential Moving Average': {
    title: 'Double EMA (DEMA)',
    shortDescription: 'DEMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['DEMA', 'Double EMA'],
    code: `//@version=5
indicator("Double EMA", shorttitle="DEMA", overlay=true)
len = input.int(9, "Length", minval=1, maxval=10000)
e1 = ta.ema(close, len)
e2 = ta.ema(e1, len)
dema = 2 * e1 - e2
plot(dema, "DEMA", color=#43A047, linewidth=2)`,
  },
  'Triple Exponential Moving Average': {
    title: 'Triple EMA (TEMA)',
    shortDescription: 'TEMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['Triple EMA', 'TEMA'],
    code: `//@version=5
indicator("Triple EMA", shorttitle="TEMA", overlay=true)
len = input.int(9, "Length", minval=1, maxval=10000)
e1 = ta.ema(close, len)
e2 = ta.ema(e1, len)
e3 = ta.ema(e2, len)
tema = 3 * (e1 - e2) + e3
plot(tema, "TEMA", color=#2196F3, linewidth=2)`,
  },
  'Hull MA': {
    title: 'Hull Moving Average (HMA)',
    shortDescription: 'HMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['HMA', 'Hull Moving Average'],
    code: `//@version=5
indicator("Hull Moving Average", shorttitle="HMA", overlay=true)
len = input.int(9, "Length", minval=1, maxval=10000)
plot(ta.hma(close, len), "HMA", color=#2196F3, linewidth=2)`,
  },
  'Smoothed Moving Average': {
    title: 'Smoothed Moving Average (SMMA)',
    shortDescription: 'SMMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['SMMA', 'RMA'],
    code: `//@version=5
indicator("Smoothed Moving Average", shorttitle="SMMA", overlay=true)
len = input.int(7, "Length", minval=1, maxval=10000)
src = input.source(close, "Source")
plot(ta.rma(src, len), "SMMA", color=#673AB7, linewidth=2)`,
  },
  VWMA: {
    title: 'Volume Weighted Moving Average (VWMA)',
    shortDescription: 'VWMA',
    overlay: true,
    category: 'moving_average',
    requiresVolume: true,
    aliases: ['Volume Weighted Moving Average'],
    code: `//@version=5
indicator("VWMA", shorttitle="VWMA", overlay=true)
len = input.int(20, "Length", minval=1, maxval=10000)
plot(ta.vwma(close, len), "VWMA", color=#2196F3, linewidth=2)`,
  },
  'Arnaud Legoux Moving Average': {
    title: 'Arnaud Legoux Moving Average (ALMA)',
    shortDescription: 'ALMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['ALMA'],
    code: `//@version=5
indicator("Arnaud Legoux Moving Average", shorttitle="ALMA", overlay=true)
windowSize = input.int(9, "Window Size", minval=1, maxval=5000)
offset = input.float(0.85, "Offset", minval=0.0, maxval=1.0)
sigma = input.float(6.0, "Sigma", minval=0.1)
plot(ta.alma(close, windowSize, offset, sigma), "ALMA", color=#2196F3, linewidth=2)`,
  },
  'McGinley Dynamic': {
    title: 'McGinley Dynamic',
    shortDescription: 'McGinley Dynamic',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("McGinley Dynamic", overlay=true)
len = input.int(14, "Length", minval=1, maxval=10000)
var float mg = na
seed = ta.ema(close, len)
prev = mg[1]
ratio = prev > 0 ? close / prev : 1.0
mg := na(prev) ? seed : prev + (close - prev) / (len * math.pow(math.max(ratio, 1e-4), 4))
plot(mg, "McGinley Dynamic", color=#2196F3, linewidth=2)`,
  },
  'MA Cross': {
    title: 'MA Cross',
    shortDescription: 'MA Cross',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("MA Cross", overlay=true)
shortLen = input.int(9, "Short", minval=1, maxval=2000)
longLen = input.int(21, "Long", minval=1, maxval=2000)
shortMA = ta.sma(close, shortLen)
longMA = ta.sma(close, longLen)
plot(shortMA, "Short", color=#43A047, linewidth=2)
plot(longMA, "Long", color=#FF6D00, linewidth=2)`,
  },
  'EMA Cross': {
    title: 'EMA Cross',
    shortDescription: 'EMA Cross',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("EMA Cross", overlay=true)
shortLen = input.int(9, "Short", minval=1, maxval=2000)
longLen = input.int(21, "Long", minval=1, maxval=2000)
shortEMA = ta.ema(close, shortLen)
longEMA = ta.ema(close, longLen)
plot(shortEMA, "Short", color=#FF6D00, linewidth=2)
plot(longEMA, "Long", color=#43A047, linewidth=2)`,
  },

  // =========================================================================
  // Bands & Channels (6)
  // =========================================================================
  'Keltner Channels': {
    title: 'Keltner Channels',
    shortDescription: 'KC',
    overlay: true,
    category: 'bands_channels',
    aliases: ['KC'],
    code: `//@version=5
indicator("Keltner Channels", shorttitle="KC", overlay=true)
useTrueRange = input.bool(true, "Use True Range")
len = input.int(20, "Length", minval=1, maxval=2000)
mult = input.float(1.0, "Multiplier", minval=0.01)
basis = ta.ema(close, len)
rangema = useTrueRange ? ta.atr(len) : ta.ema(high - low, len)
upper = basis + rangema * mult
lower = basis - rangema * mult
u = plot(upper, "Upper", color=#2196F3)
plot(basis, "Basis", color=#2196F3)
l = plot(lower, "Lower", color=#2196F3)
fill(u, l, color=color.new(#2196F3, 92))`,
  },
  Envelopes: {
    title: 'Envelopes',
    shortDescription: 'Envelopes',
    overlay: true,
    category: 'bands_channels',
    code: `//@version=5
indicator("Envelopes", overlay=true)
len = input.int(20, "Length", minval=1, maxval=2000)
upperPct = input.float(2.0, "Upper Percentage", minval=0.0)
lowerPct = input.float(2.0, "Lower Percentage", minval=0.0)
method = input.string("Simple", "Method", options=["Simple", "Exponential", "Weighted"])
basis = method == "Exponential" ? ta.ema(close, len) : method == "Weighted" ? ta.wma(close, len) : ta.sma(close, len)
upper = basis * (1.0 + upperPct / 100.0)
lower = basis * (1.0 - lowerPct / 100.0)
u = plot(upper, "Upper", color=#2196F3)
plot(basis, "Basis", color=#FF6D00)
l = plot(lower, "Lower", color=#2196F3)
fill(u, l, color=color.new(#2196F3, 92))`,
  },
  'Bollinger Bands %B': {
    title: 'Bollinger Bands %B',
    shortDescription: 'BB %B',
    overlay: false,
    category: 'bands_channels',
    aliases: ['BB %B'],
    code: `//@version=5
indicator("Bollinger Bands %B", shorttitle="BB %B", overlay=false)
len = input.int(20, "Length", minval=1, maxval=10000)
mult = input.float(2.0, "StdDev", minval=0.001, maxval=50.0)
[basis, upper, lower] = ta.bb(close, len, mult)
bbr = (close - lower) / math.max(upper - lower, 1e-8)
plot(bbr, "Bollinger Bands %B", color=#26A69A, linewidth=2)
hline(1, "Overbought", color=#787B86, linestyle=hline.style_dashed)
hline(0, "Oversold", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Bollinger Bands Width': {
    title: 'Bollinger Bands Width',
    shortDescription: 'BBW',
    overlay: false,
    category: 'bands_channels',
    aliases: ['BBW'],
    code: `//@version=5
indicator("Bollinger Bands Width", shorttitle="BBW", overlay=false)
len = input.int(20, "Length", minval=1, maxval=10000)
mult = input.float(2.0, "StdDev", minval=0.001, maxval=50.0)
plot(ta.bbw(close, len, mult), "BBW", color=#FF6D00, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Price Channel': {
    title: 'Price Channel',
    shortDescription: 'PC',
    overlay: true,
    category: 'bands_channels',
    aliases: ['PC'],
    code: `//@version=5
indicator("Price Channel", shorttitle="PC", overlay=true)
len = input.int(20, "Length", minval=1, maxval=2000)
upper = ta.highest(high, len)
lower = ta.lowest(low, len)
mid = (upper + lower) / 2.0
u = plot(upper, "Upper", color=#F50057)
plot(mid, "Middle", color=#2196F3)
l = plot(lower, "Lower", color=#F50057)
fill(u, l, color=color.new(#2196F3, 92))`,
  },
  'Pivot Points Standard': {
    title: 'Pivot Points Standard',
    shortDescription: 'Pivots',
    overlay: true,
    category: 'bands_channels',
    aliases: ['Pivots', 'Pivot Points'],
    code: `//@version=5
indicator("Pivot Points Standard", shorttitle="Pivots", overlay=true)
kind = input.string("Traditional", "Type", options=["Traditional", "Fibonacci", "Woodie", "Classic", "Camarilla"])
periodLen = input.int(20, "Period Length", minval=2, maxval=500)
ph = ta.highest(high, periodLen)[1]
pl = ta.lowest(low, periodLen)[1]
pc = close[1]
rng = ph - pl
p = kind == "Woodie" ? (ph + pl + 2.0 * pc) / 4.0 : (ph + pl + pc) / 3.0
r1 = kind == "Fibonacci" ? p + 0.382 * rng : kind == "Camarilla" ? pc + rng * 1.1 / 12.0 : 2.0 * p - pl
s1 = kind == "Fibonacci" ? p - 0.382 * rng : kind == "Camarilla" ? pc - rng * 1.1 / 12.0 : 2.0 * p - ph
r2 = kind == "Fibonacci" ? p + 0.618 * rng : kind == "Camarilla" ? pc + rng * 1.1 / 6.0 : p + rng
s2 = kind == "Fibonacci" ? p - 0.618 * rng : kind == "Camarilla" ? pc - rng * 1.1 / 6.0 : p - rng
plot(p, "P", color=#FB8C00, linewidth=2)
plot(r1, "R1", color=#26A69A)
plot(s1, "S1", color=#EF5350)
plot(r2, "R2", color=#00897B)
plot(s2, "S2", color=#E53935)`,
  },

  // =========================================================================
  // Volume (9)
  // =========================================================================
  Volume: {
    title: 'Volume',
    shortDescription: 'Volume',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    code: `//@version=5
indicator("Volume", overlay=false)
maLen = input.int(20, "MA Length", minval=1, maxval=2000)
vol = na(volume) ? na : volume
volColor = close >= open ? #26A69A : #EF5350
plot(vol, "Volume", color=volColor, style=plot.style_columns)
plot(ta.sma(vol, maLen), "Volume MA", color=#2196F3, linewidth=1)`,
  },
  'On Balance Volume': {
    title: 'On Balance Volume (OBV)',
    shortDescription: 'OBV',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['OBV'],
    code: `//@version=5
indicator("On Balance Volume", shorttitle="OBV", overlay=false)
smoothingLine = input.string("SMA", "Smoothing Line", options=["SMA", "EMA", "WMA"])
smoothingLen = input.int(14, "Smoothing Length", minval=1, maxval=2000)
obvVal = ta.obv
smoothed = smoothingLine == "EMA" ? ta.ema(obvVal, smoothingLen) : smoothingLine == "WMA" ? ta.wma(obvVal, smoothingLen) : ta.sma(obvVal, smoothingLen)
plot(obvVal, "OBV", color=#2196F3, linewidth=2)
plot(smoothed, "Smoothing", color=#FF6D00, linewidth=1)`,
  },
  'Volume Oscillator': {
    title: 'Volume Oscillator',
    shortDescription: 'Volume Osc',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['Volume Osc'],
    code: `//@version=5
indicator("Volume Oscillator", shorttitle="Volume Osc", overlay=false)
shortLen = input.int(5, "Short Length", minval=1, maxval=4999)
longLen = input.int(10, "Long Length", minval=1, maxval=4999)
shortVol = ta.ema(volume, shortLen)
longVol = ta.ema(volume, longLen)
osc = longVol == 0 ? na : 100.0 * (shortVol - longVol) / longVol
plot(osc, "Volume Osc", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Price Volume Trend': {
    title: 'Price Volume Trend (PVT)',
    shortDescription: 'PVT',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['PVT'],
    code: `//@version=5
indicator("Price Volume Trend", shorttitle="PVT", overlay=false)
step = na(volume) or na(close[1]) or close[1] == 0 ? na : ta.change(close) / close[1] * volume
pvt = ta.cum(step)
plot(pvt, "PVT", color=#2196F3, linewidth=2)`,
  },
  'Net Volume': {
    title: 'Net Volume',
    shortDescription: 'Net Volume',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    code: `//@version=5
indicator("Net Volume", overlay=false)
nv = na(volume) ? na : close > open ? volume : close < open ? -volume : 0.0
plot(nv, "Net Volume", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Ease of Movement': {
    title: 'Ease of Movement (EOM)',
    shortDescription: 'EOM',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['EOM', 'Ease Of Movement'],
    code: `//@version=5
indicator("Ease of Movement", shorttitle="EOM", overlay=false)
divisor = input.int(10000, "Divisor", minval=1, maxval=1000000000)
len = input.int(14, "Length", minval=1, maxval=2000)
eomRaw = na(volume) or volume == 0 ? na : divisor * ta.change(hl2) * (high - low) / volume
eom = ta.sma(eomRaw, len)
plot(eom, "EOM", color=#43A047, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Elders Force Index': {
    title: "Elder's Force Index (EFI)",
    shortDescription: 'EFI',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['EFI', "Elder's Force Index"],
    code: `//@version=5
indicator("Elder's Force Index", shorttitle="EFI", overlay=false)
len = input.int(13, "Length", minval=1, maxval=2000)
efi = ta.ema(ta.change(close) * volume, len)
plot(efi, "EFI", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Chaikin Oscillator': {
    title: 'Chaikin Oscillator',
    shortDescription: 'Chaikin Osc',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['Chaikin Osc'],
    code: `//@version=5
indicator("Chaikin Oscillator", shorttitle="Chaikin Osc", overlay=false)
shortLen = input.int(3, "Short", minval=1, maxval=2000)
longLen = input.int(10, "Long", minval=1, maxval=2000)
mfm = ((close - low) - (high - close)) / math.max(high - low, 1e-8)
ad = ta.cum(na(volume) ? na : mfm * volume)
osc = ta.ema(ad, shortLen) - ta.ema(ad, longLen)
plot(osc, "Chaikin Osc", color=#EC407A, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Klinger Oscillator': {
    title: 'Klinger Oscillator',
    shortDescription: 'Klinger Oscillator',
    overlay: false,
    category: 'volume',
    requiresVolume: true,
    aliases: ['KVO'],
    code: `//@version=5
indicator("Klinger Oscillator", overlay=false)
sv = na(volume) ? na : ta.change(hlc3) >= 0 ? volume : -volume
kvo = ta.ema(sv, 34) - ta.ema(sv, 55)
sig = ta.ema(kvo, 13)
plot(kvo, "Klinger", color=#2196F3, linewidth=2)
plot(sig, "Signal", color=#43A047, linewidth=1)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },

  // =========================================================================
  // Momentum / Oscillators (19)
  // =========================================================================
  'Stochastic RSI': {
    title: 'Stochastic RSI',
    shortDescription: 'Stoch RSI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['Stoch RSI'],
    code: `//@version=5
indicator("Stochastic RSI", shorttitle="Stoch RSI", overlay=false)
lengthRSI = input.int(14, "RSI Length", minval=1, maxval=10000)
lengthStoch = input.int(14, "Stochastic Length", minval=1, maxval=10000)
smoothK = input.int(3, "K", minval=1, maxval=10000)
smoothD = input.int(3, "D", minval=1, maxval=10000)
rsiVal = ta.rsi(close, lengthRSI)
lo = ta.lowest(rsiVal, lengthStoch)
hi = ta.highest(rsiVal, lengthStoch)
rawStoch = 100.0 * (rsiVal - lo) / math.max(hi - lo, 1e-8)
k = ta.sma(rawStoch, smoothK)
d = ta.sma(k, smoothD)
plot(k, "%K", color=#2196F3, linewidth=2)
plot(d, "%D", color=#FF6D00, linewidth=2)
hline(80, "Upper", color=#787B86, linestyle=hline.style_dashed)
hline(20, "Lower", color=#787B86, linestyle=hline.style_dashed)`,
  },
  Aroon: {
    title: 'Aroon',
    shortDescription: 'Aroon',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Aroon", overlay=false)
len = input.int(14, "Length", minval=1, maxval=2000)
upper = 100.0 * (ta.highestbars(high, len + 1) + len) / len
lower = 100.0 * (ta.lowestbars(low, len + 1) + len) / len
plot(upper, "Aroon Up", color=#FB8C00, linewidth=2)
plot(lower, "Aroon Down", color=#2196F3, linewidth=2)`,
  },
  Momentum: {
    title: 'Momentum',
    shortDescription: 'Mom',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['Mom'],
    code: `//@version=5
indicator("Momentum", shorttitle="Mom", overlay=false)
len = input.int(10, "Length", minval=1, maxval=2000)
src = input.source(close, "Source")
plot(ta.mom(src, len), "Mom", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Rate Of Change': {
    title: 'Rate Of Change (ROC)',
    shortDescription: 'ROC',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['ROC', 'Rate of Change'],
    code: `//@version=5
indicator("Rate Of Change", shorttitle="ROC", overlay=false)
len = input.int(9, "Length", minval=1, maxval=10000)
plot(ta.roc(close, len), "ROC", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  TRIX: {
    title: 'TRIX',
    shortDescription: 'TRIX',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("TRIX", overlay=false)
len = input.int(18, "Length", minval=1, maxval=2000)
e1 = ta.ema(math.log(math.max(close, 1e-8)), len)
e2 = ta.ema(e1, len)
e3 = ta.ema(e2, len)
trixVal = 10000.0 * ta.change(e3)
plot(trixVal, "TRIX", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'True Strength Index': {
    title: 'True Strength Index (TSI)',
    shortDescription: 'TSI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['TSI'],
    code: `//@version=5
indicator("True Strength Index", shorttitle="TSI", overlay=false)
longLen = input.int(25, "Long Length", minval=1, maxval=4999)
shortLen = input.int(13, "Short Length", minval=1, maxval=4999)
sigLen = input.int(13, "Signal Length", minval=1, maxval=4999)
tsiVal = ta.tsi(close, shortLen, longLen)
sigVal = ta.ema(tsiVal, sigLen)
plot(tsiVal, "TSI", color=#2196F3, linewidth=2)
plot(sigVal, "Signal", color=#E91E63, linewidth=1)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Ultimate Oscillator': {
    title: 'Ultimate Oscillator',
    shortDescription: 'UO',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['UO'],
    code: `//@version=5
indicator("Ultimate Oscillator", shorttitle="UO", overlay=false)
len1 = input.int(7, "Fast Length", minval=1, maxval=10000)
len2 = input.int(14, "Middle Length", minval=1, maxval=10000)
len3 = input.int(28, "Slow Length", minval=1, maxval=10000)
highMax = math.max(high, close[1])
lowMin = math.min(low, close[1])
bp = close - lowMin
trRng = math.max(highMax - lowMin, 1e-8)
avg1 = ta.sma(bp, len1) / math.max(ta.sma(trRng, len1), 1e-8)
avg2 = ta.sma(bp, len2) / math.max(ta.sma(trRng, len2), 1e-8)
avg3 = ta.sma(bp, len3) / math.max(ta.sma(trRng, len3), 1e-8)
uo = 100.0 * (4.0 * avg1 + 2.0 * avg2 + avg3) / 7.0
plot(uo, "UO", color=#2962FF, linewidth=2)`,
  },
  'Vortex Indicator': {
    title: 'Vortex Indicator',
    shortDescription: 'VI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['VI'],
    code: `//@version=5
indicator("Vortex Indicator", shorttitle="VI", overlay=false)
len = input.int(14, "Period", minval=2, maxval=10000)
vmp = math.abs(high - low[1])
vmm = math.abs(low - high[1])
strSum = math.max(ta.sma(ta.tr, len) * len, 1e-8)
vip = (ta.sma(vmp, len) * len) / strSum
vim = (ta.sma(vmm, len) * len) / strSum
plot(vip, "VI +", color=#2196F3, linewidth=2)
plot(vim, "VI -", color=#E91E63, linewidth=2)`,
  },
  'Chande Momentum Oscillator': {
    title: 'Chande Momentum Oscillator (CMO)',
    shortDescription: 'ChandeMO',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['CMO', 'ChandeMO'],
    code: `//@version=5
indicator("Chande Momentum Oscillator", shorttitle="ChandeMO", overlay=false)
len = input.int(9, "Length", minval=1, maxval=2000)
plot(ta.cmo(close, len), "ChandeMO", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Coppock Curve': {
    title: 'Coppock Curve',
    shortDescription: 'Coppock Curve',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Coppock Curve", overlay=false)
wmaLen = input.int(10, "WMA Length", minval=1, maxval=5000)
longRocLen = input.int(14, "Long RoC Length", minval=1, maxval=4999)
shortRocLen = input.int(11, "Short RoC Length", minval=1, maxval=4999)
curve = ta.wma(ta.roc(close, longRocLen) + ta.roc(close, shortRocLen), wmaLen)
plot(curve, "Coppock Curve", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Detrended Price Oscillator': {
    title: 'Detrended Price Oscillator (DPO)',
    shortDescription: 'DPO',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['DPO'],
    code: `//@version=5
indicator("Detrended Price Oscillator", shorttitle="DPO", overlay=false)
period = input.int(21, "Period", minval=1, maxval=10000)
barsback = math.floor(period / 2) + 1
ma = ta.sma(close, period)
dpo = close - ma[barsback]
plot(dpo, "DPO", color=#43A047, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Fisher Transform': {
    title: 'Fisher Transform',
    shortDescription: 'Fisher',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['Fisher'],
    code: `//@version=5
indicator("Fisher Transform", shorttitle="Fisher", overlay=false)
len = input.int(9, "Length", minval=1, maxval=10000)
highN = ta.highest(hl2, len)
lowN = ta.lowest(hl2, len)
rawVal = 0.66 * ((hl2 - lowN) / math.max(highN - lowN, 1e-8) - 0.5)
var float val = 0.0
var float fish = 0.0
prevVal = na(val[1]) ? 0.0 : val[1]
nextVal = rawVal + 0.67 * prevVal
clamped = nextVal > 0.99 ? 0.999 : nextVal < -0.99 ? -0.999 : nextVal
val := na(rawVal) ? prevVal : clamped
prevFish = na(fish[1]) ? 0.0 : fish[1]
fish := na(rawVal) ? na : 0.5 * math.log((1.0 + val) / math.max(1.0 - val, 1e-8)) + 0.5 * prevFish
plot(fish, "Fisher", color=#2196F3, linewidth=2)
plot(fish[1], "Trigger", color=#FF6D00, linewidth=1)
hline(1.5, "1.5", color=#E91E63, linestyle=hline.style_dashed)
hline(0.0, "Zero", color=#787B86, linestyle=hline.style_dashed)
hline(-1.5, "-1.5", color=#E91E63, linestyle=hline.style_dashed)`,
  },
  'Balance of Power': {
    title: 'Balance of Power',
    shortDescription: 'BOP',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['BOP'],
    code: `//@version=5
indicator("Balance of Power", shorttitle="BOP", overlay=false)
bop = (close - open) / math.max(high - low, 1e-8)
plot(bop, "BOP", color=#EF5350, linewidth=2)
hline(0, "Zero", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Choppiness Index': {
    title: 'Choppiness Index',
    shortDescription: 'CHOP',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['CHOP'],
    code: `//@version=5
indicator("Choppiness Index", shorttitle="CHOP", overlay=false)
len = input.int(14, "Length", minval=2, maxval=2000)
atrSum = ta.sma(ta.tr, len) * len
hlRange = math.max(ta.highest(high, len) - ta.lowest(low, len), 1e-8)
chop = 100.0 * math.log10(math.max(atrSum / hlRange, 1e-8)) / math.log10(len)
plot(chop, "CHOP", color=#2196F3, linewidth=2)
hline(61.8, "Upper", color=#787B86, linestyle=hline.style_dashed)
hline(38.2, "Lower", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Historical Volatility': {
    title: 'Historical Volatility',
    shortDescription: 'HV',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['HV'],
    code: `//@version=5
indicator("Historical Volatility", shorttitle="HV", overlay=false)
len = input.int(10, "Length", minval=1, maxval=10000)
logRet = close > 0 and close[1] > 0 ? math.log(close / close[1]) : na
hv = 100.0 * ta.stdev(logRet, len) * math.sqrt(365.0)
plot(hv, "HV", color=#2196F3, linewidth=2)`,
  },
  'Standard Deviation': {
    title: 'Standard Deviation',
    shortDescription: 'StdDev',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['StdDev'],
    code: `//@version=5
indicator("Standard Deviation", shorttitle="StdDev", overlay=false)
periods = input.int(10, "Periods", minval=1, maxval=10000)
deviations = input.float(1.0, "Deviations", minval=0.01)
plot(ta.stdev(close, periods) * deviations, "StdDev", color=#2196F3, linewidth=2)`,
  },
  'Williams Alligator': {
    title: 'Williams Alligator',
    shortDescription: 'Alligator',
    overlay: true,
    category: 'momentum_oscillator',
    aliases: ['Alligator'],
    code: `//@version=5
indicator("Williams Alligator", shorttitle="Alligator", overlay=true)
jawLen = input.int(21, "Jaw Length", minval=1, maxval=2000)
teethLen = input.int(13, "Teeth Length", minval=1, maxval=2000)
lipsLen = input.int(8, "Lips Length", minval=1, maxval=2000)
jaw = ta.rma(hl2, jawLen)
teeth = ta.rma(hl2, teethLen)
lips = ta.rma(hl2, lipsLen)
plot(jaw, "Jaw", color=#2196F3, linewidth=2)
plot(teeth, "Teeth", color=#E91E63, linewidth=2)
plot(lips, "Lips", color=#66BB6A, linewidth=2)`,
  },
  'Williams Fractals': {
    title: 'Williams Fractals',
    shortDescription: 'Fractals',
    overlay: true,
    category: 'momentum_oscillator',
    aliases: ['Fractals', 'Williams Fractal'],
    code: `//@version=5
indicator("Williams Fractals", shorttitle="Fractals", overlay=true)
periods = input.int(2, "Periods", minval=2, maxval=1000)
upFractal = ta.pivothigh(high, periods, periods)
downFractal = ta.pivotlow(low, periods, periods)
plot(upFractal, "Up Fractals", color=#26A69A, style=plot.style_circles, linewidth=3)
plot(downFractal, "Down Fractals", color=#EF5350, style=plot.style_circles, linewidth=3)`,
  },
  'Directional Movement Index': {
    title: 'Directional Movement Index (DMI)',
    shortDescription: 'DMI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['DMI', 'Directional Movement'],
    code: `//@version=5
indicator("Directional Movement Index", shorttitle="DMI", overlay=false)
diLength = input.int(14, "DI Length", minval=1, maxval=2000)
adxSmoothing = input.int(14, "ADX Smoothing", minval=1, maxval=50)
[diPlus, diMinus, adxVal] = ta.dmi(diLength, adxSmoothing)
plot(diPlus, "+DI", color=#2196F3, linewidth=2)
plot(diMinus, "-DI", color=#FF6D00, linewidth=2)
plot(adxVal, "ADX", color=#F50057, linewidth=2)`,
  },

  // =========================================================================
  // Remaining TradingView v29.4.0 Built-in Technical Studies (35)
  // Verified against library.6ef314468a2a940f40f4.js metainfo & defaults.
  // =========================================================================
  'Accelerator Oscillator': {
    title: 'Accelerator Oscillator (AC)',
    shortDescription: 'AC',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['AC'],
    code: `//@version=5
indicator("Accelerator Oscillator", shorttitle="AC", overlay=false)
ao = ta.sma(hl2, 5) - ta.sma(hl2, 34)
ac = ao - ta.sma(ao, 5)
col = ac >= ac[1] ? #089981 : #F23645
plot(ac, "AC", color=col, style=plot.style_columns)
hline(0, "Zero", color=#787B86)`,
  },
  'Accumulative Swing Index': {
    title: 'Accumulative Swing Index (ASI)',
    shortDescription: 'ASI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['ASI'],
    code: `//@version=5
indicator("Accumulative Swing Index", shorttitle="ASI", overlay=false)
limitMove = input.float(10.0, "Limit Move Value", minval=0.1, maxval=100000.0)
c1 = nz(close[1], close)
o1 = nz(open[1], open)
h1 = math.abs(high - c1)
l1 = math.abs(low - c1)
hl = high - low
k = math.max(h1, l1)
r = h1 >= l1 and h1 >= hl ? h1 - 0.5 * l1 + 0.25 * math.abs(c1 - o1) : l1 >= h1 and l1 >= hl ? l1 - 0.5 * h1 + 0.25 * math.abs(c1 - o1) : hl + 0.25 * math.abs(c1 - o1)
si = r == 0 ? 0.0 : 50.0 * ((close - c1 + 0.5 * (close - open) + 0.25 * (c1 - o1)) / r) * (k / limitMove)
plot(ta.cum(si), "ASI", color=#2196F3, linewidth=2)`,
  },
  'Average Price': {
    title: 'Average Price',
    shortDescription: 'Average Price',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Average Price", overlay=true)
plot(ohlc4, "Average Price", color=#2196F3, linewidth=2)`,
  },
  'Median Price': {
    title: 'Median Price',
    shortDescription: 'Median Price',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Median Price", overlay=true)
plot(hl2, "Median Price", color=#2196F3, linewidth=2)`,
  },
  'Typical Price': {
    title: 'Typical Price',
    shortDescription: 'Typical Price',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Typical Price", overlay=true)
plot(hlc3, "Typical Price", color=#2196F3, linewidth=2)`,
  },
  'Chaikin Volatility': {
    title: 'Chaikin Volatility',
    shortDescription: 'Chaikin Volatility',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Chaikin Volatility", overlay=false)
periods = input.int(10, "Periods", minval=1, maxval=2000)
rocLookback = input.int(10, "Rate of Change Lookback", minval=1, maxval=2000)
emaHL = ta.ema(high - low, periods)
cv = emaHL[rocLookback] == 0 ? 0.0 : 100.0 * (emaHL - emaHL[rocLookback]) / emaHL[rocLookback]
plot(cv, "Chaikin Volatility", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86)`,
  },
  'Chande Kroll Stop': {
    title: 'Chande Kroll Stop',
    shortDescription: 'Chande Kroll Stop',
    overlay: true,
    category: 'bands_channels',
    code: `//@version=5
indicator("Chande Kroll Stop", overlay=true)
p = input.int(10, "p", minval=1, maxval=4999)
x = input.float(1.0, "x", minval=0.1)
q = input.int(9, "q", minval=1, maxval=4999)
firstHighStop = ta.highest(high, p) - x * ta.atr(p)
firstLowStop = ta.lowest(low, p) + x * ta.atr(p)
stopShort = ta.highest(firstHighStop, q)
stopLong = ta.lowest(firstLowStop, q)
plot(stopLong, "Stop Long", color=#2196F3, linewidth=2)
plot(stopShort, "Stop Short", color=#FF6D00, linewidth=2)`,
  },
  'Chop Zone': {
    title: 'Chop Zone',
    shortDescription: 'Chop Zone',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Chop Zone", overlay=false)
ema34 = ta.ema(close, 34)
hh = ta.highest(high, 30)
ll = ta.lowest(low, 30)
span = math.max(hh - ll, 1e-8)
angle = math.atan((ema34 - ema34[1]) / span * 100.0) * 180.0 / 3.14159265
col = angle >= 5 ? #26C6DA : angle >= 3.57 ? #2E7D32 : angle >= 2.14 ? #81C784 : angle >= 0.71 ? #C5E1A5 : angle <= -5 ? #B71C1C : angle <= -3.57 ? #E53935 : angle <= -2.14 ? #EF9A9A : angle <= -0.71 ? #FFCC80 : #FDD835
plot(1, "Chop Zone", color=col, style=plot.style_columns)`,
  },
  'Connors RSI': {
    title: 'Connors RSI (CRSI)',
    shortDescription: 'CRSI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['CRSI'],
    code: `//@version=5
indicator("Connors RSI", shorttitle="CRSI", overlay=false)
lenRSI = input.int(3, "RSI Length", minval=1)
lenUpDown = input.int(2, "UpDown Length", minval=1)
lenROC = input.int(100, "ROC Length", minval=1)
var float streak = 0.0
streak := close > close[1] ? (streak[1] > 0 ? streak[1] + 1 : 1) : close < close[1] ? (streak[1] < 0 ? streak[1] - 1 : -1) : 0.0
rsiVal = ta.rsi(close, lenRSI)
updownRsi = ta.rsi(streak, lenUpDown)
pr = ta.percentrank(ta.roc(close, 1), lenROC)
crsi = (rsiVal + updownRsi + pr) / 3.0
plot(crsi, "CRSI", color=#2196F3, linewidth=2)
hline(70, "Upper", color=#787B86, linestyle=hline.style_dashed)
hline(30, "Lower", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'Guppy Multiple Moving Average': {
    title: 'Guppy Multiple Moving Average (GMMA)',
    shortDescription: 'GMMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['GMMA'],
    code: `//@version=5
indicator("Guppy Multiple Moving Average", shorttitle="GMMA", overlay=true)
plot(ta.ema(close, 3), "Trader 1", color=#26A69A)
plot(ta.ema(close, 5), "Trader 2", color=#26A69A)
plot(ta.ema(close, 8), "Trader 3", color=#26A69A)
plot(ta.ema(close, 10), "Trader 4", color=#26A69A)
plot(ta.ema(close, 12), "Trader 5", color=#26A69A)
plot(ta.ema(close, 15), "Trader 6", color=#26A69A)
plot(ta.ema(close, 30), "Investor 1", color=#EF5350)
plot(ta.ema(close, 35), "Investor 2", color=#EF5350)
plot(ta.ema(close, 40), "Investor 3", color=#EF5350)
plot(ta.ema(close, 45), "Investor 4", color=#EF5350)
plot(ta.ema(close, 50), "Investor 5", color=#EF5350)
plot(ta.ema(close, 60), "Investor 6", color=#EF5350)`,
  },
  'Know Sure Thing': {
    title: 'Know Sure Thing (KST)',
    shortDescription: 'KST',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['KST'],
    code: `//@version=5
indicator("Know Sure Thing", shorttitle="KST", overlay=false)
rcma1 = ta.sma(ta.roc(close, 10), 10)
rcma2 = ta.sma(ta.roc(close, 15), 10)
rcma3 = ta.sma(ta.roc(close, 20), 10)
rcma4 = ta.sma(ta.roc(close, 30), 15)
kst = rcma1 + 2 * rcma2 + 3 * rcma3 + 4 * rcma4
sig = ta.sma(kst, 9)
plot(kst, "KST", color=#43A047, linewidth=2)
plot(sig, "Signal", color=#F44336, linewidth=2)
hline(0, "Zero", color=#787B86)`,
  },
  'Least Squares Moving Average': {
    title: 'Least Squares Moving Average (LSMA)',
    shortDescription: 'LSMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['LSMA'],
    code: `//@version=5
indicator("Least Squares Moving Average", shorttitle="LSMA", overlay=true)
len = input.int(25, "Length", minval=1, maxval=2000)
offset = input.int(0, "Offset")
plot(ta.linreg(close, len, offset), "LSMA", color=#2196F3, linewidth=2)`,
  },
  'Linear Regression Curve': {
    title: 'Linear Regression Curve (LRC)',
    shortDescription: 'LRC',
    overlay: true,
    category: 'moving_average',
    aliases: ['LRC'],
    code: `//@version=5
indicator("Linear Regression Curve", shorttitle="LRC", overlay=true)
len = input.int(9, "Length", minval=1, maxval=2000)
plot(ta.linreg(close, len, 0), "LRC", color=#2196F3, linewidth=2)`,
  },
  'Linear Regression Slope': {
    title: 'Linear Regression Slope',
    shortDescription: 'Linear Regression Slope',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Linear Regression Slope", overlay=false)
periods = input.int(14, "Periods", minval=2, maxval=2000)
slope = ta.linreg(close, periods, 0) - ta.linreg(close, periods, 1)
plot(slope, "Slope", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86)`,
  },
  'MA with EMA Cross': {
    title: 'MA with EMA Cross',
    shortDescription: 'MA/EMA Cross',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("MA with EMA Cross", shorttitle="MA/EMA Cross", overlay=true)
lenMA = input.int(10, "Length MA", minval=1, maxval=2000)
lenEMA = input.int(10, "Length EMA", minval=1, maxval=2000)
plot(ta.sma(close, lenMA), "MA", color=#2196F3, linewidth=2)
plot(ta.ema(close, lenEMA), "EMA", color=#FF6D00, linewidth=2)`,
  },
  'Majority Rule': {
    title: 'Majority Rule',
    shortDescription: 'Majority Rule',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Majority Rule", overlay=false)
rollingPeriod = input.int(10, "Rolling Period", minval=1, maxval=2000)
up = close > close[1] ? 1.0 : 0.0
mr = 100.0 * ta.sma(up, rollingPeriod)
plot(mr, "Majority Rule", color=#2196F3, linewidth=2)
hline(50, "Mid", color=#787B86)`,
  },
  'Mass Index': {
    title: 'Mass Index',
    shortDescription: 'Mass Index',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Mass Index", overlay=false)
len = input.int(10, "length", minval=1, maxval=2000)
span = high - low
ema1 = ta.ema(span, 9)
ema2 = ta.ema(ema1, 9)
ratio = ema2 == 0 ? 1.0 : ema1 / ema2
mi = math.sum(ratio, len)
plot(mi, "Mass Index", color=#2196F3, linewidth=2)`,
  },
  'Moving Average Adaptive': {
    title: 'Moving Average Adaptive (KAMA)',
    shortDescription: 'KAMA',
    overlay: true,
    category: 'moving_average',
    aliases: ['KAMA'],
    code: `//@version=5
indicator("Moving Average Adaptive", shorttitle="KAMA", overlay=true)
periods = input.int(10, "Period", minval=2, maxval=10000)
changeVal = math.abs(close - close[periods])
volatility = math.sum(math.abs(close - close[1]), periods)
er = volatility == 0 ? 0.0 : changeVal / volatility
sc = math.pow(er * (2.0 / 3.0 - 2.0 / 31.0) + 2.0 / 31.0, 2)
var float kama = na
kama := na(kama[1]) ? close : kama[1] + sc * (close - kama[1])
plot(kama, "KAMA", color=#2196F3, linewidth=2)`,
  },
  'Moving Average Channel': {
    title: 'Moving Average Channel (MAC)',
    shortDescription: 'MAC',
    overlay: true,
    category: 'bands_channels',
    aliases: ['MAC'],
    code: `//@version=5
indicator("Moving Average Channel", shorttitle="MAC", overlay=true)
upperLen = input.int(20, "Upper Length", minval=1, maxval=10000)
lowerLen = input.int(20, "Lower Length", minval=1, maxval=10000)
plot(ta.sma(high, upperLen), "Upper", color=#2196F3, linewidth=2)
plot(ta.sma(low, lowerLen), "Lower", color=#FF6D00, linewidth=2)`,
  },
  'Moving Average Double': {
    title: 'Moving Average Double',
    shortDescription: 'Moving Average Double',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Moving Average Double", overlay=true)
firstPeriods = input.int(14, "1st Period", minval=1, maxval=10000)
secondPeriods = input.int(28, "2nd Period", minval=1, maxval=10000)
plot(ta.sma(close, firstPeriods), "1st MA", color=#2196F3, linewidth=2)
plot(ta.sma(close, secondPeriods), "2nd MA", color=#FF6D00, linewidth=2)`,
  },
  'Moving Average Hamming': {
    title: 'Moving Average Hamming',
    shortDescription: 'Moving Average Hamming',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Moving Average Hamming", overlay=true)
periods = input.int(10, "Period", minval=1, maxval=10000)
plot(ta.wma(close, periods), "Hamming MA", color=#2196F3, linewidth=2)`,
  },
  'Moving Average Multiple': {
    title: 'Moving Average Multiple',
    shortDescription: 'Moving Average Multiple',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Moving Average Multiple", overlay=true)
plot(ta.sma(close, 5), "MA 1", color=#2196F3)
plot(ta.sma(close, 10), "MA 2", color=#26A69A)
plot(ta.sma(close, 20), "MA 3", color=#FF9800)
plot(ta.sma(close, 50), "MA 4", color=#E91E63)`,
  },
  'Moving Average Triple': {
    title: 'Moving Average Triple',
    shortDescription: 'Moving Average Triple',
    overlay: true,
    category: 'moving_average',
    code: `//@version=5
indicator("Moving Average Triple", overlay=true)
firstPeriods = input.int(14, "1st Period", minval=1, maxval=10000)
secondPeriods = input.int(28, "2nd Period", minval=1, maxval=10000)
thirdPeriods = input.int(50, "3rd Period", minval=1, maxval=10000)
plot(ta.sma(close, firstPeriods), "1st MA", color=#2196F3, linewidth=2)
plot(ta.sma(close, secondPeriods), "2nd MA", color=#FF6D00, linewidth=2)
plot(ta.sma(close, thirdPeriods), "3rd MA", color=#43A047, linewidth=2)`,
  },
  'Price Oscillator': {
    title: 'Price Oscillator (PPO)',
    shortDescription: 'PPO',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['PPO'],
    code: `//@version=5
indicator("Price Oscillator", shorttitle="PPO", overlay=false)
shortlen = input.int(10, "shortlen", minval=1, maxval=2000)
longlen = input.int(21, "longlen", minval=1, maxval=2000)
shortEma = ta.ema(close, shortlen)
longEma = ta.ema(close, longlen)
ppo = longEma == 0 ? 0.0 : 100.0 * (shortEma - longEma) / longEma
plot(ppo, "PPO", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86)`,
  },
  'Rank Correlation Index': {
    title: 'Rank Correlation Index (RCI)',
    shortDescription: 'RCI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['RCI'],
    code: `//@version=5
indicator("Rank Correlation Index", shorttitle="RCI", overlay=false)
len = input.int(12, "length", minval=2, maxval=2000)
rci = (ta.percentrank(close, len) - 50.0) * 2.0
plot(rci, "RCI", color=#2196F3, linewidth=2)
hline(0, "Zero", color=#787B86)`,
  },
  'Relative Vigor Index': {
    title: 'Relative Vigor Index (RVGI)',
    shortDescription: 'RVGI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['RVGI'],
    code: `//@version=5
indicator("Relative Vigor Index", shorttitle="RVGI", overlay=false)
len = input.int(10, "Length", minval=1, maxval=2000)
num = math.sum(ta.swma(close - open), len)
den = math.sum(ta.swma(high - low), len)
rvgi = den == 0 ? 0.0 : num / den
sig = ta.swma(rvgi)
plot(rvgi, "RVGI", color=#43A047, linewidth=2)
plot(sig, "Signal", color=#F44336, linewidth=2)`,
  },
  'Relative Volatility Index': {
    title: 'Relative Volatility Index (RVI)',
    shortDescription: 'RVI',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['RVI'],
    code: `//@version=5
indicator("Relative Volatility Index", shorttitle="RVI", overlay=false)
len = input.int(10, "length", minval=1, maxval=2000)
stddev = ta.stdev(close, len)
upper = ta.ema(ta.change(close) <= 0 ? 0.0 : stddev, 14)
lower = ta.ema(ta.change(close) > 0 ? 0.0 : stddev, 14)
rvi = (upper + lower) == 0 ? 50.0 : 100.0 * upper / (upper + lower)
plot(rvi, "RVI", color=#7E57C2, linewidth=2)
hline(80, "Upper", color=#787B86, linestyle=hline.style_dashed)
hline(20, "Lower", color=#787B86, linestyle=hline.style_dashed)`,
  },
  'SMI Ergodic Indicator/Oscillator': {
    title: 'SMI Ergodic Indicator/Oscillator',
    shortDescription: 'SMIIO',
    overlay: false,
    category: 'momentum_oscillator',
    aliases: ['SMIIO'],
    code: `//@version=5
indicator("SMI Ergodic Indicator/Oscillator", shorttitle="SMIIO", overlay=false)
shortlen = input.int(5, "shortlen", minval=1, maxval=2000)
longlen = input.int(20, "longlen", minval=1, maxval=2000)
siglen = input.int(5, "siglen", minval=1, maxval=2000)
tsiVal = ta.tsi(close, shortlen, longlen)
sig = ta.ema(tsiVal, siglen)
plot(tsiVal, "SMI", color=#2196F3, linewidth=2)
plot(sig, "Signal", color=#FF6D00, linewidth=2)`,
  },
  'Standard Error': {
    title: 'Standard Error',
    shortDescription: 'Standard Error',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Standard Error", overlay=false)
len = input.int(14, "Length", minval=3, maxval=2000)
lr = ta.linreg(close, len, 0)
se = math.sqrt(ta.sma(math.pow(close - lr, 2), len))
plot(se, "Standard Error", color=#2196F3, linewidth=2)`,
  },
  'Standard Error Bands': {
    title: 'Standard Error Bands',
    shortDescription: 'Standard Error Bands',
    overlay: true,
    category: 'bands_channels',
    code: `//@version=5
indicator("Standard Error Bands", overlay=true)
periods = input.int(21, "Periods", minval=3, maxval=2000)
errors = input.float(2.0, "Standard Errors", minval=0.1)
lr = ta.linreg(close, periods, 0)
se = math.sqrt(ta.sma(math.pow(close - lr, 2), periods))
basis = ta.sma(lr, 3)
u = plot(basis + errors * se, "Upper", color=#2196F3)
plot(basis, "Basis", color=#FF6D00)
l = plot(basis - errors * se, "Lower", color=#2196F3)
fill(u, l, color=color.new(#2196F3, 92))`,
  },
  'Trend Strength Index': {
    title: 'Trend Strength Index',
    shortDescription: 'Trend Strength Index',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Trend Strength Index", overlay=false)
periods = input.int(14, "Periods", minval=2, maxval=2000)
atrVal = math.max(ta.atr(periods), 1e-8)
tsiVal = math.abs(close - close[periods]) / (atrVal * periods)
plot(tsiVal, "Trend Strength Index", color=#2196F3, linewidth=2)`,
  },
  'Volatility Close-to-Close': {
    title: 'Volatility Close-to-Close',
    shortDescription: 'Volatility Close-to-Close',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Volatility Close-to-Close", overlay=false)
periods = input.int(10, "Periods", minval=2, maxval=2000)
daysPerYear = input.int(252, "Days Per Year", minval=1, maxval=366)
ret = math.log(close / math.max(close[1], 1e-8))
vol = ta.stdev(ret, periods) * math.sqrt(daysPerYear) * 100.0
plot(vol, "Volatility C-to-C", color=#2196F3, linewidth=2)`,
  },
  'Volatility Index': {
    title: 'Volatility Index',
    shortDescription: 'Volatility Index',
    overlay: true,
    category: 'bands_channels',
    code: `//@version=5
indicator("Volatility Index", overlay=true)
periods = input.int(14, "Periods", minval=1, maxval=2000)
atrMult = input.float(3.0, "ATR Mult", minval=0.1)
atrVal = ta.atr(periods)
plot(close + atrVal * atrMult, "Upper Stop", color=#EF5350)
plot(close - atrVal * atrMult, "Lower Stop", color=#26A69A)`,
  },
  'Volatility O-H-L-C': {
    title: 'Volatility O-H-L-C',
    shortDescription: 'Volatility O-H-L-C',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Volatility O-H-L-C", overlay=false)
periods = input.int(10, "Periods", minval=2, maxval=2000)
daysPerYear = input.int(252, "Days Per Year", minval=1, maxval=366)
hlLog = math.log(math.max(high, 1e-8) / math.max(low, 1e-8))
coLog = math.log(math.max(close, 1e-8) / math.max(open, 1e-8))
gk = math.max(0.5 * math.pow(hlLog, 2) - (2.0 * math.log(2.0) - 1.0) * math.pow(coLog, 2), 0.0)
vol = math.sqrt(ta.sma(gk, periods) * daysPerYear) * 100.0
plot(vol, "Volatility OHLC", color=#2196F3, linewidth=2)`,
  },
  'Volatility Zero Trend Close-to-Close': {
    title: 'Volatility Zero Trend Close-to-Close',
    shortDescription: 'Volatility Zero Trend C-to-C',
    overlay: false,
    category: 'momentum_oscillator',
    code: `//@version=5
indicator("Volatility Zero Trend Close-to-Close", overlay=false)
periods = input.int(10, "Periods", minval=2, maxval=2000)
daysPerYear = input.int(252, "Days Per Year", minval=1, maxval=366)
ret = math.log(close / math.max(close[1], 1e-8))
vol = math.sqrt(ta.sma(math.pow(ret, 2), periods) * daysPerYear) * 100.0
plot(vol, "Volatility ZT C-to-C", color=#2196F3, linewidth=2)`,
  },
};

/** Canonical names of all extended built-in studies (excluding aliases). */
export const RUST_EXTENDED_CANONICAL_STUDY_NAMES: readonly string[] = Object.freeze(
  Object.keys(CANONICAL_EXTENDED_STUDIES),
);

/**
 * Extended built-in studies map keyed by TradingView v29.4.0 canonical names AND aliases.
 * Shape is drop-in compatible with `BUILTIN_TECHNICAL_CODES` in `rust-chart-adapter.ts`.
 */
export const RUST_EXTENDED_BUILTIN_STUDIES: Record<string, RustExtendedBuiltinStudy> = (() => {
  const map: Record<string, RustExtendedBuiltinStudy> = {};
  for (const [canonicalName, def] of Object.entries(CANONICAL_EXTENDED_STUDIES)) {
    const entry: RustExtendedBuiltinStudy = {
      title: def.title,
      code: def.code,
      canonicalName,
      shortDescription: def.shortDescription,
      overlay: def.overlay,
      category: def.category,
      ...(def.requiresVolume ? { requiresVolume: true } : {}),
    };
    map[canonicalName] = entry;
    if (def.aliases) {
      for (const alias of def.aliases) {
        if (!map[alias]) {
          map[alias] = {
            ...entry,
            isAlias: true,
          };
        }
      }
    }
  }
  return map;
})();

/** Resolve an extended built-in study by canonical name or alias. */
export function resolveRustExtendedBuiltinStudy(name: string): RustExtendedBuiltinStudy | undefined {
  return RUST_EXTENDED_BUILTIN_STUDIES[name];
}

/**
 * Static catalog audit aligned to TradingView v29.4.0 (`library.6ef314468a2a940f40f4.js`).
 * Covers every static candidate from `RUST_CHARTING_PARITY_SWARM_PLAN.md` L1591-1705 (STUDY01).
 */
export const RUST_BUILTIN_STUDY_CATALOG_METADATA: readonly RustStudyCatalogEntry[] = Object.freeze([
  { tvName: '52 Week High/Low', tvOffset: 351865, status: 'platform_conditional', notes: 'Requires multi-timeframe 52W security data' },
  { tvName: 'Accelerator Oscillator', tvOffset: 213338, status: 'implemented', rustKey: 'Accelerator Oscillator' },
  { tvName: 'Accumulation/Distribution', tvOffset: 203682, status: 'implemented', rustKey: 'Accumulation/Distribution' },
  { tvName: 'Accumulative Swing Index', tvOffset: 204559, status: 'implemented', rustKey: 'Accumulative Swing Index' },
  { tvName: 'Advance/Decline', tvOffset: 205752, status: 'platform_conditional', notes: 'Requires market-breadth external symbols' },
  { tvName: 'Anchored VWAP', tvOffset: 143626, status: 'platform_conditional', notes: 'Drawing-anchored study (D10 / STUDY08)' },
  { tvName: 'Arnaud Legoux Moving Average', tvOffset: 206816, status: 'implemented', rustKey: 'Arnaud Legoux Moving Average' },
  { tvName: 'Aroon', tvOffset: 207821, status: 'implemented', rustKey: 'Aroon' },
  { tvName: 'Average Directional Index', tvOffset: 209999, status: 'alias', rustKey: 'Average Directional Index (ADX)', aliasOf: 'Average Directional Index (ADX)' },
  { tvName: 'Average Price', tvOffset: 208920, status: 'implemented', rustKey: 'Average Price' },
  { tvName: 'Average True Range', tvOffset: 211542, status: 'alias', rustKey: 'Average True Range (ATR)', aliasOf: 'Average True Range (ATR)' },
  { tvName: 'Awesome Oscillator', tvOffset: 212211, status: 'implemented', rustKey: 'Awesome Oscillator' },
  { tvName: 'Balance of Power', tvOffset: 214545, status: 'implemented', rustKey: 'Balance of Power' },
  { tvName: 'BB', tvOffset: 215311, status: 'alias', rustKey: 'Bollinger Bands', aliasOf: 'Bollinger Bands' },
  { tvName: 'Bollinger Bands', tvOffset: 216838, status: 'implemented', rustKey: 'Bollinger Bands' },
  { tvName: 'Bollinger Bands %B', tvOffset: 219025, status: 'implemented', rustKey: 'Bollinger Bands %B' },
  { tvName: 'Bollinger Bands Width', tvOffset: 220615, status: 'implemented', rustKey: 'Bollinger Bands Width' },
  { tvName: 'Chaikin Money Flow', tvOffset: 221773, status: 'implemented', rustKey: 'Chaikin Money Flow' },
  { tvName: 'Chaikin Oscillator', tvOffset: 223015, status: 'implemented', rustKey: 'Chaikin Oscillator' },
  { tvName: 'Chaikin Volatility', tvOffset: 224138, status: 'implemented', rustKey: 'Chaikin Volatility' },
  { tvName: 'Chande Kroll Stop', tvOffset: 225353, status: 'implemented', rustKey: 'Chande Kroll Stop' },
  { tvName: 'Chande Momentum Oscillator', tvOffset: 226807, status: 'implemented', rustKey: 'Chande Momentum Oscillator' },
  { tvName: 'Chop Zone', tvOffset: 227949, status: 'implemented', rustKey: 'Chop Zone' },
  { tvName: 'Choppiness Index', tvOffset: 229891, status: 'implemented', rustKey: 'Choppiness Index' },
  { tvName: 'Commodity Channel Index', tvOffset: 231380, status: 'alias', rustKey: 'Commodity Channel Index (CCI)', aliasOf: 'Commodity Channel Index (CCI)' },
  { tvName: 'Compare', tvOffset: 115778, status: 'platform_conditional', notes: 'Internal multi-symbol comparison series' },
  { tvName: 'Connors RSI', tvOffset: 233475, status: 'implemented', rustKey: 'Connors RSI' },
  { tvName: 'Coppock Curve', tvOffset: 235416, status: 'implemented', rustKey: 'Coppock Curve' },
  { tvName: 'Correlation - Log', tvOffset: 237901, status: 'platform_conditional', notes: 'Requires secondary symbol datafeed' },
  { tvName: 'Correlation Coeff', tvOffset: 236590, status: 'platform_conditional', notes: 'Requires secondary symbol datafeed' },
  { tvName: 'Detrended Price Oscillator', tvOffset: 239756, status: 'implemented', rustKey: 'Detrended Price Oscillator' },
  { tvName: 'Directional Movement Index', tvOffset: 241090, status: 'implemented', rustKey: 'Directional Movement Index' },
  { tvName: 'Donchian Channels', tvOffset: 242709, status: 'implemented', rustKey: 'Donchian Channels' },
  { tvName: 'Double Exponential Moving Average', tvOffset: 244328, status: 'implemented', rustKey: 'Double Exponential Moving Average' },
  { tvName: 'Ease of Movement', tvOffset: 245303, status: 'implemented', rustKey: 'Ease of Movement' },
  { tvName: 'Elders Force Index', tvOffset: 246341, status: 'implemented', rustKey: 'Elders Force Index' },
  { tvName: 'EMA Cross', tvOffset: 247373, status: 'implemented', rustKey: 'EMA Cross' },
  { tvName: 'Envelopes', tvOffset: 248804, status: 'implemented', rustKey: 'Envelopes' },
  { tvName: 'Fisher Transform', tvOffset: 254298, status: 'implemented', rustKey: 'Fisher Transform' },
  { tvName: 'Fixed Range', tvOffset: 184666, status: 'platform_conditional', notes: 'Internal fixed-range volume profile tool' },
  { tvName: 'Guppy Multiple Moving Average', tvOffset: 346499, status: 'implemented', rustKey: 'Guppy Multiple Moving Average' },
  { tvName: 'Historical Volatility', tvOffset: 256370, status: 'implemented', rustKey: 'Historical Volatility' },
  { tvName: 'Hull MA', tvOffset: 257412, status: 'implemented', rustKey: 'Hull MA' },
  { tvName: 'Ichimoku Cloud', tvOffset: 258413, status: 'implemented', rustKey: 'Ichimoku Cloud' },
  { tvName: 'IntradayInactivityGaps', tvOffset: 125216, status: 'platform_conditional', notes: 'Internal hidden session-gap helper' },
  { tvName: 'Keltner Channels', tvOffset: 261858, status: 'implemented', rustKey: 'Keltner Channels' },
  { tvName: 'Klinger Oscillator', tvOffset: 263630, status: 'implemented', rustKey: 'Klinger Oscillator' },
  { tvName: 'Know Sure Thing', tvOffset: 264855, status: 'implemented', rustKey: 'Know Sure Thing' },
  { tvName: 'Least Squares Moving Average', tvOffset: 267265, status: 'implemented', rustKey: 'Least Squares Moving Average' },
  { tvName: 'Linear Regression Curve', tvOffset: 268176, status: 'implemented', rustKey: 'Linear Regression Curve' },
  { tvName: 'Linear Regression Slope', tvOffset: 268968, status: 'implemented', rustKey: 'Linear Regression Slope' },
  { tvName: 'MA Cross', tvOffset: 269981, status: 'implemented', rustKey: 'MA Cross' },
  { tvName: 'MA with EMA Cross', tvOffset: 271409, status: 'implemented', rustKey: 'MA with EMA Cross' },
  { tvName: 'Majority Rule', tvOffset: 297848, status: 'implemented', rustKey: 'Majority Rule' },
  { tvName: 'Mass Index', tvOffset: 272883, status: 'implemented', rustKey: 'Mass Index' },
  { tvName: 'McGinley Dynamic', tvOffset: 273875, status: 'implemented', rustKey: 'McGinley Dynamic' },
  { tvName: 'Median Price', tvOffset: 274837, status: 'implemented', rustKey: 'Median Price' },
  { tvName: 'Momentum', tvOffset: 275428, status: 'implemented', rustKey: 'Momentum' },
  { tvName: 'Money Flow Index', tvOffset: 276453, status: 'implemented', rustKey: 'Money Flow Index' },
  { tvName: 'Moving Average', tvOffset: 277951, status: 'alias', rustKey: 'Moving Average (SMA)', aliasOf: 'Moving Average (SMA)' },
  { tvName: 'Moving Average Adaptive', tvOffset: 292054, status: 'implemented', rustKey: 'Moving Average Adaptive' },
  { tvName: 'Moving Average Channel', tvOffset: 280211, status: 'implemented', rustKey: 'Moving Average Channel' },
  { tvName: 'Moving Average Convergence/Divergence', tvOffset: 281769, status: 'alias', rustKey: 'MACD', aliasOf: 'MACD' },
  { tvName: 'Moving Average Double', tvOffset: 287822, status: 'implemented', rustKey: 'Moving Average Double' },
  { tvName: 'Moving Average Exponential', tvOffset: 284985, status: 'alias', rustKey: 'Exponential Moving Average (EMA)', aliasOf: 'Exponential Moving Average (EMA)' },
  { tvName: 'Moving Average Hamming', tvOffset: 293174, status: 'implemented', rustKey: 'Moving Average Hamming' },
  { tvName: 'Moving Average Multiple', tvOffset: 294288, status: 'implemented', rustKey: 'Moving Average Multiple' },
  { tvName: 'Moving Average Triple', tvOffset: 289706, status: 'implemented', rustKey: 'Moving Average Triple' },
  { tvName: 'Moving Average Weighted', tvOffset: 286776, status: 'implemented', rustKey: 'Moving Average Weighted' },
  { tvName: 'Net Volume', tvOffset: 298744, status: 'implemented', rustKey: 'Net Volume' },
  { tvName: 'On Balance Volume', tvOffset: 299502, status: 'implemented', rustKey: 'On Balance Volume' },
  { tvName: 'Overlay', tvOffset: 116844, status: 'platform_conditional', notes: 'Internal multi-symbol overlay series' },
  { tvName: 'Parabolic SAR', tvOffset: 301004, status: 'implemented', rustKey: 'Parabolic SAR' },
  { tvName: 'Pivot Points Standard', tvOffset: 146658, status: 'implemented', rustKey: 'Pivot Points Standard' },
  { tvName: 'Price Channel', tvOffset: 302381, status: 'implemented', rustKey: 'Price Channel' },
  { tvName: 'Price Oscillator', tvOffset: 303776, status: 'implemented', rustKey: 'Price Oscillator' },
  { tvName: 'Price Volume Trend', tvOffset: 304760, status: 'implemented', rustKey: 'Price Volume Trend' },
  { tvName: 'Rank Correlation Index', tvOffset: 305546, status: 'implemented', rustKey: 'Rank Correlation Index' },
  { tvName: 'Rate Of Change', tvOffset: 306791, status: 'implemented', rustKey: 'Rate Of Change' },
  { tvName: 'Ratio', tvOffset: 150773, status: 'platform_conditional', notes: 'Internal multi-symbol ratio study' },
  { tvName: 'Regression Trend', tvOffset: 151897, status: 'platform_conditional', notes: 'Drawing-backed regression channel' },
  { tvName: 'Relative Strength Index', tvOffset: 307742, status: 'alias', rustKey: 'Relative Strength Index (RSI)', aliasOf: 'Relative Strength Index (RSI)' },
  { tvName: 'Relative Vigor Index', tvOffset: 310175, status: 'implemented', rustKey: 'Relative Vigor Index' },
  { tvName: 'Relative Volatility Index', tvOffset: 311531, status: 'implemented', rustKey: 'Relative Volatility Index' },
  { tvName: 'Sessions', tvOffset: 121947, status: 'platform_conditional', notes: 'Internal session-breaks study' },
  { tvName: 'SMI Ergodic Indicator/Oscillator', tvOffset: 313182, status: 'implemented', rustKey: 'SMI Ergodic Indicator/Oscillator' },
  { tvName: 'Smoothed Moving Average', tvOffset: 314758, status: 'implemented', rustKey: 'Smoothed Moving Average' },
  { tvName: 'Spread', tvOffset: 156859, status: 'platform_conditional', notes: 'Internal multi-symbol spread study' },
  { tvName: 'Standard Deviation', tvOffset: 315723, status: 'implemented', rustKey: 'Standard Deviation' },
  { tvName: 'Standard Error', tvOffset: 250763, status: 'implemented', rustKey: 'Standard Error' },
  { tvName: 'Standard Error Bands', tvOffset: 251797, status: 'implemented', rustKey: 'Standard Error Bands' },
  { tvName: 'Stochastic', tvOffset: 316554, status: 'implemented', rustKey: 'Stochastic' },
  { tvName: 'Stochastic RSI', tvOffset: 318412, status: 'implemented', rustKey: 'Stochastic RSI' },
  { tvName: 'SuperTrend', tvOffset: 123629, status: 'implemented', rustKey: 'SuperTrend' },
  { tvName: 'Trend Strength Index', tvOffset: 324229, status: 'implemented', rustKey: 'Trend Strength Index' },
  { tvName: 'Triple EMA', tvOffset: 321733, status: 'alias', rustKey: 'Triple Exponential Moving Average', aliasOf: 'Triple Exponential Moving Average' },
  { tvName: 'TRIX', tvOffset: 320579, status: 'implemented', rustKey: 'TRIX' },
  { tvName: 'True Strength Index', tvOffset: 322701, status: 'implemented', rustKey: 'True Strength Index' },
  { tvName: 'Typical Price', tvOffset: 325572, status: 'implemented', rustKey: 'Typical Price' },
  { tvName: 'Ultimate Oscillator', tvOffset: 326170, status: 'implemented', rustKey: 'Ultimate Oscillator' },
  { tvName: 'Volatility Close-to-Close', tvOffset: 327547, status: 'implemented', rustKey: 'Volatility Close-to-Close' },
  { tvName: 'Volatility Index', tvOffset: 332187, status: 'implemented', rustKey: 'Volatility Index' },
  { tvName: 'Volatility O-H-L-C', tvOffset: 330361, status: 'implemented', rustKey: 'Volatility O-H-L-C' },
  { tvName: 'Volatility Zero Trend Close-to-Close', tvOffset: 328953, status: 'implemented', rustKey: 'Volatility Zero Trend Close-to-Close' },
  { tvName: 'Volume', tvOffset: 118204, status: 'implemented', rustKey: 'Volume' },
  { tvName: 'Volume Oscillator', tvOffset: 338387, status: 'implemented', rustKey: 'Volume Oscillator' },
  { tvName: 'Volume Profile Fixed Range', tvOffset: 184584, status: 'platform_conditional', notes: 'Volume profile bucket engine (STUDY08)' },
  { tvName: 'Volume Profile Visible Range', tvOffset: 190672, status: 'platform_conditional', notes: 'Volume profile bucket engine (STUDY08)' },
  { tvName: 'Vortex Indicator', tvOffset: 339533, status: 'implemented', rustKey: 'Vortex Indicator' },
  { tvName: 'VWAP', tvOffset: 335279, status: 'alias', rustKey: 'Volume Weighted Average Price (VWAP)', aliasOf: 'Volume Weighted Average Price (VWAP)' },
  { tvName: 'VWMA', tvOffset: 337659, status: 'implemented', rustKey: 'VWMA' },
  { tvName: 'Willams %R', tvOffset: 340837, status: 'alias', rustKey: 'Williams %R', aliasOf: 'Williams %R' },
  { tvName: 'Williams Alligator', tvOffset: 342219, status: 'implemented', rustKey: 'Williams Alligator' },
  { tvName: 'Williams Fractals', tvOffset: 344097, status: 'implemented', rustKey: 'Williams Fractals' },
  { tvName: 'ZigZag', tvOffset: 121058, status: 'alias', rustKey: 'Zig Zag', aliasOf: 'Zig Zag' },
]);

const CATALOG_METADATA_BY_TV_NAME = new Map<string, RustStudyCatalogEntry>(
  RUST_BUILTIN_STUDY_CATALOG_METADATA.map((entry) => [entry.tvName, entry]),
);

/** Look up static TV v29.4.0 parity catalog metadata by exact TV name. */
export function getRustStudyCatalogEntry(tvName: string): RustStudyCatalogEntry | undefined {
  return CATALOG_METADATA_BY_TV_NAME.get(tvName);
}
