/** Rust built-in Stochastic. Input defaults and bounds follow the bundled study metadata; runtime edge semantics remain unverified. */
export const RUST_STOCHASTIC_STUDY_CODE = `//@version=5
indicator("Stochastic", overlay=false)
kLength = input.int(14, "%K Length", minval=1, maxval=10000)
kSmoothing = input.int(1, "%K Smoothing", minval=1, maxval=10000)
dSmoothing = input.int(3, "%D Smoothing", minval=1, maxval=10000)
k = ta.sma(ta.stoch(close, high, low, kLength), kSmoothing)
d = ta.sma(k, dSmoothing)
plot(k, "%K", color=#2962ff, linewidth=2)
plot(d, "%D", color=#ff6d00, linewidth=2)
hline(80, "Upper", color=#787b86, linestyle=hline.style_dashed)
hline(20, "Lower", color=#787b86, linestyle=hline.style_dashed)`;
