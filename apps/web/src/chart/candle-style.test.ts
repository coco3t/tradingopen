import { describe, expect, it } from 'vitest';
import { DEFAULT_CANDLE_STYLE, parseCandleStyle } from './candle-style';
import { parseRustPaneState } from './workspace-layout';

describe('per-pane candle style', () => {
  it('round trips valid style and rejects incomplete or malformed data', () => {
    const style = { ...DEFAULT_CANDLE_STYLE, upBorder: '#123456', drawBody: false };
    expect(parseRustPaneState({ drawings: [], candleStyle: style }).candleStyle).toEqual(style);
    expect(parseCandleStyle({ ...style, upBorder: 'red' })).toBeUndefined();
    expect(parseCandleStyle({ ...style, drawBody: 0 })).toBeUndefined();
    expect(parseRustPaneState({ drawings: [], candleStyle: {} }).candleStyle).toBeUndefined();
  });
});
