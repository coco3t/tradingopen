/**
 * PineEditorTab Component
 * Monaco Editor for Pine Script v5/v6 with:
 * - Syntax highlighting & autocomplete with dot-completion trigger ('.')
 * - Signature help, folding ranges, jump to declaration (F12)
 * - Safe close confirmation modal for unsaved tabs
 * - Tab dirty-state indicator ('●')
 * - Tab right-click context menu (Rename, Duplicate, Save As, Close, Close Others, Close All)
 * - 'Save As...' modal
 * - 'My Scripts' manager modal
 * - Code Formatter ('🧹 格式化') & v4->v5 Upgrader ('⚡ 升级')
 * - Interactive Reference Manual Drawer ('📚 手册')
 * - Clickable status bar diagnostics & jump-to-line integration
 */

import React, { useRef, useEffect, useState, useMemo } from 'react';
import Editor, { BeforeMount, OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import {
  Play,
  Save,
  Plus,
  X,
  FileCode,
  BookOpen,
  FolderOpen,
  Check,
  Trash2,
  Search,
  Download,
  Upload,
  Copy,
  AlertCircle,
  CheckCircle2,
  Code2,
  ChevronDown,
  TrendingUp,
  Zap,
  Wand2,
  Layers,
  Clock,
  ExternalLink,
  Edit2,
  CopyPlus,
  Settings,
  RefreshCw,
} from 'lucide-react';
import { usePineStore, type SavedPineScript } from '../stores/pineStore';
import { registerPineLanguage } from '../services/monaco-pine';
import { OFFICIAL_TEMPLATES } from '../services/templates';
import { upgradePineScript } from '../services/pineUpgrader';
import { formatPineScript } from '../services/pineFormatter';
import { PineReferenceDrawer } from './PineReferenceDrawer';
import { useChartStore } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';

export const PineEditorTab: React.FC = () => {
  const {
    tabs,
    activeTabId,
    savedScripts,
    activeIndicators,
    setActiveTabId,
    updateCode,
    renameTab,
    createTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    duplicateTab,
    saveScript,
    deleteSavedScript,
    openSavedScript,
    loadSavedScripts,
    compileAndAddToChart,
    addNewInstanceToChart,
    diagnostics,
    isCompiling,
    editorJumpTarget,
  } = usePineStore();

  const { theme } = useChartStore();
  const { t, locale } = useTranslation();
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const newMenuRef = useRef<HTMLDivElement | null>(null);
  const chartActionMenuRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  // UI States
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [chartActionMenuOpen, setChartActionMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [justCopied, setJustCopied] = useState(false);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [isReferenceOpen, setIsReferenceOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Editor Settings state persisted to localStorage
  const [editorSettings, setEditorSettings] = useState(() => {
    try {
      const raw = localStorage.getItem('tradingopen_pine_editor_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          fontSize: [12, 13, 14, 16].includes(parsed.fontSize) ? (parsed.fontSize as number) : 13,
          wordWrap: parsed.wordWrap === 'on' ? ('on' as const) : ('off' as const),
          minimap: Boolean(parsed.minimap),
        };
      }
    } catch {}
    return { fontSize: 13, wordWrap: 'off' as const, minimap: false };
  });

  const updateEditorSettings = (updates: Partial<typeof editorSettings>) => {
    setEditorSettings((prev) => {
      const next = { ...prev, ...updates };
      try {
        localStorage.setItem('tradingopen_pine_editor_settings', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // New Modals & Menus
  const [confirmCloseTabId, setConfirmCloseTabId] = useState<string | null>(null);
  const [saveAsTabId, setSaveAsTabId] = useState<string | null>(null);
  const [saveAsDraft, setSaveAsDraft] = useState('');
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const [myScriptsModalOpen, setMyScriptsModalOpen] = useState(false);
  const [myScriptsSearch, setMyScriptsSearch] = useState('');
  const [myScriptsFilter, setMyScriptsFilter] = useState<'all' | 'indicator' | 'strategy'>('all');

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  // Indicator sync state on chart
  const isMountedOnChart = Boolean(activeIndicators.some((ind) => ind.scriptId === activeTab?.id));
  const mountedIndicator = activeIndicators.find((ind) => ind.scriptId === activeTab?.id);
  const isSyncedWithChart = Boolean(isMountedOnChart && mountedIndicator?.code === activeTab?.code);

  const handleTogglePineVersion = (newVer: 5 | 6) => {
    if (!activeTab?.code) return;
    let newCode = activeTab.code;
    if (/\/\/@version\s*=\s*[0-9]+/.test(newCode)) {
      newCode = newCode.replace(/\/\/@version\s*=\s*[0-9]+/, `//@version=${newVer}`);
    } else {
      newCode = `//@version=${newVer}\n${newCode}`;
    }
    updateCode(activeTab.id, newCode);
    setToastMessage(locale === 'zh' ? `已切换为 //@version=${newVer}` : `Switched to //@version=${newVer}`);
    window.setTimeout(() => setToastMessage(null), 2000);
  };

  useEffect(() => {
    void loadSavedScripts();
  }, [loadSavedScripts]);

  // Outside click listeners for menus and dropdowns
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (chartActionMenuOpen && chartActionMenuRef.current && !chartActionMenuRef.current.contains(e.target as Node)) {
        setChartActionMenuOpen(false);
      }
      if (settingsOpen && settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
      if (newMenuOpen && newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [chartActionMenuOpen, settingsOpen, newMenuOpen]);

  // Context menu dismiss on outside click
  useEffect(() => {
    if (!tabContextMenu) return;
    const handleCloseMenu = () => setTabContextMenu(null);
    window.addEventListener('click', handleCloseMenu);
    return () => window.removeEventListener('click', handleCloseMenu);
  }, [tabContextMenu]);

  // Handle external jump target (e.g. from Pine Console or Status Bar)
  useEffect(() => {
    if (editorJumpTarget && editorRef.current) {
      editorRef.current.revealLineInCenter(editorJumpTarget.line);
      editorRef.current.setPosition({
        lineNumber: editorJumpTarget.line,
        column: editorJumpTarget.column || 1,
      });
      editorRef.current.focus();
    }
  }, [editorJumpTarget]);

  const handleSaveActive = async () => {
    const saved = await saveScript(activeTab?.id);
    if (saved) {
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1800);
    }
  };

  const handleEditorBeforeMount: BeforeMount = (monaco) => {
    try {
      registerPineLanguage(monaco);
    } catch (err) {
      console.error('[PineEditorTab] registerPineLanguage failed:', err);
    }
  };

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    try {
      registerPineLanguage(monaco);
    } catch {}

    // Register document formatting provider (Shift+Alt+F / Context Menu)
    try {
      monaco.languages.registerDocumentFormattingEditProvider('pinescript', {
        provideDocumentFormattingEdits(model) {
          const text = model.getValue();
          const formatted = formatPineScript(text);
          return [
            {
              range: model.getFullModelRange(),
              text: formatted,
            },
          ];
        },
      });
    } catch {}

    // Track cursor line and column
    editor.onDidChangeCursorPosition((e) => {
      setCursorPos({ line: e.position.lineNumber, col: e.position.column });
    });

    // Keyboard shortcut: Ctrl + Enter to Compile and Add to Chart
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      void usePineStore.getState().compileAndAddToChart();
    });

    // Keyboard shortcut: Ctrl + S to Save script
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void usePineStore.getState().saveScript().then((res) => {
        if (res) {
          setJustSaved(true);
          window.setTimeout(() => setJustSaved(false), 1800);
        }
      });
    });
  };

  // Update Monaco diagnostic squigglies when diagnostics state updates
  useEffect(() => {
    if (!monacoRef.current || !editorRef.current) return;
    const model = editorRef.current.getModel();
    if (!model) return;

    const markers: Monaco.editor.IMarkerData[] = diagnostics.map((diag) => ({
      severity:
        diag.severity === 'error'
          ? monacoRef.current!.MarkerSeverity.Error
          : diag.severity === 'warning'
            ? monacoRef.current!.MarkerSeverity.Warning
            : monacoRef.current!.MarkerSeverity.Info,
      message: diag.message,
      startLineNumber: diag.line || 1,
      startColumn: diag.column || 1,
      endLineNumber: diag.endLine || diag.line || 1,
      endColumn: diag.endColumn || 100,
    }));

    monacoRef.current.editor.setModelMarkers(model, 'pinescript', markers);

    // Auto-scroll to first error line if any
    const firstError = diagnostics.find((d) => d.severity === 'error');
    if (firstError && firstError.line) {
      editorRef.current.revealLineInCenter(firstError.line);
      editorRef.current.setPosition({
        lineNumber: firstError.line,
        column: firstError.column || 1,
      });
    }
  }, [diagnostics]);

  // Click outside to close newMenu
  useEffect(() => {
    if (!newMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [newMenuOpen]);

  const handleApplyTemplate = (code: string, title: string) => {
    createTab(`${title}.pine`, code);
    setTemplateMenuOpen(false);
    setNewMenuOpen(false);
  };

  const handleCreateBlankIndicator = () => {
    const defaultIndicatorCode = `//@version=5
indicator("My Indicator", overlay=true)

// Input parameters
fastLength = input.int(9, "Fast EMA Length", minval=1)
slowLength = input.int(21, "Slow EMA Length", minval=1)

// Calculations
emaFast = ta.ema(close, fastLength)
emaSlow = ta.ema(close, slowLength)

// Plotting
plot(emaFast, "Fast EMA", color=color.blue, linewidth=2)
plot(emaSlow, "Slow EMA", color=color.orange, linewidth=2)
`;
    createTab(`Indicator ${tabs.length + 1}.pine`, defaultIndicatorCode);
    setNewMenuOpen(false);
  };

  const handleCreateBlankStrategy = () => {
    const defaultStrategyCode = `//@version=5
strategy("My Strategy", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=10)

// Strategy parameters
fastLength = input.int(14, "Fast Length", minval=1)
slowLength = input.int(28, "Slow Length", minval=1)

// Calculations
fastEMA = ta.ema(close, fastLength)
slowEMA = ta.ema(close, slowLength)

// Trading conditions
longCondition = ta.crossover(fastEMA, slowEMA)
if (longCondition)
    strategy.entry("Long", strategy.long)

shortCondition = ta.crossunder(fastEMA, slowEMA)
if (shortCondition)
    strategy.entry("Short", strategy.short)

// Visuals
plot(fastEMA, "Fast EMA", color=color.green, linewidth=2)
plot(slowEMA, "Slow EMA", color=color.red, linewidth=2)
`;
    createTab(`Strategy ${tabs.length + 1}.pine`, defaultStrategyCode);
    setNewMenuOpen(false);
  };

  const handleInsertSnippet = (snippet: string) => {
    if (!editorRef.current) return;
    const selection = editorRef.current.getSelection();
    if (selection) {
      editorRef.current.executeEdits('pine-reference', [
        {
          range: selection,
          text: snippet,
          forceMoveMarkers: true,
        },
      ]);
    } else {
      editorRef.current.trigger('keyboard', 'type', { text: snippet });
    }
    editorRef.current.focus();
    setIsReferenceOpen(false);
  };

  const handleUpgradeCode = () => {
    if (!activeTab?.code) return;
    const result = upgradePineScript(activeTab.code);
    if (result.changesCount > 0) {
      updateCode(activeTab.id, result.code);
      setToastMessage(
        locale === 'zh'
          ? `升级成功: 转换 ${result.changesCount} 处语法 (v4 -> v5)`
          : `Upgraded: ${result.changesCount} syntax item(s) converted`
      );
    } else {
      setToastMessage(
        locale === 'zh'
          ? '脚本已是最新语法规范 (v5/v6)，无需升级'
          : 'Script is already on latest syntax (v5/v6)'
      );
    }
    window.setTimeout(() => setToastMessage(null), 3000);
  };

  const handleFormatCode = () => {
    if (!activeTab?.code) return;
    const formatted = formatPineScript(activeTab.code);
    if (formatted !== activeTab.code) {
      updateCode(activeTab.id, formatted);
      setToastMessage(locale === 'zh' ? '代码格式化完成' : 'Code formatted');
    } else {
      setToastMessage(locale === 'zh' ? '代码格式符合规范' : 'Already formatted');
    }
    window.setTimeout(() => setToastMessage(null), 2000);
  };

  // Safe tab close handling
  const handleRequestCloseTab = (tabId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    if (target.isModified) {
      setConfirmCloseTabId(tabId);
    } else {
      closeTab(tabId);
    }
  };

  const handleConfirmCloseSave = async () => {
    if (!confirmCloseTabId) return;
    await saveScript(confirmCloseTabId);
    closeTab(confirmCloseTabId);
    setConfirmCloseTabId(null);
  };

  const handleConfirmCloseDiscard = () => {
    if (!confirmCloseTabId) return;
    closeTab(confirmCloseTabId);
    setConfirmCloseTabId(null);
  };

  // Save As handling
  const handleOpenSaveAs = (tabId?: string) => {
    const target = tabs.find((t) => t.id === (tabId || activeTabId)) || activeTab;
    if (!target) return;
    setSaveAsTabId(target.id);
    setSaveAsDraft(`${target.title.replace(/\.pine$/i, '')} Copy`);
  };

  const handleConfirmSaveAs = async () => {
    if (!saveAsTabId || !saveAsDraft.trim()) return;
    const target = tabs.find((t) => t.id === saveAsTabId);
    if (!target) return;
    const newTitle = saveAsDraft.trim();
    const newTabId = createTab(`${newTitle}.pine`, target.code);
    await saveScript(newTabId, newTitle);
    setSaveAsTabId(null);
    setSaveAsDraft('');
    setToastMessage(locale === 'zh' ? `已另存为 "${newTitle}"` : `Saved as "${newTitle}"`);
    window.setTimeout(() => setToastMessage(null), 2500);
  };

  // Tab right click context menu
  const handleTabContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    setTabContextMenu({
      x: e.clientX,
      y: e.clientY,
      tabId,
    });
  };

  const handleOpenSaved = (script: SavedPineScript) => {
    openSavedScript(script);
    setMyScriptsModalOpen(false);
  };

  const handleApplySaved = async (e: React.MouseEvent, script: SavedPineScript) => {
    e.stopPropagation();
    const tabId = openSavedScript(script);
    setMyScriptsModalOpen(false);
    await compileAndAddToChart(tabId);
  };

  const handleCommitRename = () => {
    if (renamingTabId && renameDraft.trim()) {
      renameTab(renamingTabId, renameDraft);
    }
    setRenamingTabId(null);
    setRenameDraft('');
  };

  const handleOpenFind = () => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    editorRef.current.getAction('actions.find')?.run();
  };

  const handleCopyCode = async () => {
    if (!activeTab?.code) return;
    try {
      await navigator.clipboard.writeText(activeTab.code);
      setJustCopied(true);
      window.setTimeout(() => setJustCopied(false), 1800);
    } catch {}
  };

  const handleExportScript = (codeToExport?: string, titleToExport?: string) => {
    const code = codeToExport || activeTab?.code;
    const rawTitle = titleToExport || activeTab?.title || 'script';
    if (!code) return;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = rawTitle.endsWith('.pine') ? rawTitle : `${rawTitle}.pine`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (typeof content === 'string') {
        const title = file.name.replace(/\.[^/.]+$/, '');
        createTab(`${title}.pine`, content);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleJumpToFirstError = () => {
    if (!editorRef.current) return;
    const firstErr = diagnostics.find((d) => d.severity === 'error') || diagnostics[0];
    if (firstErr && firstErr.line) {
      editorRef.current.revealLineInCenter(firstErr.line);
      editorRef.current.setPosition({
        lineNumber: firstErr.line,
        column: firstErr.column || 1,
      });
      editorRef.current.focus();
    }
  };

  const detectedVersion = useMemo(() => {
    const match = activeTab?.code?.match(/\/\/@version\s*=\s*([0-9]+)/);
    return match ? `Pine v${match[1]}` : 'Pine v6';
  }, [activeTab?.code]);

  const currentPineVersion = useMemo(() => {
    const match = activeTab?.code?.match(/\/\/@version\s*=\s*([0-9]+)/);
    return match ? parseInt(match[1], 10) : 6;
  }, [activeTab?.code]);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;

  const filteredSavedScripts = useMemo(() => {
    const q = myScriptsSearch.toLowerCase().trim();
    return savedScripts.filter((s) => {
      if (myScriptsFilter === 'indicator' && s.type !== 'indicator') return false;
      if (myScriptsFilter === 'strategy' && s.type !== 'strategy') return false;
      if (!q) return true;
      return s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
    });
  }, [savedScripts, myScriptsSearch, myScriptsFilter]);

  return (
    <div className="flex flex-col h-full w-full bg-trading-bg text-trading-text select-none min-h-0">
      {/* Hidden file input for import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pine,.txt"
        className="hidden"
        onChange={handleImportFile}
      />

      {/* Tab bar & Actions */}
      <div className="h-9 bg-trading-surface border-b border-trading-border flex items-center justify-between px-2 text-xs shrink-0">
        {/* Tabs + Pinned New Button */}
        <div className="flex items-center flex-1 min-w-0 h-full mr-2">
          <div className="flex items-center space-x-1 overflow-x-auto overflow-y-hidden h-full min-w-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                onDoubleClick={() => {
                  setRenamingTabId(tab.id);
                  setRenameDraft(tab.title.replace(/\.pine$/i, ''));
                }}
                onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
                className={`flex items-center space-x-1.5 px-3 h-full border-r border-trading-border cursor-pointer select-none transition shrink-0 ${
                  tab.id === activeTabId
                    ? 'bg-trading-bg text-trading-text font-semibold border-t-2 border-t-trading-blue'
                    : 'hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text'
                }`}
                title={locale === 'zh' ? '右键弹出操作菜单，双击重命名' : 'Right-click for options, double-click to rename'}
              >
                <FileCode className="w-3.5 h-3.5 text-trading-blue shrink-0" />
                {renamingTabId === tab.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={handleCommitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitRename();
                      if (e.key === 'Escape') {
                        setRenamingTabId(null);
                        setRenameDraft('');
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-28 bg-trading-surface border border-trading-blue rounded px-1 py-0.5 text-xs focus:outline-none"
                  />
                ) : (
                  <span className="truncate max-w-[130px]">{tab.title}</span>
                )}

                {/* Dirty-state Indicator */}
                {tab.isModified && (
                  <span
                    className="text-amber-400 font-bold text-[13px] leading-none shrink-0"
                    title={locale === 'zh' ? '已修改 (未保存)' : 'Modified (Unsaved)'}
                  >
                    ●
                  </span>
                )}

                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRequestCloseTab(tab.id);
                    }}
                    className="p-0.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text"
                    title={locale === 'zh' ? '关闭标签页' : 'Close tab'}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* New Script Dropdown (kept outside overflow-x-auto so menu is never clipped) */}
          <div className="relative shrink-0 ml-1" ref={newMenuRef}>
            <button
              type="button"
              onClick={() => setNewMenuOpen(!newMenuOpen)}
              className="flex items-center space-x-1 px-2 py-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition cursor-pointer"
              title={locale === 'zh' ? '新建脚本或策略' : 'New script or strategy'}
            >
              <Plus className="w-3.5 h-3.5 text-trading-blue" />
              <span className="font-medium text-xs">{locale === 'zh' ? '新建' : 'New'}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {newMenuOpen && (
              <div className="absolute left-0 top-full mt-1 w-60 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50 animate-fadeIn text-xs max-h-72 overflow-y-auto">
                {/* Blank Indicator */}
                <button
                  type="button"
                  onClick={handleCreateBlankIndicator}
                  className="w-full flex items-center space-x-2.5 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-trading-text transition cursor-pointer"
                >
                  <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <div className="flex flex-col min-w-0">
                    <span className="font-semibold">{locale === 'zh' ? '新指标' : 'Blank Indicator'}</span>
                    <span className="text-[10px] text-trading-textMuted truncate">
                      {locale === 'zh' ? '空白技术指标模板' : 'Clean indicator template'}
                    </span>
                  </div>
                </button>

                {/* Blank Strategy */}
                <button
                  type="button"
                  onClick={handleCreateBlankStrategy}
                  className="w-full flex items-center space-x-2.5 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-trading-text transition cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <div className="flex flex-col min-w-0">
                    <span className="font-semibold">{locale === 'zh' ? '新策略' : 'Blank Strategy'}</span>
                    <span className="text-[10px] text-trading-textMuted truncate">
                      {locale === 'zh' ? '含多空回测框架的策略' : 'Strategy backtesting template'}
                    </span>
                  </div>
                </button>

                <div className="h-px my-1 bg-trading-border" />

                {/* From Template */}
                <div className="px-3 py-1 text-[10px] font-bold text-trading-textMuted uppercase">
                  {locale === 'zh' ? '从模板创建' : 'From Template'}
                </div>

                {OFFICIAL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl.code, tpl.title)}
                    className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left transition cursor-pointer"
                  >
                    <BookOpen className="w-3 h-3 text-purple-400 shrink-0" />
                    <span className="truncate text-trading-text text-[11px]">{tpl.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-1 shrink-0">
          {/* Find & Replace button */}
          <button
            type="button"
            onClick={handleOpenFind}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition cursor-pointer"
            title={t('find')}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Copy Code */}
          <button
            type="button"
            onClick={handleCopyCode}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition cursor-pointer"
            title={justCopied ? t('codeCopied') : t('copyCode')}
          >
            {justCopied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Import Script */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition cursor-pointer"
            title={t('importScript')}
          >
            <Upload className="w-3.5 h-3.5" />
          </button>

          {/* Export Script */}
          <button
            type="button"
            onClick={() => handleExportScript()}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition cursor-pointer"
            title={t('exportScript')}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-trading-border mx-0.5" />

          {/* Formatter Button */}
          <button
            type="button"
            onClick={handleFormatCode}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? '格式化代码 (Shift+Alt+F)' : 'Format code (Shift+Alt+F)'}
          >
            <Wand2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>{locale === 'zh' ? '格式化' : 'Format'}</span>
          </button>

          {/* Upgrader Button */}
          <button
            type="button"
            onClick={handleUpgradeCode}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? '一键升级为 Pine v5/v6 语法' : 'One-Click Pine v4 -> v5/v6 Upgrader'}
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>{locale === 'zh' ? '升级' : 'Upgrade'}</span>
          </button>

          {/* Pine Reference Drawer Button */}
          <button
            type="button"
            onClick={() => setIsReferenceOpen(true)}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? 'Pine 函数与语法手册' : 'Pine Reference Manual'}
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-400" />
            <span>{locale === 'zh' ? '手册' : 'Docs'}</span>
          </button>

          <div className="h-4 w-px bg-trading-border mx-0.5" />

          {/* Save Button */}
          <button
            type="button"
            onClick={handleSaveActive}
            className={`flex items-center space-x-1 px-2 py-1 rounded border transition cursor-pointer ${
              justSaved
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                : 'bg-trading-bg hover:bg-trading-surfaceHover border-trading-border text-trading-textMuted hover:text-white'
            }`}
            title={locale === 'zh' ? '保存脚本 (Ctrl+S)' : 'Save script (Ctrl+S)'}
          >
            {justSaved ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Save className="w-3.5 h-3.5 text-trading-blue" />
            )}
            <span>{justSaved ? t('saved') : t('save')}</span>
          </button>

          {/* Save As Button */}
          <button
            type="button"
            onClick={() => handleOpenSaveAs()}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? '另存为新副本...' : 'Save As...'}
          >
            <CopyPlus className="w-3.5 h-3.5 text-cyan-400" />
            <span>{locale === 'zh' ? '另存为' : 'Save As'}</span>
          </button>

          {/* My Saved Scripts Modal Trigger */}
          <button
            type="button"
            onClick={() => setMyScriptsModalOpen(true)}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? '管理我的已存脚本' : 'My Scripts Manager'}
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('myScripts')}</span>
            {savedScripts.length > 0 && (
              <span className="px-1 rounded bg-trading-blue/20 text-trading-blue text-[10px] font-semibold">
                {savedScripts.length}
              </span>
            )}
          </button>

          {/* Templates Menu */}
          <div className="relative z-30">
            <button
              type="button"
              onClick={() => {
                setTemplateMenuOpen(!templateMenuOpen);
              }}
              className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white transition cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-purple-400" />
              <span>{t('templates')}</span>
            </button>

            {templateMenuOpen && (
              <div className="absolute right-0 mt-1 w-64 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50 animate-fadeIn text-xs max-h-72 overflow-y-auto">
                <div className="px-3 py-1.5 font-bold text-trading-textMuted uppercase text-[10px]">
                  {t('officialTemplates')}
                </div>
                {OFFICIAL_TEMPLATES.map((tpl) => (
                  <button
                    type="button"
                    key={tpl.id}
                    onClick={() => handleApplyTemplate(tpl.code, tpl.title)}
                    className="w-full text-left px-3 py-1.5 hover:bg-trading-surfaceHover transition flex flex-col cursor-pointer"
                  >
                    <span className="font-semibold text-trading-text">{tpl.title}</span>
                    <span className="text-[10px] text-trading-textMuted truncate">
                      {tpl.description}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sync status pill (when script is mounted on chart) */}
          {isMountedOnChart && (
            isSyncedWithChart ? (
              <div
                className="flex items-center space-x-1 px-2 py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs shrink-0 select-none"
                title={locale === 'zh' ? '当前代码与图表运行版本完全一致' : 'Editor code matches active chart indicator'}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="font-medium text-[11px]">{t('synced')}</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => compileAndAddToChart(activeTab.id)}
                className="flex items-center space-x-1 px-2 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs shrink-0 cursor-pointer transition select-none"
                title={locale === 'zh' ? '代码有修改，点击更新图表 (Ctrl+Enter)' : 'Code modified, click to update chart (Ctrl+Enter)'}
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                <span className="font-medium text-[11px]">{t('unappliedChanges')}</span>
              </button>
            )
          )}

          {/* Dual-mode Split Button: Update on Chart / Add to Chart */}
          <div className="relative inline-flex rounded shadow-sm shrink-0" ref={chartActionMenuRef}>
            {/* Primary Action Button */}
            <button
              type="button"
              onClick={() => compileAndAddToChart(activeTab.id)}
              disabled={isCompiling}
              data-keep-white="true"
              className={`flex items-center space-x-1.5 px-3 py-1 text-white font-semibold rounded-l transition disabled:opacity-50 cursor-pointer text-xs ${
                isMountedOnChart
                  ? 'bg-blue-600 hover:bg-blue-500'
                  : 'bg-trading-blue hover:bg-trading-blueHover'
              }`}
              title={
                isMountedOnChart
                  ? locale === 'zh'
                    ? '更新图表上的当前指标 (Ctrl+Enter)'
                    : 'Update current indicator on chart (Ctrl+Enter)'
                  : locale === 'zh'
                    ? '编译并添加到图表 (Ctrl+Enter)'
                    : 'Compile script and add to chart (Ctrl+Enter)'
              }
            >
              {isCompiling ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{isMountedOnChart ? t('updateOnChart') : t('addToChart')}</span>
              <kbd className="hidden sm:inline text-[9px] px-1 py-0.2 bg-black/30 rounded font-mono">
                Ctrl+↵
              </kbd>
            </button>

            {/* Split Button Chevron Dropdown Trigger */}
            <button
              type="button"
              onClick={() => setChartActionMenuOpen(!chartActionMenuOpen)}
              disabled={isCompiling}
              className={`px-1.5 py-1 text-white/90 hover:text-white border-l border-white/20 rounded-r transition cursor-pointer ${
                isMountedOnChart
                  ? 'bg-blue-600 hover:bg-blue-500'
                  : 'bg-trading-blue hover:bg-trading-blueHover'
              }`}
              title={locale === 'zh' ? '更多图表操作选项' : 'More chart options'}
            >
              <ChevronDown className="w-3 h-3" />
            </button>

            {/* Dropdown Menu */}
            {chartActionMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-56 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50 animate-fadeIn text-xs">
                {isMountedOnChart && (
                  <button
                    type="button"
                    onClick={() => {
                      setChartActionMenuOpen(false);
                      void compileAndAddToChart(activeTab.id);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 hover:bg-trading-surfaceHover text-left text-white transition cursor-pointer"
                  >
                    <div className="flex items-center space-x-2">
                      <Play className="w-3.5 h-3.5 text-trading-blue fill-current shrink-0" />
                      <div className="flex flex-col">
                        <span className="font-semibold">{t('updateOnChart')}</span>
                        <span className="text-[10px] text-trading-textMuted">
                          {locale === 'zh' ? '就地更新，保留参数配置' : 'Update in-place, keeping inputs'}
                        </span>
                      </div>
                    </div>
                    <kbd className="text-[9px] px-1 py-0.5 bg-trading-bg border border-trading-border rounded text-trading-textMuted font-mono">
                      Ctrl+↵
                    </kbd>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setChartActionMenuOpen(false);
                    void addNewInstanceToChart(activeTab.id);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 hover:bg-trading-surfaceHover text-left text-white transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <div className="flex flex-col">
                    <span className="font-semibold">{t('addNewInstance')}</span>
                    <span className="text-[10px] text-trading-textMuted">
                      {locale === 'zh' ? '作为独立的第二份指标添加' : 'Add as separate indicator instance'}
                    </span>
                  </div>
                </button>
              </div>
            )}
          </div>

          <div className="h-4 w-px bg-trading-border mx-0.5" />

          {/* Editor Settings Popover Trigger */}
          <div className="relative shrink-0" ref={settingsRef}>
            <button
              type="button"
              onClick={() => setSettingsOpen(!settingsOpen)}
              className={`p-1.5 rounded transition cursor-pointer ${
                settingsOpen
                  ? 'bg-trading-surfaceHover text-white'
                  : 'hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white'
              }`}
              title={t('editorSettings')}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 top-full mt-1 w-64 bg-trading-surface border border-trading-border rounded-lg shadow-2xl p-3 z-50 animate-fadeIn text-xs">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-trading-border">
                  <div className="flex items-center space-x-1.5 font-semibold text-white">
                    <Settings className="w-3.5 h-3.5 text-trading-blue" />
                    <span>{t('editorSettings')}</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-trading-blue/15 text-trading-blue font-mono font-bold text-[10px]">
                    v{currentPineVersion}
                  </span>
                </div>

                {/* Font Size */}
                <div className="mb-3">
                  <div className="text-[11px] text-trading-textMuted mb-1.5">{t('fontSize')}</div>
                  <div className="grid grid-cols-4 gap-1">
                    {[12, 13, 14, 16].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updateEditorSettings({ fontSize: sz })}
                        className={`py-1 rounded text-center font-mono font-medium transition cursor-pointer ${
                          editorSettings.fontSize === sz
                            ? 'bg-trading-blue text-white shadow-sm'
                            : 'bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white'
                        }`}
                      >
                        {sz}px
                      </button>
                    ))}
                  </div>
                </div>

                {/* Word Wrap Toggle */}
                <div className="flex items-center justify-between py-1.5 mb-1">
                  <span className="text-white text-[11px]">{t('wordWrap')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateEditorSettings({ wordWrap: editorSettings.wordWrap === 'on' ? 'off' : 'on' })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                      editorSettings.wordWrap === 'on'
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-trading-bg text-trading-textMuted border border-trading-border hover:text-white'
                    }`}
                  >
                    {editorSettings.wordWrap === 'on' ? t('enabled') : t('disabled')}
                  </button>
                </div>

                {/* Minimap Toggle */}
                <div className="flex items-center justify-between py-1.5 mb-2">
                  <span className="text-white text-[11px]">{t('minimap')}</span>
                  <button
                    type="button"
                    onClick={() => updateEditorSettings({ minimap: !editorSettings.minimap })}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                      editorSettings.minimap
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-trading-bg text-trading-textMuted border border-trading-border hover:text-white'
                    }`}
                  >
                    {editorSettings.minimap ? t('enabled') : t('disabled')}
                  </button>
                </div>

                {/* Quick Pine Version Switcher */}
                <div className="pt-2 border-t border-trading-border">
                  <div className="text-[11px] text-trading-textMuted mb-1.5">{t('pineVersion')}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePineVersion(5)}
                      className={`py-1 rounded font-mono font-semibold transition cursor-pointer flex items-center justify-center space-x-1 ${
                        currentPineVersion === 5
                          ? 'bg-trading-blue text-white shadow-sm'
                          : 'bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white'
                      }`}
                    >
                      <span>Pine v5</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePineVersion(6)}
                      className={`py-1 rounded font-mono font-semibold transition cursor-pointer flex items-center justify-center space-x-1 ${
                        currentPineVersion === 6
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'bg-trading-bg hover:bg-trading-surfaceHover border border-trading-border text-trading-textMuted hover:text-white'
                      }`}
                    >
                      <span>Pine v6</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Monaco Code Editor Area */}
      <div className="flex-1 w-full min-h-0 relative overflow-hidden">
        <Editor
          height="100%"
          language="pinescript"
          value={activeTab.code}
          onChange={(val) => updateCode(activeTab.id, val || '')}
          beforeMount={handleEditorBeforeMount}
          onMount={handleEditorMount}
          loading={
            <div className="flex items-center justify-center h-full text-xs text-trading-textMuted">
              <span>{t('loadingEditor')}</span>
            </div>
          }
          theme={theme === 'dark' ? 'vs-dark' : 'light'}
          options={{
            fontSize: editorSettings.fontSize,
            lineHeight: Math.round(editorSettings.fontSize * 1.54),
            fontFamily: "'JetBrains Mono', Consolas, 'Courier New', monospace",
            minimap: { enabled: editorSettings.minimap },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            insertSpaces: true,
            lineNumbers: 'on',
            renderWhitespace: 'selection',
            bracketPairColorization: { enabled: true },
            cursorBlinking: 'smooth',
            smoothScrolling: true,
            wordWrap: editorSettings.wordWrap,
            folding: true,
            suggestOnTriggerCharacters: true,
          }}
        />
      </div>

      {/* Professional Editor Status Bar */}
      <div className="h-6 bg-trading-surface border-t border-trading-border flex items-center justify-between px-3 text-[11px] text-trading-textMuted shrink-0 select-none">
        {/* Left: Error / Warning diagnostics & Cursor position */}
        <div className="flex items-center space-x-3">
          {errorCount > 0 ? (
            <button
              type="button"
              onClick={handleJumpToFirstError}
              className="flex items-center space-x-1 text-trading-red font-medium hover:underline cursor-pointer"
              title={locale === 'zh' ? '点击定位首个错误' : 'Click to jump to first error'}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>
                {errorCount} {locale === 'zh' ? '个错误' : 'errors'}
              </span>
              {warningCount > 0 && (
                <span className="text-amber-400 ml-1">
                  , {warningCount} {locale === 'zh' ? '个警告' : 'warnings'}
                </span>
              )}
            </button>
          ) : (
            <div className="flex items-center space-x-1 text-emerald-500 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('noErrors')}</span>
            </div>
          )}

          <div className="h-3 w-px bg-trading-border" />

          <div>
            {locale === 'zh'
              ? `第 ${cursorPos.line} 行，第 ${cursorPos.col} 列`
              : `Ln ${cursorPos.line}, Col ${cursorPos.col}`}
          </div>

          {toastMessage && (
            <>
              <div className="h-3 w-px bg-trading-border" />
              <div className="flex items-center space-x-1 text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded font-sans text-[11px] animate-fadeIn">
                <Check className="w-3 h-3" />
                <span>{toastMessage}</span>
              </div>
            </>
          )}
        </div>

        {/* Right: Pine version, indentation, encoding */}
        <div className="flex items-center space-x-3 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            className="flex items-center space-x-1 text-trading-blue hover:text-blue-400 font-semibold transition cursor-pointer"
            title={locale === 'zh' ? '点击切换 Pine 语法版本 / 编辑器设置' : 'Click to configure Pine version / Editor settings'}
          >
            <Code2 className="w-3 h-3" />
            <span>{detectedVersion}</span>
          </button>

          <div className="h-3 w-px bg-trading-border" />

          <button
            type="button"
            onClick={handleFormatCode}
            className="hover:text-white transition cursor-pointer"
            title={locale === 'zh' ? '点击格式化代码 (Shift+Alt+F)' : 'Click to format code'}
          >
            <span>{locale === 'zh' ? '空格: 4' : 'Spaces: 4'}</span>
          </button>

          <div className="h-3 w-px bg-trading-border" />

          <span>UTF-8</span>
        </div>
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabContextMenu && (
        <div
          className="fixed bg-trading-surface border border-trading-border rounded-lg shadow-2xl py-1 z-50 text-xs w-44 animate-fadeIn"
          style={{ left: `${tabContextMenu.x}px`, top: `${tabContextMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const tab = tabs.find((t) => t.id === tabContextMenu.tabId);
              if (tab) {
                setRenamingTabId(tab.id);
                setRenameDraft(tab.title.replace(/\.pine$/i, ''));
              }
              setTabContextMenu(null);
            }}
            className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-white"
          >
            <Edit2 className="w-3.5 h-3.5 text-trading-blue" />
            <span>{locale === 'zh' ? '重命名' : 'Rename'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              duplicateTab(tabContextMenu.tabId);
              setTabContextMenu(null);
            }}
            className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-white"
          >
            <Copy className="w-3.5 h-3.5 text-amber-400" />
            <span>{locale === 'zh' ? '制作副本' : 'Duplicate'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleOpenSaveAs(tabContextMenu.tabId);
              setTabContextMenu(null);
            }}
            className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-white"
          >
            <CopyPlus className="w-3.5 h-3.5 text-cyan-400" />
            <span>{locale === 'zh' ? '另存为...' : 'Save As...'}</span>
          </button>

          <div className="h-px my-1 bg-trading-border" />

          <button
            type="button"
            onClick={() => {
              handleRequestCloseTab(tabContextMenu.tabId);
              setTabContextMenu(null);
            }}
            className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-trading-red"
          >
            <X className="w-3.5 h-3.5" />
            <span>{locale === 'zh' ? '关闭' : 'Close'}</span>
          </button>

          {tabs.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => {
                  closeOtherTabs(tabContextMenu.tabId);
                  setTabContextMenu(null);
                }}
                className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-trading-textMuted hover:text-white"
              >
                <span>{locale === 'zh' ? '关闭其他' : 'Close Others'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  closeAllTabs();
                  setTabContextMenu(null);
                }}
                className="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-trading-surfaceHover text-left text-trading-textMuted hover:text-white"
              >
                <span>{locale === 'zh' ? '关闭所有' : 'Close All'}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Save As Modal */}
      {saveAsTabId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] animate-fadeIn">
          <div className="w-80 bg-trading-surface border border-trading-border rounded-xl shadow-2xl p-4 text-xs space-y-3">
            <div className="font-semibold text-white text-sm">
              {locale === 'zh' ? '另存为新脚本' : 'Save Script As'}
            </div>
            <p className="text-[11px] text-trading-textMuted">
              {locale === 'zh'
                ? '为该脚本副本指定一个新的名称:'
                : 'Enter a new title for this script duplicate:'}
            </p>
            <input
              type="text"
              autoFocus
              value={saveAsDraft}
              onChange={(e) => setSaveAsDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSaveAs();
                if (e.key === 'Escape') setSaveAsTabId(null);
              }}
              className="w-full h-8 px-2.5 rounded bg-trading-bg border border-trading-border text-white focus:border-trading-blue focus:outline-none"
            />
            <div className="flex items-center justify-end space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setSaveAsTabId(null)}
                className="px-3 py-1 rounded border border-trading-border text-trading-textMuted hover:text-white"
              >
                {locale === 'zh' ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmSaveAs}
                className="px-3 py-1 rounded bg-trading-blue hover:bg-trading-blueHover text-white font-medium"
              >
                {locale === 'zh' ? '保存' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Close Confirmation Modal */}
      {confirmCloseTabId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] animate-fadeIn">
          <div className="w-84 max-w-[92vw] bg-trading-surface border border-trading-border rounded-xl shadow-2xl p-4 text-xs space-y-3">
            <div className="flex items-center space-x-2 text-amber-400 font-semibold text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{locale === 'zh' ? '未保存的更改' : 'Unsaved Changes'}</span>
            </div>
            <p className="text-trading-text leading-relaxed">
              {locale === 'zh'
                ? `脚本 "${tabs.find((t) => t.id === confirmCloseTabId)?.title}" 包含未保存的代码修改。是否在关闭前保存？`
                : `Do you want to save the changes made to "${tabs.find((t) => t.id === confirmCloseTabId)?.title}"?`}
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmCloseTabId(null)}
                className="px-3 py-1 rounded border border-trading-border text-trading-textMuted hover:text-white"
              >
                {locale === 'zh' ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseDiscard}
                className="px-3 py-1 rounded bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white"
              >
                {locale === 'zh' ? '不保存' : "Don't Save"}
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseSave}
                className="px-3 py-1 rounded bg-trading-blue hover:bg-trading-blueHover text-white font-medium"
              >
                {locale === 'zh' ? '保存并关闭' : 'Save & Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* My Scripts Manager Modal */}
      {myScriptsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] animate-fadeIn"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMyScriptsModalOpen(false);
          }}
        >
          <div className="w-[560px] max-w-[94vw] max-h-[82vh] bg-trading-surface border border-trading-border rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-trading-border shrink-0">
              <div className="flex items-center space-x-2">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                <h3 className="font-semibold text-white text-sm">
                  {locale === 'zh' ? '我的已存脚本管理' : 'My Saved Pine Scripts'}
                </h3>
                <span className="px-1.5 py-0.5 rounded bg-trading-blue/20 text-trading-blue text-[10px] font-bold">
                  {savedScripts.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMyScriptsModalOpen(false)}
                className="p-1 rounded text-trading-textMuted hover:text-white hover:bg-trading-surfaceHover"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="p-3 border-b border-trading-border flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-1 bg-trading-bg px-2.5 py-1 rounded border border-trading-border flex-1">
                <Search className="w-3.5 h-3.5 text-trading-textMuted shrink-0" />
                <input
                  type="text"
                  placeholder={locale === 'zh' ? '搜索已存脚本...' : 'Search scripts...'}
                  value={myScriptsSearch}
                  onChange={(e) => setMyScriptsSearch(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs w-full text-white placeholder:text-trading-textMuted"
                />
              </div>

              <div className="flex items-center space-x-1 shrink-0">
                {(['all', 'indicator', 'strategy'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setMyScriptsFilter(mode)}
                    className={`px-2 py-1 rounded text-[11px] capitalize transition ${
                      myScriptsFilter === mode
                        ? 'bg-trading-blue text-white font-medium'
                        : 'text-trading-textMuted hover:text-white'
                    }`}
                  >
                    {mode === 'all'
                      ? locale === 'zh' ? '全部' : 'All'
                      : mode === 'indicator'
                      ? locale === 'zh' ? '指标' : 'Indicator'
                      : locale === 'zh' ? '策略' : 'Strategy'}
                  </button>
                ))}
              </div>
            </div>

            {/* Scripts List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filteredSavedScripts.length === 0 ? (
                <div className="py-12 text-center text-trading-textMuted text-xs">
                  {locale === 'zh' ? '暂未找到已保存的脚本' : 'No saved scripts found'}
                </div>
              ) : (
                filteredSavedScripts.map((script) => (
                  <div
                    key={script.id}
                    className="p-3 rounded-lg border border-trading-border bg-trading-bg hover:border-trading-blue/40 transition flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center space-x-2">
                        <span className="font-semibold text-white text-[13px] truncate">
                          {script.title}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                            script.type === 'strategy'
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-blue-500/20 text-blue-400'
                          }`}
                        >
                          {script.type === 'strategy' ? 'Strategy' : 'Indicator'}
                        </span>
                        <span
                          className={`px-1 py-0.2 rounded text-[9px] font-mono shrink-0 ${
                            script.overlay
                              ? 'bg-cyan-500/15 text-cyan-400'
                              : 'bg-purple-500/15 text-purple-400'
                          }`}
                        >
                          {script.overlay ? 'Overlay' : 'Pane'}
                        </span>
                      </div>

                      <div className="flex items-center space-x-3 text-[11px] text-trading-textMuted mt-1">
                        <span className="font-mono">Pine v{script.version}</span>
                        <span>•</span>
                        <div className="flex items-center space-x-1">
                          <Clock className="w-3 h-3" />
                          <span>{new Date(script.updatedAt).toLocaleString()}</span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center space-x-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenSaved(script)}
                        className="flex items-center space-x-1 px-2 py-1 rounded bg-trading-surface hover:bg-trading-surfaceHover border border-trading-border text-trading-blue font-medium transition"
                        title={locale === 'zh' ? '在编辑器中打开' : 'Open in Editor'}
                      >
                        <FileCode className="w-3 h-3" />
                        <span>{locale === 'zh' ? '编辑' : 'Edit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleApplySaved(e, script)}
                        className="p-1.5 rounded bg-trading-blue/20 text-trading-blue hover:bg-trading-blue hover:text-white transition"
                        title={locale === 'zh' ? '添加到图表运行' : 'Add to Chart'}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const newTitle = `${script.title} Copy`;
                          createTab(`${newTitle}.pine`, script.code);
                          void saveScript(undefined, newTitle);
                          setToastMessage(locale === 'zh' ? `已制作副本 "${newTitle}"` : `Duplicated "${newTitle}"`);
                          window.setTimeout(() => setToastMessage(null), 2000);
                        }}
                        className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
                        title={locale === 'zh' ? '制作副本' : 'Duplicate'}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportScript(script.code, script.title)}
                        className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
                        title={locale === 'zh' ? '导出文件' : 'Export .pine'}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void deleteSavedScript(script.id)}
                        className="p-1.5 rounded hover:bg-red-500/20 text-trading-textMuted hover:text-red-400 transition"
                        title={locale === 'zh' ? '删除' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pine Reference Drawer */}
      <PineReferenceDrawer
        isOpen={isReferenceOpen}
        onClose={() => setIsReferenceOpen(false)}
        onInsertSnippet={handleInsertSnippet}
      />
    </div>
  );
};
