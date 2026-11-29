import React from 'react';
import { ArrowRight, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { TIME_AXIS_ACTION_IDS } from './time-axis-actions';

interface TimeAxisControlsProps {
  locale: string;
  theme: 'dark' | 'light';
  disabled?: boolean;
  onAction: (actionId: string) => void;
}

export const TimeAxisControls: React.FC<TimeAxisControlsProps> = ({ locale, theme, disabled = false, onAction }) => {
  const chinese = locale === 'zh';
  const surface = theme === 'dark'
    ? 'bg-[#1e222d]/90 text-[#d1d4dc] border-[#2a2e39] hover:bg-[#2a2e39]'
    : 'bg-white/90 text-[#131722] border-[#e0e3eb] hover:bg-[#f0f3fa] shadow-sm';

  const run = (actionId: string) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onAction(actionId);
  };

  return (
    <div
      role="group"
      aria-label={chinese ? '时间轴导航' : 'Time axis navigation'}
      className={`absolute bottom-8 right-2 z-20 flex items-center gap-1 rounded border p-0.5 backdrop-blur-sm ${surface}`}
    >
      <button
        type="button"
        aria-label={chinese ? '放大时间轴' : 'Zoom in time axis'}
        title={chinese ? '放大时间轴' : 'Zoom in time axis'}
        disabled={disabled}
        onClick={run(TIME_AXIS_ACTION_IDS.zoomIn)}
        className="flex h-7 w-7 items-center justify-center rounded disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ZoomIn className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={chinese ? '缩小时间轴' : 'Zoom out time axis'}
        title={chinese ? '缩小时间轴' : 'Zoom out time axis'}
        disabled={disabled}
        onClick={run(TIME_AXIS_ACTION_IDS.zoomOut)}
        className="flex h-7 w-7 items-center justify-center rounded disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ZoomOut className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={chinese ? '回到最新' : 'Go to latest'}
        title={chinese ? '回到最新' : 'Go to latest'}
        disabled={disabled}
        onClick={run(TIME_AXIS_ACTION_IDS.goToLatest)}
        className="flex h-7 w-7 items-center justify-center rounded disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={chinese ? '重置时间轴' : 'Reset time axis'}
        title={chinese ? '重置时间轴' : 'Reset time axis'}
        disabled={disabled}
        onClick={run(TIME_AXIS_ACTION_IDS.reset)}
        className="flex h-7 w-7 items-center justify-center rounded disabled:cursor-not-allowed disabled:opacity-40"
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};
