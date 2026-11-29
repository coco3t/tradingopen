/** IANA display time only. Absolute bar timestamps remain UTC. */
export const DISPLAY_TIMEZONES = [
  'Africa/Cairo', 'Africa/Casablanca', 'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Nairobi', 'Africa/Tunis',
  'America/Anchorage', 'America/Argentina/Buenos_Aires', 'America/Bogota', 'America/Caracas', 'America/El_Salvador', 'America/Juneau', 'America/Lima',
  'Etc/UTC',
  'America/Los_Angeles',
  'America/Chicago',
  'America/New_York',
  'America/Toronto',
  'America/Sao_Paulo',
  'America/Mexico_City', 'America/Phoenix', 'America/Santiago', 'America/Vancouver',
  'Asia/Almaty', 'Asia/Ashkhabad', 'Asia/Bahrain', 'Asia/Bangkok', 'Asia/Chongqing', 'Asia/Colombo', 'Asia/Dhaka', 'Asia/Ho_Chi_Minh', 'Asia/Jakarta', 'Asia/Jerusalem', 'Asia/Karachi', 'Asia/Kathmandu', 'Asia/Kuala_Lumpur', 'Asia/Kuwait', 'Asia/Manila', 'Asia/Muscat', 'Asia/Nicosia', 'Asia/Qatar', 'Asia/Riyadh', 'Asia/Taipei', 'Asia/Tehran', 'Asia/Yangon',
  'Atlantic/Azores', 'Atlantic/Reykjavik', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Perth',
  'Pacific/Chatham', 'Pacific/Fakaofo', 'Pacific/Honolulu', 'Pacific/Norfolk', 'US/Mountain',
  'Europe/Amsterdam', 'Europe/Athens', 'Europe/Belgrade', 'Europe/Bratislava', 'Europe/Brussels', 'Europe/Bucharest', 'Europe/Budapest', 'Europe/Copenhagen', 'Europe/Dublin', 'Europe/Helsinki', 'Europe/Istanbul', 'Europe/Lisbon', 'Europe/Luxembourg', 'Europe/Madrid', 'Europe/Malta', 'Europe/Moscow', 'Europe/Oslo', 'Europe/Prague', 'Europe/Riga', 'Europe/Rome', 'Europe/Stockholm', 'Europe/Tallinn', 'Europe/Vienna', 'Europe/Vilnius', 'Europe/Warsaw',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Zurich',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Pacific/Auckland',
] as const;
export type DisplayTimezone = typeof DISPLAY_TIMEZONES[number];
export type TimezoneSelection = DisplayTimezone | 'exchange';
export function isDisplayTimezone(value: unknown): value is DisplayTimezone {
  return typeof value === 'string' && (DISPLAY_TIMEZONES as readonly string[]).includes(value);
}
export function isTimezoneSelection(value: unknown): value is TimezoneSelection {
  return value === 'exchange' || isDisplayTimezone(value);
}
export function resolveDisplayTimezone(selection: TimezoneSelection, exchangeTimezone?: string | null): DisplayTimezone {
  return selection === 'exchange' ? (isDisplayTimezone(exchangeTimezone) ? exchangeTimezone : 'Etc/UTC') : selection;
}
/** Apply before publishing restored state, so a rejected zone cannot diverge from the renderer. */
export function restoreDisplayTimezone(chart: { set_timezone(zone: string): boolean }, requested: DisplayTimezone, previous: DisplayTimezone): { timezone: DisplayTimezone; error?: string } {
  try {
    if (!chart.set_timezone(requested)) throw new Error('Could not restore display timezone');
    return { timezone: requested };
  } catch (error) {
    return { timezone: previous, error: error instanceof Error ? error.message : String(error) };
  }
}
function localParts(seconds: number, timezone: DisplayTimezone, includeSeconds = false): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(seconds * 1000));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return `${get('year')?.padStart(4, '0')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}${includeSeconds ? `:${get('second')}` : ''}`;
}

/** Return the chart's wall-clock time as Unix seconds, matching exportData's userTime field. */
export function toUserTimeSeconds(seconds: number, timezone: DisplayTimezone): number {
  if (!Number.isFinite(seconds)) return Number.NaN;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(seconds * 1000));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) / 1000;
}
export function formatDateTimeInput(seconds: number, timezone: DisplayTimezone): string {
  return localParts(seconds, timezone);
}
/** Reject nonexistent and ambiguous local times, rather than silently selecting a DST occurrence. */
export function parseDateTimeInput(value: string, timezone: DisplayTimezone): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const naive = Date.parse(`${value}:00Z`) / 1000;
  if (!Number.isFinite(naive) || new Date(naive * 1000).toISOString().slice(0, 16) !== value) return null;
  const offsets = new Set<number>();
  for (const delta of [-172800, -86400, 0, 86400, 172800]) {
    const instant = naive + delta;
    const local = localParts(instant, timezone, true);
    offsets.add(Date.parse(`${local}Z`) / 1000 - instant);
  }
  const matches = [...offsets].map(offset => naive - offset).filter(instant => localParts(instant, timezone, true) === `${value}:00`);
  return matches.length === 1 ? matches[0] : null;
}
