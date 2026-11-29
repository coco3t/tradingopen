import { describe, expect, it } from 'vitest';
import { restrictedCountdown, type RestrictedCountdownInput } from '../src/chart/restricted-countdown';

const valid: RestrictedCountdownInput = {
  enabled: true, replay: false, session: '24x7', resolution: '1', barTimeMs: 1_700_000_040_000,
  clock: { seconds: 1_700_000_050, requestStartedAt: 900, receivedAt: 1000, wallRequestStartedAt: 1_700_000_049_900, wallReceivedAt: 1_700_000_050_000 },
  polling: { status: 'ready', receivedAt: 1000 }, now: 3000,
  wallNow: 1_700_000_052_000, maxWallClockDriftMs: 250,
  maxClockAgeMs: 10_000, maxPollingAgeMs: 10_000, maxClockRequestMs: 2000,
};

describe('restricted countdown eligibility', () => {
  it('advances using monotonic elapsed time', () => {
    expect(restrictedCountdown(valid)).toBe(47);
    expect(restrictedCountdown({ ...valid, now: 4000, wallNow: valid.wallNow + 1000 })).toBe(46);
  });
  it('allows minute resolutions on continuous sessions and fails closed for unsupported periods', () => {
    for (const resolution of ['1D', '1W', '1M', '1S', '1T', '5T', '0', '1.5']) {
      expect(restrictedCountdown({ ...valid, resolution })).toBeNull();
    }
    expect(restrictedCountdown({ ...valid, resolution: '60' })).not.toBeNull();
  });
  it('supports second bars longer than one second on a continuous session', () => {
    const secondsBar = { ...valid, resolution: '5S', barTimeMs: 1_700_000_050_000, now: 1000, wallNow: valid.clock!.wallReceivedAt };
    expect(restrictedCountdown(secondsBar)).toBe(4);
    expect(restrictedCountdown({ ...secondsBar, now: 3500, wallNow: valid.clock!.wallReceivedAt + 2500 })).toBe(1);
    expect(restrictedCountdown({ ...secondsBar, now: 6000, wallNow: valid.clock!.wallReceivedAt + 5000 })).toBeNull();
    expect(restrictedCountdown({ ...secondsBar, resolution: '1S' })).toBeNull();
  });
  it('fails closed for disabled, replay, or scheduled sessions', () => {
    for (const changed of [{ enabled: false }, { replay: true }, { session: undefined }, { session: '0900-1700' }, { session: '0930-1600;1700-2000' }]) {
      expect(restrictedCountdown({ ...valid, ...changed })).toBeNull();
    }
  });
  it('uses exchange timezone and weekdays for regular sessions', () => {
    const at = (iso: string): RestrictedCountdownInput => {
      const ms = Date.parse(iso);
      return { ...valid, session: '0930-1600', timezone: 'America/New_York', barTimeMs: ms - 10_000,
        clock: { seconds: ms / 1000, requestStartedAt: 1000, receivedAt: 1000, wallRequestStartedAt: ms, wallReceivedAt: ms },
        now: 1000, wallNow: ms };
    };
    const winter = at('2024-01-08T14:30:10Z');
    expect(restrictedCountdown(winter)).toBe(49);
    expect(restrictedCountdown(at('2024-07-08T13:30:10Z'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-08T14:29:10Z'))).toBeNull();
    expect(restrictedCountdown(at('2024-01-07T14:30:10Z'))).toBeNull();
    expect(restrictedCountdown({ ...winter, sessionHolidays: '20240108' })).toBeNull();
    expect(restrictedCountdown({ ...winter, corrections: '1000-1400:20240108' })).toBeNull();
    expect(restrictedCountdown({ ...winter, session: '0930-1600:1' })).toBeNull();
    expect(restrictedCountdown({ ...winter, timezone: 'invalid' })).toBeNull();
    expect(restrictedCountdown({ ...winter, session: '1700-0200' })).toBeNull();
    expect(restrictedCountdown(at('2024-01-08T21:00:10Z'))).toBeNull();
  });
  it('matches overnight and split TradingView session segments and date overrides', () => {
    const at = (iso: string, session: string, corrections?: string, sessionHolidays?: string): RestrictedCountdownInput => {
      const ms = Date.parse(iso);
      return { ...valid, session, timezone: 'Etc/UTC', corrections, sessionHolidays, resolution: '1', barTimeMs: ms - 10_000,
        clock: { seconds: ms / 1000, requestStartedAt: 1000, receivedAt: 1000, wallRequestStartedAt: ms, wallReceivedAt: ms },
        now: 1000, wallNow: ms };
    };
    expect(restrictedCountdown(at('2024-01-09T01:00:10Z', '1800-1700:23456'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-09T17:00:10Z', '1800-1700:23456'))).toBeNull();
    expect(restrictedCountdown(at('2024-01-08T12:00:10Z', '0900-1130,1300-1600:23456'))).toBeNull();
    expect(restrictedCountdown(at('2024-01-08T14:00:10Z', '0900-1130,1300-1600:23456'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-08T14:00:10Z', '0900-1600:23456', 'dayoff:20240108'))).toBeNull();
    expect(restrictedCountdown(at('2024-01-08T14:00:10Z', '0900-1600:23456', '1300-1500:20240108'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-08T14:00:10Z', '0900-1600:23456', 'dayoff:20240108;1300-1500:20240108'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-08T14:00:10Z', '0900-1600:23456', undefined, '20240108'))).toBeNull();
    expect(restrictedCountdown(at('2024-01-09T01:00:10Z', '1800F-1700F:23456'))).toBe(49);
    expect(restrictedCountdown(at('2024-01-09T01:00:10Z', '1800F2-1700F:23456'))).toBe(49);
  });
  it('rejects expired, failed, delayed or backwards-moving observations', () => {
    for (const changed of [{ now: 11_000 }, { now: 999 }, { polling: { status: 'error', receivedAt: 1000 } }, { polling: { status: 'pending', receivedAt: 1000 } }, { clock: { ...valid.clock!, requestStartedAt: -2000 } }]) {
      expect(restrictedCountdown({ ...valid, ...changed })).toBeNull();
    }
  });
  it('rejects stale bars and uncertainty at a boundary', () => {
    expect(restrictedCountdown({ ...valid, barTimeMs: valid.barTimeMs! - 60_000 })).toBeNull();
    expect(restrictedCountdown({ ...valid, clock: { ...valid.clock!, seconds: 1_700_000_099 }, now: 1000 })).toBeNull();
    expect(restrictedCountdown({ ...valid, clock: { ...valid.clock!, seconds: 1_700_000_098 }, now: 1600, wallNow: valid.clock!.wallReceivedAt + 600 })).toBeNull();
  });
  it('rejects clock changes and suspend even if monotonic freshness appears valid', () => {
    expect(restrictedCountdown({ ...valid, wallNow: valid.wallNow + 10_000 })).toBeNull();
    expect(restrictedCountdown({ ...valid, wallNow: valid.clock!.wallReceivedAt - 1 })).toBeNull();
    expect(restrictedCountdown({ ...valid, wallNow: valid.wallNow - 251 })).toBeNull();
    expect(restrictedCountdown({ ...valid, clock: { ...valid.clock!, wallRequestStartedAt: valid.clock!.wallRequestStartedAt - 1000 } })).toBeNull();
    expect(restrictedCountdown({ ...valid, wallNow: valid.wallNow + 250 })).toBe(47);
  });
});
