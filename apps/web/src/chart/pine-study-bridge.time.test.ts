import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import {
  pineBarTimeToOverlaySeconds,
  pineCoordinateToOverlaySeconds,
} from './pine-study-bridge';

const makeBar = (time: number): Bar => ({
  time,
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volume: 0,
});

describe('Pine drawing time conversion', () => {
  it.each([
    [86_400_000, 86_400],
    [1_700_000_000_000, 1_700_000_000],
  ])('converts shape Bar.time milliseconds %i to seconds', (timeMs, expectedSeconds) => {
    expect(pineBarTimeToOverlaySeconds(timeMs)).toBe(expectedSeconds);
  });

  it('converts a bar_time label once and preserves the seconds result', () => {
    expect(pineCoordinateToOverlaySeconds(1_700_000_000_000, 'bar_time', [])).toBe(1_700_000_000);
  });

  it('resolves a bar_index label through the corresponding bar time', () => {
    const bars = [makeBar(86_400_000), makeBar(86_460_000)];

    expect(pineCoordinateToOverlaySeconds(1, 'bar_index', bars)).toBe(86_460);
  });
});
