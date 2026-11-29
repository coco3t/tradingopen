import { CryptoDatafeed } from './crypto-datafeed';
import { ReplayDatafeed } from './replay-datafeed';
import { UdfDatafeed, type UdfDatafeedOptions } from './udf-datafeed';
import { UdfReplaySource } from './udf-replay-source';
import type { Bar } from '@tradingopen/shared';

export function createAppFeed(options: {
  udf?: UdfDatafeedOptions;
  onCutoff: (time: number) => void;
  activeSeries: () => { bars: Bar[]; resolution: string; symbol?: string };
  onPlaying: (playing: boolean) => void;
}) {
  const markFeed = options.udf ? new UdfDatafeed(options.udf) : new CryptoDatafeed();
  const source = markFeed instanceof UdfDatafeed ? new UdfReplaySource(markFeed) : undefined;
  const replay = new ReplayDatafeed(source ?? markFeed, options.onCutoff, options.activeSeries, options.onPlaying, source);
  return { replay, markFeed, isUdf: !!source, destroy() { replay.destroy(); source?.destroy(); } };
}
