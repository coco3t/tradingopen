/**
 * Pine Store (Zustand)
 * Manages Monaco editor tabs, multi-script localStorage + server persistence,
 * Pine Script compilation, multi-indicator overlay/sub-pane coexistence,
 * diagnostics, runtime logs, and strategy backtest results.
 */

import { create } from 'zustand';
import type { IChartingLibraryWidget } from 'charting_library';
import type { LibrarySymbolInfo } from 'datafeed-api';
import type {
  PineDiagnostic,
  PineLogEntry,
  StrategyReport,
  PineInputDef,
  PinePlotDef,
  PineScript,
} from '@tradingopen/shared';
import { PineEngine, type PineHlineDef, type PineMarketDependency } from '@tradingopen/pine-engine';
import type { Bar } from '@tradingopen/shared';
import { executePineBatch, invalidatePineWorkerContext, profilePine } from '../services/pineExecutionClient';
import type { PineBatchResponse, PineChartContext, PineStudyRequest } from '../services/pineExecutionBatch';
import { pineStudyBridge } from '../chart/pine-study-bridge';
import {
  constrainRustMacdInputDefinitions,
  resolveRustBuiltinStudyId,
  restoreRustBuiltinStudy,
  type RustBuiltinStudyId,
} from '../chart/rust-macd-study';
import { CryptoDatafeed } from '../chart/crypto-datafeed';
import { getReplayBars } from '../chart/replay-datafeed';
import { loadPineMarketBars, marketChartSymbol, parseMarketChartSymbol } from '../services/pineMarketData';
import { useAlertStore } from './alertStore';
import { api } from '../services/api';
import { useChartStore } from './chartStore';

export function validatePineInputs(defs: PineInputDef[], values: Record<string, unknown>): void {
  const byId = new Map(defs.map(def => [def.id, def]));
  for (const [id, value] of Object.entries(values)) {
    const def = byId.get(id);
    if (!def) throw new Error(`Unknown study input: ${id}`);
    const numeric = def.type === 'integer' || def.type === 'float';
    if (numeric ? typeof value !== 'number' || !Number.isFinite(value) || (def.type === 'integer' && !Number.isInteger(value))
      : def.type === 'bool' ? typeof value !== 'boolean' : typeof value !== 'string') {
      throw new Error(`Invalid value for study input: ${id}`);
    }
    if (numeric && ((def.minval !== undefined && (value as number) < def.minval) || (def.maxval !== undefined && (value as number) > def.maxval)))
      throw new Error(`Value out of range for study input: ${id}`);
    if (def.options && !def.options.includes(value as string | number)) throw new Error(`Invalid option for study input: ${id}`);
  }
}

// Advances even if a layout is changed away and then back during a run.
let layoutExecutionEpoch = 0;

export interface EditorTab {
  id: string;
  title: string;
  code: string;
  isModified: boolean;
  scriptId?: string;
}

export interface SavedPineScript {
  id: string;
  title: string;
  code: string;
  type: 'indicator' | 'strategy' | 'library';
  overlay: boolean;
  version: number;
  updatedAt: string;
  serverId?: string;
}

export interface ActivePineIndicator {
  scriptId: string;
  title: string;
  version: number;
  code: string;
  overlay: boolean;
  visible: boolean;
  inputsMeta: PineInputDef[];
  inputValues: Record<string, any>;
  plotsMeta: PinePlotDef[];
  styleOverrides?: Record<string, any>;
  builtinStudy?: RustBuiltinStudyId;
  hlines?: PineHlineDef[];
  drawingsCount: number;
}

const DEFAULT_PINE_SCRIPT = `//@version=5
indicator("My Custom Indicator", overlay=true)

// Input parameters
fastLength = input.int(9, "Fast EMA Length", minval=1)
slowLength = input.int(21, "Slow EMA Length", minval=1)

// Calculations
emaFast = ta.ema(close, fastLength)
emaSlow = ta.ema(close, slowLength)

// Plotting
plot(emaFast, "Fast EMA", color=color.blue, linewidth=2)
plot(emaSlow, "Slow EMA", color=color.orange, linewidth=2)

// Signals & Alerts
bullishCross = ta.crossover(emaFast, emaSlow)
bearishCross = ta.crossunder(emaFast, emaSlow)

plotshape(bullishCross, title="Buy Signal", location=location.belowbar, color=color.green, style=shape.triangleup, size=size.small, text="BUY")
plotshape(bearishCross, title="Sell Signal", location=location.abovebar, color=color.red, style=shape.triangledown, size=size.small, text="SELL")

if bullishCross
    log.info("Bullish EMA cross detected at " + str.tostring(close))
    alert("Bullish EMA crossover on " + syminfo.ticker, alert.freq_once_per_bar_close)
`;

const STORAGE_SAVED_SCRIPTS_KEY = 'tradingopen_saved_pine_scripts';
const STORAGE_WORKSPACE_KEY = 'tradingopen_pine_workspace_v1';

interface PersistedWorkspace {
  tabs: EditorTab[];
  activeTabId: string;
  activeIndicators: Array<{
    scriptId: string;
    title: string;
    version: number;
    code: string;
    overlay: boolean;
    visible: boolean;
    inputValues: Record<string, any>;
    styleOverrides?: Record<string, any>;
    builtinStudy?: RustBuiltinStudyId;
  }>;
  indicatorsByChart?: Record<string, PersistedWorkspace['activeIndicators']>;
}

/** Serializable Pine content embedded in a named chart workspace. */
export interface PineWorkspaceSnapshot {
  version: 1;
  indicatorsByChart: Record<string, PersistedWorkspace['activeIndicators']>;
}

function serializeIndicators(items: ActivePineIndicator[]): PersistedWorkspace['activeIndicators'] {
  return items.map(ind => ({
    scriptId: ind.scriptId, title: ind.title, version: ind.version, code: ind.code,
    overlay: ind.overlay, visible: ind.visible, inputValues: ind.inputValues,
    styleOverrides: ind.styleOverrides, builtinStudy: ind.builtinStudy,
  }));
}

