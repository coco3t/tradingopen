/**
 * BottomDock Component
 * Draggable/resizable bottom workbench dock containing Pine Editor,
 * Strategy Tester, Pine Console, and Paper Trading tabs.
 */

import React, { useState, useRef, useEffect, lazy, Suspense } from 'react';
import {
  Code2,
  BarChart2,
  Terminal,
  DollarSign,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { usePineStore } from '../stores/pineStore';
import { useChartStore } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';

const PineEditorTab = lazy(() => import('./PineEditorTab').then((m) => ({ default: m.PineEditorTab })));
const StrategyTesterTab = lazy(() => import('./StrategyTesterTab').then((m) => ({ default: m.StrategyTesterTab })));
const PineConsoleTab = lazy(() => import('./PineConsoleTab').then((m) => ({ default: m.PineConsoleTab })));

type DockTab = 'editor' | 'tester' | 'console';

export const BottomDock: React.FC = () => {
  const activeTab = useChartStore((s) => s.bottomDockTab);
  const setActiveTab = useChartStore((s) => s.setBottomDockTab);
  const isCollapsed = useChartStore((s) => s.isBottomDockCollapsed);
  const setIsCollapsed = useChartStore((s) => s.setIsBottomDockCollapsed);
  const [height, setHeight] = useState<number>(320);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  const { diagnostics, logs } = usePineStore();
  const { t } = useTranslation();

  const isDraggingRef = useRef(false);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;

  const handleMouseDown = (e: React.MouseEvent) => {
    isDraggingRef.current = true;
    startYRef.current = e.clientY;
    startHeightRef.current = height;
    document.body.style.cursor = 'row-resize';
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const deltaY = startYRef.current - e.clientY;
      const newHeight = Math.min(Math.max(startHeightRef.current + deltaY, 140), window.innerHeight - 100);
      setHeight(newHeight);
      if (isCollapsed) setIsCollapsed(false);
    };

    const handleMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        document.body.style.cursor = '';
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [height, isCollapsed]);

  const currentHeight = isCollapsed ? 32 : isMaximized ? window.innerHeight - 110 : height;

  return (
    <div
      style={{ height: `${currentHeight}px` }}
      className="w-full bg-trading-surface border-t border-trading-border flex flex-col z-20 transition-[height] duration-75 relative select-none"
    >
      {/* Draggable resize handle */}
      {!isCollapsed && !isMaximized && (
        <div
          onMouseDown={handleMouseDown}
          className="absolute top-0 left-0 right-0 h-1 cursor-row-resize hover:bg-trading-blue/50 transition z-30"
        />
      )}

      {/* Dock Tab Header Bar */}
      <div className="h-8 bg-trading-surface border-b border-trading-border flex items-center justify-between px-3 text-xs shrink-0">
        {/* Navigation Tabs */}
        <div className="flex items-center space-x-1 h-full min-w-0 overflow-x-auto whitespace-nowrap">
          <button
            onClick={() => {
              setActiveTab('editor');
              if (isCollapsed) setIsCollapsed(false);
            }}
            className={`h-full shrink-0 flex items-center space-x-1.5 px-2.5 border-b-2 transition ${
              activeTab === 'editor' && !isCollapsed
                ? 'border-trading-blue text-trading-text font-semibold'
                : 'border-transparent text-trading-textMuted hover:text-trading-text'
            }`}
          >
            <Code2 className="w-3.5 h-3.5 text-trading-blue" />
            <span>{t('pineEditor')}</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('tester');
              if (isCollapsed) setIsCollapsed(false);
            }}
            className={`h-full shrink-0 flex items-center space-x-1.5 px-2.5 border-b-2 transition ${
              activeTab === 'tester' && !isCollapsed
                ? 'border-trading-blue text-trading-text font-semibold'
                : 'border-transparent text-trading-textMuted hover:text-trading-text'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5 text-trading-green" />
            <span>{t('strategyTester')}</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('console');
              if (isCollapsed) setIsCollapsed(false);
            }}
            className={`h-full shrink-0 flex items-center space-x-1.5 px-2.5 border-b-2 transition ${
              activeTab === 'console' && !isCollapsed
                ? 'border-trading-blue text-trading-text font-semibold'
                : 'border-transparent text-trading-textMuted hover:text-trading-text'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-amber-500" />
            <span>{t('pineConsole')}</span>
            {errorCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-trading-red text-white text-[9px] font-bold" data-keep-white="true">
                {errorCount}
              </span>
            )}
          </button>
        </div>

        {/* Controls: Minimize / Maximize */}
        <div className="flex items-center space-x-1 shrink-0">
          <button
            onClick={() => {
              setIsMaximized(!isMaximized);
              if (isCollapsed) setIsCollapsed(false);
            }}
            className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
            title={isMaximized ? 'Restore size' : 'Maximize dock'}
          >
            {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
            title={isCollapsed ? 'Expand dock' : 'Collapse dock'}
          >
            {isCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Dock Content Body */}
      {!isCollapsed && (
        <div className="flex-1 w-full min-h-0 overflow-hidden">
          <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-xs text-trading-textMuted">Loading…</div>}>
            {activeTab === 'editor' && <PineEditorTab />}
            {activeTab === 'tester' && <StrategyTesterTab />}
            {activeTab === 'console' && <PineConsoleTab />}
          </Suspense>
        </div>
      )}
    </div>
  );
};
