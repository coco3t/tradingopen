import type { Bar as SharedBar } from '@tradingopen/shared';
import type { Bar as FeedBar } from 'datafeed-api';

/** Shared bars use NaN for unavailable volume; datafeed consumers receive no volume field. */
export function toSharedBar(bar: FeedBar): SharedBar {
  return { ...bar, volume: bar.volume == null ? Number.NaN : bar.volume };
}

export function toFeedBar(bar: FeedBar): FeedBar {
  if (bar.volume == null || Number.isNaN(bar.volume)) {
    const { volume: _volume, ...rest } = bar;
    return rest;
  }
  return { ...bar };
}
