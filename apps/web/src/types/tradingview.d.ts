declare global {
  interface Window {
    TradingView: typeof import('charting_library');
    tvWidget?: import('charting_library').IChartingLibraryWidget;
  }
}

export {};
