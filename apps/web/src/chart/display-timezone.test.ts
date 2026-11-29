import { describe, expect, it } from 'vitest';
import { DISPLAY_TIMEZONES, formatDateTimeInput, isDisplayTimezone, parseDateTimeInput, resolveDisplayTimezone, restoreDisplayTimezone, toUserTimeSeconds } from './display-timezone';
import { parseRustPaneState } from './workspace-layout';
describe('display timezone', () => {
  it('preserves exchange selection and resolves current symbol metadata', () => {
    expect(parseRustPaneState({ drawings: [], timezone: 'exchange' }).timezone).toBe('exchange');
    expect(resolveDisplayTimezone('exchange')).toBe('Etc/UTC');
    expect(resolveDisplayTimezone('exchange', 'America/New_York')).toBe('America/New_York');
    expect(resolveDisplayTimezone('exchange', 'Asia/Tokyo')).toBe('Asia/Tokyo');
    expect(resolveDisplayTimezone('exchange', 'invalid')).toBe('Etc/UTC');
    expect(resolveDisplayTimezone('Europe/London', 'Asia/Tokyo')).toBe('Europe/London');
  });
  it('exposes every TradingView v29.4.0 named timezone', () => {
    expect(DISPLAY_TIMEZONES).toHaveLength(93);
    for (const zone of DISPLAY_TIMEZONES) {
      expect(() => formatDateTimeInput(1704067200, zone)).not.toThrow();
    }
    for (const zone of [
      'America/Toronto', 'America/Sao_Paulo', 'Europe/Paris', 'Europe/Zurich',
      'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Seoul', 'Pacific/Auckland',
    ]) {
      expect(isDisplayTimezone(zone)).toBe(true);
      expect(parseRustPaneState({ drawings: [], timezone: zone }).timezone).toBe(zone);
    }
  });
  it('supports half-hour fixed offsets and European/Pacific DST transitions', () => {
    // Asia/Kolkata (+05:30)
    expect(formatDateTimeInput(1704067200, 'Asia/Kolkata')).toBe('2024-01-01T05:30');
    expect(parseDateTimeInput('2024-01-01T05:30', 'Asia/Kolkata')).toBe(1704067200);
    // Europe/Paris spring-forward: 2024-03-31 00:59Z -> 01:59 CET, 01:00Z -> 03:00 CEST
    expect(formatDateTimeInput(1711846740, 'Europe/Paris')).toBe('2024-03-31T01:59');
    expect(formatDateTimeInput(1711846800, 'Europe/Paris')).toBe('2024-03-31T03:00');
    expect(parseDateTimeInput('2024-03-31T02:30', 'Europe/Paris')).toBeNull();
    // Pacific/Auckland spring-forward: 2024-09-28 13:59Z -> 01:59 NZST, 14:00Z -> 03:00 NZDT
    expect(formatDateTimeInput(1727531940, 'Pacific/Auckland')).toBe('2024-09-29T01:59');
    expect(formatDateTimeInput(1727532000, 'Pacific/Auckland')).toBe('2024-09-29T03:00');
  });
  it('uses the offset at each instant across DST', () => {
    expect(formatDateTimeInput(1710052200, 'America/New_York')).toBe('2024-03-10T01:30');
    expect(formatDateTimeInput(1710055800, 'America/New_York')).toBe('2024-03-10T03:30');
    expect(parseDateTimeInput('2024-03-10T03:30', 'America/New_York')).toBe(1710055800);
  });
  it('converts UTC timestamps into TradingView userTime wall-clock seconds', () => {
    expect(toUserTimeSeconds(1704067200, 'Asia/Kolkata')).toBe(Date.parse('2024-01-01T05:30:00Z') / 1000);
    expect(toUserTimeSeconds(1710055800, 'America/New_York')).toBe(Date.parse('2024-03-10T03:30:00Z') / 1000);
    expect(Number.isNaN(toUserTimeSeconds(Number.NaN, 'Etc/UTC'))).toBe(true);
  });
  it('supports Los Angeles display time across the spring DST transition', () => {
    expect(isDisplayTimezone('America/Los_Angeles')).toBe(true);
    expect(parseRustPaneState({ drawings: [], timezone: 'America/Los_Angeles' }).timezone).toBe('America/Los_Angeles');
    expect(formatDateTimeInput(1710063000, 'America/Los_Angeles')).toBe('2024-03-10T01:30');
    expect(formatDateTimeInput(1710066600, 'America/Los_Angeles')).toBe('2024-03-10T03:30');
    expect(parseDateTimeInput('2024-03-10T03:30', 'America/Los_Angeles')).toBe(1710066600);
  });
  it('rejects gaps, ambiguous fall-back times and invalid dates', () => {
    expect(parseDateTimeInput('2024-03-10T02:30', 'America/New_York')).toBeNull();
    expect(parseDateTimeInput('2024-11-03T01:30', 'America/New_York')).toBeNull();
    expect(parseDateTimeInput('2024-02-30T01:30', 'Etc/UTC')).toBeNull();
  });
  it('preserves historical second-level offsets', () => {
    expect(parseDateTimeInput('1900-01-02T00:00', 'Asia/Shanghai')).toBe(Date.parse('1900-01-01T15:54:17Z') / 1000);
  });
  it('retains the prior timezone when restoration fails', () => {
    expect(restoreDisplayTimezone({ set_timezone: () => false }, 'Asia/Shanghai', 'Etc/UTC')).toEqual({ timezone: 'Etc/UTC', error: 'Could not restore display timezone' });
    expect(restoreDisplayTimezone({ set_timezone: () => { throw new Error('wasm unavailable'); } }, 'Asia/Shanghai', 'Etc/UTC')).toEqual({ timezone: 'Etc/UTC', error: 'wasm unavailable' });
    expect(restoreDisplayTimezone({ set_timezone: () => true }, 'Asia/Shanghai', 'Etc/UTC')).toEqual({ timezone: 'Asia/Shanghai' });
  });
});
