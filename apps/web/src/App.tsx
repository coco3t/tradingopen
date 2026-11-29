/**
 * Main App Component for TradingOpen Web Workbench
 */

import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { TopBar } from './components/TopBar';
import { ChartPane } from './chart/ChartPane';
import { BottomDock } from './components/BottomDock';
import { RightSidebar } from './components/RightSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useChartStore } from './stores/chartStore';
import { useWatchlistStore } from './stores/watchlistStore';
import { useAlertStore } from './stores/alertStore';
import { createAppFeed } from './chart/app-datafeed';
import { CryptoDatafeed } from './chart/crypto-datafeed';
import { installPineFeedPolicy } from './stores/pineStore';

const IndicatorPickerModal = lazy(() => import('./components/IndicatorPickerModal').then((m) => ({ default: m.IndicatorPickerModal })));
const SymbolSearchModal = lazy(() => import('./components/SymbolSearchModal').then((m) => ({ default: m.SymbolSearchModal })));
const UdfSymbolSearchModal = lazy(() => import('./components/UdfSymbolSearchModal').then((m) => ({ default: m.UdfSymbolSearchModal })));
const CreateAlertModal = lazy(() => import('./components/CreateAlertModal').then((m) => ({ default: m.CreateAlertModal })));
const PineSettingsModal = lazy(() => import('./components/PineSettingsModal').then((m) => ({ default: m.PineSettingsModal })));

export const App: React.FC = () => {
  const {
    layout,
    charts,
    activeChartIndex,
    setActiveChartIndex,
    setSymbol,
    setInterval,
    updateChartConfig,
    theme,
    locale,
  } = useChartStore();

  const { initSubscriptions } = useWatchlistStore();
  const loadPineAlerts = useAlertStore((state) => state.loadPineAlerts);

  const [isIndicatorModalOpen, setIsIndicatorModalOpen] = useState(false);
  const [isSymbolSearchOpen, setIsSymbolSearchOpen] = useState(false);

  const [feedOwner, setFeedOwner] = useState<ReturnType<typeof createAppFeed> | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const clearFeedError = useCallback(() => setFeedError(null), []);
  useEffect(() => {
    const url = import.meta.env.VITE_UDF_URL?.trim();
    const releasePinePolicy = installPineFeedPolicy(!!url);
    const owner = createAppFeed({
      udf: url ? { url, onError: (error) => setFeedError(error.message) } : undefined,
      onCutoff: (time) => useChartStore.getState().setReplayCutoffTime(time),
      activeSeries: () => {
        const { symbol, interval } = useChartStore.getState();
        return { bars: url ? [] : CryptoDatafeed.getLoadedBars(symbol, interval), resolution: interval, symbol };
      },
      onPlaying: (playing) => useChartStore.getState().setReplayPlaying(playing),
    });
    setFeedOwner(owner);
    return () => { releasePinePolicy(); owner.destroy(); };
  }, []);

  useEffect(() => {
    initSubscriptions();
  }, []);

  useEffect(() => {
    void loadPineAlerts('default_user');
  }, [loadPineAlerts]);

  // Compute active panes based on layout type
  const getPanesToRender = () => {
    switch (layout) {
      case '1x1':
        return [charts[0]];
      case '1x2':
        return [charts[0], charts[1]];
      case '2x1':
        return [charts[0], charts[1]];
      case '2x2':
        return [charts[0], charts[1], charts[2], charts[3]];
      default:
        return [charts[0]];
    }
  };

  const panes = getPanesToRender();
  if (!feedOwner) return <div role="status">Loading market data…</div>;
  const replayFeed = feedOwner.replay;

  const getGridClass = () => {
    switch (layout) {
      case '1x1':
        return 'grid-cols-1 grid-rows-1';
      case '1x2':
        return 'grid-cols-2 grid-rows-1';
      case '2x1':
        return 'grid-cols-1 grid-rows-2';
      case '2x2':
        return 'grid-cols-2 grid-rows-2';
      default:
        return 'grid-cols-1 grid-rows-1';
    }
  };

  return (
    <div className="flex flex-col h-screen w-full min-w-0 min-h-0 overflow-hidden bg-trading-bg text-trading-text">
      {/* Top Navigation Bar */}
      <TopBar
        onOpenIndicators={() => setIsIndicatorModalOpen(true)}
        onOpenSymbolSearch={() => setIsSymbolSearchOpen(true)}
        replayFeed={replayFeed}
      />

      {/* Main Workspace Body: Charts + Right Sidebar */}
      <div className="workbench-main flex-1 min-w-0 min-h-0 flex overflow-hidden relative">
        {/* Charts Grid */}
        <div className={`workbench-chart-grid flex-1 min-w-0 min-h-0 grid ${getGridClass()} gap-0.5 bg-trading-border overflow-hidden`}>
          {panes.map((paneConfig, idx) => (
            <ErrorBoundary key={paneConfig.id} name={`Chart ${paneConfig.symbol}`}>
              <ChartPane
                id={paneConfig.id}
                symbol={paneConfig.symbol}
                interval={paneConfig.interval}
                theme={theme}
                locale={locale}
                isActive={activeChartIndex === idx}
                onSelect={() => setActiveChartIndex(idx)}
                onSymbolChange={(sym) => {
                  updateChartConfig(idx, { symbol: sym });
                  if (activeChartIndex === idx) setSymbol(sym);
                }}
                onIntervalChange={(int) => {
                  updateChartConfig(idx, { interval: int });
                  if (activeChartIndex === idx) setInterval(int);
                }}
                replayDatafeed={replayFeed}
                markFeed={feedOwner.markFeed}
              />
            </ErrorBoundary>
          ))}
        </div>

        {/* Right Dock: Watchlist & Alerts */}
        <ErrorBoundary name="Sidebar">
          <RightSidebar allowExchangeCache={replayFeed.supportsExchangeComparisons} />
        </ErrorBoundary>
      </div>

      {/* Bottom Resizable Dock: Pine Editor, Tester, Console, Paper */}
      <ErrorBoundary name="Workbench Dock">
        <BottomDock />
      </ErrorBoundary>

      {/* Modals (lazy-loaded on demand) */}
      <Suspense fallback={null}>
        {isSymbolSearchOpen && (feedOwner.isUdf ? (
          <UdfSymbolSearchModal isOpen={isSymbolSearchOpen} onClose={() => setIsSymbolSearchOpen(false)} feed={replayFeed} error={feedError} clearError={clearFeedError} />
        ) : (
          <SymbolSearchModal
            isOpen={isSymbolSearchOpen}
            onClose={() => setIsSymbolSearchOpen(false)}
          />
        ))}
        {isIndicatorModalOpen && (
          <IndicatorPickerModal
            isOpen={isIndicatorModalOpen}
            onClose={() => setIsIndicatorModalOpen(false)}
          />
        )}
        <CreateAlertModal />
        <PineSettingsModal />
      </Suspense>
      {feedOwner.isUdf && feedError && !isSymbolSearchOpen && <div role="alert" className="absolute bottom-2 left-2 z-50 bg-trading-surface p-2 text-red-400">UDF: {feedError} <button onClick={() => setFeedError(null)} aria-label="Dismiss">×</button></div>}
    </div>
  );
};

export default App;
