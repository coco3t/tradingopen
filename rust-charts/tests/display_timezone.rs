use rust_charts::core::chart::{ChartEngine, SUPPORTED_DISPLAY_TIMEZONES};
use rust_charts::core::viewport::Viewport;
use rust_charts::data::{CandleSeries, ChartTheme};
use rust_charts::render::grid_pass::{
    tick_mark_weight_in_timezone, timezone_from_unix, WEIGHT_DAY, WEIGHT_HOUR_1,
};
use rust_charts::render::text::format_crosshair_time_in_timezone;

fn format_in_zone(rfc3339: &str, tz: chrono_tz::Tz) -> String {
    let ts = chrono::DateTime::parse_from_rfc3339(rfc3339)
        .unwrap()
        .timestamp();
    let dt = timezone_from_unix(ts, tz);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}",
        dt.year, dt.month, dt.day, dt.hour, dt.minute
    )
}

#[test]
fn accepts_los_angeles_and_formats_both_sides_of_dst_transition() {
    let mut chart = ChartEngine::new(
        CandleSeries::new(),
        Viewport::new(640.0, 360.0, 1.0),
        ChartTheme::dark(),
    );

    assert!(chart.set_timezone("America/Los_Angeles"));
    assert_eq!(chart.timezone, chrono_tz::America::Los_Angeles);

    let before_dst = chrono::DateTime::parse_from_rfc3339("2024-03-10T09:30:00Z")
        .unwrap()
        .timestamp();
    let after_dst = chrono::DateTime::parse_from_rfc3339("2024-03-10T10:30:00Z")
        .unwrap()
        .timestamp();
    assert_eq!(
        chrono::DateTime::from_timestamp(before_dst, 0)
            .unwrap()
            .with_timezone(&chart.timezone)
            .format("%Y-%m-%dT%H:%M")
            .to_string(),
        "2024-03-10T01:30"
    );
    assert_eq!(
        chrono::DateTime::from_timestamp(after_dst, 0)
            .unwrap()
            .with_timezone(&chart.timezone)
            .format("%Y-%m-%dT%H:%M")
            .to_string(),
        "2024-03-10T03:30"
    );
}

#[test]
fn accepts_all_global_financial_hub_timezones_and_utc_alias() {
    let mut chart = ChartEngine::new(
        CandleSeries::new(),
        Viewport::new(640.0, 360.0, 1.0),
        ChartTheme::dark(),
    );

    let expected = [
        "Etc/UTC",
        "America/Los_Angeles",
        "America/Chicago",
        "America/New_York",
        "America/Toronto",
        "America/Sao_Paulo",
        "Europe/London",
        "Europe/Berlin",
        "Europe/Paris",
        "Europe/Zurich",
        "Asia/Dubai",
        "Asia/Kolkata",
        "Asia/Singapore",
        "Asia/Shanghai",
        "Asia/Hong_Kong",
        "Asia/Seoul",
        "Asia/Tokyo",
        "Australia/Sydney",
        "Pacific/Auckland",
    ];
    for zone in expected {
        assert!(
            SUPPORTED_DISPLAY_TIMEZONES.contains(&zone),
            "missing hub {zone} in SUPPORTED_DISPLAY_TIMEZONES"
        );
        assert!(chart.set_timezone(zone), "failed to set timezone {zone}");
        assert_eq!(chart.timezone.name(), zone);
    }
    assert!(chart.set_timezone("UTC"));
    assert_eq!(chart.timezone, chrono_tz::UTC);
    assert!(!chart.set_timezone("Not/A_Zone"));
    assert_eq!(chart.timezone, chrono_tz::UTC);
}

#[test]
fn formats_fixed_offset_and_half_hour_global_hubs() {
    // 2024-07-15T18:30:00Z -> local midnight in Asia/Kolkata (+05:30)
    let ts_utc = "2024-07-15T18:30:00Z";
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Kolkata), "2024-07-16T00:00");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Dubai), "2024-07-15T22:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Singapore), "2024-07-16T02:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Shanghai), "2024-07-16T02:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Hong_Kong), "2024-07-16T02:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Seoul), "2024-07-16T03:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::Asia::Tokyo), "2024-07-16T03:30");
    assert_eq!(format_in_zone(ts_utc, chrono_tz::America::Sao_Paulo), "2024-07-15T15:30");

    // Asia/Kolkata local midnight boundary happens at 18:30Z, not 00:00Z
    let prev = chrono::DateTime::parse_from_rfc3339("2024-07-15T18:29:00Z")
        .unwrap()
        .timestamp();
    let curr = chrono::DateTime::parse_from_rfc3339("2024-07-15T18:30:00Z")
        .unwrap()
        .timestamp();
    assert_eq!(
        tick_mark_weight_in_timezone(prev, curr, chrono_tz::Asia::Kolkata),
        WEIGHT_DAY
    );

    let mut label = String::new();
    format_crosshair_time_in_timezone(&mut label, curr, chrono_tz::Asia::Kolkata);
    assert_eq!(label, "07-16 00:00");
}

