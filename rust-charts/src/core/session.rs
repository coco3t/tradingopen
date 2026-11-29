use std::collections::BTreeMap;
use std::fmt;

use chrono::{Datelike, Days, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Timelike};
use chrono_tz::Tz;

const MINUTES_PER_DAY: i32 = 1440;
const DEFAULT_WORKING_DAYS: [u8; 5] = [2, 3, 4, 5, 6]; // Mon-Fri in TV (1=Sun..7=Sat)
const ALL_DAYS: [u8; 7] = [1, 2, 3, 4, 5, 6, 7];

/// Errors returned when parsing TradingView session, holiday, correction, or timezone specs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SessionError {
    EmptySpec,
    InvalidSyntax(String),
    InvalidDayOfWeek(String),
    InvalidTime(String),
    InvalidDate(String),
    InvalidTimezone(String),
    DuplicateDefaultSection(String),
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptySpec => write!(f, "session specification is empty"),
            Self::InvalidSyntax(s) => write!(f, "invalid session syntax: {s}"),
            Self::InvalidDayOfWeek(s) => write!(f, "invalid day-of-week specification: {s}"),
            Self::InvalidTime(s) => write!(f, "invalid HHMM time: {s}"),
            Self::InvalidDate(s) => write!(f, "invalid YYYYMMDD date: {s}"),
            Self::InvalidTimezone(s) => write!(f, "invalid IANA timezone: {s}"),
            Self::DuplicateDefaultSection(s) => write!(f, "duplicated default session section: {s}"),
        }
    }
}

impl std::error::Error for SessionError {}

/// A single trading session segment belonging to a TradingView trading day-of-week (`1 = Sun .. 7 = Sat`).
///
/// Mirrors TradingView v29.4.0's `SessionEntry` (`checksession.html`):
/// - `start_offset` is minutes relative to midnight of `day_of_week` (negative for cross-midnight/overnight starts).
/// - `length` is duration in minutes (`> 0`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SessionSegment {
    /// Trading day of week in TradingView convention (`1 = Sunday .. 7 = Saturday`).
    pub day_of_week: u8,
    /// Minutes relative to midnight of `day_of_week` (may be negative for overnight sessions).
    pub start_offset: i32,
    /// Duration of the session segment in minutes (`> 0`).
    pub length: i32,
}

impl SessionSegment {
    /// Number of calendar days before `day_of_week` that this segment starts (`0` if same day, `1` for overnight).
    #[inline]
    pub fn start_days_offset(&self) -> i32 {
        if self.start_offset >= 0 {
            0
        } else if self.start_offset % MINUTES_PER_DAY == 0 {
            -(self.start_offset / MINUTES_PER_DAY)
        } else {
            -self.start_offset.div_euclid(MINUTES_PER_DAY)
        }
    }

    /// Minute-of-day (`0..1440`) on the calendar day where this segment opens.
    #[inline]
    pub fn start_minute_of_day(&self) -> i32 {
        self.start_offset + MINUTES_PER_DAY * self.start_days_offset()
    }

    /// End offset in minutes relative to midnight of `day_of_week`.
    #[inline]
    pub fn end_offset(&self) -> i32 {
        self.start_offset + self.length
    }

    /// True if this segment opens on an earlier calendar day than `day_of_week` (e.g. `"1800-1700"`).
    #[inline]
    pub fn is_overnight(&self) -> bool {
        self.start_offset < 0
    }

    /// Calendar day-of-week (`1..=7`) on which this segment starts.
    #[inline]
    pub fn session_start_day_of_week(&self) -> u8 {
        let mut d = self.day_of_week as i32 - self.start_days_offset();
        while d < 1 {
            d += 7;
        }
        while d > 7 {
            d -= 7;
        }
        d as u8
    }

    /// TradingView's `SessionEntry._contains(minutes_from_midnight, tv_dow)`:
    /// half-open `[start_offset, start_offset + length)`.
    #[inline]
    pub fn contains_local(&self, minutes_from_midnight: i32, tv_dow: u8) -> bool {
        let mut day_diff = tv_dow as i32 - self.day_of_week as i32;
        if day_diff > 0 {
            day_diff -= 7;
        }
        let rel = day_diff * MINUTES_PER_DAY + minutes_from_midnight;
        rel >= self.start_offset && rel < self.start_offset + self.length
    }

    #[inline]
    fn weight(&self) -> i32 {
        (self.day_of_week as i32) * MINUTES_PER_DAY + self.start_offset
    }
}

/// Parsed TradingView v29.4.0 trading session specification with exchange timezone,
/// holiday dates (`YYYYMMDD`), and optional per-date corrections (`checksession.html` parity).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TradingSession {
    timezone: Tz,
    first_day_of_week: u8,
    is_24x7: bool,
    /// Weekly schedule sorted by TradingView weight (`day_of_week * 1440 + start_offset`).
    segments: Vec<SessionSegment>,
    /// Per-date overrides keyed by `YYYYMMDD`. An empty `Vec` represents a full holiday (`dayoff`).
    date_overrides: BTreeMap<u32, Vec<SessionSegment>>,
}

