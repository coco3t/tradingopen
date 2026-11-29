/**
 * Chart Store (Zustand)
 * Manages active symbol, interval, chart style, multi-chart layout, theme,
 * quick trade toggle, right sidebar state, undo/redo state, and replay state.
 */

import { create } from 'zustand';
import { clampSidebarWidth, parseSidebarWidth, SIDEBAR_WIDTH_KEY } from '../components/sidebarWidth';
import {
  DEFAULT_CHARTS, parseWorkspaceLayout, readStoredWorkspace, visiblePaneCount,
  WORKSPACE_STORAGE_KEY, type WorkspaceLayout, type ChartPaneConfig, type ChartLayoutType,
} from '../chart/workspace-layout';

export type { ChartLayoutType, ChartPaneConfig } from '../chart/workspace-layout';
export type RightSidebarTab = 'watchlist' | 'alerts' | 'data' | 'objects';
export type BottomDockTab = 'editor' | 'tester' | 'console';

interface ChartState {
  symbol: string;
  interval: string;
  chartType: number; // Charting Library SeriesType: 1=Candles, 9=Hollow, 0=Bars, 2=Line, 3=Area, 10=Baseline
  theme: 'dark' | 'light';
  locale: 'en' | 'zh';
  layout: ChartLayoutType;
  activeChartIndex: number;
  charts: ChartPaneConfig[];
  syncSymbol: boolean;
  syncInterval: boolean;
  syncCrosshair: boolean;
  chartStates: Record<string, unknown>;
  layoutRevision: number;
  savedLayoutId?: string;
  savedLayoutName?: string;
  savedLayoutSource?: 'server' | 'local';
  exportLayout: () => WorkspaceLayout;
  restoreLayout: (layout: unknown, savedLayout?: { id: string; name: string; source: 'server' | 'local' }) => void;
  setChartState: (chartId: string, state: unknown) => void;
  setSavedLayout: (savedLayout: { id: string; name: string; source: 'server' | 'local' } | null) => void;

  // Quick Trade (top-left Buy/Sell buttons)
  showQuickTrade: boolean;

  // Right Sidebar state
  rightSidebarTab: RightSidebarTab;
  isRightSidebarOpen: boolean;
  rightSidebarWidth: number;

  // Undo / Redo state from Charting Library
  canUndo: boolean;
  canRedo: boolean;

  // Bar Replay state
  isReplayActive: boolean;
  isReplayPlaying: boolean;
  replaySpeed: number; // 1, 2, 5, 10
  replayCutoffTime: number; // ms timestamp
  replayEpoch: number;

  // Bottom dock state
  bottomDockTab: BottomDockTab;
  isBottomDockCollapsed: boolean;

  // Actions
  setSymbol: (symbol: string) => void;
  setInterval: (interval: string) => void;
  setChartType: (chartType: number) => void;
  setLayout: (layout: ChartLayoutType) => void;
  setActiveChartIndex: (index: number) => void;
  updateChartConfig: (index: number, config: Partial<ChartPaneConfig>) => void;
  toggleTheme: () => void;
  setLocale: (locale: 'en' | 'zh') => void;
  setSyncSymbol: (sync: boolean) => void;
  setSyncInterval: (sync: boolean) => void;
  setSyncCrosshair: (sync: boolean) => void;
  setShowQuickTrade: (show: boolean) => void;
  toggleQuickTrade: () => void;
  setRightSidebarTab: (tab: RightSidebarTab) => void;
  setIsRightSidebarOpen: (open: boolean) => void;
  setRightSidebarWidth: (width: number) => void;
  openRightSidebarTab: (tab: RightSidebarTab) => void;
  setUndoRedoState: (canUndo: boolean, canRedo: boolean) => void;
  setReplayActive: (active: boolean, cutoffTime?: number) => void;
  setReplayPlaying: (playing: boolean) => void;
  setReplaySpeed: (speed: number) => void;
  setReplayCutoffTime: (time: number) => void;
  setBottomDockTab: (tab: BottomDockTab) => void;
  setIsBottomDockCollapsed: (collapsed: boolean) => void;
  openBottomDock: (tab?: BottomDockTab) => void;
}

const THEME_STORAGE_KEY = 'tradingopen_theme';
const LOCALE_STORAGE_KEY = 'tradingopen_locale';
const DOCK_COLLAPSED_KEY = 'tradingopen_dock_collapsed';

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window !== 'undefined') {
    let saved: string | null = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch {}
    if (saved === 'light' || saved === 'dark') return saved;
  }
  return 'light';
}

function getInitialLocale(): 'en' | 'zh' {
  if (typeof window !== 'undefined') {
    let saved: string | null = null;
    try { saved = localStorage.getItem(LOCALE_STORAGE_KEY); } catch {}
    if (saved === 'en' || saved === 'zh') return saved;
  }
  return 'zh';
}

function getInitialDockCollapsed(): boolean {
  if (typeof window !== 'undefined') {
    let saved: string | null = null;
    try { saved = localStorage.getItem(DOCK_COLLAPSED_KEY); } catch {}
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  }
  return true;
}