function loadSavedScriptsFromStorage(): SavedPineScript[] {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_SCRIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedScripts(scripts: SavedPineScript[]): void {
  try {
    localStorage.setItem(STORAGE_SAVED_SCRIPTS_KEY, JSON.stringify(scripts));
  } catch {}
}

function loadWorkspaceFromStorage(): Partial<PersistedWorkspace> | null {
  try {
    const raw = localStorage.getItem(STORAGE_WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function persistWorkspace(
  tabs: EditorTab[],
  activeTabId: string,
  activeIndicators: ActivePineIndicator[]
): void {
  try {
    const state = usePineStore.getState();
    const byChart = { ...state.indicatorsByChart, [state.activeChartId]: activeIndicators };
    const payload: PersistedWorkspace = {
      tabs, activeTabId,
      activeIndicators: serializeIndicators(activeIndicators),
      indicatorsByChart: Object.fromEntries(Object.entries(byChart).map(([id, items]) => [id, serializeIndicators(items)])),
    };
    localStorage.setItem(STORAGE_WORKSPACE_KEY, JSON.stringify(payload));
  } catch {}
}

function toTradingViewColor(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s || s === 'na' || s === 'NaN') return undefined;
  if (s.toLowerCase() === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) return s;
  if (/^#[0-9a-fA-F]{8}$/.test(s)) {
    const aa = s.slice(7, 9).toUpperCase();
    if (aa === 'FF') return s.slice(0, 7);
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    const a = Number((parseInt(aa, 16) / 255).toFixed(3));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)$/i.test(s)) {
    return s;
  }
  return undefined;
}

function getPlotTypeName(p: PinePlotDef): string {
  if (p.join === false) return 'line_with_breaks';
  switch (p.type) {
    case 'histogram':
      return 'histogram';
    case 'cross':
      return 'cross';
    case 'area':
      return 'area';
    case 'columns':
      return 'columns';
    case 'circles':
      return 'circles';
    default:
      if (p.style === 1) return 'histogram';
      if (p.style === 3) return 'cross';
      if (p.style === 4) return 'area';
      if (p.style === 5) return 'columns';
      if (p.style === 6) return 'circles';
      if (p.style === 9) return 'step_line';
      return 'line';
  }
}

function getIntervalSeconds(interval: string): number {
  if (interval === 'D' || interval === '1D') return 86400;
  if (interval === 'W' || interval === '1W') return 604800;
  const mins = parseInt(interval, 10);
  return Number.isFinite(mins) && mins > 0 ? mins * 60 : 60;
}

const initialWorkspace = loadWorkspaceFromStorage();
const initialTabs: EditorTab[] =
  initialWorkspace?.tabs && initialWorkspace.tabs.length > 0
    ? initialWorkspace.tabs
    : [
        {
          id: 'tab_default',
          title: 'My Custom Indicator.pine',
          code: DEFAULT_PINE_SCRIPT,
          isModified: false,
        },
      ];
const initialActiveTabId =
  initialWorkspace?.activeTabId && initialTabs.some((t) => t.id === initialWorkspace.activeTabId)
    ? initialWorkspace.activeTabId
    : initialTabs[0].id;

function hydrateIndicators(items: PersistedWorkspace['activeIndicators']): ActivePineIndicator[] {
  return items.map(item => {
    const restored = restoreRustBuiltinStudy(item.scriptId, item.code, item.builtinStudy);
    return {
      ...item, ...restored, inputValues: item.inputValues ?? {}, styleOverrides: item.styleOverrides ?? {},
      inputsMeta: [], plotsMeta: [], drawingsCount: 0,
    };
  });
}

const initialChartState = useChartStore.getState();
const initialChartId = initialChartState.charts[initialChartState.activeChartIndex]?.id ?? '__default__';
// A v1 workspace owned its single list by the chart that was active on load.
const initialIndicatorsByChart: Record<string, ActivePineIndicator[]> = initialWorkspace?.indicatorsByChart
  ? Object.fromEntries(Object.entries(initialWorkspace.indicatorsByChart)
      .filter(([, items]) => Array.isArray(items))
      .map(([id, items]) => [id, hydrateIndicators(items)]))
  : { [initialChartId]: hydrateIndicators(initialWorkspace?.activeIndicators || []) };
const initialActiveIndicators = initialIndicatorsByChart[initialChartId] ?? [];

interface PineFrame {
  layoutEpoch: number;
  chartId: string;
  context: PineChartContext;
  bars: Bar[];
  sequence: number;
  receivedAt: number;
  boundary: boolean;
}

type PineStateUpdate = (state: PineState) => Partial<PineState>;
interface PineRenderBatch {
  frame: PineFrame;
  response: Promise<PineBatchResponse>;
  publish: (update: PineStateUpdate) => void;
}

interface PineState {
  tabs: EditorTab[];
  activeTabId: string;
  savedScripts: SavedPineScript[];
  diagnostics: PineDiagnostic[];
  logs: PineLogEntry[];
  strategyReport: StrategyReport | null;
  strategyReportScriptId: string | null;
  isCompiling: boolean;
  activeIndicators: ActivePineIndicator[];
  activeChartId: string;
  indicatorsByChart: Record<string, ActivePineIndicator[]>;
  settingsModalScriptId: string | null;
  lastSavedAt: number | null;

  // Actions
  setActiveTabId: (id: string) => void;
  updateCode: (id: string, code: string) => void;
  renameTab: (id: string, newTitle: string) => void;
  createTab: (title?: string, code?: string, scriptId?: string) => string;
  closeTab: (id: string) => void;
  closeOtherTabs: (keepId: string) => void;
  closeAllTabs: () => void;
  duplicateTab: (tabId: string) => string;
  saveScript: (tabId?: string, customTitle?: string) => Promise<SavedPineScript | null>;
  deleteSavedScript: (id: string) => Promise<void>;
  openSavedScript: (script: SavedPineScript) => string;
  loadSavedScripts: () => Promise<void>;
  setDiagnostics: (diagnostics: PineDiagnostic[]) => void;
  addLog: (entry: PineLogEntry) => void;
  clearLogs: () => void;
  compileAndAddToChart: (
    tabId?: string,
    overrideInputs?: Record<string, any>,
    overrideStyles?: Record<string, any>,
    forceOverlay?: boolean,
    customCode?: string,
    customTitle?: string,
    automatic?: boolean,
    batch?: PineRenderBatch,
    manualTarget?: { frame: PineFrame; isCurrent: () => boolean; studyVersion: string },
    builtinStudyOverride?: RustBuiltinStudyId
  ) => Promise<boolean>;
  addNewInstanceToChart: (tabId?: string) => Promise<boolean>;
  recalculateAllActiveIndicators: () => Promise<void>;
  openIndicatorSettings: (scriptId: string) => void;
  closeIndicatorSettings: () => void;
  updateIndicatorInputs: (
    scriptId: string,
    newValues: Record<string, any>,
    newStyles?: Record<string, any>
  ) => Promise<boolean>;
  moveIndicatorToPane: (scriptId: string, action: 'below' | 'above' | 'top') => Promise<void>;
  toggleIndicatorVisibility: (scriptId: string) => Promise<void>;
  removeActiveIndicator: (scriptId: string) => void;
  openIndicatorSource: (scriptId: string) => void;
  editorJumpTarget: { line: number; column?: number; timestamp: number } | null;
  jumpToEditorLocation: (line: number, column?: number) => void;
}

export const usePineStore = create<PineState>((set, get) => ({
  tabs: initialTabs,
  activeTabId: initialActiveTabId,
  savedScripts: loadSavedScriptsFromStorage(),
  diagnostics: [],
  logs: [
    {
      timestamp: Date.now(),
      barIndex: 120,
      message: 'TradingOpen Pine Script v5/v6 runtime ready',
      level: 'info',
    },
  ],
  strategyReport: null,
  strategyReportScriptId: null,
  isCompiling: false,
  activeIndicators: initialActiveIndicators,
  activeChartId: initialChartId,
  indicatorsByChart: initialIndicatorsByChart,
  settingsModalScriptId: null,
  lastSavedAt: null,
  editorJumpTarget: null,

  jumpToEditorLocation: (line: number, column = 1) => {
    set({ editorJumpTarget: { line, column, timestamp: Date.now() } });
  },

  setActiveTabId: (activeTabId: string) => {
    set({ activeTabId });
    const { tabs, activeIndicators } = get();
    persistWorkspace(tabs, activeTabId, activeIndicators);
  },

  updateCode: (id: string, code: string) => {
    const { tabs, activeTabId, activeIndicators } = get();
    const updated = tabs.map((t) => (t.id === id ? { ...t, code, isModified: true } : t));
    set({ tabs: updated });
    persistWorkspace(updated, activeTabId, activeIndicators);
  },

  renameTab: (id: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const formatted = trimmed.endsWith('.pine') ? trimmed : `${trimmed}.pine`;
    const { tabs, activeTabId, activeIndicators, savedScripts } = get();
    const target = tabs.find((t) => t.id === id);
    const updatedTabs = tabs.map((t) => (t.id === id ? { ...t, title: formatted, isModified: true } : t));
    let updatedSaved = savedScripts;
    if (target?.scriptId) {
      const cleanName = formatted.replace(/\.pine$/i, '');
      updatedSaved = savedScripts.map((s) =>
        s.id === target.scriptId ? { ...s, title: cleanName, updatedAt: new Date().toISOString() } : s
      );
      persistSavedScripts(updatedSaved);
    }
    set({ tabs: updatedTabs, savedScripts: updatedSaved });
    persistWorkspace(updatedTabs, activeTabId, activeIndicators);
  },

  createTab: (title = 'Untitled.pine', code = DEFAULT_PINE_SCRIPT, scriptId?: string) => {
    const { tabs, activeIndicators } = get();
    // If linked to an existing saved scriptId, reuse open tab
    if (scriptId) {
      const existing = tabs.find((t) => t.scriptId === scriptId);
      if (existing) {
        set({ activeTabId: existing.id });
        persistWorkspace(tabs, existing.id, activeIndicators);
        return existing.id;
      }
    }

    const normalizedTitle = title.endsWith('.pine') ? title : `${title}.pine`;
    // Reuse unmodified tab with identical title & code to prevent duplicate clutter
    const duplicate = tabs.find((t) => t.title === normalizedTitle && t.code === code && !t.isModified);
    if (duplicate) {
      set({ activeTabId: duplicate.id });
      persistWorkspace(tabs, duplicate.id, activeIndicators);
      return duplicate.id;
    }

    const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newTab: EditorTab = {
      id: newId,
      title: normalizedTitle,
      code,
      isModified: false,
      scriptId,
    };
    const nextTabs = [...tabs, newTab];
    set({ tabs: nextTabs, activeTabId: newId });
    persistWorkspace(nextTabs, newId, activeIndicators);
    return newId;
  },

  closeTab: (id: string) => {
    const { tabs, activeTabId, activeIndicators } = get();
    if (tabs.length <= 1) return; // Keep at least one tab

    const newTabs = tabs.filter((t) => t.id !== id);
    let newActiveId = activeTabId;
    if (activeTabId === id) {
      newActiveId = newTabs[newTabs.length - 1].id;
    }
    set({ tabs: newTabs, activeTabId: newActiveId });
    persistWorkspace(newTabs, newActiveId, activeIndicators);
  },

  closeOtherTabs: (keepId: string) => {
    const { tabs, activeIndicators } = get();
    const keepTab = tabs.find((t) => t.id === keepId);
    if (!keepTab) return;
    set({ tabs: [keepTab], activeTabId: keepId });
    persistWorkspace([keepTab], keepId, activeIndicators);
  },

  closeAllTabs: () => {
    const { activeIndicators } = get();
    const blankTab: EditorTab = {
      id: `tab_${Date.now()}`,
      title: 'Untitled.pine',
      code: DEFAULT_PINE_SCRIPT,
      isModified: false,
    };
    set({ tabs: [blankTab], activeTabId: blankTab.id });
    persistWorkspace([blankTab], blankTab.id, activeIndicators);
  },

  duplicateTab: (tabId: string) => {
    const { tabs } = get();
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return '';
    const newTitle = target.title.replace(/\.pine$/i, '') + ' (Copy)';
    return get().createTab(`${newTitle}.pine`, target.code);
  },

  saveScript: async (tabId?: string, customTitle?: string) => {
    const { tabs, activeTabId, savedScripts, activeIndicators } = get();
    const targetTab = tabs.find((t) => t.id === (tabId || activeTabId));
    if (!targetTab) return null;

    let compiledTitle = targetTab.title.replace(/\.pine$/i, '');
    let scriptType: 'indicator' | 'strategy' | 'library' = 'indicator';
    let overlay = true;
    let version = 5;

    try {
      const compiled = PineEngine.compile(targetTab.code);
      if (compiled.name && compiled.name !== 'Untitled Indicator') {
        compiledTitle = compiled.name;
      }
      scriptType = compiled.type || 'indicator';
      overlay = compiled.overlay !== false;
      version = compiled.version || 5;
    } catch {}

    const finalTitle = (customTitle || compiledTitle || 'Untitled Script').trim();
    const existingSaved = savedScripts.find(
      (s) => s.id === targetTab.scriptId || s.id === targetTab.id
    );
    const savedId = existingSaved?.id || targetTab.scriptId || `script_${Date.now()}`;
    const nowIso = new Date().toISOString();

    const record: SavedPineScript = {
      id: savedId,
      title: finalTitle,
      code: targetTab.code,
      type: scriptType,
      overlay,
      version,
      updatedAt: nowIso,
      serverId: existingSaved?.serverId,
    };

    // Sync to server if authenticated
    if (api.getToken()) {
      try {
        if (record.serverId) {
          await api.updateScript(record.serverId, {
            title: record.title,
            code: record.code,
          });
        } else {
          const created = await api.createScript({
            title: record.title,
            code: record.code,
            type: record.type,
            version: record.version,
            isPublic: false,
          });
          if (created?.id) {
            record.serverId = created.id;
          }
        }
      } catch (err) {
        console.warn('[PineStore] Cloud script save failed, kept locally:', err);
      }
    }

    const nextSaved = [record, ...savedScripts.filter((s) => s.id !== savedId)];
    const nextTabs = tabs.map((t) =>
      t.id === targetTab.id
        ? {
            ...t,
            title: `${finalTitle}.pine`,
            isModified: false,
            scriptId: savedId,
          }
        : t
    );

    persistSavedScripts(nextSaved);
    persistWorkspace(nextTabs, get().activeTabId, get().activeIndicators);

    set((state) => ({
      tabs: nextTabs,
      savedScripts: nextSaved,
      lastSavedAt: Date.now(),
      logs: [
        {
          timestamp: Date.now(),
          barIndex: 0,
          message: `Saved script "${finalTitle}" (${overlay ? 'Overlay' : 'Sub-pane'}, Pine v${version})`,
          level: 'info',
        },
        ...state.logs.slice(0, 499),
      ],
    }));

    // If this saved tab is currently active on the chart, hot-reload it
    const activeInd = get().activeIndicators.find(
      (ind) => ind.scriptId === targetTab.id || ind.scriptId === savedId
    );
    if (activeInd) {
      void get().compileAndAddToChart(targetTab.id);
    }

    return record;
  },

  deleteSavedScript: async (id: string) => {
    const { savedScripts, tabs, activeTabId, activeIndicators } = get();
    const target = savedScripts.find((s) => s.id === id);
    if (target?.serverId && api.getToken()) {
      try {
        await api.deleteScript(target.serverId);
      } catch {}
    }
    const nextSaved = savedScripts.filter((s) => s.id !== id);
    const nextTabs = tabs.map((t) => (t.scriptId === id ? { ...t, scriptId: undefined } : t));
    persistSavedScripts(nextSaved);
    persistWorkspace(nextTabs, get().activeTabId, get().activeIndicators);
    set({ savedScripts: nextSaved, tabs: nextTabs });
  },

  openSavedScript: (script: SavedPineScript) => {
    return get().createTab(`${script.title}.pine`, script.code, script.id);
  },

  loadSavedScripts: async () => {
    const local = loadSavedScriptsFromStorage();
    let merged = [...local];

    if (api.getToken()) {
      try {
        const remote: PineScript[] = await api.getScripts();
        for (const r of remote) {
          const exists = merged.find((s) => s.serverId === r.id || s.id === r.id);
          if (!exists) {
            let overlay = true;
            try {
              overlay = PineEngine.compile(r.code).overlay !== false;
            } catch {}
            merged.push({
              id: r.id,
              serverId: r.id,
              title: r.title,
              code: r.code,
              type: r.type || 'indicator',
              overlay,
              version: r.version || 5,
              updatedAt: r.updatedAt || new Date().toISOString(),
            });
          }
        }
        persistSavedScripts(merged);
      } catch {}
    }

    set({ savedScripts: merged });
  },

  setDiagnostics: (diagnostics: PineDiagnostic[]) => set({ diagnostics }),

  addLog: (entry: PineLogEntry) => {
    set((state) => ({
      logs: [entry, ...state.logs.slice(0, 499)],
    }));
  },

  clearLogs: () => set({ logs: [] }),

  compileAndAddToChart: async (
    tabId?: string,
    overrideInputs?: Record<string, any>,
    overrideStyles?: Record<string, any>,
    forceOverlay?: boolean,
    customCode?: string,
    customTitle?: string,
    automatic = false,
    batch?: PineRenderBatch,
    manualTarget?: { frame: PineFrame; isCurrent: () => boolean; studyVersion: string },
    builtinStudyOverride?: RustBuiltinStudyId
  ) => {
    const { tabs, activeTabId } = get();
    const frame = batch?.frame ?? manualTarget?.frame ?? currentPineFrame();
    const activeIndicators = indicatorsForChart(get(), frame.chartId);
    const targetId = tabId || activeTabId;
    const targetTab = tabs.find((t) => t.id === targetId);
    const existingIndicator = activeIndicators.find((ind) => ind.scriptId === targetId);

    const code = customCode ?? targetTab?.code ?? existingIndicator?.code;
    const builtinStudy = code
      ? resolveRustBuiltinStudyId(targetId, code, builtinStudyOverride ?? existingIndicator?.builtinStudy)
      : undefined;
    const fallbackTitle =
      customTitle ?? targetTab?.title.replace(/\.pine$/i, '') ?? existingIndicator?.title ?? 'Pine Indicator';

    if (!code) return false;

    const runtime = runtimeFor(frame.chartId);
    const runGen = ++nextPineRun;
    runtime.compileGenerationByScript.set(targetId, runGen);
    const { context, sequence } = frame;
    const bridge = pineStudyBridge.forChart(frame.chartId);
    const registration = chartDataSessions.get(frame.chartId);
    const studyVersion = automatic ? studyIdentity(existingIndicator) : undefined;
    const { timeframe: interval, endTime: replayCutoff } = context;
    const layoutEpoch = layoutExecutionEpoch;
    const layout = useChartStore.getState();
    const layoutIdentity = { id: layout.savedLayoutId, source: layout.savedLayoutSource, revision: layout.layoutRevision };
    const isCurrentRun = () => frame.layoutEpoch === layoutEpoch && layoutEpoch === layoutExecutionEpoch &&
      useChartStore.getState().savedLayoutId === layoutIdentity.id &&
      useChartStore.getState().savedLayoutSource === layoutIdentity.source &&
      useChartStore.getState().layoutRevision === layoutIdentity.revision && !!bridge && bridge.isValid() && context.generation === runtime.generation &&
      (!registration || (chartDataSessions.get(frame.chartId) === registration && sessionMatchesActiveContext(registration))) &&
      (manualTarget ? manualTarget.isCurrent() && studyIdentity(indicatorsForChart(get(), frame.chartId).find(ind => ind.scriptId === targetId)) === manualTarget.studyVersion :
        automatic ? (get().activeChartId === frame.chartId || !!registration) : get().activeChartId === frame.chartId) &&
      (!automatic || studyIdentity(indicatorsForChart(get(), frame.chartId).find(ind => ind.scriptId === targetId)) === studyVersion) &&
      runtime.compileGenerationByScript.get(targetId) === runGen &&
      (!automatic || (runtime.renderedPineFrames.get(targetId)?.sequence ?? 0) <= sequence) &&
      (automatic || customCode !== undefined || !targetTab || get().tabs.find(tab => tab.id === targetId)?.code === code);
    const publish = (update: PineStateUpdate) => {
      const guarded: PineStateUpdate = state => isCurrentRun() ? update(state) : state;
      if (batch) batch.publish(guarded);
      else set(guarded);
    };

    runtime.pendingPineRuns.set(targetId, runGen);
    if (!automatic) {
      if (!manualTarget) pendingManualRuns.add(runGen);
      if (!manualTarget) set({ isCompiling: true, diagnostics: [] });
    }

    try {
      const resolvedStyles = structuredClone(overrideStyles || existingIndicator?.styleOverrides || {});
      const resolvedInputs = structuredClone({ ...existingIndicator?.inputValues, ...overrideInputs });
      const { symbol: ticker, exchange } = context.externalMarket
        ? { symbol: context.symbol, exchange: undefined }
        : parseMarketChartSymbol(context.symbol);
      const bars = batch ? frame.bars : await loadFrameBars(frame);
      if (!isCurrentRun()) return false;
      const response = await (batch?.response ?? executePineBatch({
        context,
        studies: [{ id: targetId, code, inputs: resolvedInputs, styles: resolvedStyles }],
        activeIds: [...new Set([...indicatorsForChart(get(), frame.chartId).filter(ind => ind.visible).map(ind => ind.scriptId), targetId])],
      }, bars, isCurrentRun, frame.chartId));
      if (!isCurrentRun()) return false;
      const evaluated = response.studies.find(study => study.id === targetId);
      if (!evaluated) return false;
      const { compiled, result: execResult, tailFrom, inputs: resolvedInputValues } = evaluated;
      if (evaluated.error !== undefined) throw new Error(evaluated.error);
      if (!compiled) return false;
      const inputsMeta = constrainRustMacdInputDefinitions(builtinStudy, compiled.inputs || []);
      if (resolvedInputValues) validatePineInputs(inputsMeta, resolvedInputValues);
      if (overrideInputs) validatePineInputs(inputsMeta, overrideInputs);
      const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === 'error');
      if (errors.length) {
        if (get().activeChartId !== frame.chartId) return false;
        publish(state => ({
          diagnostics: compiled.diagnostics,
          logs: [{
            timestamp: Date.now(),
            barIndex: 0,
            message: `Compilation failed with ${errors.length} error(s): ${errors[0].message} (line ${errors[0].line})`,
            level: 'error',
          }, ...state.logs.slice(0, 499)],
        }));
        return false;
      }
      if (!automatic && !manualTarget) publish(() => ({ diagnostics: compiled.diagnostics }));
      if (!bars.length) throw new Error('No candles are available for the selected Pine chart and time range.');
      if (!execResult || !resolvedInputValues) return false;

      const title = compiled.title || fallbackTitle;
      const isOverlay = forceOverlay !== undefined ? forceOverlay : compiled.overlay !== false;
      const slotKind: 'overlay' | 'pane' = isOverlay ? 'overlay' : 'pane';

      const runtimePlotsMeta =
        execResult.plotsMeta && execResult.plotsMeta.length > 0
          ? execResult.plotsMeta
          : compiled.plots || [];
      const runtimeHlines =
        execResult.hlines && execResult.hlines.length > 0
          ? execResult.hlines
          : compiled.hlines || [];

      const linePlotTypes = new Set(['line', 'linebr', 'histogram', 'cross', 'area', 'areabr', 'circles', 'columns']);
      const visiblePlots = runtimePlotsMeta.filter((p) => p.display !== 0 && resolvedStyles[p.id]?.visible !== false);
      const visibleLinePlots = visiblePlots.filter((p) => linePlotTypes.has(p.type));
      const visibleHlines = runtimeHlines.filter((h) => h.display !== 0 && resolvedStyles[h.id]?.visible !== false);
      const ohlcSeries = (type: 'candles' | 'bars') => visiblePlots.filter((p) => p.type === type).map((p) => ({
        values: execResult.ohlcPlotsData?.[p.id] || [],
        colorOverride: resolvedStyles[p.id]?.color,
      }));
      const candles = ohlcSeries('candles');
      const plottedBars = ohlcSeries('bars');
      const barColors = execResult.barColors || [];

      if (visibleLinePlots.length || visibleHlines.length || candles.length || plottedBars.length || barColors.some(Boolean)) {
        const slot = bridge!.allocateStudySlot(targetId, slotKind, {
          lines: visibleLinePlots.length + visibleHlines.length,
          candles: candles.length,
          bars: plottedBars.length,
        });
        const commitPlots = () => bridge!.setPinePlotSeries(
          slot,
          bars || [],
          visibleLinePlots.map((p) => ({
            values: execResult.plotsData[p.id] || [],
            colors: execResult.plotColorsData?.[p.id],
            color: resolvedStyles[p.id]?.color || p.color,
          })),
          visibleHlines.map((h) => ({ ...h, color: resolvedStyles[h.id]?.color || h.color })),
          candles,
          plottedBars,
          barColors,
          tailFrom,
          { epoch: context.replayEpoch, cutoff: replayCutoff },
        );

        const overrides: Record<string, any> = {};
        visibleLinePlots.forEach((p, index) => {
          const titleKey = `plot ${index + 1}`;
          const style = resolvedStyles[p.id];
          const color = toTradingViewColor(style?.color || p.color);
          if (color) overrides[`${titleKey}.color`] = color;
          overrides[`${titleKey}.linewidth`] = style?.linewidth ?? p.linewidth ?? 1;
          overrides[`${titleKey}.plottype`] = getPlotTypeName(p);
          overrides[`${titleKey}.linestyle`] = 0;
        });
        visibleHlines.forEach((h, index) => {
          const titleKey = `plot ${visibleLinePlots.length + index + 1}`;
          overrides[`${titleKey}.color`] = toTradingViewColor(resolvedStyles[h.id]?.color || h.color) || '#787B86';
          overrides[`${titleKey}.linewidth`] = resolvedStyles[h.id]?.linewidth ?? h.linewidth ?? 1;
          overrides[`${titleKey}.linestyle`] = h.linestyle === 'dashed' ? 2 : h.linestyle === 'dotted' ? 1 : 0;
          overrides[`${titleKey}.plottype`] = 'line';
        });

        const applied = await bridge!.applyStudyToChart(targetId, slot, overrides, isCurrentRun, commitPlots);
        if (!applied) return false;
      } else {
        bridge!.removeStudyFromChart(targetId, true);
      }

      if (!isCurrentRun()) return false;

      // 5. Collect plotshape signals and synchronize Pine drawings isolated to targetId
      const shapeSignals: Array<{
        time: number;
        price: number;
        isUp: boolean;
        text?: string;
        color?: string;
        textColor?: string;
        shape?: string;
        size?: string;
        location?: string;
      }> = [];
      for (const cmd of execResult.drawings?.commands || []) {
        if (cmd.type !== 'shape' && cmd.type !== 'char' && cmd.type !== 'arrow') continue;
        if (typeof cmd.time !== 'number' || typeof cmd.price !== 'number') continue;
        if (!Number.isFinite(cmd.time) || !Number.isFinite(cmd.price)) continue;
        const raw = (cmd.raw || {}) as Record<string, any>;
        const plotId = raw.plotId ? String(raw.plotId) : '';
        if (plotId && resolvedStyles[plotId]?.visible === false) continue;
        const loc = String(raw.location || 'abovebar');
        const styleStr = String(cmd.style || raw.shape || '');
        const isUp = loc === 'belowbar' || loc === 'bottom' || styleStr.includes('up');
        shapeSignals.push({
          time: cmd.time,
          price: cmd.price,
          isUp,
          text: cmd.text || '',
          color: (plotId && resolvedStyles[plotId]?.color) || cmd.color,
          textColor: cmd.textColor,
          shape: styleStr,
          size: cmd.size,
          location: loc,
        });
      }

      if (tailFrom === undefined) await bridge!.syncPineDrawingsForScript(
        targetId,
        execResult.drawings?.commands || [],
        bars || [],
        shapeSignals,
        execResult.bgColors?.some(Boolean) ? execResult.bgColors : undefined,
        compiled.fills,
        execResult.plotsData,
        runtimeHlines
      );

      if (!isCurrentRun()) return false;

      runtime.renderedPineFrames.set(targetId, { sequence, batch: response.id });

      const newLogs = automatic
        ? execResult.logs.filter((log) => log.barIndex >= bars.length - 1)
        : [...execResult.logs];
      // Alert delivery is keyed by crypto exchange; external symbols cannot safely use it.
      if (replayCutoff === undefined && !context.externalMarket) {
        const background = get().activeChartId !== frame.chartId;
        const alerts = useAlertStore.getState().recordPineAlerts({
          chartId: frame.chartId,
          scriptId: targetId,
          scriptTitle: title,
          symbol: ticker,
          exchange: exchange!,
          resolution: interval,
          events: execResult.alerts,
          bars,
          allowLegacyServerDelivery: !background,
          background,
          scriptVersion: code,
          isCurrent: isCurrentRun,
        });
        for (const alert of alerts) {
          newLogs.push({ timestamp: alert.timestamp, barIndex: alert.barIndex, message: alert.message, level: 'info' });
        }
      }
      if (!automatic) newLogs.push({
        timestamp: Date.now(),
        barIndex: bars.length,
        message: `Study "${title}" (${isOverlay ? 'Overlay' : 'Pane'}, Pine v${compiled.version}) compiled and applied: ${execResult.drawings.commands.length} drawings, ${visibleLinePlots.length} plots`,
        level: 'info',
      });

      const nextIndicator: ActivePineIndicator = {
        scriptId: targetId,
        title,
        version: compiled.version,
        code,
        builtinStudy,
        overlay: isOverlay,
        visible: true,
        inputsMeta,
        inputValues: resolvedInputValues,
        plotsMeta: runtimePlotsMeta,
        styleOverrides: resolvedStyles,
        hlines: runtimeHlines,
        drawingsCount: execResult.drawings.commands.length,
      };

      const plotted = pineStudyBridge.getPlotSnapshots(frame.chartId).find(item => item.scriptId === targetId);
      const previousExport = runtime.exportSnapshots.get(targetId);
      const invalidTail = tailFrom !== undefined && (!previousExport || previousExport.unsupported ||
        previousExport.generation !== context.generation || previousExport.identity !== studyIdentity(nextIndicator) ||
        JSON.stringify(previousExport.bars.slice(0, tailFrom)) !== JSON.stringify(bars.slice(0, tailFrom)));
      const unsupportedPlots = visiblePlots.some(plot => !linePlotTypes.has(plot.type));
      runtime.exportSnapshots.set(targetId, { sequence, generation: context.generation, identity: studyIdentity(nextIndicator),
        bars: bars.map(bar => ({ ...bar })), unsupported: unsupportedPlots || invalidTail || (!!(visibleLinePlots.length || visibleHlines.length) && (!plotted || plotted.lineSeries.length !== visibleLinePlots.length)),
        columns: plotted ? [
          ...visibleLinePlots.map((plot, index) => ({ title: `${title}: ${plot.title || plot.id}`, values: bars.map((_, barIndex) => plotted.lineSeries[index]?.values[barIndex] ?? null) })),
          ...visibleHlines.map(hline => ({ title: `${title}: ${hline.title || hline.id}`, values: bars.map(() => hline.price) })),
        ] : [] });

      publish((state) => {
        const currentIndicators = indicatorsForChart(state, frame.chartId);
        const existsIdx = currentIndicators.findIndex((ind) => ind.scriptId === targetId);
        const previous = currentIndicators[existsIdx];
        const nextActive = automatic && previous &&
          previous.title === nextIndicator.title && previous.version === nextIndicator.version &&
          previous.drawingsCount === nextIndicator.drawingsCount &&
          JSON.stringify(previous.inputsMeta) === JSON.stringify(nextIndicator.inputsMeta) &&
          JSON.stringify(previous.inputValues) === JSON.stringify(nextIndicator.inputValues) &&
          JSON.stringify(previous.plotsMeta) === JSON.stringify(nextIndicator.plotsMeta) &&
          JSON.stringify(previous.hlines) === JSON.stringify(nextIndicator.hlines)
          ? currentIndicators :
          existsIdx >= 0
            ? currentIndicators.map((ind, i) => (i === existsIdx ? nextIndicator : ind))
            : [...currentIndicators, nextIndicator];
        const commitDependencies = () => {
          if (evaluated.secondaryDependencies !== undefined) {
            runtime.secondaryDependencies.set(targetId, {
              generation: context.generation, identity: studyIdentity(nextIndicator)!, complete: true,
              dependencies: evaluated.secondaryDependencies.map(dependency => ({ ...dependency })),
            });
          } else {
            const previous = runtime.secondaryDependencies.get(targetId);
            if (previous && previous.identity === studyIdentity(nextIndicator)) previous.complete = false;
            else runtime.secondaryDependencies.delete(targetId);
          }
        };
        if (state.activeChartId !== frame.chartId) {
          commitDependencies();
          return nextActive === currentIndicators ? state : {
            indicatorsByChart: { ...state.indicatorsByChart, [frame.chartId]: nextActive },
          };
        }
        const nextTabs = automatic ? state.tabs : state.tabs.map((t) =>
          t.id === targetId && t.code === code ? { ...t, isModified: false } : t
        );
        if (!automatic) persistWorkspace(nextTabs, state.activeTabId, nextActive);
        commitDependencies();
        const reportUpdate = execResult.strategyReport
          ? { strategyReport: execResult.strategyReport, strategyReportScriptId: targetId }
          : state.strategyReportScriptId === targetId ? { strategyReport: null, strategyReportScriptId: null } : {};
        if (nextTabs === state.tabs && nextActive === state.activeIndicators && !newLogs.length && !Object.keys(reportUpdate).length) return state;
        return {
          ...reportUpdate,
          tabs: nextTabs,
          activeIndicators: nextActive,
          logs: newLogs.length ? [...newLogs, ...state.logs].slice(0, 500) : state.logs,
        };
      });

      // The committed indicator is now the baseline for retrying a newer frame.
      if (manualTarget) manualTarget.studyVersion = studyIdentity(nextIndicator)!;

      return true;
    } catch (err: any) {
      if (!isCurrentRun()) return false;
      // Failed manual edits retain the last successful render and report.
      if (!existingIndicator || automatic) runtime.renderedPineFrames.delete(targetId);
      if (get().activeChartId !== frame.chartId) return false;
      publish((state) => ({
        ...(!existingIndicator && state.strategyReportScriptId === targetId ? { strategyReport: null, strategyReportScriptId: null } : {}),
        diagnostics: [
          {
            severity: 'error',
            message: err.message || 'Compilation failed',
            line: 1,
            column: 1,
          },
        ],
        logs: [
          {
            timestamp: Date.now(),
            barIndex: 0,
            message: `Compilation error: ${err.message || 'Unknown error'}`,
            level: 'error',
          },
          ...state.logs.slice(0, 499),
        ],
      }));
      return false;
    } finally {
      if (runtime.pendingPineRuns.get(targetId) === runGen) runtime.pendingPineRuns.delete(targetId);
      const wasManual = pendingManualRuns.delete(runGen);
      if (wasManual && !manualTarget && pendingManualRuns.size === 0) set({ isCompiling: false });
      // A frame can arrive while a manual compile owns this study. If its queued
      // pass skipped that study, retry the latest data once the manual run ends.
      if (!automatic && isCurrentRun() && runtime.latestFrame && runtime.latestFrame.sequence > sequence) {
        queuePineRecalculation(runtime.latestFrame);
      }
    }
  },

  addNewInstanceToChart: async (tabId?: string) => {
    const { tabs, activeTabId, activeIndicators } = get();
    const sourceId = tabId || activeTabId;
    const sourceTab = tabs.find((t) => t.id === sourceId);
    if (!sourceTab) return false;
    const count = activeIndicators.filter((i) => i.scriptId.startsWith(sourceId)).length + 1;
    const instanceId = `${sourceId}_inst_${Date.now().toString(36)}`;
    const baseTitle = sourceTab.title.replace(/\.pine$/i, '');
    const instanceTitle = `${baseTitle} #${count}`;
    return get().compileAndAddToChart(
      instanceId,
      undefined,
      undefined,
      undefined,
      sourceTab.code,
      instanceTitle
    );
  },

  recalculateAllActiveIndicators: async () => {
    enqueuePineFrame(currentPineFrame());
    await drainPineFrames();
  },

  openIndicatorSettings: (scriptId: string) => {
    const indicator = get().activeIndicators.find(ind => ind.scriptId === scriptId);
    if (indicator && !runtimeFor(get().activeChartId).renderedPineFrames.has(scriptId) && !indicator.inputsMeta.length && !indicator.plotsMeta.length) {
      try {
        const { inputs, plots, hlines } = PineEngine.compile(indicator.code, indicator.styleOverrides);
        const inputsMeta = constrainRustMacdInputDefinitions(indicator.builtinStudy, inputs);
        set(state => ({
          activeIndicators: state.activeIndicators.map(ind => ind === indicator ? { ...ind, inputsMeta, plotsMeta: plots, hlines } : ind),
          settingsModalScriptId: scriptId,
        }));
        return;
      } catch {}
    }
    set({ settingsModalScriptId: scriptId });
  },

  closeIndicatorSettings: () => set({ settingsModalScriptId: null }),

  updateIndicatorInputs: async (
    scriptId: string,
    newValues: Record<string, any>,
    newStyles?: Record<string, any>
  ) => {
    const ind = get().activeIndicators.find((i) => i.scriptId === scriptId);
    if (!ind) return false;
    const styles = newStyles || ind.styleOverrides || {};
    validatePineInputs(ind.inputsMeta, newValues);
    return await get().compileAndAddToChart(scriptId, newValues, styles, ind.overlay, ind.code, ind.title);
  },

  moveIndicatorToPane: async (scriptId: string, action: 'below' | 'above' | 'top') => {
    const ind = get().activeIndicators.find((i) => i.scriptId === scriptId);
    if (!ind) return;
    const isOverlay = action === 'top';
    set(state => {
      const nextActive = state.activeIndicators.map(item => item.scriptId === scriptId ? { ...item, overlay: isOverlay } : item);
      persistWorkspace(state.tabs, state.activeTabId, nextActive);
      return { activeIndicators: nextActive };
    });
    pineStudyBridge.clearStudyForChart(get().activeChartId, scriptId, true, false);
    await get().compileAndAddToChart(scriptId, ind.inputValues, ind.styleOverrides, isOverlay, ind.code, ind.title);
  },

  toggleIndicatorVisibility: async (scriptId: string) => {
    const ind = get().activeIndicators.find((i) => i.scriptId === scriptId);
    if (!ind) return;
    const nextVisible = !ind.visible;
    set((state) => {
      const nextActive = state.activeIndicators.map((item) =>
        item.scriptId === scriptId ? { ...item, visible: nextVisible } : item
      );
      persistWorkspace(state.tabs, state.activeTabId, nextActive);
      return { activeIndicators: nextActive };
    });
    if (!nextVisible) {
      runtimeFor(get().activeChartId).compileGenerationByScript.delete(scriptId);
      runtimeFor(get().activeChartId).renderedPineFrames.delete(scriptId);
      runtimeFor(get().activeChartId).secondaryDependencies.delete(scriptId);
      pineStudyBridge.clearStudyForChart(get().activeChartId, scriptId, false);
    } else {
      await get().compileAndAddToChart(scriptId, ind.inputValues, ind.styleOverrides, ind.overlay, ind.code, ind.title);
    }
  },

  removeActiveIndicator: (scriptId: string) => {
    runtimeFor(get().activeChartId).compileGenerationByScript.delete(scriptId);
    runtimeFor(get().activeChartId).renderedPineFrames.delete(scriptId);
    runtimeFor(get().activeChartId).secondaryDependencies.delete(scriptId);
    pineStudyBridge.clearStudyForChart(get().activeChartId, scriptId, true);
    set((state) => {
      const nextActive = state.activeIndicators.filter((i) => i.scriptId !== scriptId);
      persistWorkspace(state.tabs, state.activeTabId, nextActive);
      return {
        activeIndicators: nextActive,
        ...(state.strategyReportScriptId === scriptId ? { strategyReport: null, strategyReportScriptId: null } : {}),
        settingsModalScriptId:
          state.settingsModalScriptId === scriptId ? null : state.settingsModalScriptId,
      };
    });
  },

  openIndicatorSource: (scriptId: string) => {
    const { tabs, activeIndicators } = get();
    const existingTab = tabs.find((t) => t.id === scriptId);
    if (existingTab) {
      get().setActiveTabId(existingTab.id);
      return;
    }
    const ind = activeIndicators.find((i) => i.scriptId === scriptId);
    if (ind) {
      // Re-open closed source tab keeping the same tab id so edits stay linked
      const restoredTab: EditorTab = {
        id: ind.scriptId,
        title: `${ind.title}.pine`,
        code: ind.code,
        isModified: false,
      };
      const nextTabs = [...tabs, restoredTab];
      set({ tabs: nextTabs, activeTabId: restoredTab.id });
      persistWorkspace(nextTabs, restoredTab.id, activeIndicators);
    }
  },
}));

function indicatorsForChart(state: PineState, chartId: string): ActivePineIndicator[] {
  return state.activeChartId === chartId ? state.activeIndicators : state.indicatorsByChart[chartId] ?? [];
}

function studyIdentity(study: ActivePineIndicator | undefined): string | undefined {
  return study && JSON.stringify([study.scriptId, study.code, study.visible, study.overlay,
    study.inputValues, study.styleOverrides, study.builtinStudy, study.title, study.version, study.plotsMeta, study.hlines]);
}

type ChartDataSessionOptions = { chartId: string; widget: IChartingLibraryWidget; symbol: string; interval: string; replayCutoff?: number; replayEpoch?: number; externalMarket?: boolean };
type ChartDataSession = ChartDataSessionOptions & { bars: Bar[]; symbolInfo?: PineChartContext['symbolInfo']; publish?: (bars: readonly Bar[]) => void };
const chartDataSessions = new Map<string, ChartDataSession>();
let externalFeedPolicy = false;
let feedPolicyOwner: object | undefined;

/** Installs the app's feed policy before any chart can run. Stale releases cannot change it. */
export function installPineFeedPolicy(external: boolean): () => void {
  const owner = {};
  feedPolicyOwner = owner;
  setPineFeedPolicy(external);
  return () => {
    if (feedPolicyOwner !== owner) return;
    feedPolicyOwner = undefined;
    // While no app owns a feed, do not revive the global crypto fallback.
    setPineFeedPolicy(true);
  };
}

function setPineFeedPolicy(external: boolean): void {
  if (externalFeedPolicy === external) return;
  externalFeedPolicy = external;
  for (const chartId of chartRuntimes.keys()) {
    invalidateChartRuntime(chartId);
    invalidatePineWorkerContext(chartId);
  }
}

// Until the canvas publishes a replacement data session, an old symbol or
// replay boundary cannot submit even if it is still registered.
function sessionMatchesActiveContext(session: ChartDataSession): boolean {
  const chart = useChartStore.getState();
  const pane = chart.charts.find(item => item.id === session.chartId);
  return !!pane && (!externalFeedPolicy || !!session.externalMarket) && session.symbol === (session.externalMarket ? pane.symbol.trim().toUpperCase() : marketChartSymbol(pane.symbol)) && session.interval === pane.interval &&
    session.replayCutoff === (chart.isReplayActive ? chart.replayCutoffTime : undefined) &&
    (session.replayEpoch === undefined || session.replayEpoch === chart.replayEpoch);
}

/** Update an existing study only through the widget that owns its current data session. */
export function updatePineChartStudyInputs(chartId: string, widget: IChartingLibraryWidget, scriptId: string, values: Record<string, any>): Promise<boolean> {
  const session = chartDataSessions.get(chartId);
  const runtime = chartRuntimes.get(chartId);
  const indicator = indicatorsForChart(usePineStore.getState(), chartId).find(item => item.scriptId === scriptId);
  if (!session || session.widget !== widget || !sessionMatchesActiveContext(session) || !runtime?.latestFrame || !indicator) {
    return Promise.resolve(false);
  }
  validatePineInputs(indicator.inputsMeta, values);
  const frame = runtime.latestFrame;
  const studyVersion = studyIdentity(indicator)!;
  return usePineStore.getState().compileAndAddToChart(scriptId, values, indicator.styleOverrides, indicator.overlay,
    indicator.code, indicator.title, false, undefined, {
      frame, studyVersion,
      isCurrent: () => chartDataSessions.get(chartId) === session && session.widget === widget && sessionMatchesActiveContext(session),
    });
}

/** Tentative historical dependencies of an applied study, scoped to its current chart session.
 * This does not imply a live subscription or a current market connection. */
export function getPineSecondaryDependencies(chartId: string, widget: IChartingLibraryWidget, studyId: string): PineMarketDependency[] | undefined {
  const session = chartDataSessions.get(chartId);
  const runtime = chartRuntimes.get(chartId);
  const indicator = indicatorsForChart(usePineStore.getState(), chartId).find(item => item.scriptId === studyId);
  const snapshot = runtime?.secondaryDependencies.get(studyId);
  if (!session || session.widget !== widget || !sessionMatchesActiveContext(session) || !runtime || !indicator?.visible ||
      !snapshot || !snapshot.complete || snapshot.generation !== runtime.generation || snapshot.identity !== studyIdentity(indicator)) return undefined;
  return snapshot.dependencies.map(dependency => ({ ...dependency }));
}

/** Only return outputs committed for the current chart session and exact source bars. */
export function getPineCsvSnapshot(chartId: string, widget: IChartingLibraryWidget, bars: readonly Bar[]): Array<{ title: string; times: number[]; values: (number | null)[] }> {
  const session = chartDataSessions.get(chartId);
  const runtime = chartRuntimes.get(chartId);
  if (!session || session.widget !== widget || !sessionMatchesActiveContext(session) || !runtime?.latestFrame ||
      runtime.pendingPineRuns.size || runtime.recalcTask || runtime.queuedFrames.length || runtime.barsReloadTimer !== undefined ||
      JSON.stringify(session.bars) !== JSON.stringify(bars)) throw new Error('Pine output is not ready for the current chart data');
  const studies = indicatorsForChart(usePineStore.getState(), chartId).filter(item => item.visible);
  const columns: Array<{ title: string; times: number[]; values: (number | null)[] }> = [];
  for (const study of studies) {
    const snapshot = runtime.exportSnapshots.get(study.scriptId);
    if (!snapshot || snapshot.generation !== runtime.generation || snapshot.sequence !== runtime.latestFrame.sequence ||
        snapshot.identity !== studyIdentity(study) || JSON.stringify(snapshot.bars) !== JSON.stringify(session.bars))
      throw new Error('Pine output is not ready for the current chart data');
    if (snapshot.unsupported) throw new Error('This Pine study has output types unavailable for CSV export');
    for (const column of snapshot.columns) columns.push({ ...column, times: snapshot.bars.map(bar => bar.time / 1000) });
  }
  return columns;
}

/** The owner publishes the actual displayed data session, never a shared-market cache. */
export function registerPineChartSession(options: ChartDataSessionOptions): { publish(bars: readonly Bar[]): void; setSymbolInfo(info: LibrarySymbolInfo): void; dispose(): void } {
  const session: ChartDataSession = { ...options, symbol: options.externalMarket ? options.symbol.trim().toUpperCase() : marketChartSymbol(options.symbol), bars: [] };
  chartDataSessions.set(session.chartId, session);
  pineStudyBridge.registerChart(session.chartId, session.widget);
  // Replacing an active data session (symbol or interval change) releases the
  // previous bridge registration while the canvas adapter itself stays alive.
  // Restore focus only if this pane is still active; background sessions must
  // never steal the active widget.
  const chart = useChartStore.getState();
  if (chart.charts[chart.activeChartIndex]?.id === session.chartId) {
    pineStudyBridge.setWidget(session.widget, session.chartId);
  }
  // Even the same adapter with a new symbol or replay boundary is a new data lifetime.
  invalidateChartRuntime(session.chartId);
  invalidatePineWorkerContext(session.chartId);
  const handle = {
    publish(bars: readonly Bar[]) {
      if (chartDataSessions.get(session.chartId) !== session) return;
      const runtime = runtimeFor(session.chartId);
      const filtered = session.replayCutoff === undefined ? bars : getReplayBars([...bars], session.interval, session.replayCutoff);
      const snapshot = filtered.map(bar => ({ ...bar }));
      session.bars = snapshot;
      const last = runtime.latestFrame?.bars.at(-1);
      const next = snapshot.at(-1);
      const frame: PineFrame = {
        layoutEpoch: layoutExecutionEpoch,
        chartId: session.chartId,
        context: { generation: runtime.generation, symbol: session.symbol,
          exchange: session.externalMarket ? undefined : parseMarketChartSymbol(session.symbol).exchange, timeframe: session.interval, endTime: session.replayCutoff, replayEpoch: session.replayEpoch, externalMarket: session.externalMarket, symbolInfo: session.symbolInfo },
        bars: snapshot, sequence: ++runtime.nextFrame, receivedAt: performance.now(),
        boundary: Boolean(last && next && (last.time !== next.time || last.isClosed !== next.isClosed)),
      };
      runtime.latestFrame = frame;
      queuePineRecalculation(frame);
    },
    setSymbolInfo(info: LibrarySymbolInfo) {
      if (chartDataSessions.get(session.chartId) !== session) return;
      const extendedInfo = info as LibrarySymbolInfo & { base_currency?: string; basecurrency?: string; 'base-currency'?: string };
      const metadata = { name: info.name, ticker: info.ticker, exchange: info.exchange, description: info.description,
        type: info.type, timezone: info.timezone, session: info.session, currency: info.currency_code,
        basecurrency: extendedInfo.basecurrency ?? extendedInfo.base_currency ?? extendedInfo['base-currency'],
        minmove: info.minmov, pricescale: info.pricescale };
      if (JSON.stringify(metadata) === JSON.stringify(session.symbolInfo)) return;
      session.symbolInfo = metadata;
      invalidateChartRuntime(session.chartId);
      invalidatePineWorkerContext(session.chartId);
      if (session.bars.length) handle.publish(session.bars);
    },
    dispose() {
      if (chartDataSessions.get(session.chartId) !== session) return;
      chartDataSessions.delete(session.chartId);
      invalidateChartRuntime(session.chartId);
      invalidatePineWorkerContext(session.chartId);
      pineStudyBridge.releaseChart(session.chartId, session.widget);
    },
  };
  session.publish = handle.publish;
  return handle;
}

/** Replace one chart's studies and invalidate only its pending work. */
export function replacePineChartIndicators(chartId: string, indicators: ActivePineIndicator[]): void {
  const state = usePineStore.getState();
  const previous = indicatorsForChart(state, chartId);
  const snapshot = structuredClone(indicators);
  invalidateChartRuntime(chartId);
  invalidatePineWorkerContext(chartId);
  for (const study of previous) {
    if (studyIdentity(study) !== studyIdentity(snapshot.find(item => item.scriptId === study.scriptId))) {
      pineStudyBridge.clearStudyForChart(chartId, study.scriptId, true);
    }
  }
  usePineStore.setState(current => ({
    indicatorsByChart: { ...current.indicatorsByChart, [chartId]: snapshot },
    ...(current.activeChartId === chartId ? { activeIndicators: snapshot, strategyReport: null, strategyReportScriptId: null } : {}),
  }));
  const next = usePineStore.getState();
  persistWorkspace(next.tabs, next.activeTabId, next.activeIndicators);
  const registered = chartDataSessions.get(chartId);
  const session = externalFeedPolicy && !registered?.externalMarket ? undefined : registered;
  if (session) session.publish?.(session.bars);
  else if (next.activeChartId === chartId) queuePineRecalculation(currentPineFrame());
}

type ChartRuntime = {
  generation: number;
  nextFrame: number;
  latestFrame?: PineFrame;
  queuedFrames: PineFrame[];
  recalcTask?: Promise<void>;
  barsReloadTimer?: number;
  compileGenerationByScript: Map<string, number>;
  pendingPineRuns: Map<string, number>;
  renderedPineFrames: Map<string, { sequence: number; batch: number }>;
  exportSnapshots: Map<string, PineExportSnapshot>;
  secondaryDependencies: Map<string, { generation: number; identity: string; complete: boolean; dependencies: PineMarketDependency[] }>;
};
interface PineExportSnapshot { sequence: number; generation: number; identity: string | undefined; bars: Bar[]; unsupported: boolean; columns: Array<{ title: string; values: (number | null)[] }> }
const chartRuntimes = new Map<string, ChartRuntime>();
const pendingManualRuns = new Set<number>();
let nextPineRun = 0;

function runtimeFor(chartId: string): ChartRuntime {
  let runtime = chartRuntimes.get(chartId);
  if (!runtime) {
    runtime = { generation: 0, nextFrame: 0, queuedFrames: [], compileGenerationByScript: new Map(),
      pendingPineRuns: new Map(), renderedPineFrames: new Map(), exportSnapshots: new Map(), secondaryDependencies: new Map() };
    chartRuntimes.set(chartId, runtime);
  }
  return runtime;
}

// Invalidate in place: existing async closures retain this object and must observe
// the generation change, even if the same chart ID is reused.
function invalidateChartRuntime(chartId: string): void {
  const runtime = runtimeFor(chartId);
  runtime.generation++;
  // Old drains own the old array; a replacement generation must not wait for
  // or consume work from an earlier, potentially stalled asynchronous drain.
  runtime.queuedFrames = [];
  runtime.recalcTask = undefined;
  runtime.latestFrame = undefined;
  runtime.compileGenerationByScript.clear();
  runtime.pendingPineRuns.clear();
  runtime.renderedPineFrames.clear();
  runtime.exportSnapshots.clear();
  runtime.secondaryDependencies.clear();
  if (runtime.barsReloadTimer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(runtime.barsReloadTimer);
    runtime.barsReloadTimer = undefined;
  }
}

function currentPineFrame(bars?: Bar[], boundary = false): PineFrame {
  const chart = useChartStore.getState();
  const chartId = usePineStore.getState().activeChartId;
  const runtime = runtimeFor(chartId);
  const registered = chartDataSessions.get(chartId);
  const session = externalFeedPolicy && !registered?.externalMarket ? undefined : registered;
  const timeframe = session?.interval ?? (chart.interval || '1');
  const endTime = session ? session.replayCutoff : chart.isReplayActive ? chart.replayCutoffTime : undefined;
  const externalMarket = session?.externalMarket || externalFeedPolicy;
  const symbol = session?.symbol ?? (externalMarket ? (chart.symbol || '').trim().toUpperCase() : marketChartSymbol(chart.symbol || 'BTCUSDT'));
  const rawBars = externalMarket ? session?.bars ?? [] : bars ?? session?.bars ?? CryptoDatafeed.getLoadedBars(symbol, timeframe);
  const filtered = endTime !== undefined ? getReplayBars(rawBars, timeframe, endTime) : rawBars;
  runtime.latestFrame = {
    layoutEpoch: layoutExecutionEpoch,
    chartId,
    context: { generation: runtime.generation, symbol, exchange: externalMarket ? undefined : parseMarketChartSymbol(symbol).exchange, timeframe, endTime, replayEpoch: session?.replayEpoch, externalMarket, symbolInfo: session?.symbolInfo },
    bars: filtered.map(bar => ({ ...bar })),
    sequence: ++runtime.nextFrame,
    receivedAt: performance.now(),
    boundary,
  };
  return runtime.latestFrame;
}

async function loadFrameBars(frame: PineFrame): Promise<Bar[]> {
  if (frame.context.externalMarket && !chartDataSessions.get(frame.chartId)?.externalMarket) {
    throw new Error('Pine chart data unavailable from the current external feed.');
  }
  if (frame.bars.length || chartDataSessions.has(frame.chartId)) return frame.bars;
  const { symbol, exchange, timeframe, endTime } = frame.context;
  const to = endTime ?? Date.now();
  const from = to - getIntervalSeconds(timeframe) * 1000 * 5000;
  const bars = await loadPineMarketBars({ symbol: parseMarketChartSymbol(symbol).symbol, exchange: exchange!, timeframe, from, to, countBack: 5000 });
  return endTime === undefined ? bars : getReplayBars(bars, timeframe, endTime);
}

function enqueuePineFrame(frame: PineFrame): void {
  const { queuedFrames } = runtimeFor(frame.chartId);
  const last = queuedFrames.at(-1);
  if (last === frame) return;
  if (last && !last.boundary && !frame.boundary && last.bars.at(-1)?.time === frame.bars.at(-1)?.time) {
    queuedFrames[queuedFrames.length - 1] = frame;
  } else {
    queuedFrames.push(frame);
  }
}

async function runQueuedFrames(runtime: ChartRuntime): Promise<void> {
  const { queuedFrames, pendingPineRuns, renderedPineFrames } = runtime;
  let frame: PineFrame | undefined;
  while ((frame = queuedFrames.shift())) {
    const context = frame.context;
    const bridge = pineStudyBridge.forChart(frame.chartId);
    const registration = chartDataSessions.get(frame.chartId);
    const isCurrent = () => context.generation === runtime.generation && !!bridge?.isValid() &&
      (!registration || (chartDataSessions.get(frame!.chartId) === registration && sessionMatchesActiveContext(registration))) &&
      (usePineStore.getState().activeChartId === frame!.chartId || !!registration);
    if (!isCurrent()) continue;
    const initial = usePineStore.getState();
    if (!indicatorsForChart(initial, frame.chartId).some(ind => ind.visible)) continue;
    let bars: Bar[];
    try {
      bars = await loadFrameBars(frame);
    } catch (error) {
      if (isCurrent() && usePineStore.getState().activeChartId === frame.chartId) usePineStore.setState({
        diagnostics: [{ severity: 'error', message: error instanceof Error ? error.message : String(error), line: 1, column: 1 }],
      });
      continue;
    }
    if (!isCurrent() || !bars.length) continue;
    const state = usePineStore.getState();
    const sequence = frame.sequence;
    const active = indicatorsForChart(state, frame.chartId).filter(ind => ind.visible);
    const eligible = active.filter(ind => !pendingPineRuns.has(ind.scriptId) &&
      (renderedPineFrames.get(ind.scriptId)?.sequence ?? 0) <= sequence);
    if (!eligible.length) continue;
    const studies: PineStudyRequest[] = eligible.map(ind => ({
      id: ind.scriptId, code: ind.code, inputs: ind.inputValues, styles: ind.styleOverrides ?? {},
      baseBatch: renderedPineFrames.get(ind.scriptId)?.batch,
    }));
    const response = executePineBatch({ context, studies, activeIds: active.map(ind => ind.scriptId) }, bars, isCurrent, frame.chartId);
    const updates: PineStateUpdate[] = [];
    const batch: PineRenderBatch = { frame: { ...frame, bars }, response, publish: update => updates.push(update) };
    const success = await Promise.all(eligible.map(ind => state.compileAndAddToChart(
      ind.scriptId, ind.inputValues, ind.styleOverrides, ind.overlay, ind.code, ind.title, true, batch,
    )));
    if (!isCurrent()) continue;
    if (updates.length) usePineStore.setState(previous => updates.reduce(
      (current, update) => {
        const changed = update(current);
        return changed === current ? current : { ...current, ...changed };
      }, previous,
    ));
    if (success.some(Boolean)) {
      const { id, duration, studies } = await response;
      profilePine('commit', {
        id, count: success.filter(Boolean).length, duration, latency: performance.now() - frame.receivedAt,
        tailCount: studies.filter(study => study.tailFrom !== undefined).length,
        time: bars.at(-1)?.time, close: bars.at(-1)?.close,
      });
    }
  }
}

function drainPineFrames(chartId = usePineStore.getState().activeChartId): Promise<void> {
  const runtime = runtimeFor(chartId);
  if (!runtime.recalcTask) {
    const task = runQueuedFrames(runtime).finally(() => {
      if (runtime.recalcTask === task) {
        runtime.recalcTask = undefined;
        // A producer can enqueue after the drain's final empty check but before
        // this promise settles; make sure that frame gets its own drain.
        if (runtime.queuedFrames.length) void drainPineFrames(chartId);
      }
    });
    runtime.recalcTask = task;
  }
  return runtime.recalcTask;
}

function queuePineRecalculation(frame: PineFrame): void {
  if (typeof window === 'undefined' ||
      !indicatorsForChart(usePineStore.getState(), frame.chartId).some(ind => ind.visible)) return;
  const runtime = runtimeFor(frame.chartId);
  enqueuePineFrame(frame);
  if (runtime.barsReloadTimer !== undefined || runtime.recalcTask) return;
  runtime.barsReloadTimer = window.setTimeout(() => {
    runtime.barsReloadTimer = undefined;
    void drainPineFrames(frame.chartId);
  }, 32);
}

/** Capture all chart-owned studies; editor tabs and the saved-script library are separate. */
export function exportPineWorkspace(): PineWorkspaceSnapshot {
  const state = usePineStore.getState();
  const byChart = { ...state.indicatorsByChart, [state.activeChartId]: state.activeIndicators };
  // Return a detached JSON value so later edits cannot mutate a saved layout.
  return JSON.parse(JSON.stringify({ version: 1, indicatorsByChart: Object.fromEntries(
    Object.entries(byChart).map(([id, items]) => [id, serializeIndicators(items)]),
  ) })) as PineWorkspaceSnapshot;
}

/** Replace studies on the active chart without disturbing the other chart sessions. */
export function importPineChartStudies(chartId: string, value: unknown): boolean {
  const old = usePineStore.getState();
  if (chartId !== old.activeChartId || !Array.isArray(value)) return false;
  const isRecord = (item: unknown): item is Record<string, any> =>
    !!item && typeof item === 'object' && !Array.isArray(item);
  if (value.some(item => !isRecord(item) || typeof item.scriptId !== 'string' || !item.scriptId ||
    typeof item.title !== 'string' || typeof item.code !== 'string' || typeof item.version !== 'number' ||
    !Number.isFinite(item.version) || typeof item.overlay !== 'boolean' || typeof item.visible !== 'boolean' ||
    !isRecord(item.inputValues) || (item.styleOverrides !== undefined && !isRecord(item.styleOverrides)) ||
    (item.builtinStudy !== undefined && (item.builtinStudy !== 'macd' ||
      resolveRustBuiltinStudyId(item.scriptId, item.code, item.builtinStudy) !== 'macd')))) return false;
  if (new Set(value.map(item => item.scriptId)).size !== value.length) return false;
  let items: PersistedWorkspace['activeIndicators'];
  try { items = JSON.parse(JSON.stringify(value)); } catch { return false; }

  const pendingIds = [...runtimeFor(chartId).pendingPineRuns.keys()];
  invalidateChartRuntime(chartId);
  invalidatePineWorkerContext(chartId);
  pendingManualRuns.clear();
  for (const indicator of old.activeIndicators) pineStudyBridge.clearStudyForChart(chartId, indicator.scriptId, true);
  // Only clear pending bridge entities when the bridge still points at this chart.
  if (pineStudyBridge.getChartId() === chartId) {
    for (const scriptId of pendingIds) pineStudyBridge.clearStudyForChart(chartId, scriptId, true);
  }
  const activeIndicators = hydrateIndicators(items);
  usePineStore.setState({ activeIndicators, indicatorsByChart: { ...old.indicatorsByChart, [chartId]: activeIndicators },
    settingsModalScriptId: null, strategyReport: null, strategyReportScriptId: null, diagnostics: [], isCompiling: false });
  const state = usePineStore.getState();
  persistWorkspace(state.tabs, state.activeTabId, activeIndicators);
  queuePineRecalculation(currentPineFrame());
  return true;
}

/** Restore after chartStore.restoreLayout. Missing or malformed legacy data leaves Pine untouched. */
export function importPineWorkspace(value: unknown): boolean {
  if (!value || typeof value !== 'object' || (value as any).version !== 1) return false;
  const source = (value as any).indicatorsByChart;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return false;
  const isRecord = (item: unknown): item is Record<string, any> =>
    !!item && typeof item === 'object' && !Array.isArray(item);
  for (const [id, items] of Object.entries(source)) {
    if (!id || !Array.isArray(items) || items.some(item => !isRecord(item) ||
      typeof item.scriptId !== 'string' || !item.scriptId || typeof item.title !== 'string' ||
      typeof item.code !== 'string' || typeof item.version !== 'number' || !Number.isFinite(item.version) ||
      typeof item.overlay !== 'boolean' || typeof item.visible !== 'boolean' || !isRecord(item.inputValues) ||
      (item.styleOverrides !== undefined && !isRecord(item.styleOverrides)) ||
      (item.builtinStudy !== undefined && (item.builtinStudy !== 'macd' ||
        resolveRustBuiltinStudyId(item.scriptId, item.code, item.builtinStudy) !== 'macd')))) return false;
  }
  let snapshot: PineWorkspaceSnapshot;
  try { snapshot = JSON.parse(JSON.stringify(value)); } catch { return false; }

  const old = usePineStore.getState();
  const oldCharts = { ...old.indicatorsByChart, [old.activeChartId]: old.activeIndicators };
  const pendingIds = [...runtimeFor(old.activeChartId).pendingPineRuns.keys()];
  // Invalidate every existing runtime, including charts without persisted studies.
  for (const chartId of new Set([...chartRuntimes.keys(), ...Object.keys(oldCharts)])) {
    invalidateChartRuntime(chartId);
    invalidatePineWorkerContext(chartId);
  }
  pendingManualRuns.clear();
  for (const [chartId, indicators] of Object.entries(oldCharts)) {
    for (const indicator of indicators) pineStudyBridge.clearStudyForChart(chartId, indicator.scriptId, true);
  }
  // A newly added study may still be creating its chart entity before it appears
  // in activeIndicators. Remove its bridge lock as well.
  for (const scriptId of pendingIds) pineStudyBridge.clearStudyForChart(pineStudyBridge.getChartId(), scriptId, true);
  const indicatorsByChart = Object.fromEntries(Object.entries(snapshot.indicatorsByChart)
    .map(([id, items]) => [id, hydrateIndicators(items)]));
  const chart = useChartStore.getState();
  const activeChartId = chart.charts[chart.activeChartIndex]?.id ?? '__default__';
  const activeIndicators = indicatorsByChart[activeChartId] ?? [];
  usePineStore.setState({ indicatorsByChart, activeChartId, activeIndicators, settingsModalScriptId: null,
    strategyReport: null, strategyReportScriptId: null, diagnostics: [], isCompiling: false });
  const state = usePineStore.getState();
  persistWorkspace(state.tabs, state.activeTabId, activeIndicators);
  // Restored studies may arrive after each canvas has already published its
  // only historical snapshot. Requeue every still-owned chart data session.
  for (const session of chartDataSessions.values()) session.publish?.(session.bars);
  if (!chartDataSessions.has(activeChartId)) queuePineRecalculation(currentPineFrame());
  return true;
}

CryptoDatafeed.subscribeBarsLoaded((symbol, resolution, _count, _lastTime, bars, previous) => {
  if (externalFeedPolicy) return;
  const chart = useChartStore.getState();
  if (chartDataSessions.has(usePineStore.getState().activeChartId)) return;
  if (symbol !== marketChartSymbol(chart.symbol) || resolution !== chart.interval || chart.isReplayActive) return;
  const before = previous.at(-1);
  const after = bars.at(-1);
  const boundary = Boolean(before && after && (before.time !== after.time || before.isClosed !== after.isClosed));
  queuePineRecalculation(currentPineFrame(bars, boundary));
});

// Only an adapter registration or release changes its execution lifetime. Merely
// focusing an already registered adapter must not invalidate another chart.
pineStudyBridge.subscribeChartLifecycle((chartId, event) => {
  invalidatePineWorkerContext(chartId);
  invalidateChartRuntime(chartId);
  if (usePineStore.getState().activeChartId !== chartId) return;
  pendingManualRuns.clear();
  usePineStore.setState({ isCompiling: false });
  if (event === 'registered') queuePineRecalculation(currentPineFrame());
});

useChartStore.subscribe((chart, previous) => {
  const layoutChanged = chart.savedLayoutId !== previous.savedLayoutId || chart.savedLayoutSource !== previous.savedLayoutSource ||
    chart.layoutRevision !== previous.layoutRevision;
  if (layoutChanged) layoutExecutionEpoch++;
  const chartId = chart.charts[chart.activeChartIndex]?.id ?? '__default__';
  const previousChartId = previous.charts[previous.activeChartIndex]?.id ?? '__default__';
  const switchedChart = chartId !== previousChartId;
  const contextChanged = chart.symbol !== previous.symbol || chart.interval !== previous.interval || switchedChart;
  const replayChanged = chart.isReplayActive !== previous.isReplayActive || chart.replayCutoffTime !== previous.replayCutoffTime;
  if (!contextChanged && !replayChanged && !layoutChanged) return;
  // A registered chart's data and adapter survive focus changes. Legacy focused-only
  // sessions still need cancellation because their bridge cannot remain pinned.
  if ((contextChanged || replayChanged) && (!switchedChart || !chartDataSessions.has(previousChartId))) {
    invalidateChartRuntime(previousChartId);
    invalidatePineWorkerContext(previousChartId);
  }
  // On focus switches the bridge still points at the outgoing chart until React commits.
  // Do not erase that chart's session while invalidating the old async frame.
  if (switchedChart) {
    usePineStore.setState(state => {
      const indicatorsByChart = { ...state.indicatorsByChart, [state.activeChartId]: state.activeIndicators };
      return { activeChartId: chartId, indicatorsByChart, activeIndicators: indicatorsByChart[chartId] ?? [],
        settingsModalScriptId: null, strategyReport: null, strategyReportScriptId: null };
    });
    const state = usePineStore.getState();
    persistWorkspace(state.tabs, state.activeTabId, state.activeIndicators);
  }
  if ((!switchedChart && contextChanged) || (!switchedChart && chart.isReplayActive && (!previous.isReplayActive || chart.replayCutoffTime < previous.replayCutoffTime))) {
    for (const indicator of usePineStore.getState().activeIndicators) {
      pineStudyBridge.removeStudyFromChart(indicator.scriptId, false);
      pineStudyBridge.clearPineDrawingsForScript(indicator.scriptId);
    }
    usePineStore.setState({ strategyReport: null, strategyReportScriptId: null });
  }
  if (layoutChanged) {
    // Detach stalled drains before publishing fresh snapshots, including hidden panes.
    for (const id of chartRuntimes.keys()) {
      invalidateChartRuntime(id);
      invalidatePineWorkerContext(id);
    }
    for (const session of chartDataSessions.values()) {
      if (sessionMatchesActiveContext(session)) session.publish?.(session.bars);
    }
    if (!chartDataSessions.has(chartId)) queuePineRecalculation(currentPineFrame());
  } else {
    queuePineRecalculation(currentPineFrame());
  }
});

