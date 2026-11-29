/**
 * TradingOpen Pine Script Standard Built-in Templates
 * 12 production-ready Pine Script v5 templates covering indicators, strategies, and dashboards.
 */

export interface PineTemplate {
  id: string;
  name: string;
  category: 'indicator' | 'strategy' | 'dashboard';
  description: string;
  code: string;
}

export const PINE_TEMPLATES: PineTemplate[] = [
  {
    id: 'ema-ribbon',
    name: 'EMA Ribbon (8 EMAs)',
    category: 'indicator',
    description: 'Dynamic moving average ribbon consisting of 8 exponential moving averages with trend shading.',
    code: `//@version=5
indicator("EMA Ribbon", shorttitle="EMA Ribbon", overlay=true)

len1 = input.int(20, "EMA 1", minval=1)
len2 = input.int(25, "EMA 2", minval=1)
len3 = input.int(30, "EMA 3", minval=1)
len4 = input.int(35, "EMA 4", minval=1)
len5 = input.int(40, "EMA 5", minval=1)
len6 = input.int(45, "EMA 6", minval=1)
len7 = input.int(50, "EMA 7", minval=1)
len8 = input.int(55, "EMA 8", minval=1)

e1 = ta.ema(close, len1)
e2 = ta.ema(close, len2)
e3 = ta.ema(close, len3)
e4 = ta.ema(close, len4)
e5 = ta.ema(close, len5)
e6 = ta.ema(close, len6)
e7 = ta.ema(close, len7)
e8 = ta.ema(close, len8)

ribbonColor = e1 > e8 ? color.green : color.red

p1 = plot(e1, "EMA 1", color=ribbonColor, linewidth=1)
plot(e2, "EMA 2", color=ribbonColor, linewidth=1)
plot(e3, "EMA 3", color=ribbonColor, linewidth=1)
plot(e4, "EMA 4", color=ribbonColor, linewidth=1)
plot(e5, "EMA 5", color=ribbonColor, linewidth=1)
plot(e6, "EMA 6", color=ribbonColor, linewidth=1)
plot(e7, "EMA 7", color=ribbonColor, linewidth=1)
p8 = plot(e8, "EMA 8", color=ribbonColor, linewidth=2)

fill(p1, p8, color=color.new(ribbonColor, 85), title="Ribbon Fill")
`,
  },
  {
    id: 'bollinger-bands',
    name: 'Bollinger Bands Standard',
    category: 'indicator',
    description: 'Classic 20-period Bollinger Bands with 2 standard deviation channel and background fill.',
    code: `//@version=5
indicator("Bollinger Bands", shorttitle="BB", overlay=true)

length = input.int(20, "Length", minval=1)
src = input.source(close, "Source")
mult = input.float(2.0, "StdDev", minval=0.001, maxval=50)

basis = ta.sma(src, length)
dev = mult * ta.stdev(src, length)
upper = basis + dev
lower = basis - dev

pBasis = plot(basis, "Basis", color=#FF6D00)
pUpper = plot(upper, "Upper", color=#2962FF)
pLower = plot(lower, "Lower", color=#2962FF)

fill(pUpper, pLower, color=color.new(#2962FF, 90), title="Background")
`,
  },
  {
    id: 'macd',
    name: 'MACD (Moving Average Convergence Divergence)',
    category: 'indicator',
    description: 'Standard 12/26/9 MACD indicator with histogram and zero line.',
    code: `//@version=5
indicator("MACD", shorttitle="MACD", overlay=false)

fastLength = input.int(12, "Fast Length", minval=1, maxval=2000)
slowLength = input.int(26, "Slow Length", minval=1, maxval=2000)
signalLength = input.int(9, "Signal Length", minval=1, maxval=50)
src = input.source(close, "Source")
oscillatorMAType = input.string("EMA", "Oscillator MA Type", options=["SMA", "EMA", "WMA"])
signalMAType = input.string("EMA", "Signal Line MA Type", options=["SMA", "EMA", "WMA"])

fastMA = oscillatorMAType == "SMA" ? ta.sma(src, fastLength) : oscillatorMAType == "WMA" ? ta.wma(src, fastLength) : ta.ema(src, fastLength)
slowMA = oscillatorMAType == "SMA" ? ta.sma(src, slowLength) : oscillatorMAType == "WMA" ? ta.wma(src, slowLength) : ta.ema(src, slowLength)
macdLine = fastMA - slowMA
signalLine = signalMAType == "SMA" ? ta.sma(macdLine, signalLength) : signalMAType == "WMA" ? ta.wma(macdLine, signalLength) : ta.ema(macdLine, signalLength)
histLine = macdLine - signalLine

histColor = histLine >= 0 ? (histLine[1] < histLine ? #26A69A : #B2DFDB) : (histLine[1] < histLine ? #FFCDD2 : #EF5350)

plot(histLine, "Histogram", color=histColor, style=plot.style_columns)
plot(macdLine, "MACD", color=#2962FF, linewidth=2)
plot(signalLine, "Signal", color=#FF6D00, linewidth=2)
hline(0, "Zero Line", color=color.gray, linestyle=hline.style_dotted)
`,
  },
  {
    id: 'rsi',
    name: 'RSI (Relative Strength Index)',
    category: 'indicator',
    description: '14-period RSI with 70/30 overbought/oversold thresholds and median 50 reference.',
    code: `//@version=5
indicator("Relative Strength Index", shorttitle="RSI", overlay=false)

len = input.int(14, "Length", minval=1)
src = input.source(close, "Source")

up = ta.rma(math.max(ta.change(src), 0), len)
down = ta.rma(-math.min(ta.change(src), 0), len)
rsi = down == 0 ? 100 : up == 0 ? 0 : 100 - (100 / (1 + up / down))

plot(rsi, "RSI", color=#7E57C2, linewidth=2)
hUpper = hline(70, "Overbought", color=#787B86, linestyle=hline.style_dashed)
hline(50, "Middle Band", color=color.new(#787B86, 50), linestyle=hline.style_dotted)
hLower = hline(30, "Oversold", color=#787B86, linestyle=hline.style_dashed)
fill(hUpper, hLower, color=color.new(#7E57C2, 90), title="RSI Background")
`,
  },
  {
    id: 'supertrend',
    name: 'SuperTrend Indicator',
    category: 'indicator',
    description: 'ATR-based trend tracking with buy and sell crossover shape signals on the price chart.',
    code: `//@version=5
indicator("Supertrend", shorttitle="Supertrend", overlay=true)

atrPeriod = input.int(10, "ATR Period", minval=1)
factor = input.float(3.0, "ATR Factor", minval=0.01, step=0.1)

[supertrend, direction] = ta.supertrend(factor, atrPeriod)

bodyMiddle = plot((open + close) / 2, display=display.none)
upTrend = plot(direction < 0 ? supertrend : na, "Up Trend", color=color.green, style=plot.style_linebr)
downTrend = plot(direction < 0 ? na : supertrend, "Down Trend", color=color.red, style=plot.style_linebr)

fill(bodyMiddle, upTrend, color.new(color.green, 90), fillgaps=false)
fill(bodyMiddle, downTrend, color.new(color.red, 90), fillgaps=false)

plotshape(direction < 0 and direction[1] > 0, "Buy Signal", shape.triangleup, location.belowbar, color.green, size=size.small)
plotshape(direction > 0 and direction[1] < 0, "Sell Signal", shape.triangledown, location.abovebar, color.red, size=size.small)
`,
  },
  {
    id: 'mtf-ema',
    name: 'Multi-Timeframe EMA',
    category: 'indicator',
    description: 'Higher timeframe EMA overlay resampled on current timeframe using request.security.',
    code: `//@version=5
indicator("Multi-Timeframe EMA", shorttitle="MTF EMA", overlay=true)

len = input.int(50, "EMA Length", minval=1)
res = input.timeframe("60", "Higher Timeframe")

higherClose = request.security(syminfo.tickerid, res, close, barmerge.gaps_off, barmerge.lookahead_off)
htfEma = ta.ema(higherClose, len)

plot(htfEma, "HTF EMA", color=#E91E63, linewidth=2)
`,
  },
  {
    id: 'table-dashboard',
    name: 'Real-Time Table Dashboard',
    category: 'dashboard',
    description: 'Pinned on-chart KPI metrics table displaying live price, RSI, ATR, and 24h change.',
    code: `//@version=5
indicator("KPI Dashboard", shorttitle="Dashboard", overlay=true)

rsiVal = ta.rsi(close, 14)
atrVal = ta.atr(14)
chg = (close - open) / open * 100

var dashboard = table.new(position.top_right, 2, 4, bgcolor=color.new(#1E222D, 10), border_color=#363C4E, border_width=1)

if barstate.islast
    table.cell(dashboard, 0, 0, "Metric", bgcolor=#2A2E39, text_color=color.white)
    table.cell(dashboard, 1, 0, "Value", bgcolor=#2A2E39, text_color=color.white)

    table.cell(dashboard, 0, 1, "Close Price", text_color=color.white)
    table.cell(dashboard, 1, 1, str.tostring(close, "#.##"), text_color=color.white)

    table.cell(dashboard, 0, 2, "RSI (14)", text_color=color.white)
    table.cell(dashboard, 1, 2, str.tostring(rsiVal, "#.#"), text_color=rsiVal > 70 ? color.red : rsiVal < 30 ? color.green : color.white)

    table.cell(dashboard, 0, 3, "Bar Return", text_color=color.white)
    table.cell(dashboard, 1, 3, str.tostring(chg, "+#.##") + "%", text_color=chg >= 0 ? color.green : color.red)
`,
  },
  {
    id: 'dual-ema-strategy',
    name: 'Dual EMA Crossover Strategy',
    category: 'strategy',
    description: 'Systematic strategy trading fast and slow exponential moving average crossovers with pyramiding.',
    code: `//@version=5
strategy("Dual EMA Crossover Strategy", shorttitle="Dual EMA Strat", overlay=true, initial_capital=100000, commission_value=0.04)

fastLen = input.int(9, "Fast EMA", minval=1)
slowLen = input.int(21, "Slow EMA", minval=1)

fastEma = ta.ema(close, fastLen)
slowEma = ta.ema(close, slowLen)

longCond = ta.crossover(fastEma, slowEma)
shortCond = ta.crossunder(fastEma, slowEma)

if longCond
    strategy.entry("Long", strategy.long, comment="Fast EMA crossed above Slow")

if shortCond
    strategy.entry("Short", strategy.short, comment="Fast EMA crossed below Slow")

plot(fastEma, "Fast EMA", color=color.green, linewidth=2)
plot(slowEma, "Slow EMA", color=color.red, linewidth=2)
`,
  },
  {
    id: 'bb-breakout-strategy',
    name: 'Bollinger Bands Breakout Strategy',
    category: 'strategy',
    description: 'Volatility expansion strategy entering long on upper band close and short on lower band close.',
    code: `//@version=5
strategy("Bollinger Bands Breakout", shorttitle="BB Breakout", overlay=true, initial_capital=100000)

length = input.int(20, "Length", minval=1)
mult = input.float(2.0, "Multiplier", minval=0.1)

[basis, upper, lower] = ta.bb(close, length, mult)

if close > upper
    strategy.entry("BB Long", strategy.long)

if close < lower
    strategy.entry("BB Short", strategy.short)

plot(upper, "Upper", color=color.blue)
plot(basis, "Basis", color=color.orange)
plot(lower, "Lower", color=color.blue)
`,
  },
  {
    id: 'atr-trailing-strategy',
    name: 'ATR Trailing Stop Strategy',
    category: 'strategy',
    description: 'Trend following strategy with an adaptive Average True Range trailing exit.',
    code: `//@version=5
strategy("ATR Trailing Stop Strategy", shorttitle="ATR Trailing", overlay=true, initial_capital=100000)

atrPeriod = input.int(14, "ATR Period", minval=1)
atrMult = input.float(2.5, "ATR Multiplier", minval=0.5)

atrVal = ta.atr(atrPeriod)
trailStopDist = atrVal * atrMult

ema20 = ta.ema(close, 20)
ema50 = ta.ema(close, 50)

if ta.crossover(ema20, ema50)
    strategy.entry("TrendLong", strategy.long)
    strategy.exit("TrailExit", "TrendLong", loss=trailStopDist)

if ta.crossunder(ema20, ema50)
    strategy.close("TrendLong", comment="EMA Bearish Cross")

plot(ema20, "EMA 20", color=color.blue)
plot(ema50, "EMA 50", color=color.yellow)
`,
  },
  {
    id: 'vwap-bands',
    name: 'VWAP with Standard Deviation Bands',
    category: 'indicator',
    description: 'Volume Weighted Average Price with 1 and 2 standard deviation upper and lower bands.',
    code: `//@version=5
indicator("VWAP with Bands", shorttitle="VWAP Bands", overlay=true)

vwapVal = ta.vwap(hlc3)
stdevVal = ta.stdev(close, 20)

upperBand1 = vwapVal + stdevVal
lowerBand1 = vwapVal - stdevVal
upperBand2 = vwapVal + 2 * stdevVal
lowerBand2 = vwapVal - 2 * stdevVal

plot(vwapVal, "VWAP", color=#FF9800, linewidth=2)
plot(upperBand1, "Upper 1", color=#2196F3)
plot(lowerBand1, "Lower 1", color=#2196F3)
plot(upperBand2, "Upper 2", color=#9C27B0)
plot(lowerBand2, "Lower 2", color=#9C27B0)
`,
  },
  {
    id: 'stochastic-oscillator',
    name: 'Stochastic Oscillator',
    category: 'indicator',
    description: 'Classic %K and %D Stochastic Oscillator with 80 overbought and 20 oversold levels.',
    code: `//@version=5
indicator("Stochastic", shorttitle="Stoch", overlay=false)

periodK = input.int(14, "%K Length", minval=1)
smoothK = input.int(1, "%K Smoothing", minval=1)
periodD = input.int(3, "%D Smoothing", minval=1)

k = ta.sma(ta.stoch(close, high, low, periodK), smoothK)
d = ta.sma(k, periodD)

plot(k, "%K", color=#2196F3)
plot(d, "%D", color=#FF9800)
h80 = hline(80, "Upper Limit", color=#787B86)
h20 = hline(20, "Lower Limit", color=#787B86)
fill(h80, h20, color=color.new(#2196F3, 90))
`,
  },
];