impl Default for TradingSession {
    fn default() -> Self {
        Self::parse("24x7").expect("24x7 is always valid")
    }
}

impl TradingSession {
    /// Parses a TradingView session string in UTC (e.g. `"24x7"`, `"0930-1600"`,
    /// `"0930-1600:23456"`, `"1800-1700"`, `"0900-1130,1300-1500"`, `"0930-1600|0930-1300:6"`).
    pub fn parse(spec: &str) -> Result<Self, SessionError> {
        Self::parse_with_timezone(spec, "Etc/UTC")
    }

    /// Parses a TradingView session string with an IANA timezone (e.g. `"America/New_York"`, `"Etc/UTC"`).
    pub fn parse_with_timezone(spec: &str, timezone: &str) -> Result<Self, SessionError> {
        Self::parse_full(spec, timezone, "", "")
    }

    /// Parses a TradingView session string together with timezone, comma-separated `YYYYMMDD` holidays,
    /// and optional TradingView corrections (e.g. `"0930-1300:20251128;dayoff:20251225"`).
    pub fn parse_full(
        spec: &str,
        timezone: &str,
        holidays: &str,
        corrections: &str,
    ) -> Result<Self, SessionError> {
        let tz = parse_timezone(timezone)?;
        let trimmed = spec.trim();
        if trimmed.is_empty() {
            return Err(SessionError::EmptySpec);
        }

        let (first_day_of_week, body) = parse_first_day_of_week(trimmed)?;
        let mut segments = Vec::new();
        let is_24x7 = body.eq_ignore_ascii_case("24x7");

        if is_24x7 {
            for &dow in &ALL_DAYS {
                segments.push(create_segment(dow, 0, 0, 0, 0)?);
            }
        } else {
            let mut has_default = false;
            let mut day_specs: [Option<&str>; 8] = [None; 8];

            for raw_section in body.split('|') {
                let parts: Vec<&str> = raw_section
                    .split(':')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect();
                if parts.is_empty() || parts.len() > 2 {
                    return Err(SessionError::InvalidSyntax(raw_section.to_owned()));
                }
                let is_default = parts.len() == 1;
                if is_default {
                    if has_default {
                        return Err(SessionError::DuplicateDefaultSection(raw_section.to_owned()));
                    }
                    has_default = true;
                }
                let days = if is_default {
                    DEFAULT_WORKING_DAYS.to_vec()
                } else {
                    parse_working_days(parts[1])?
                };
                for dow in days {
                    if !(is_default && day_specs[dow as usize].is_some()) {
                        day_specs[dow as usize] = Some(parts[0]);
                    }
                }
            }

            for &dow in &ALL_DAYS {
                if let Some(day_spec) = day_specs[dow as usize] {
                    let entries: Vec<&str> = day_spec
                        .split(',')
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .collect();
                    if entries.is_empty() {
                        return Err(SessionError::InvalidSyntax(day_spec.to_owned()));
                    }
                    for entry in entries {
                        segments.push(parse_session_entry(dow, entry)?);
                    }
                }
            }
        }

        segments.sort_by_key(SessionSegment::weight);

        let mut session = Self {
            timezone: tz,
            first_day_of_week,
            is_24x7,
            segments,
            date_overrides: BTreeMap::new(),
        };
        if !holidays.trim().is_empty() {
            session.set_holidays(holidays)?;
        }
        if !corrections.trim().is_empty() {
            session.set_corrections(corrections)?;
        }
        Ok(session)
    }

    #[inline]
    pub fn timezone(&self) -> Tz {
        self.timezone
    }

    #[inline]
    pub fn first_day_of_week(&self) -> u8 {
        self.first_day_of_week
    }

    #[inline]
    pub fn is_24x7(&self) -> bool {
        self.is_24x7
    }

    #[inline]
    pub fn segments(&self) -> &[SessionSegment] {
        &self.segments
    }

    /// Returns all regular-schedule segments assigned to TradingView day `tv_dow` (`1 = Sun .. 7 = Sat`).
    pub fn segments_for_day(&self, tv_dow: u8) -> Vec<SessionSegment> {
        self.segments
            .iter()
            .copied()
            .filter(|s| s.day_of_week == tv_dow)
            .collect()
    }