#[test]
fn formats_european_north_american_and_southern_hemisphere_dst_transitions() {
    // Europe/Paris & Europe/Zurich spring forward: 2024-03-31 01:00Z (02:00 CET -> 03:00 CEST)
    for tz in [chrono_tz::Europe::Paris, chrono_tz::Europe::Zurich, chrono_tz::Europe::Berlin] {
        assert_eq!(format_in_zone("2024-03-31T00:30:00Z", tz), "2024-03-31T01:30");
        assert_eq!(format_in_zone("2024-03-31T01:30:00Z", tz), "2024-03-31T03:30");
        // Fall back: 2024-10-27 00:30Z = 02:30 CEST -> 01:30Z = 02:30 CET
        let pre_fb = chrono::DateTime::parse_from_rfc3339("2024-10-27T00:00:00Z").unwrap().timestamp();
        let post_fb = chrono::DateTime::parse_from_rfc3339("2024-10-27T01:00:00Z").unwrap().timestamp();
        assert_eq!(tick_mark_weight_in_timezone(pre_fb, post_fb, tz), WEIGHT_HOUR_1);
    }

    // Europe/London spring forward: 2024-03-31 01:00Z (01:00 GMT -> 02:00 BST)
    assert_eq!(format_in_zone("2024-03-31T00:30:00Z", chrono_tz::Europe::London), "2024-03-31T00:30");
    assert_eq!(format_in_zone("2024-03-31T01:30:00Z", chrono_tz::Europe::London), "2024-03-31T02:30");

    // America/Toronto spring forward: 2024-03-10 07:00Z (02:00 EST -> 03:00 EDT)
    assert_eq!(format_in_zone("2024-03-10T06:30:00Z", chrono_tz::America::Toronto), "2024-03-10T01:30");
    assert_eq!(format_in_zone("2024-03-10T07:30:00Z", chrono_tz::America::Toronto), "2024-03-10T03:30");

    // Pacific/Auckland Southern Hemisphere DST:
    // Spring forward: 2024-09-29 02:00 NZST (+12) -> 03:00 NZDT (+13)
    assert_eq!(format_in_zone("2024-09-28T13:30:00Z", chrono_tz::Pacific::Auckland), "2024-09-29T01:30");
    assert_eq!(format_in_zone("2024-09-28T14:30:00Z", chrono_tz::Pacific::Auckland), "2024-09-29T03:30");
    // Fall back: 2024-04-07 03:00 NZDT (+13) -> 02:00 NZST (+12)
    let nz_pre = chrono::DateTime::parse_from_rfc3339("2024-04-06T13:00:00Z").unwrap().timestamp();
    let nz_post = chrono::DateTime::parse_from_rfc3339("2024-04-06T14:00:00Z").unwrap().timestamp();
    assert_eq!(format_in_zone("2024-04-06T13:00:00Z", chrono_tz::Pacific::Auckland), "2024-04-07T02:00");
    assert_eq!(format_in_zone("2024-04-06T14:00:00Z", chrono_tz::Pacific::Auckland), "2024-04-07T02:00");
    assert_eq!(
        tick_mark_weight_in_timezone(nz_pre, nz_post, chrono_tz::Pacific::Auckland),
        WEIGHT_HOUR_1
    );

    // Australia/Sydney Southern Hemisphere spring forward: 2024-10-06 02:00 AEST (+10) -> 03:00 AEDT (+11)
    assert_eq!(format_in_zone("2024-10-05T15:30:00Z", chrono_tz::Australia::Sydney), "2024-10-06T01:30");
    assert_eq!(format_in_zone("2024-10-05T16:30:00Z", chrono_tz::Australia::Sydney), "2024-10-06T03:30");
}