export const useChartStore = create<ChartState>((set, get) => {
  const savedWorkspace = readStoredWorkspace();
  const initialTheme = savedWorkspace?.theme ?? getInitialTheme();
  const initialLocale = savedWorkspace?.locale ?? getInitialLocale();
  const initialDockCollapsed = getInitialDockCollapsed();
  const charts = savedWorkspace?.charts ?? DEFAULT_CHARTS.map((chart) => ({ ...chart }));
  const activeChartIndex = savedWorkspace?.activeChartIndex ?? 0;
  const activeChart = charts[activeChartIndex];

  if (typeof document !== 'undefined') {
    if (initialTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }

  return {
    symbol: activeChart.symbol,
    interval: activeChart.interval,
    chartType: activeChart.chartType,
    theme: initialTheme,
    locale: initialLocale,
    layout: savedWorkspace?.layout ?? '1x1',
    activeChartIndex,
    syncSymbol: savedWorkspace?.syncSymbol ?? true,
    syncInterval: savedWorkspace?.syncInterval ?? false,
    syncCrosshair: savedWorkspace?.syncCrosshair ?? false,
    charts,
    chartStates: savedWorkspace?.chartStates ?? {},
    layoutRevision: 0,
    savedLayoutId: savedWorkspace?.savedLayoutId,
    savedLayoutName: savedWorkspace?.savedLayoutName,
    savedLayoutSource: savedWorkspace?.savedLayoutSource,
    exportLayout: () => {
      const state = get();
      return {
        schemaVersion: 1, engine: 'rust', layout: state.layout,
        activeChartIndex: state.activeChartIndex,
        charts: state.charts.map((chart) => ({ ...chart })),
        syncSymbol: state.syncSymbol, syncInterval: state.syncInterval, syncCrosshair: state.syncCrosshair,
        theme: state.theme, locale: state.locale, chartStates: { ...state.chartStates },
        savedLayoutId: state.savedLayoutId,
        savedLayoutName: state.savedLayoutName,
        savedLayoutSource: state.savedLayoutSource,
      };
    },
    restoreLayout: (input, savedLayout) => {
      const workspace = parseWorkspaceLayout(input);
      const active = workspace.charts[workspace.activeChartIndex];
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', workspace.theme === 'dark');
      }
      set({
        ...workspace,
        layoutRevision: get().layoutRevision + 1,
        savedLayoutId: savedLayout?.id ?? workspace.savedLayoutId,
        savedLayoutName: savedLayout?.name ?? workspace.savedLayoutName,
        savedLayoutSource: savedLayout?.source ?? workspace.savedLayoutSource,
        symbol: active.symbol, interval: active.interval, chartType: active.chartType,
      });
    },
    setChartState: (chartId, state) => set((current) => ({
      chartStates: { ...current.chartStates, [chartId]: state },
    })),
    setSavedLayout: (savedLayout) => set({
      savedLayoutId: savedLayout?.id,
      savedLayoutName: savedLayout?.name,
      savedLayoutSource: savedLayout?.source,
    }),

    showQuickTrade: true,
    rightSidebarTab: 'watchlist',
    isRightSidebarOpen: true,
    rightSidebarWidth: (() => {
      try { return parseSidebarWidth(localStorage.getItem(SIDEBAR_WIDTH_KEY)); } catch { return parseSidebarWidth(null); }
    })(),
    canUndo: false,
    canRedo: false,

    isReplayActive: false,
    isReplayPlaying: false,
    replaySpeed: 1,
    replayCutoffTime: 0,
    replayEpoch: 0,

    bottomDockTab: 'editor',
    isBottomDockCollapsed: initialDockCollapsed,

    setSymbol: (symbol: string) => {
      const { syncSymbol, charts, activeChartIndex } = get();
      if (syncSymbol) {
        set({
          symbol,
          charts: charts.map((c) => ({ ...c, symbol })),
        });
      } else {
        const nextCharts = [...charts];
        if (nextCharts[activeChartIndex]) {
          nextCharts[activeChartIndex] = { ...nextCharts[activeChartIndex], symbol };
        }
        set({ symbol, charts: nextCharts });
      }
    },

    setInterval: (interval: string) => {
      const { syncInterval, charts, activeChartIndex } = get();
      if (syncInterval) {
        set({
          interval,
          charts: charts.map((c) => ({ ...c, interval })),
        });
      } else {
        const nextCharts = [...charts];
        if (nextCharts[activeChartIndex]) {
          nextCharts[activeChartIndex] = { ...nextCharts[activeChartIndex], interval };
        }
        set({ interval, charts: nextCharts });
      }
    },

    setChartType: (chartType: number) => set((state) => ({
      chartType,
      charts: state.charts.map((chart, index) => index === state.activeChartIndex ? { ...chart, chartType } : chart),
    })),

    setLayout: (layout: ChartLayoutType) => {
      const activeChartIndex = Math.min(get().activeChartIndex, visiblePaneCount(layout) - 1);
      const active = get().charts[activeChartIndex];
      set({ layout, activeChartIndex, symbol: active.symbol, interval: active.interval, chartType: active.chartType });
    },
    setActiveChartIndex: (activeChartIndex: number) => {
      const { charts } = get();
      const active = charts[activeChartIndex];
      if (active && activeChartIndex >= 0 && activeChartIndex < visiblePaneCount(get().layout)) {
        set({
          activeChartIndex,
          symbol: active.symbol,
          interval: active.interval,
          chartType: active.chartType,
        });
      }
    },

    updateChartConfig: (index: number, config: Partial<ChartPaneConfig>) => {
      const { charts } = get();
      const nextCharts = [...charts];
      if (nextCharts[index]) {
        nextCharts[index] = { ...nextCharts[index], ...config };
        const active = nextCharts[get().activeChartIndex];
        set({ charts: nextCharts, symbol: active.symbol, interval: active.interval, chartType: active.chartType });
      }
    },

    toggleTheme: () => {
      const newTheme = get().theme === 'dark' ? 'light' : 'dark';
      if (typeof document !== 'undefined') {
        if (newTheme === 'dark') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
        try {
          localStorage.setItem(THEME_STORAGE_KEY, newTheme);
        } catch {}
      }
      set({ theme: newTheme });
    },

    setLocale: (locale: 'en' | 'zh') => {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, locale);
        } catch {}
      }
      set({ locale });
    },
    setSyncSymbol: (syncSymbol: boolean) => set({ syncSymbol }),
    setSyncInterval: (syncInterval: boolean) => set({ syncInterval }),
    setSyncCrosshair: (syncCrosshair: boolean) => set({ syncCrosshair }),
    setShowQuickTrade: (showQuickTrade: boolean) => set({ showQuickTrade }),
    toggleQuickTrade: () => set((s) => ({ showQuickTrade: !s.showQuickTrade })),
    setRightSidebarTab: (rightSidebarTab: RightSidebarTab) => set({ rightSidebarTab }),
    setIsRightSidebarOpen: (isRightSidebarOpen: boolean) => set({ isRightSidebarOpen }),
    setRightSidebarWidth: (width: number) => {
      const rightSidebarWidth = clampSidebarWidth(width);
      try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(rightSidebarWidth)); } catch {}
      set({ rightSidebarWidth });
    },
    openRightSidebarTab: (tab: RightSidebarTab) => {
      const { rightSidebarTab, isRightSidebarOpen } = get();
      if (isRightSidebarOpen && rightSidebarTab === tab) {
        set({ isRightSidebarOpen: false });
      } else {
        set({ rightSidebarTab: tab, isRightSidebarOpen: true });
      }
    },
    setUndoRedoState: (canUndo: boolean, canRedo: boolean) => set({ canUndo, canRedo }),

    setReplayActive: (isReplayActive: boolean, cutoffTime = 0) =>
      set(state => ({ isReplayActive, replayCutoffTime: cutoffTime, isReplayPlaying: false,
        replayEpoch: state.replayEpoch + (state.isReplayActive !== isReplayActive || state.replayCutoffTime !== cutoffTime ? 1 : 0) })),
    setReplayPlaying: (isReplayPlaying: boolean) => set({ isReplayPlaying }),
    setReplaySpeed: (replaySpeed: number) => set({ replaySpeed }),
    setReplayCutoffTime: (replayCutoffTime: number) => set(state => ({ replayCutoffTime,
      replayEpoch: state.replayEpoch + (state.replayCutoffTime !== replayCutoffTime ? 1 : 0) })),
    setBottomDockTab: (bottomDockTab) => {
      try {
        localStorage.setItem(DOCK_COLLAPSED_KEY, 'false');
      } catch {}
      set({ bottomDockTab, isBottomDockCollapsed: false });
    },
    setIsBottomDockCollapsed: (isBottomDockCollapsed) => {
      try {
        localStorage.setItem(DOCK_COLLAPSED_KEY, String(isBottomDockCollapsed));
      } catch {}
      set({ isBottomDockCollapsed });
    },
    openBottomDock: (tab = 'editor') => {
      try {
        localStorage.setItem(DOCK_COLLAPSED_KEY, 'false');
      } catch {}
      set({ bottomDockTab: tab, isBottomDockCollapsed: false });
    },
  };
});

let workspaceWriteTimer: ReturnType<typeof setTimeout> | undefined;
let lastWorkspace = '';
useChartStore.subscribe((state) => {
  const serialized = JSON.stringify(state.exportLayout());
  if (serialized === lastWorkspace) return;
  lastWorkspace = serialized;
  clearTimeout(workspaceWriteTimer);
  workspaceWriteTimer = setTimeout(() => {
    try { localStorage.setItem(WORKSPACE_STORAGE_KEY, lastWorkspace); } catch {}
  }, 300);
});
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    clearTimeout(workspaceWriteTimer);
    try { localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(useChartStore.getState().exportLayout())); } catch {}
  });
}