    /// Replaces holiday entries from a comma-separated `YYYYMMDD` list (e.g. `"20250101,20251225"`).
    pub fn set_holidays(&mut self, holidays_spec: &str) -> Result<(), SessionError> {
        self.date_overrides.retain(|_, segs| !segs.is_empty());
        for token in holidays_spec
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let yyyymmdd = parse_yyyymmdd(token)?;
            self.date_overrides.insert(yyyymmdd, Vec::new());
        }
        Ok(())
    }

    /// Adds a single holiday date in `YYYYMMDD` integer form (validated as a real calendar date).
    pub fn add_holiday_yyyymmdd(&mut self, yyyymmdd: u32) -> Result<(), SessionError> {
        validate_yyyymmdd(yyyymmdd)?;
        self.date_overrides.insert(yyyymmdd, Vec::new());
        Ok(())
    }

    /// Applies TradingView session corrections (`"0930-1300:20251128;dayoff:20251225"`).
    pub fn set_corrections(&mut self, corrections_spec: &str) -> Result<(), SessionError> {
        for raw in corrections_spec
            .split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let parts: Vec<&str> = raw.split(':').map(str::trim).collect();
            if parts.len() != 2 || parts[0].is_empty() || parts[1].is_empty() {
                return Err(SessionError::InvalidSyntax(raw.to_owned()));
            }
            let template: Vec<SessionSegment> = if parts[0].eq_ignore_ascii_case("dayoff") {
                Vec::new()
            } else {
                let mut list = Vec::new();
                for seg in parts[0]
                    .split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    list.push(parse_session_entry(1, seg)?);
                }
                list
            };

            for date_str in parts[1]
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let yyyymmdd = parse_yyyymmdd(date_str)?;
                let date = yyyymmdd_to_naive_date(yyyymmdd)?;
                let dow = tv_day_of_week(date);
                let mut dated = Vec::with_capacity(template.len());
                for seg in &template {
                    dated.push(SessionSegment {
                        day_of_week: dow,
                        start_offset: seg.start_offset,
                        length: seg.length,
                    });
                }
                dated.sort_by_key(SessionSegment::weight);
                self.date_overrides.insert(yyyymmdd, dated);
            }
        }
        Ok(())
    }

    /// Returns `true` if `(year, month, day)` is configured as a holiday (`dayoff`).
    pub fn is_holiday_date(&self, year: i32, month: u32, day: u32) -> bool {
        if year < 0 || month == 0 || month > 12 || day == 0 || day > 31 {
            return false;
        }
        let key = (year as u32) * 10_000 + month * 100 + day;
        self.date_overrides.get(&key).is_some_and(Vec::is_empty)
    }

    /// Resolves the active session segments for a specific exchange trading date,
    /// applying holidays and corrections if present.
    fn effective_segments_for_trading_date(&self, trading_date: NaiveDate) -> Vec<SessionSegment> {
        let key = naive_date_to_yyyymmdd(trading_date);
        if let Some(override_segs) = self.date_overrides.get(&key) {
            return override_segs.clone();
        }
        let dow = tv_day_of_week(trading_date);
        self.segments
            .iter()
            .copied()
            .filter(|s| s.day_of_week == dow)
            .collect()
    }

    /// Maximum lookahead trading days needed to detect overnight (`F`-offset) sessions.
    fn max_start_days_offset(&self) -> u64 {
        let mut max_off = 0_i32;
        for seg in &self.segments {
            max_off = max_off.max(seg.start_days_offset());
        }
        for segs in self.date_overrides.values() {
            for seg in segs {
                max_off = max_off.max(seg.start_days_offset());
            }
        }
        max_off.max(0) as u64
    }

    /// Finds the active `(session_start_utc, session_end_utc)` interval containing `timestamp_secs`
    /// under half-open `[start, end)` semantics.
    fn active_session_bounds(&self, timestamp_secs: i64) -> Option<(i64, i64)> {
        let local_dt = self.timezone.timestamp_opt(timestamp_secs, 0).single()?;
        let local_date = local_dt.date_naive();
        let lookahead = self.max_start_days_offset();

        // Check trading dates from local_date up through local_date + lookahead (for overnight segments).
        for day_delta in 0..=lookahead {
            let trading_date = local_date.checked_add_days(Days::new(day_delta))?;
            let segs = self.effective_segments_for_trading_date(trading_date);
            for seg in segs {
                let (start_ts, end_ts) = self.segment_utc_bounds(trading_date, seg)?;
                if timestamp_secs >= start_ts && timestamp_secs < end_ts {
                    return Some((start_ts, end_ts));
                }
            }
        }
        None
    }

    /// Converts a `(trading_date, SessionSegment)` pair into exact UTC Unix timestamps `[start, end)`.
    fn segment_utc_bounds(&self, trading_date: NaiveDate, seg: SessionSegment) -> Option<(i64, i64)> {
        let midnight = trading_date.and_time(NaiveTime::MIN);
        let start_naive = midnight + chrono::Duration::minutes(seg.start_offset as i64);
        let end_naive = midnight + chrono::Duration::minutes((seg.start_offset + seg.length) as i64);
        let start_ts = local_naive_to_utc_secs(self.timezone, start_naive)?;
        let end_ts = local_naive_to_utc_secs(self.timezone, end_naive)?;
        if end_ts > start_ts {
            Some((start_ts, end_ts))
        } else {
            None
        }
    }

    /// Returns `true` if `timestamp_secs` (UTC Unix seconds) falls inside an active trading session
    /// and is not excluded by a holiday/correction.
    pub fn is_in_session(&self, timestamp_secs: i64) -> bool {
        self.active_session_bounds(timestamp_secs).is_some()
    }

    /// Returns the UTC Unix timestamp (seconds) of the start of the active session segment
    /// containing `timestamp_secs`, or `None` if outside session.
    pub fn bar_session_start(&self, timestamp_secs: i64) -> Option<i64> {
        self.active_session_bounds(timestamp_secs).map(|(start, _)| start)
    }

    /// Returns the UTC Unix timestamp (seconds) of the end of the active session segment
    /// containing `timestamp_secs`, or `None` if outside session.
    pub fn bar_session_end(&self, timestamp_secs: i64) -> Option<i64> {
        self.active_session_bounds(timestamp_secs).map(|(_, end)| end)
    }

    /// Finds the next session segment `[start, end)` whose `end > timestamp_secs`
    /// (returning the current segment if `timestamp_secs` is already in session, or the
    /// earliest upcoming segment within the next 370 days).
    pub fn next_session_bounds(&self, timestamp_secs: i64) -> Option<(i64, i64)> {
        if let Some(bounds) = self.active_session_bounds(timestamp_secs) {
            return Some(bounds);
        }
        let local_dt = self.timezone.timestamp_opt(timestamp_secs, 0).single()?;
        let base_date = local_dt.date_naive();
        let lookahead = self.max_start_days_offset();

        let mut best: Option<(i64, i64)> = None;
        for day_delta in 0..=(370 + lookahead) {
            let trading_date = base_date.checked_add_days(Days::new(day_delta))?;
            let segs = self.effective_segments_for_trading_date(trading_date);
            for seg in segs {
                if let Some((start_ts, end_ts)) = self.segment_utc_bounds(trading_date, seg) {
                    if start_ts >= timestamp_secs {
                        match best {
                            None => best = Some((start_ts, end_ts)),
                            Some((b_start, _)) if start_ts < b_start => best = Some((start_ts, end_ts)),
                            _ => {}
                        }
                    }
                }
            }
            // Once we've scanned past `lookahead` days after finding a candidate, no later trading date can open earlier.
            if let Some((b_start, _)) = best {
                if let Some(probe_date) = trading_date.checked_sub_days(Days::new(lookahead)) {
                    if let Some(probe_ts) = local_naive_to_utc_secs(self.timezone, probe_date.and_time(NaiveTime::MIN)) {
                        if probe_ts > b_start {
                            break;
                        }
                    }
                }
            }
        }
        best
    }

    /// Returns the UTC Unix timestamp of the next session open at or after `timestamp_secs`.
    pub fn next_session_open(&self, timestamp_secs: i64) -> Option<i64> {
        self.next_session_bounds(timestamp_secs).map(|(start, _)| start)
    }

    /// Counts how many strictly-interior bar slots spaced by `interval_secs` exist strictly
    /// between `from_ts` and `to_ts` inside active trading sessions.
    ///
    /// Used by [`InactivityGapMap`] (AXIS10) so missing intraday bars during active market hours
    /// create inactivity gaps, while overnight/weekend/lunch/holiday breaks remain collapsed.
    pub fn count_in_session_slots_between(
        &self,
        from_ts: i64,
        to_ts: i64,
        interval_secs: i64,
    ) -> usize {
        if interval_secs <= 0 || to_ts <= from_ts {
            return 0;
        }
        let mut cursor = match from_ts.checked_add(interval_secs) {
            Some(ts) if ts < to_ts => ts,
            _ => return 0,
        };

        let mut missing: usize = 0;
        // Advance segment-by-segment so multi-day or multi-week breaks take O(segments), not O(bars).
        while cursor < to_ts {
            if let Some((_, seg_end)) = self.active_session_bounds(cursor) {
                let limit = seg_end.min(to_ts);
                if limit > cursor {
                    // Number of grid points `cursor + k * interval_secs < limit`
                    let span = limit - cursor;
                    let steps = ((span - 1) / interval_secs) + 1;
                    missing = missing.saturating_add(steps as usize);
                    cursor = match cursor.checked_add(steps.saturating_mul(interval_secs)) {
                        Some(next) => next,
                        None => break,
                    };
                    continue;
                }
            }

            // Outside session: jump directly to next session open.
            let Some((next_open, _)) = self.next_session_bounds(cursor) else {
                break;
            };
            if next_open >= to_ts {
                break;
            }
            // Align to the first bar grid point >= next_open within that session.
            cursor = next_open;
        }
        missing
    }
}

