/**
 * RightSidebar Component
 * TradingView Desktop-style right panel hosting Watchlist+Details, Alerts,
 * Data Window, and Object Tree with a slim 44px icon navigation rail.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ListFilter,
  AlarmClock,
  BarChart3,
  Layers,
  Code2,
  ChevronRight,
  ChevronLeft,
  PanelRightOpen,
} from 'lucide-react';
import { WatchlistTab } from './WatchlistTab';
import { AlertsTab } from './AlertsTab';
import { DataWindowTab } from './DataWindowTab';
import { ObjectTreeTab } from './ObjectTreeTab';
import { useChartStore, type RightSidebarTab } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';
import { SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, sidebarWidthLimit } from './sidebarWidth';

const MOBILE_SIDEBAR_QUERY = '(max-width: 959px)';

export const RightSidebar: React.FC<{ allowExchangeCache?: boolean }> = ({ allowExchangeCache = true }) => {
  const activeTab = useChartStore((s) => s.rightSidebarTab);
  const isOpen = useChartStore((s) => s.isRightSidebarOpen);
  const width = useChartStore((s) => s.rightSidebarWidth);
  const setWidth = useChartStore((s) => s.setRightSidebarWidth);
  const openRightSidebarTab = useChartStore((s) => s.openRightSidebarTab);
  const setIsRightSidebarOpen = useChartStore((s) => s.setIsRightSidebarOpen);
  const openBottomDock = useChartStore((s) => s.openBottomDock);
  const { t, locale } = useTranslation();
  const [viewportWidth, setViewportWidth] = useState(() => typeof window === 'undefined' ? 1440 : window.innerWidth);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(MOBILE_SIDEBAR_QUERY).matches
  );
  const [mobileViewportReady, setMobileViewportReady] = useState(() => !(
    typeof window !== 'undefined' && window.matchMedia(MOBILE_SIDEBAR_QUERY).matches
  ));

  useEffect(() => {
    const updateWidth = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_SIDEBAR_QUERY);
    const updateViewport = () => {
      const nextIsMobile = mediaQuery.matches;
      setIsMobile(nextIsMobile);
      setMobileViewportReady(true);
      if (nextIsMobile && useChartStore.getState().isRightSidebarOpen) {
        setIsRightSidebarOpen(false);
      }
    };

    updateViewport();
    mediaQuery.addEventListener('change', updateViewport);
    return () => mediaQuery.removeEventListener('change', updateViewport);
  }, [setIsRightSidebarOpen]);

  useEffect(() => {
    if (!isMobile || !isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsRightSidebarOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isMobile, isOpen, setIsRightSidebarOpen]);

  useEffect(() => { if (isMobile || !isOpen) drag.current = null; }, [isMobile, isOpen]);

  const maxWidth = sidebarWidthLimit(viewportWidth);
  const visibleWidth = Math.min(width, maxWidth);
  const resizeTo = (next: number) => setWidth(Math.max(SIDEBAR_MIN_WIDTH, Math.min(maxWidth, next)));

  const navItems: Array<{ id: RightSidebarTab; icon: React.FC<{ className?: string }>; label: string }> = [
    { id: 'watchlist', icon: ListFilter, label: t('watchlist') },
    { id: 'alerts', icon: AlarmClock, label: t('alerts') },
    { id: 'data', icon: BarChart3, label: t('dataWindow') },
    { id: 'objects', icon: Layers, label: t('objectTree') },
  ];

  return (
    <div className="workbench-sidebar-shell flex h-full select-none z-20 shrink-0">
      {isMobile && isOpen && mobileViewportReady && (
        <button
          type="button"
          className="workbench-mobile-backdrop"
          onClick={() => setIsRightSidebarOpen(false)}
          aria-label="Close sidebar"
        />
      )}

      {isMobile && !(isOpen && mobileViewportReady) && (
        <button
          type="button"
          className="workbench-mobile-trigger"
          onClick={() => setIsRightSidebarOpen(true)}
          title="Open sidebar"
          aria-label="Open sidebar"
          aria-expanded={false}
        >
          <PanelRightOpen className="w-[18px] h-[18px]" />
        </button>
      )}

      {/* Sliding Content Drawer */}
      {!isMobile && isOpen && (
        <div
          role="separator"
          aria-label={locale === 'zh' ? '调整侧栏宽度' : 'Resize sidebar'}
          aria-orientation="vertical"
          aria-controls="right-sidebar-content"
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={maxWidth}
          aria-valuenow={visibleWidth}
          tabIndex={0}
          className="w-1 h-full shrink-0 cursor-col-resize hover:bg-trading-blue focus-visible:bg-trading-blue focus-visible:outline-none"
          style={{ touchAction: 'none' }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: visibleWidth };
            event.preventDefault();
          }}
          onPointerMove={(event) => {
            if (drag.current?.pointerId === event.pointerId) {
              resizeTo(drag.current.startWidth + drag.current.startX - event.clientX);
            }
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 50 : 10;
            if (event.key === 'ArrowLeft') resizeTo(visibleWidth + step);
            else if (event.key === 'ArrowRight') resizeTo(visibleWidth - step);
            else if (event.key === 'Home') resizeTo(SIDEBAR_MIN_WIDTH);
            else if (event.key === 'End') resizeTo(Math.min(SIDEBAR_MAX_WIDTH, maxWidth));
            else return;
            event.preventDefault();
          }}
        />
      )}
      {(!isMobile || (isOpen && mobileViewportReady)) && (
        <div
          id="right-sidebar-content"
          className={`workbench-sidebar-content h-full border-l border-trading-border bg-trading-surface flex flex-col overflow-hidden ${
            isMobile ? 'workbench-mobile-drawer' : ''
          }`}
          style={isMobile ? undefined : { width: isOpen ? visibleWidth : 0, display: isOpen ? undefined : 'none' }}
          role="region"
          aria-label={navItems.find((item) => item.id === activeTab)?.label ?? t('watchlist')}
        >
          {activeTab === 'watchlist' && <WatchlistTab />}
          {activeTab === 'alerts' && <AlertsTab />}
          {activeTab === 'data' && <DataWindowTab allowExchangeCache={allowExchangeCache} />}
          {activeTab === 'objects' && <ObjectTreeTab />}
        </div>
      )}

      {/* Far-Right Slim Icon Navigation Rail (44px) */}
      {(!isMobile || (isOpen && mobileViewportReady)) && (
        <div className={`workbench-sidebar-rail w-11 h-full bg-trading-surface border-l border-trading-border flex flex-col items-center py-2 space-y-2 z-30 ${
          isMobile ? 'workbench-mobile-rail' : ''
        }`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openRightSidebarTab(item.id)}
                aria-label={item.label}
                aria-pressed={isActive}
                className={`p-2 rounded transition ${
                  isActive
                    ? 'bg-trading-blue/15 text-trading-blue'
                    : 'text-trading-textMuted hover:text-trading-text hover:bg-trading-surfaceHover'
                }`}
                title={item.label}
              >
                <Icon className="w-[18px] h-[18px]" />
              </button>
            );
          })}

          <div className="w-5 h-px bg-trading-border my-1" />

          {/* Quick Pine Editor launcher */}
          <button
            type="button"
            onClick={() => openBottomDock('editor')}
            className="p-2 rounded text-trading-textMuted hover:text-trading-blue hover:bg-trading-surfaceHover transition"
            title={t('pineEditor')}
            aria-label={t('pineEditor')}
          >
            <Code2 className="w-[18px] h-[18px]" />
          </button>

          <div className="flex-1" />

          <button
            type="button"
            onClick={() => setIsRightSidebarOpen(isMobile ? false : !isOpen)}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title={isOpen ? 'Collapse Sidebar' : 'Expand Sidebar'}
            aria-label={isOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={isOpen}
          >
            {isOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      )}
    </div>
  );
};
