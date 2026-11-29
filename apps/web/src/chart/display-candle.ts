/** A displayed candle; index distinguishes aggregate bricks with the same time. */
export interface DisplayCandle {
  index: number;
  /** Milliseconds, as in the web chart's Bar type. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Null when the display transform does not assign volume. */
  volume: number | null;
}

/** Decode the Wasm display-candle ABI. Empty or invalid results have no candle. */
export function decodeDisplayCandle(values: ArrayLike<number>): DisplayCandle | null {
  if (values.length !== 7) return null;
  const [index, seconds, open, high, low, close, volume] = Array.from(values);
  if (!Number.isSafeInteger(index) || index < 0 || !Number.isFinite(seconds) ||
      !Number.isSafeInteger(seconds * 1000) || ![open, high, low, close].every(Number.isFinite) ||
      (!Number.isNaN(volume) && (!Number.isFinite(volume) || volume < 0))) return null;
  return { index, time: seconds * 1000, open, high, low, close, volume: Number.isNaN(volume) ? null : volume };
}