/// TradingView `LibrarySessionId` phase classification for extended-hours rendering.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SessionPhase {
    Regular,
    PreMarket,
    PostMarket,
    Closed,
}

/// Built-in major exchange calendars with multi-year holiday lists and extended-hours sessions.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExchangeCalendar {
    UsEquities,
    Hkex,
    CnAshares,
    Lse,
    Tse,
    CmeFutures,
    Crypto24x7,
}

impl ExchangeCalendar {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_uppercase().as_str() {
            "US" | "NYSE" | "NASDAQ" | "ARCA" | "AMEX" | "US_EQUITIES" => Some(Self::UsEquities),
            "HK" | "HKEX" | "SEHK" => Some(Self::Hkex),
            "CN" | "SSE" | "SZSE" | "CN_ASHARES" => Some(Self::CnAshares),
            "UK" | "LSE" => Some(Self::Lse),
            "JP" | "TSE" | "JPX" => Some(Self::Tse),
            "CME" | "CBOT" | "NYMEX" | "COMEX" | "CME_FUTURES" => Some(Self::CmeFutures),
            "CRYPTO" | "24X7" | "BINANCE" | "COINBASE" => Some(Self::Crypto24x7),
            _ => None,
        }
    }

    pub const fn timezone(self) -> &'static str {
        match self {
            Self::UsEquities => "America/New_York",
            Self::Hkex => "Asia/Hong_Kong",
            Self::CnAshares => "Asia/Shanghai",
            Self::Lse => "Europe/London",
            Self::Tse => "Asia/Tokyo",
            Self::CmeFutures => "America/Chicago",
            Self::Crypto24x7 => "Etc/UTC",
        }
    }

    pub const fn holidays_csv(self) -> &'static str {
        match self {
            // NYSE / NASDAQ full-day market holidays (2024-2027)
            Self::UsEquities => "20240101,20240115,20240219,20240329,20240527,20240619,20240704,20240902,20241128,20241225,20250101,20250109,20250120,20250217,20250418,20250526,20250619,20250704,20250901,20251127,20251225,20260101,20260119,20260216,20260403,20260525,20260619,20260703,20260907,20261126,20261225,20270101,20270118,20270215,20270326,20270531,20270618,20270705,20270906,20271125,20271224",
            // HKEX major holidays (2024-2027)
            Self::Hkex => "20240101,20240212,20240213,20240329,20240401,20240404,20240501,20240515,20240610,20240701,20240918,20241001,20241011,20241225,20241226,20250101,20250129,20250130,20250131,20250404,20250418,20250421,20250501,20250505,20250701,20251001,20251007,20251029,20251225,20251226,20260101,20260217,20260218,20260219,20260403,20260406,20260501,20260701,20261001,20261225",
            // SSE / SZSE major holidays (2024-2026)
            Self::CnAshares => "20240101,20240212,20240213,20240214,20240215,20240216,20240404,20240405,20240501,20240502,20240503,20240610,20240916,20240917,20241001,20241002,20241003,20241004,20241007,20250101,20250128,20250129,20250130,20250131,20250203,20250204,20250404,20250501,20250502,20250505,20251001,20251002,20251003,20251006,20251007,20260101,20260216,20260217,20260218,20260219,20260220,20260501,20261001,20261002",
            // LSE Bank Holidays (2024-2027)
            Self::Lse => "20240101,20240329,20240401,20240506,20240527,20240826,20241225,20241226,20250101,20250418,20250421,20250505,20250526,20250825,20251225,20251226,20260101,20260403,20260406,20260504,20260525,20260831,20261225,20261228",
            // Tokyo Stock Exchange major holidays (2024-2026)
            Self::Tse => "20240101,20240102,20240103,20240108,20240212,20240223,20240320,20240429,20240503,20240506,20240715,20240812,20240916,20240923,20241014,20241104,20241231,20250101,20250102,20250103,20250113,20250211,20250224,20250320,20250429,20250505,20250506,20250721,20250811,20250915,20250923,20251013,20251103,20251124,20251231,20260101,20260102,20260112,20260211,20260223,20260320,20260429,20260504,20260505,20260506,20261231",
            // CME Globex major full-day closures
            Self::CmeFutures => "20240101,20240329,20241225,20250101,20250418,20251225,20260101,20260403,20261225,20270101,20270326,20271224",
            Self::Crypto24x7 => "",
        }
    }
}

