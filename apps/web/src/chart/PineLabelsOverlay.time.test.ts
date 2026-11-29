import { describe, expect, it, vi } from 'vitest';
import { mapPineDrawingX } from './PineLabelsOverlay';

describe('mapPineDrawingX', () => {
  it.each([
    [86_400_999, 86_400],
    [1_700_000_000_000, 1_700_000_000],
  ])('converts bar_time milliseconds %i to seconds', (timeMs, expectedSeconds) => {
    const timeToX = vi.fn((seconds: number) => seconds + 10);
    const indexToX = vi.fn((index: number) => index + 20);

    expect(mapPineDrawingX(timeMs, 'bar_time', timeToX, indexToX, true)).toBe(expectedSeconds + 10);
    expect(timeToX).toHaveBeenCalledWith(expectedSeconds, true);
    expect(indexToX).not.toHaveBeenCalled();
  });

  it('keeps bar_index coordinates on the index projection path', () => {
    const timeToX = vi.fn((seconds: number) => seconds + 10);
    const indexToX = vi.fn((index: number) => index + 20);

    expect(mapPineDrawingX(7, 'bar_index', timeToX, indexToX, true)).toBe(27);
    expect(indexToX).toHaveBeenCalledWith(7, true);
    expect(timeToX).not.toHaveBeenCalled();
  });
});
