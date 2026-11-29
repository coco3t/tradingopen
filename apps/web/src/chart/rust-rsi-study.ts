/** Pine source used by the Rust chart's built-in RSI study. */
export const RUST_RSI_STUDY_CODE = `//@version=5
indicator("RSI (14)", overlay=false)
len = input.int(14, "Length", minval=1, maxval=2000)
smoothingLine = input.string("SMA", "Smoothing Line", options=["SMA", "EMA", "WMA"])
smoothingLength = input.int(14, "Smoothing Length", minval=1, maxval=10000)
rsi = ta.rsi(close, len)
smoothed = smoothingLine == "SMA" ? ta.sma(rsi, smoothingLength) : smoothingLine == "EMA" ? ta.ema(rsi, smoothingLength) : ta.wma(rsi, smoothingLength)
plot(rsi, "RSI", color=#7e57c2, linewidth=2)
plot(smoothed, "Smoothed MA")
upper = hline(70, "Overbought", color=#787b86, linestyle=hline.style_dashed)
hline(50, "Middle", color=#787b86, linestyle=hline.style_dashed)
lower = hline(30, "Oversold", color=#787b86, linestyle=hline.style_dashed)
fill(upper, lower, color=color.new(#7e57c2, 90), title="RSI Background")`;
