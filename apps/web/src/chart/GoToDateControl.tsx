import React, { useEffect, useId, useRef, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import { formatDateTimeInput, parseDateTimeInput, type DisplayTimezone } from './display-timezone';
import type { Locale } from '../services/i18n';

/** The subset of the active chart adapter needed by the date navigator. */
export interface GoToDateChartAdapter {
  getVisibleRange(): { from: number; to: number };
  setVisibleRange(range: { from: number; to: number }): Promise<void>;
}

export interface GoToDateControlProps {
  /** Pass the adapter belonging to the currently active Rust chart pane. */
  adapter: GoToDateChartAdapter | null;
  locale?: Locale;
  theme?: 'dark' | 'light';
  /** Used only if the chart has no valid visible range yet. */
  defaultRangeSeconds?: number;
  disabled?: boolean;
  timezone?: DisplayTimezone;
}

const DEFAULT_RANGE_SECONDS = 24 * 60 * 60;

/** Convert a datetime-local value to Unix seconds in the browser's local timezone. */
export function parseLocalDateTime(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);

  // datetime-local has no timezone suffix: construct the date in local time,
  // then reject normalized invalid dates and nonexistent DST wall-clock times.
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hour, minute, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }
  return date.getTime() / 1000;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function errorMessage(error: unknown, isZh: boolean): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const normalized = message.toLowerCase();
  if (normalized.includes('superseded')) {
    return isZh ? '这次跳转已被后续操作替代，请重试。' : 'This jump was superseded by a newer chart request. Try again.';
  }
  if (normalized.includes('data') && (normalized.includes('available') || normalized.includes('empty'))) {
    return isZh ? '目标时间附近没有可用行情数据。' : 'No market data is available around that time.';
  }
  if (normalized.includes('visible range')) {
    return isZh ? `无法跳转到该时间：${message}` : `Could not navigate to that time: ${message}`;
  }
  return isZh
    ? `加载目标时间附近的行情失败${message ? `：${message}` : '。'}`
    : `Could not load market data for that time${message ? `: ${message}` : '.'}`;
}

export const GoToDateControl: React.FC<GoToDateControlProps> = ({
  adapter,
  locale = 'en',
  theme = 'dark',
  defaultRangeSeconds = DEFAULT_RANGE_SECONDS,
  disabled = false,
  timezone,
}) => {
  const isZh = locale === 'zh';
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(() => toLocalDateTimeInput(new Date()));
  const [status, setStatus] = useState<{ kind: 'loading' | 'success' | 'error'; message: string } | null>(null);
  const requestIdRef = useRef(0);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    requestIdRef.current += 1;
    setStatus(null);
  }, [adapter]);

  useEffect(() => {
    if (open) dateInputRef.current?.focus();
  }, [open]);

  useEffect(() => () => {
    // Ignore completion handlers after unmount; the adapter itself owns request
    // supersession when a newer setVisibleRange call is made.
    requestIdRef.current += 1;
  }, []);

  const close = () => {
    requestIdRef.current += 1;
    setOpen(false);
    setStatus(null);
    triggerRef.current?.focus();
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!adapter || disabled) return;

    const target = timezone ? parseDateTimeInput(value, timezone) : parseLocalDateTime(value);
    if (target === null) {
      setStatus({
        kind: 'error',
        message: timezone ? (isZh ? '日期时间无效，或因夏令时不存在或重复。' : 'Invalid, nonexistent, or ambiguous time in this timezone.') : (isZh ? '请输入有效的本地日期和时间。' : 'Enter a valid local date and time.'),
      });
      return;
    }

    const requestId = ++requestIdRef.current;
    setStatus({ kind: 'loading', message: isZh ? '正在加载目标时间附近的行情…' : 'Loading market data around the selected time…' });

    try {
      const current = adapter.getVisibleRange();
      const currentWidth = current.to - current.from;
      const width = Number.isFinite(currentWidth) && currentWidth > 0
        ? currentWidth
        : (Number.isFinite(defaultRangeSeconds) && defaultRangeSeconds > 0
          ? defaultRangeSeconds
          : DEFAULT_RANGE_SECONDS);
      await adapter.setVisibleRange({ from: target - width / 2, to: target + width / 2 });
      if (requestId !== requestIdRef.current) return;
      setStatus({ kind: 'success', message: isZh ? '已定位到所选时间。' : 'Chart moved to the selected time.' });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setStatus({ kind: 'error', message: errorMessage(error, isZh) });
    }
  };

  const isDark = theme === 'dark';
  const surface = isDark
    ? 'border-[#2a2e39] bg-[#1e222d] text-[#d1d4dc]'
    : 'border-[#e0e3eb] bg-white text-[#131722] shadow-sm';
  const muted = isDark ? 'text-[#9598a1]' : 'text-[#6a6d78]';
  const inputSurface = isDark
    ? 'border-[#363a45] bg-[#131722] text-[#d1d4dc]'
    : 'border-[#cfd4dc] bg-white text-[#131722]';

  return (
    <div className="relative inline-flex" onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        close();
      }
    }}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={isZh ? '跳转到日期' : 'Go to date'}
        title={isZh ? '跳转到日期' : 'Go to date'}
        disabled={disabled}
        onClick={() => {
          if (open) close();
          else {
            setValue(timezone ? formatDateTimeInput(Date.now() / 1000, timezone) : toLocalDateTimeInput(new Date()));
            setStatus(null);
            setOpen(true);
          }
        }}
        className={`inline-flex h-8 items-center gap-1.5 rounded border px-2 text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${surface} ${isDark ? 'hover:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa]'}`}
      >
        <CalendarClock size={14} aria-hidden="true" />
        <span>{isZh ? '跳转日期' : 'Go to date'}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={isZh ? '跳转到日期' : 'Go to date'}
          className={`absolute right-0 top-full z-50 mt-2 w-72 rounded-md border p-3 shadow-xl ${surface}`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium">{isZh ? '跳转到日期' : 'Go to date'}</h2>
            <button
              type="button"
              onClick={close}
              aria-label={isZh ? '关闭日期跳转' : 'Close date navigation'}
              className={`rounded p-1 ${muted} ${isDark ? 'hover:bg-[#2a2e39]' : 'hover:bg-[#f0f3fa]'}`}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={submit}>
            <label htmlFor={inputId} className={`mb-1 block text-xs ${muted}`}>
              {timezone ? `${isZh ? '日期和时间' : 'Date and time'} (${timezone})` : (isZh ? '日期和时间（本地时区）' : 'Date and time (local timezone)')}
            </label>
            <input
              ref={dateInputRef}
              id={inputId}
              type="datetime-local"
              step={60}
              required
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setStatus(null);
              }}
              className={`mb-3 w-full rounded border px-2 py-1.5 text-xs outline-none focus:border-[#2962ff] ${inputSurface}`}
            />
            <button
              type="submit"
              disabled={!adapter || disabled}
              className="w-full rounded bg-[#2962ff] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#1e53e5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isZh ? '跳转' : 'Go'}
            </button>
          </form>
          {status && (
            <p
              role={status.kind === 'error' ? 'alert' : 'status'}
              aria-live={status.kind === 'error' ? 'assertive' : 'polite'}
              className={`mt-2 break-words text-xs ${status.kind === 'error' ? 'text-[#f23645]' : status.kind === 'success' ? 'text-[#089981]' : muted}`}
            >
              {status.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
