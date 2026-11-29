import type { DatafeedConfiguration, LibrarySymbolInfo } from 'datafeed-api';
import type { MarkCapabilities, MarkProvider } from './mark-session';

export type AppMarkFeed = MarkProvider<LibrarySymbolInfo> & {
  onReady: (callback: (config: DatafeedConfiguration) => void) => void;
};
export type AppMarkSource = { provider: MarkProvider<LibrarySymbolInfo>; capabilities: MarkCapabilities };

/** Discovery belongs to one pane; late configuration cannot revive an unmounted pane. */
export function discoverAppMarkSource(feed: AppMarkFeed, receive: (source: AppMarkSource | undefined) => void): () => void {
  let active = true;
  try {
    feed.onReady(config => {
      if (!active) return;
      const capabilities = {
        supports_marks: config.supports_marks === true && typeof feed.getMarks === 'function',
        supports_timescale_marks: config.supports_timescale_marks === true && typeof feed.getTimescaleMarks === 'function',
      };
      receive(capabilities.supports_marks || capabilities.supports_timescale_marks ? { provider: feed, capabilities } : undefined);
    });
  } catch {
    if (active) receive(undefined);
  }
  return () => { active = false; };
}