/// Complete regular + pre-market + post-market exchange session schedule with holiday support.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExtendedSessionSchedule {
    pub exchange: ExchangeCalendar,
    pub regular: TradingSession,
    pub pre_market: Option<TradingSession>,
    pub post_market: Option<TradingSession>,
}

impl ExtendedSessionSchedule {
    pub fn for_exchange(exchange: ExchangeCalendar) -> Self {
        let tz = exchange.timezone();
        let hol = exchange.holidays_csv();
        let (reg_spec, pre_spec, post_spec) = match exchange {
            ExchangeCalendar::UsEquities => (
                "0930-1600:23456",
                Some("0400-0930:23456"),
                Some("1600-2000:23456"),
            ),
            ExchangeCalendar::Hkex => (
                "0930-1200,1300-1600:23456",
                Some("0900-0930:23456"),
                Some("1600-1610:23456"),
            ),
            ExchangeCalendar::CnAshares => (
                "0930-1130,1300-1500:23456",
                Some("0915-0930:23456"),
                None,
            ),
            ExchangeCalendar::Lse => ("0800-1630:23456", Some("0750-0800:23456"), Some("1630-1635:23456")),
            ExchangeCalendar::Tse => ("0900-1130,1230-1530:23456", None, None),
            ExchangeCalendar::CmeFutures => ("1800-1700:23456", None, None),
            ExchangeCalendar::Crypto24x7 => ("24x7", None, None),
        };
        let regular = TradingSession::parse_full(reg_spec, tz, hol, "")
            .expect("built-in regular session spec is valid");
        let pre_market = pre_spec.map(|s| {
            TradingSession::parse_full(s, tz, hol, "").expect("built-in pre-market spec is valid")
        });
        let post_market = post_spec.map(|s| {
            TradingSession::parse_full(s, tz, hol, "").expect("built-in post-market spec is valid")
        });
        Self {
            exchange,
            regular,
            pre_market,
            post_market,
        }
    }

