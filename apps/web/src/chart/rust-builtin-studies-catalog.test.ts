import { describe, expect, it } from 'vitest';
import { PineEngine } from '@tradingopen/pine-engine';
import {
  RUST_EXTENDED_BUILTIN_STUDIES,
  RUST_EXTENDED_CANONICAL_STUDY_NAMES,
  RUST_BUILTIN_STUDY_CATALOG_METADATA,
  resolveRustExtendedBuiltinStudy,
  getRustStudyCatalogEntry,
} from './rust-builtin-studies-catalog';

/**
 * Deterministic 120-bar OHLCV fixture with oscillating trend, realistic range,
 * and positive volume so every indicator (including long-warmup oscillators
 * and Williams Fractals pivots) produces finite outputs after warmup.
 */
const BARS = Array.from({ length: 120 }, (_, i) => {
  const wave = Math.sin(i * 0.35) * 6 + Math.cos(i * 0.13) * 3;
  const base = 100 + i * 0.25 + wave;
  const open = Number((base - Math.sin(i * 0.7) * 0.8).toFixed(4));
  const close = Number((base + Math.cos(i * 0.7) * 0.8).toFixed(4));
  const high = Number((Math.max(open, close) + 1.5 + (i % 4) * 0.35).toFixed(4));
  const low = Number((Math.min(open, close) - 1.5 - ((i + 2) % 4) * 0.35).toFixed(4));
  const volume = 1000 + ((i * 137) % 900);
  return {
    time: 1_700_000_000 + i * 3600,
    open,
    high,
    low,
    close,
    volume,
  };
});

/** Same OHLC bars with missing (NaN) volume on every bar to test NaN safety. */
const MISSING_VOLUME_BARS = BARS.map((bar) => ({
  ...bar,
  volume: Number.NaN,
}));

describe('Rust extended built-in studies catalog', () => {
  it('provides at least 35 canonical built-in studies plus aliases and TV v29.4.0 catalog metadata', () => {
    expect(RUST_EXTENDED_CANONICAL_STUDY_NAMES.length).toBeGreaterThanOrEqual(75);
    expect(RUST_EXTENDED_CANONICAL_STUDY_NAMES.length).toBe(79);
    expect(Object.keys(RUST_EXTENDED_BUILTIN_STUDIES).length).toBeGreaterThan(
      RUST_EXTENDED_CANONICAL_STUDY_NAMES.length,
    );

    // Every canonical study resolves cleanly and is not flagged as alias
    for (const name of RUST_EXTENDED_CANONICAL_STUDY_NAMES) {
      const entry = resolveRustExtendedBuiltinStudy(name);
      expect(entry).toBeDefined();
      expect(entry?.canonicalName).toBe(name);
      expect(entry?.isAlias).toBeUndefined();
    }

    // Key TV aliases resolve to their canonical templates
    expect(resolveRustExtendedBuiltinStudy('WMA')?.canonicalName).toBe('Moving Average Weighted');
    expect(resolveRustExtendedBuiltinStudy('DEMA')?.canonicalName).toBe('Double Exponential Moving Average');
    expect(resolveRustExtendedBuiltinStudy('Triple EMA')?.canonicalName).toBe('Triple Exponential Moving Average');
    expect(resolveRustExtendedBuiltinStudy('HMA')?.canonicalName).toBe('Hull MA');
    expect(resolveRustExtendedBuiltinStudy('SMMA')?.canonicalName).toBe('Smoothed Moving Average');
    expect(resolveRustExtendedBuiltinStudy('ALMA')?.canonicalName).toBe('Arnaud Legoux Moving Average');
    expect(resolveRustExtendedBuiltinStudy('OBV')?.canonicalName).toBe('On Balance Volume');
    expect(resolveRustExtendedBuiltinStudy('ROC')?.canonicalName).toBe('Rate Of Change');
    expect(resolveRustExtendedBuiltinStudy('TSI')?.canonicalName).toBe('True Strength Index');
    expect(resolveRustExtendedBuiltinStudy('DMI')?.canonicalName).toBe('Directional Movement Index');

    // Static catalog metadata covers TV v29.4.0 entries with explicit status
    expect(RUST_BUILTIN_STUDY_CATALOG_METADATA.length).toBe(115);
    expect(getRustStudyCatalogEntry('Volume')?.status).toBe('implemented');
    expect(getRustStudyCatalogEntry('Moving Average')?.status).toBe('alias');
    expect(getRustStudyCatalogEntry('Compare')?.status).toBe('platform_conditional');
  });

  for (const name of RUST_EXTENDED_CANONICAL_STUDY_NAMES) {
    it(`compiles and executes "${name}" with finite post-warmup outputs`, async () => {
      const study = RUST_EXTENDED_BUILTIN_STUDIES[name];
      const compiled = PineEngine.compile(study.code);
      const compileErrors = compiled.diagnostics.filter((d) => d.severity === 'error');
      expect(compileErrors, `Compile errors for ${name}`).toEqual([]);

      const execResult = await PineEngine.execute(study.code, BARS);

      const plotKeys = Object.keys(execResult.plotsData);
      expect(plotKeys.length, `${name} should emit at least one plot`).toBeGreaterThan(0);

      for (const plotKey of plotKeys) {
        const values = execResult.plotsData[plotKey];
        expect(values.length).toBe(BARS.length);

        const finiteValues = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
        expect(
          finiteValues.length,
          `${name} (${plotKey}) should produce finite values after warmup`,
        ).toBeGreaterThan(0);

        // Sparse pivot studies (Williams Fractals) only emit values on pivot bars;
        // all continuous studies must be finite at the final bar.
        if (name !== 'Williams Fractals') {
          const lastValue = values[values.length - 1];
          expect(
            Number.isFinite(lastValue),
            `${name} (${plotKey}) final bar value should be finite, got ${lastValue}`,
          ).toBe(true);
        }
      }
    });
  }

  it('handles missing-volume bars safely (NaN outputs, zero errors) for Volume, OBV, and VWMA', async () => {
    for (const name of ['Volume', 'On Balance Volume', 'VWMA'] as const) {
      const study = RUST_EXTENDED_BUILTIN_STUDIES[name];
      const execResult = await PineEngine.execute(study.code, MISSING_VOLUME_BARS);

      const primaryPlot = Object.values(execResult.plotsData)[0];
      expect(primaryPlot).toBeDefined();
      expect(primaryPlot.length).toBe(MISSING_VOLUME_BARS.length);
      expect(
        primaryPlot.every((v) => v === null || Number.isNaN(v)),
        `${name} primary plot should remain NaN/null when volume is missing`,
      ).toBe(true);
    }
  });
});
