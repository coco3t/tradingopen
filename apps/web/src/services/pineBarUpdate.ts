import type { Bar } from '@tradingopen/shared';
import type { PineBarUpdate } from './pineExecutionBatch';

export function comparePineBars(previous: Bar[] | undefined, bars: Bar[]): PineBarUpdate {
  if (!previous?.length || bars.length < previous.length || bars.length > previous.length + 1) return { bars };
  const from = previous.length - 1;
  if (previous[from].time !== bars[from]?.time || (bars[from + 1] && bars[from + 1].time <= bars[from].time)) return { bars };
  for (let index = 0; index < from; index++) {
    if (previous[index] !== bars[index]) return { bars };
  }
  return { from, bars: bars.slice(from) };
}
