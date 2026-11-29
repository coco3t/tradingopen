import { describe, expect, it } from 'vitest';
import { scanInputs } from './scanInputs';

describe('input.source options', () => {
  it('preserves the generic source option list', () => {
    const defaults = scanInputs('//@version=5\nindicator("Source")\nsrc = input.source(close, "Source")');
    expect(defaults[0].options).toEqual(['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'hlcc4', 'ohlc4']);
  });
});