    /// Classifies a UTC Unix timestamp (seconds) into `Regular`, `PreMarket`, `PostMarket`, or `Closed`.
    /// Holidays in `regular` automatically return `Closed`.
    pub fn classify_timestamp(&self, unix_sec: i64) -> SessionPhase {
        if self.regular.is_in_session(unix_sec) {
            return SessionPhase::Regular;
        }
        if let Some(pre) = &self.pre_market {
            if pre.is_in_session(unix_sec) {
                return SessionPhase::PreMarket;
            }
        }
        if let Some(post) = &self.post_market {
            if post.is_in_session(unix_sec) {
                return SessionPhase::PostMarket;
            }
        }
        SessionPhase::Closed
    }
}

/// AXIS10 intraday inactivity gap index mapper.
///
/// Maps between dense bar indices (`0..bar_count`) and expanded logical timeline slots
/// (`0..total_slots`), inserting empty slots only for missing intraday bars that occurred
/// inside an active [`TradingSession`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct InactivityGapMap {
    /// Sorted logical slot index for each actual bar (`bar_to_slot.len() == bar_count`).
    bar_to_slot: Vec<usize>,
    /// Total number of logical slots (bars + inserted in-session inactivity gap slots).
    total_slots: usize,
    /// Bar resolution in seconds.
    interval_secs: i64,
    /// Inserted inactivity gap ranges as `(start_slot, gap_len)`.
    gaps: Vec<(usize, usize)>,
}

impl InactivityGapMap {
    /// Creates a 1:1 dense mapping (inactivity gaps disabled).
    pub fn dense(bar_count: usize, interval_secs: i64) -> Self {
        Self {
            bar_to_slot: (0..bar_count).collect(),
            total_slots: bar_count,
            interval_secs: interval_secs.max(0),
            gaps: Vec::new(),
        }
    }

    /// Builds an inactivity gap mapping from sorted UTC bar timestamps (`seconds`),
    /// an intraday `interval_secs` (`> 0`), and a [`TradingSession`].
    ///
    /// For daily or coarser intervals (`interval_secs >= 86_400`) or invalid intervals,
    /// returns a dense 1:1 map (matching TradingView's intraday-only inactivity gaps).
    pub fn build(timestamps: &[i64], interval_secs: i64, session: &TradingSession) -> Self {
        if timestamps.is_empty() || interval_secs <= 0 || interval_secs >= 86_400 {
            return Self::dense(timestamps.len(), interval_secs);
        }

        let mut bar_to_slot = Vec::with_capacity(timestamps.len());
        let mut gaps = Vec::new();
        let mut current_slot = 0usize;
        bar_to_slot.push(0);

        for pair in timestamps.windows(2) {
            let prev = pair[0];
            let next = pair[1];
            let missing = if next > prev {
                session.count_in_session_slots_between(prev, next, interval_secs)
            } else {
                0
            };
            if missing > 0 {
                gaps.push((current_slot + 1, missing));
            }
            current_slot = current_slot.saturating_add(1).saturating_add(missing);
            bar_to_slot.push(current_slot);
        }

        let total_slots = current_slot + 1;
        Self {
            bar_to_slot,
            total_slots,
            interval_secs,
            gaps,
        }
    }

    #[inline]
    pub fn bar_count(&self) -> usize {
        self.bar_to_slot.len()
    }

    #[inline]
    pub fn total_slots(&self) -> usize {
        self.total_slots
    }

    #[inline]
    pub fn interval_secs(&self) -> i64 {
        self.interval_secs
    }

    #[inline]
    pub fn gap_count(&self) -> usize {
        self.total_slots.saturating_sub(self.bar_to_slot.len())
    }

    #[inline]
    pub fn gaps(&self) -> &[(usize, usize)] {
        &self.gaps
    }

    /// Maps an actual bar index to its logical timeline slot in O(1).
    #[inline]
    pub fn bar_to_logical(&self, bar_idx: usize) -> Option<usize> {
        self.bar_to_slot.get(bar_idx).copied()
    }

    /// Maps a logical timeline slot back to its actual bar index in O(log N),
    /// returning `None` if `slot_idx` is an inactivity gap or out of bounds.
    #[inline]
    pub fn logical_to_bar(&self, slot_idx: usize) -> Option<usize> {
        self.bar_to_slot.binary_search(&slot_idx).ok()
    }

    /// Returns `true` if `slot_idx` is within `0..total_slots` and represents an inactivity gap.
    #[inline]
    pub fn is_gap_slot(&self, slot_idx: usize) -> bool {
        slot_idx < self.total_slots && self.logical_to_bar(slot_idx).is_none()
    }

    /// Returns the nearest actual bar index at or to the left of `slot_idx`.
    pub fn nearest_bar_left(&self, slot_idx: usize) -> Option<usize> {
        if self.bar_to_slot.is_empty() {
            return None;
        }
        match self.bar_to_slot.binary_search(&slot_idx) {
            Ok(idx) => Some(idx),
            Err(0) => None,
            Err(ins) => Some(ins - 1),
        }
    }

