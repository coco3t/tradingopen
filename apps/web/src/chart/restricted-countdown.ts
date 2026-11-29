/** Inputs must belong to the same chart subscription and current series generation. */
export interface RestrictedCountdownInput {
  enabled: boolean;
  replay: boolean;
  session: string | undefined;
  timezone?: string;
  sessionHolidays?: string;
  corrections?: string;
  resolution: string;
  barTimeMs: number | undefined;
  clock: { seconds: number; receivedAt: number; requestStartedAt: number; wallRequestStartedAt: number; wallReceivedAt: number } | undefined;
  polling: { status: string; receivedAt: number } | undefined;
  now: number;
  wallNow: number;
  maxWallClockDriftMs: number;
  maxClockAgeMs: number;
  maxPollingAgeMs: number;
  maxClockRequestMs: number;
}

/** Fail closed. `now` and polling/request timestamps use the same monotonic clock; wall timestamps use Date.now(). */
export function restrictedCountdown(input: RestrictedCountdownInput): number | null {
  const { clock, polling, now } = input;
  if (!input.enabled || input.replay || !clock || polling?.status !== 'ready') return null;
  const match = /^([1-9]\d*)(S?)$/.exec(input.resolution);
  if (!match || (match[2] === 'S' && match[1] === '1')) return null;
  const duration = Number(match[1]) * (match[2] === 'S' ? 1000 : 60_000);
  if (!Number.isSafeInteger(duration) || !Number.isSafeInteger(input.barTimeMs) || !Number.isSafeInteger(clock.seconds) || clock.seconds < 0) return null;
  if (![now, input.wallNow, clock.receivedAt, clock.requestStartedAt, clock.wallRequestStartedAt, clock.wallReceivedAt, polling.receivedAt, input.maxWallClockDriftMs, input.maxClockAgeMs, input.maxPollingAgeMs, input.maxClockRequestMs].every(Number.isFinite)) return null;
  const clockAge = now - clock.receivedAt, pollAge = now - polling.receivedAt, requestTime = clock.receivedAt - clock.requestStartedAt;
  // A suspended monotonic clock or a wall-clock change invalidates the sample.
  // Never interpret either as evidence that the current bar is still live.
  const wallAge = input.wallNow - clock.wallReceivedAt;
  const wallRequestTime = clock.wallReceivedAt - clock.wallRequestStartedAt;
  if (input.maxWallClockDriftMs < 0 || wallAge < 0 || wallRequestTime < 0 || Math.abs(wallAge - clockAge) > input.maxWallClockDriftMs || Math.abs(wallRequestTime - requestTime) > input.maxWallClockDriftMs || input.maxClockAgeMs <= 0 || input.maxPollingAgeMs <= 0 || input.maxClockRequestMs <= 0 || clockAge < 0 || pollAge < 0 || requestTime < 0 || clockAge >= input.maxClockAgeMs || pollAge >= input.maxPollingAgeMs || requestTime > input.maxClockRequestMs) return null;
  const barStart = input.barTimeMs as number;
  const barEnd = barStart + duration;
  // UDF seconds can be truncated, and the server may have sampled at any point
  // during the request. Reject boundary ambiguity instead of inventing a bar.
  const lower = clock.seconds * 1000 + clockAge;
  const upper = lower + 1000 + requestTime;
  if (!Number.isSafeInteger(barEnd) || !Number.isSafeInteger(clock.seconds * 1000) || lower < barStart || upper >= barEnd) return null;
  if (!inTradingSession(input, lower, upper, barEnd - 1)) return null;
  // TradingView's price-axis countdown rounds the remaining seconds. Keep
  // the conservative `upper` sample above, then match its Math.round display
  // semantics instead of truncating every value toward zero.
  const remaining = Math.round((barEnd - upper) / 1000);
  return remaining > 0 ? remaining : null;
}

function inTradingSession(input: RestrictedCountdownInput, ...times: number[]): boolean {
  if (input.session === '24x7' && !input.sessionHolidays && !input.corrections) return true;
  if (!input.timezone) return false;
  const parsed = parseSessionSpec(input.session ?? '');
  if (!parsed) return false;
  const holidays = new Set((input.sessionHolidays ?? '').split(',').map(s => s.trim()).filter(Boolean));
  const corrections = parseCorrections(input.corrections);
  if (!corrections) return false;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: input.timezone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch { return false; }
  return times.every(time => {
    const parts = Object.fromEntries(formatter.formatToParts(time).map(part => [part.type, part.value]));
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday) + 1;
    const minute = Number(parts.hour) * 60 + Number(parts.minute);
    const date = `${parts.year}${parts.month}${parts.day}`;
    const ordinal = dayOrdinal(Number(parts.year), Number(parts.month), Number(parts.day));
    if (ordinal === null) return false;
    for (let delta = 0; delta <= parsed.maxStartDays; delta++) {
      const tradingOrdinal = ordinal + delta;
      const tradingDate = ordinalParts(tradingOrdinal);
      if (!tradingDate) continue;
      const tradingKey = `${tradingDate.year}${String(tradingDate.month).padStart(2, '0')}${String(tradingDate.day).padStart(2, '0')}`;
      const segments = corrections.has(tradingKey) ? corrections.get(tradingKey)! : holidays.has(tradingKey) ? [] : parsed.byDay.get(tvDay(tradingDate.year, tradingDate.month, tradingDate.day)) ?? [];
      for (const segment of segments) {
        const startOrdinal = tradingOrdinal + Math.floor(segment.start / 1440);
        const endOrdinal = tradingOrdinal + Math.floor((segment.start + segment.length - 1) / 1440);
        if (ordinal < startOrdinal || ordinal > endOrdinal) continue;
        const relMinute = (ordinal - tradingOrdinal) * 1440 + minute;
        if (relMinute >= segment.start && relMinute < segment.start + segment.length) return true;
      }
    }
    return false;
  });
}

