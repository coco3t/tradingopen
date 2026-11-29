/**
 * ChartPane Component
 * Renders the Rust wgpu/Wasm chart engine (RustChartCanvas) with Pine table overlay.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { IBasicDataFeed } from './chart-widget-types';
import type { ReplayDatafeed } from './replay-datafeed';
import { RustChartCanvas } from './RustChartCanvas';
import { PineTableOverlay } from './PineTableOverlay';
import { discoverAppMarkSource, type AppMarkFeed, type AppMarkSource } from './app-mark-source';

export interface ChartPaneProps {
  id?: string;
  symbol: string;
  interval: string;
  theme?: 'dark' | 'light';
  locale?: 'en' | 'zh';
  isActive?: boolean;
  onSelect?: () => void;
  onSymbolChange?: (symbol: string) => void;
  onIntervalChange?: (interval: string) => void;
  replayDatafeed?: ReplayDatafeed | null;
  markFeed?: AppMarkFeed;
}

export const ChartPane: React.FC<ChartPaneProps> = (props) => {
  const {
    id = 'chart_main',
    symbol,
    interval,
    theme = 'dark',
    isActive = true,
    onSelect,
    replayDatafeed,
    markFeed,
  } = props;

  const [discovered, setDiscovered] = useState<{ feed: AppMarkFeed; source?: AppMarkSource }>();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!markFeed) return;
    return discoverAppMarkSource(markFeed, source => setDiscovered({ feed: markFeed, source }));
  }, [markFeed]);

  return (
    <div
      data-rust-chart-pane={id}
      onClick={onSelect}
      className={`relative w-full h-full flex flex-col bg-trading-bg overflow-hidden ${
        isActive ? 'ring-1 ring-trading-blue' : 'opacity-95'
      }`}
    >
      <RustChartCanvas
        id={id}
        symbol={symbol}
        interval={interval}
        theme={theme}
        isActive={isActive}
        onSelect={onSelect}
        replayDatafeed={replayDatafeed ?? undefined}
        markSource={discovered && discovered.feed === markFeed ? discovered.source : undefined}
        containerRefOut={containerRef}
      />
      <PineTableOverlay chartId={id} />
    </div>
  );
};