    /// Returns the nearest actual bar index at or to the right of `slot_idx`.
    pub fn nearest_bar_right(&self, slot_idx: usize) -> Option<usize> {
        if self.bar_to_slot.is_empty() {
            return None;
        }
        match self.bar_to_slot.binary_search(&slot_idx) {
            Ok(idx) => Some(idx),
            Err(ins) if ins < self.bar_to_slot.len() => Some(ins),
            Err(_) => None,
        }
    }

    /// Computes the UTC Unix timestamp of `slot_idx` (returning the bar's timestamp for actual bars,
    /// or advancing in-session by `interval_secs` from the preceding bar for inactivity gap slots).
    pub fn slot_time(
        &self,
        slot_idx: usize,
        timestamps: &[i64],
        session: &TradingSession,
    ) -> Option<i64> {
        if slot_idx >= self.total_slots || timestamps.len() != self.bar_to_slot.len() {
            return None;
        }
        if let Some(bar_idx) = self.logical_to_bar(slot_idx) {
            return timestamps.get(bar_idx).copied();
        }
        let left_bar = self.nearest_bar_left(slot_idx)?;
        let mut remaining = slot_idx - self.bar_to_slot[left_bar];
        let mut cursor = timestamps[left_bar];

        while remaining > 0 {
            let next = cursor.checked_add(self.interval_secs)?;
            if session.is_in_session(next) {
                cursor = next;
                remaining -= 1;
            } else {
                let (open, _) = session.next_session_bounds(next)?;
                cursor = open;
                remaining -= 1;
            }
        }
        Some(cursor)
    }
}

fn parse_timezone(tz_name: &str) -> Result<Tz, SessionError> {
    let trimmed = tz_name.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("UTC") || trimmed.eq_ignore_ascii_case("Etc/UTC") {
        return Ok(Tz::UTC);
    }
    trimmed
        .parse::<Tz>()
        .map_err(|_| SessionError::InvalidTimezone(trimmed.to_owned()))
}

fn parse_first_day_of_week(spec: &str) -> Result<(u8, &str), SessionError> {
    let parts: Vec<&str> = spec.split(';').map(str::trim).collect();
    if parts.len() > 2 {
        return Err(SessionError::InvalidSyntax(spec.to_owned()));
    }
    if parts.len() == 1 {
        return Ok((2, parts[0])); // Default Monday = 2 in TV
    }
    let mut body_idx = 1usize;
    let parsed = if parts[0].contains('-') {
        None
    } else {
        parts[0].parse::<i32>().ok()
    };
    let dow = match parsed {
        Some(v) => v,
        None => {
            body_idx = 0;
            parts[1]
                .parse::<i32>()
                .map_err(|_| SessionError::InvalidDayOfWeek(spec.to_owned()))?
        }
    };
    if !(1..=7).contains(&dow) {
        return Err(SessionError::InvalidDayOfWeek(spec.to_owned()));
    }
    if parts[body_idx].is_empty() {
        return Err(SessionError::InvalidSyntax(spec.to_owned()));
    }
    Ok((dow as u8, parts[body_idx]))
}

fn parse_working_days(days_str: &str) -> Result<Vec<u8>, SessionError> {
    if days_str.is_empty() {
        return Err(SessionError::InvalidDayOfWeek(days_str.to_owned()));
    }
    let mut out = Vec::with_capacity(days_str.len());
    for b in days_str.bytes() {
        if !(b'1'..=b'7').contains(&b) {
            return Err(SessionError::InvalidDayOfWeek(days_str.to_owned()));
        }
        let d = b - b'0';
        if !out.contains(&d) {
            out.push(d);
        }
    }
    Ok(out)
}

fn parse_session_entry(dow: u8, entry: &str) -> Result<SessionSegment, SessionError> {
    let parts: Vec<&str> = entry.split('-').map(str::trim).collect();
    if parts.len() != 2 {
        return Err(SessionError::InvalidSyntax(entry.to_owned()));
    }
    let (start_hhmm, start_f) = split_f_offset(parts[0], entry)?;
    let (end_hhmm, end_f) = split_f_offset(parts[1], entry)?;
    let start_min = minutes_from_hhmm(start_hhmm, false)?;
    let end_min = minutes_from_hhmm(end_hhmm, true)?;
    create_segment(dow, start_min, end_min, start_f, end_f)
}

fn split_f_offset<'a>(token: &'a str, full_entry: &str) -> Result<(&'a str, i32), SessionError> {
    if let Some((hhmm, suffix)) = token.split_once('F') {
        let offset = if suffix.is_empty() {
            1
        } else {
            suffix
                .parse::<i32>()
                .map_err(|_| SessionError::InvalidSyntax(full_entry.to_owned()))?
        };
        if !(0..7).contains(&offset) {
            return Err(SessionError::InvalidSyntax(full_entry.to_owned()));
        }
        Ok((hhmm, offset))
    } else {
        Ok((token, 0))
    }
}