type SessionSegment = { start: number; length: number };
type ParsedSession = { byDay: Map<number, SessionSegment[]>; maxStartDays: number };

function parseSessionSpec(spec: string): ParsedSession | null {
  let body = spec.trim();
  if (!body) return null;
  const first = body.split(';');
  if (first.length > 2) return null;
  if (first.length === 2) body = first[1].trim();
  const byDay = new Map<number, SessionSegment[]>();
  if (body.toLowerCase() === '24x7') {
    for (let day = 1; day <= 7; day++) byDay.set(day, [{ start: 0, length: 1440 }]);
    return { byDay, maxStartDays: 0 };
  }
  let hasDefault = false;
  for (const section of body.split('|')) {
    const parts = section.split(':').map(s => s.trim()).filter(Boolean);
    if (parts.length < 1 || parts.length > 2) return null;
    const days = parts.length === 1 ? [2, 3, 4, 5, 6] : [...new Set(parts[1].split('').map(Number))];
    if (parts.length === 1 && hasDefault) return null;
    if (parts.length === 1) hasDefault = true;
    if (!days.length || days.some(day => day < 1 || day > 7)) return null;
    const segments = parts[0].split(',').map(parseSessionSegment);
    if (segments.some(segment => !segment)) return null;
    for (const day of days) if (!byDay.has(day) || parts.length === 2) byDay.set(day, segments as SessionSegment[]);
  }
  const maxStartDays = Math.max(0, ...[...byDay.values()].flat().map(segment => Math.max(0, Math.ceil(-segment.start / 1440))));
  return { byDay, maxStartDays };
}

function parseSessionSegment(value: string): SessionSegment | null {
  const parts = value.split('-');
  if (parts.length !== 2) return null;
  const parseTime = (token: string): { minute: number; offset: number } | null => {
    const match = /^(\d{4})(?:F(\d*)?)?$/.exec(token);
    if (!match) return null;
    const hour = Number(match[1].slice(0, 2)), minute = Number(match[1].slice(2));
    if (hour > 24 || minute > 59 || (hour === 24 && minute !== 0)) return null;
    const offset = match[2] === undefined ? 0 : Number(match[2] || 1);
    return offset >= 0 && offset < 7 ? { minute: hour * 60 + minute, offset } : null;
  };
  const start = parseTime(parts[0]), end = parseTime(parts[1]);
  if (!start || !end) return null;
  let startOffset = start.minute, endOffset = end.minute === 0 ? 1440 : end.minute;
  let startDay = start.offset, endDay = end.offset;
  if (startDay === endDay && endOffset <= startOffset) startDay++;
  if (startDay < endDay) return null;
  startOffset -= startDay * 1440;
  endOffset -= endDay * 1440;
  const length = endOffset - startOffset;
  return startOffset < 1440 && length > 0 ? { start: startOffset, length } : null;
}

function parseCorrections(spec?: string): Map<string, SessionSegment[]> | null {
  const result = new Map<string, SessionSegment[]>();
  for (const raw of (spec ?? '').split(';').map(s => s.trim()).filter(Boolean)) {
    const split = raw.split(':');
    if (split.length !== 2 || !split[0].trim() || !split[1].trim()) return null;
    const segments = split[0].trim().toLowerCase() === 'dayoff'
      ? []
      : split[0].split(',').map(parseSessionSegment);
    if (segments.some(segment => !segment)) return null;
    const dates = split[1].split(',').map(s => s.trim());
    if (dates.some(date => !isValidSessionDate(date))) return null;
    for (const date of dates) result.set(date, segments as SessionSegment[]);
  }
  return result;
}

function isValidSessionDate(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)), month = Number(value.slice(4, 6)), day = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function dayOrdinal(year: number, month: number, day: number): number | null {
  const date = Date.UTC(year, month - 1, day);
  return Number.isFinite(date) ? Math.floor(date / 86_400_000) : null;
}
function ordinalParts(ordinal: number): { year: number; month: number; day: number } | null {
  const date = new Date(ordinal * 86_400_000);
  return Number.isFinite(date.getTime()) ? { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() } : null;
}
function tvDay(year: number, month: number, day: number): number { return new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 1; }
