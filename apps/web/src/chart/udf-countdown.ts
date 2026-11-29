import { restrictedCountdown } from './restricted-countdown';
import { usesSourceBarTimes } from './crosshair-sync';
import type { UdfClockState } from './udf-server-clock';
import type { UdfPollStatus } from './udf-bar-poller';

export const UDF_COUNTDOWN_MAX_AGE_MS = 30_000;
export const UDF_COUNTDOWN_MAX_POLL_AGE_MS = 25_000;
export const UDF_COUNTDOWN_MAX_CLOCK_REQUEST_MS = 5_000;
export const UDF_COUNTDOWN_MAX_WALL_DRIFT_MS = 5_000;

export interface UdfBarCountdownInput {
  enabled: boolean;
  replay: boolean;
  chartType: number;
  session: string | undefined;
  timezone?: string;
  sessionHolidays?: string;
  corrections?: string;
  resolution: string;
  barTimeMs: number | undefined;
  clock: UdfClockState;
  polling: { status: UdfPollStatus['status']; receivedAt: number } | undefined;
  now: number;
  wallNow: number;
}

/** Format remaining seconds as MM:SS, or HH:MM:SS when >= 1 hour. */
export function formatBarCountdown(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/** Returns formatted bar countdown string only when server clock & polling are healthy, fresh, and live. */
export function computeUdfBarCountdown(input: UdfBarCountdownInput): string | null {
  if (!input.enabled || input.replay || !usesSourceBarTimes(input.chartType)) return null;
  if (input.clock.status !== 'fresh' || input.polling?.status !== 'ready') return null;

  const remaining = restrictedCountdown({
    enabled: true,
    replay: false,
    session: input.session,
    timezone: input.timezone,
    sessionHolidays: input.sessionHolidays,
    corrections: input.corrections,
    resolution: input.resolution,
    barTimeMs: input.barTimeMs,
    clock: input.clock,
    polling: input.polling,
    now: input.now,
    wallNow: input.wallNow,
    maxWallClockDriftMs: UDF_COUNTDOWN_MAX_WALL_DRIFT_MS,
    maxClockAgeMs: UDF_COUNTDOWN_MAX_AGE_MS,
    maxPollingAgeMs: UDF_COUNTDOWN_MAX_POLL_AGE_MS,
    maxClockRequestMs: UDF_COUNTDOWN_MAX_CLOCK_REQUEST_MS,
  });

  return remaining === null ? null : formatBarCountdown(remaining);
}
