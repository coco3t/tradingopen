import { describe, expect, it } from 'vitest';
import {
  computeUdfBarCountdown,
  formatBarCountdown,
  UDF_COUNTDOWN_MAX_AGE_MS,
  UDF_COUNTDOWN_MAX_CLOCK_REQUEST_MS,
  UDF_COUNTDOWN_MAX_POLL_AGE_MS,
  UDF_COUNTDOWN_MAX_WALL_DRIFT_MS,
  type UdfBarCountdownInput,
} from './udf-countdown';

const BAR_START_MS = 1_700_000_040_000; // aligned to 60s

function makeFreshInput(): UdfBarCountdownInput {
  return {
    enabled: true,
    replay: false,
    chartType: 1,
    session: '24x7',
    resolution: '1',
    barTimeMs: BAR_START_MS,
    clock: {
      status: 'fresh',
      seconds: Math.floor(BAR_START_MS / 1000) + 15,
      requestStartedAt: 1000,
      receivedAt: 1100,
      wallRequestStartedAt: 2000,
      wallReceivedAt: 2100,
    },
    polling: {
      status: 'ready',
      receivedAt: 1100,
    },
    now: 2100, // +1s monotonic elapsed
    wallNow: 3100, // +1s wall elapsed
  };
}

describe('formatBarCountdown', () => {
  it('formats MM:SS under 1 hour and HH:MM:SS for >= 1 hour', () => {
    expect(formatBarCountdown(0)).toBe('00:00');
    expect(formatBarCountdown(65)).toBe('01:05');
    expect(formatBarCountdown(3661)).toBe('01:01:01');
    expect(formatBarCountdown(-1)).toBe('');
    expect(formatBarCountdown(Number.NaN)).toBe('');
  });
});

describe('computeUdfBarCountdown', () => {
  it('shows MM:SS countdown when UDF clock and polling are fresh, live, and non-drifted', () => {
    // lower = barStart + 15s + 1s = +16s, upper = +16s + 1s + 0.1s = +17.1s -> remaining = floor(42.9) = 42s
    expect(computeUdfBarCountdown(makeFreshInput())).toBe('00:43');
  });

  it('formats HH:MM:SS for multi-hour intraday resolutions', () => {
    const input = makeFreshInput();
    input.resolution = '120';
    // 2h = 7200s -> remaining ~7182s -> 01:59:42
    expect(computeUdfBarCountdown(input)).toBe('01:59:43');
  });

  it('hides countdown when server clock is expired, loading, error, or unsupported', () => {
    for (const status of ['idle', 'loading', 'unsupported', 'expired', 'disposed'] as const) {
      const input = makeFreshInput();
      input.clock = { status };
      expect(computeUdfBarCountdown(input)).toBeNull();
    }
    const errInput = makeFreshInput();
    errInput.clock = { status: 'error', error: new Error('network') };
    expect(computeUdfBarCountdown(errInput)).toBeNull();
  });

  it('hides countdown when clock sample age, poll age, request latency, or wall drift exceeds bounds', () => {
    const staleClock = makeFreshInput();
    if (staleClock.clock.status === 'fresh') {
      staleClock.now = staleClock.clock.receivedAt + UDF_COUNTDOWN_MAX_AGE_MS;
      staleClock.wallNow = staleClock.clock.wallReceivedAt + UDF_COUNTDOWN_MAX_AGE_MS;
    }
    expect(computeUdfBarCountdown(staleClock)).toBeNull();

    const stalePoll = makeFreshInput();
    stalePoll.polling = { status: 'ready', receivedAt: stalePoll.now - UDF_COUNTDOWN_MAX_POLL_AGE_MS };
    expect(computeUdfBarCountdown(stalePoll)).toBeNull();

    const slowClock = makeFreshInput();
    if (slowClock.clock.status === 'fresh') {
      slowClock.clock.receivedAt = slowClock.clock.requestStartedAt + UDF_COUNTDOWN_MAX_CLOCK_REQUEST_MS + 1;
      slowClock.clock.wallReceivedAt = slowClock.clock.wallRequestStartedAt + UDF_COUNTDOWN_MAX_CLOCK_REQUEST_MS + 1;
    }
    expect(computeUdfBarCountdown(slowClock)).toBeNull();

    const drifted = makeFreshInput();
    drifted.wallNow += UDF_COUNTDOWN_MAX_WALL_DRIFT_MS + 100;
    expect(computeUdfBarCountdown(drifted)).toBeNull();
  });

  it('hides countdown when polling is paused/stopped/pending/error or disabled or in replay mode', () => {
    for (const status of ['pending', 'empty', 'stopped', 'error'] as const) {
      const input = makeFreshInput();
      input.polling = { status, receivedAt: 1100 };
      expect(computeUdfBarCountdown(input)).toBeNull();
    }

    const replayInput = makeFreshInput();
    replayInput.replay = true;
    expect(computeUdfBarCountdown(replayInput)).toBeNull();

    const disabledInput = makeFreshInput();
    disabledInput.enabled = false;
    expect(computeUdfBarCountdown(disabledInput)).toBeNull();

    const renkoInput = makeFreshInput();
    renkoInput.chartType = 4;
    expect(computeUdfBarCountdown(renkoInput)).toBeNull();
  });

  it('fails closed on malformed correction metadata', () => {
    const invalidSegment = makeFreshInput();
    invalidSegment.timezone = 'Etc/UTC';
    invalidSegment.corrections = '0930-1260:20251126';
    expect(computeUdfBarCountdown(invalidSegment)).toBeNull();

    const invalidDate = makeFreshInput();
    invalidDate.timezone = 'Etc/UTC';
    invalidDate.corrections = 'dayoff:20250230';
    expect(computeUdfBarCountdown(invalidDate)).toBeNull();
  });
});
