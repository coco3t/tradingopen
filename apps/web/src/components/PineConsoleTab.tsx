/**
 * PineConsoleTab Component
 * Compiler errors with click-to-code navigation & runtime log.* stream
 */

import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Info,
  Trash2,
  Terminal,
  Filter,
  ArrowRight,
} from 'lucide-react';
import { usePineStore } from '../stores/pineStore';
import { useChartStore } from '../stores/chartStore';
import type { PineDiagnostic, PineLogEntry } from '@tradingopen/shared';
import { useTranslation } from '../services/i18n';

export const PineConsoleTab: React.FC = () => {
  const { diagnostics, logs, clearLogs, jumpToEditorLocation } = usePineStore();
  const openBottomDock = useChartStore((s) => s.openBottomDock);
  const { t } = useTranslation();
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');

  const filteredLogs = logs.filter((l) => {
    if (levelFilter === 'all') return true;
    return l.level === levelFilter;
  });

  return (
    <div className="flex flex-col h-full bg-trading-bg text-trading-text text-xs font-mono">
      {/* Top Toolbar */}
      <div className="h-8 bg-trading-surface border-b border-trading-border flex items-center justify-between px-3 select-none">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-1.5 text-white font-semibold">
            <Terminal className="w-3.5 h-3.5 text-trading-blue" />
            <span>{t('pineConsoleTitle')}</span>
          </div>

          <div className="flex items-center space-x-1 bg-trading-bg px-2 py-0.5 rounded border border-trading-border">
            <Filter className="w-3 h-3 text-trading-textMuted" />
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as any)}
              className="bg-transparent text-[11px] text-trading-text focus:outline-none cursor-pointer"
            >
              <option value="all">{t('allLevels')} ({logs.length})</option>
              <option value="info">{t('infoOnly')}</option>
              <option value="warn">{t('warningsOnly')}</option>
              <option value="error">{t('errorsOnly')}</option>
            </select>
          </div>
        </div>

        <button
          onClick={clearLogs}
          className="flex items-center space-x-1 px-2 py-0.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
          title="Clear console output"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{t('clear')}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Compiler Diagnostics Section (if any error/warning) */}
        {diagnostics.length > 0 && (
          <div className="bg-trading-surface rounded border border-trading-red/30 p-2.5 mb-2">
            <div className="flex items-center space-x-2 text-trading-red font-bold text-xs mb-2">
              <AlertCircle className="w-4 h-4" />
              <span>Compilation Diagnostics ({diagnostics.length})</span>
            </div>
            <div className="space-y-1.5">
              {diagnostics.map((diag, i) => (
                <div
                  key={i}
                  onClick={() => {
                    openBottomDock('editor');
                    jumpToEditorLocation(diag.line || 1, diag.column || 1);
                  }}
                  className="flex items-start justify-between p-2 rounded bg-trading-bg/60 hover:bg-trading-bg transition cursor-pointer group"
                  title="Click to jump to line in Pine Editor"
                >
                  <div className="flex items-start space-x-2">
                    {diag.severity === 'error' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-trading-red mt-0.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <span className="text-white font-medium">{diag.message}</span>
                      <div className="text-[10px] text-trading-textMuted mt-0.5">
                        Line {diag.line}, Column {diag.column}
                      </div>
                    </div>
                  </div>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center space-x-1 text-trading-blue text-[11px] transition">
                    <span>Jump</span>
                    <ArrowRight className="w-3 h-3" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Runtime log stream */}
        {filteredLogs.length === 0 ? (
          <div className="text-trading-textMuted text-center py-8">
            No runtime logs emitted. Use <span className="text-trading-blue">log.info()</span> or{' '}
            <span className="text-amber-400">log.warning()</span> in your Pine script.
          </div>
        ) : (
          <div className="space-y-1">
            {filteredLogs.map((log, idx) => (
              <div
                key={idx}
                className="flex items-start space-x-2.5 py-1 px-2 rounded hover:bg-trading-surface/70 transition"
              >
                <span className="text-trading-textMuted text-[10px] shrink-0 pt-0.5">
                  {new Date(log.timestamp).toLocaleTimeString([], {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>

                <span
                  className={`text-[9px] uppercase px-1 py-0.2 rounded font-bold shrink-0 mt-0.5 ${
                    log.level === 'error'
                      ? 'bg-trading-red/20 text-trading-red'
                      : log.level === 'warn'
                      ? 'bg-amber-400/20 text-amber-400'
                      : 'bg-trading-blue/20 text-trading-blue'
                  }`}
                >
                  {log.level}
                </span>

                {log.barIndex !== undefined && (
                  <span className="text-trading-textMuted text-[10px] shrink-0 pt-0.5">
                    [Bar #{log.barIndex}]
                  </span>
                )}

                <span className="text-trading-text flex-1 break-words">{log.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