fn minutes_from_hhmm(hhmm: &str, allow_2400: bool) -> Result<i32, SessionError> {
    let bytes = hhmm.as_bytes();
    if bytes.len() != 4 || !bytes.iter().all(|b| b.is_ascii_digit()) {
        return Err(SessionError::InvalidTime(hhmm.to_owned()));
    }
    let hh = ((bytes[0] - b'0') as i32) * 10 + (bytes[1] - b'0') as i32;
    let mm = ((bytes[2] - b'0') as i32) * 10 + (bytes[3] - b'0') as i32;
    if allow_2400 && hh == 24 && mm == 0 {
        return Ok(MINUTES_PER_DAY);
    }
    if hh >= 24 || mm >= 60 {
        return Err(SessionError::InvalidTime(hhmm.to_owned()));
    }
    Ok(hh * 60 + mm)
}

fn create_segment(
    dow: u8,
    mut start_min: i32,
    mut end_min: i32,
    mut start_f: i32,
    end_f: i32,
) -> Result<SessionSegment, SessionError> {
    if !(1..=7).contains(&dow) || !(0..7).contains(&start_f) || !(0..7).contains(&end_f) {
        return Err(SessionError::InvalidSyntax(format!("dow={dow}, F={start_f}/{end_f}")));
    }
    if end_min == 0 {
        end_min = MINUTES_PER_DAY;
    }
    if start_f == end_f && end_min <= start_min {
        start_f += 1;
    }
    if start_f < end_f {
        return Err(SessionError::InvalidSyntax(format!(
            "start F-offset ({start_f}) < end F-offset ({end_f})"
        )));
    }
    if start_f > 0 {
        start_min -= start_f * MINUTES_PER_DAY;
    }
    if end_f > 0 {
        end_min -= end_f * MINUTES_PER_DAY;
    }
    let length = end_min - start_min;
    if start_min >= MINUTES_PER_DAY || length <= 0 {
        return Err(SessionError::InvalidSyntax(format!(
            "non-positive session length ({length})"
        )));
    }
    Ok(SessionSegment {
        day_of_week: dow,
        start_offset: start_min,
        length,
    })
}

fn parse_yyyymmdd(s: &str) -> Result<u32, SessionError> {
    let bytes = s.as_bytes();
    if bytes.len() != 8 || !bytes.iter().all(|b| b.is_ascii_digit()) {
        return Err(SessionError::InvalidDate(s.to_owned()));
    }
    let val = s
        .parse::<u32>()
        .map_err(|_| SessionError::InvalidDate(s.to_owned()))?;
    validate_yyyymmdd(val)?;
    Ok(val)
}

fn validate_yyyymmdd(yyyymmdd: u32) -> Result<(), SessionError> {
    yyyymmdd_to_naive_date(yyyymmdd).map(|_| ())
}

fn yyyymmdd_to_naive_date(yyyymmdd: u32) -> Result<NaiveDate, SessionError> {
    let year = (yyyymmdd / 10_000) as i32;
    let month = (yyyymmdd / 100) % 100;
    let day = yyyymmdd % 100;
    NaiveDate::from_ymd_opt(year, month, day)
        .ok_or_else(|| SessionError::InvalidDate(format!("{yyyymmdd:08}")))
}

#[inline]
fn naive_date_to_yyyymmdd(date: NaiveDate) -> u32 {
    (date.year().max(0) as u32) * 10_000 + date.month() * 100 + date.day()
}

/// Converts a `NaiveDate` weekday into TradingView's convention (`1 = Sunday .. 7 = Saturday`).
#[inline]
fn tv_day_of_week(date: NaiveDate) -> u8 {
    (date.weekday().num_days_from_sunday() + 1) as u8
}

/// Converts a local `NaiveDateTime` in `tz` to UTC seconds safely across DST transitions.
fn local_naive_to_utc_secs(tz: Tz, local: NaiveDateTime) -> Option<i64> {
    match tz.from_local_datetime(&local) {
        chrono::LocalResult::Single(dt) => Some(dt.timestamp()),
        chrono::LocalResult::Ambiguous(early, _late) => Some(early.timestamp()),
        chrono::LocalResult::None => {
            // Spring-forward DST gap: advance minute-by-minute up to 3 hours to the first valid local instant.
            let mut probe = local;
            for _ in 0..180 {
                probe += chrono::Duration::minutes(1);
                match tz.from_local_datetime(&probe) {
                    chrono::LocalResult::Single(dt) => return Some(dt.timestamp()),
                    chrono::LocalResult::Ambiguous(early, _) => return Some(early.timestamp()),
                    chrono::LocalResult::None => continue,
                }
            }
            None
        }
    }
}

/// Helper returning local minutes-from-midnight (`0..1440`) and TV day-of-week (`1..=7`) for debugging/tests.
#[allow(dead_code)]
pub(crate) fn local_minutes_and_dow(tz: Tz, timestamp_secs: i64) -> Option<(i32, u8)> {
    let dt = tz.timestamp_opt(timestamp_secs, 0).single()?;
    let mins = (dt.hour() * 60 + dt.minute()) as i32;
    let dow = tv_day_of_week(dt.date_naive());
    Some((mins, dow))
}
