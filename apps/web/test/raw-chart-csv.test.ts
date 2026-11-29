import { describe, expect, it } from 'vitest';
import { rawChartDataToCsv, validateCsvSourceBars } from '../src/chart/raw-chart-csv';
import type { RustExportedData } from '../src/chart/rust-chart-adapter';

const metadata: RustExportedData['metadata'] = { values: 'raw', range: 'loaded', timeUnit: 'seconds', missingValue: 'NaN', unsupported: [] };

describe('raw chart CSV', () => {
  it('exports missing volume as empty and zero as zero while validating source bars', () => {
    const result: RustExportedData = { metadata, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'volume', sourceTitle: 'X' }],
      data: [Float64Array.from([1, NaN]), Float64Array.from([2, 0])], displayedData: [] };
    const bars = [NaN, 0].map((volume, i) => ({ time: (i + 1) * 1000, open: 1, high: 1, low: 1, close: 1, volume }));
    expect(() => validateCsvSourceBars(result, bars)).not.toThrow();
    expect(rawChartDataToCsv(result)).toBe('time_utc_seconds,volume\r\n1,\r\n2,0\r\n');
  });
  it('exports TradingView user-time as its own schema column', () => {
    const result: RustExportedData = {
      metadata,
      schema: [{ type: 'time' }, { type: 'userTime' }, { type: 'value', sourceType: 'series', plotTitle: 'close', sourceTitle: 'X' }],
      data: [Float64Array.from([1704067200, 1704087000, 12.5])],
      displayedData: [],
    };
    expect(rawChartDataToCsv(result)).toBe('time_utc_seconds,time_user_seconds,close\r\n1704067200,1704087000,12.5\r\n');
  });
  it('escapes headers and writes finite values with empty cells for missing values', () => {
    const result: RustExportedData = {
      metadata, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'a,"b"\nline', sourceTitle: 'X' }],
      data: [Float64Array.from([1700000000, NaN]), Float64Array.from([1700000060, 12.5])], displayedData: [],
    };
    expect(rawChartDataToCsv(result)).toBe('time_utc_seconds,"a,""b""\nline"\r\n1700000000,\r\n1700000060,12.5\r\n');
  });
  it('refuses data without raw semantics, empty data, and malformed rows', () => {
    const result: RustExportedData = { metadata, schema: [{ type: 'time' }], data: [], displayedData: [] };
    expect(() => rawChartDataToCsv(result)).toThrow('No loaded bars');
    expect(() => rawChartDataToCsv({ ...result, metadata: undefined as never })).toThrow('unavailable');
    expect(() => rawChartDataToCsv({ ...result, data: [new Float64Array(0)] })).toThrow('Invalid exported row');
  });
  it('rejects invalid or duplicate chart timestamps instead of writing ambiguous rows', () => {
    const result: RustExportedData = { metadata, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close', sourceTitle: 'X' }],
      data: [Float64Array.from([60, 1]), Float64Array.from([60, 2])], displayedData: [] };
    expect(() => rawChartDataToCsv(result)).toThrow('strictly increasing');
    expect(() => rawChartDataToCsv({ ...result, data: [Float64Array.from([NaN, 1])] })).toThrow('finite');
    expect(() => rawChartDataToCsv({ ...result, data: [Float64Array.from([120, 2]), Float64Array.from([60, 1])] })).toThrow('strictly increasing');
  });
  it('keeps chronological rows and accepts a single pre-epoch bar', () => {
    const result: RustExportedData = { metadata, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close', sourceTitle: 'X' }],
      data: [Float64Array.from([-1, 4])], displayedData: [] };
    expect(rawChartDataToCsv(result)).toBe('time_utc_seconds,close\r\n-1,4\r\n');

    const ordered: RustExportedData = { ...result, data: [Float64Array.from([-60, 2]), Float64Array.from([-1, 4]), Float64Array.from([0, 5])] };
    expect(rawChartDataToCsv(ordered)).toBe('time_utc_seconds,close\r\n-60,2\r\n-1,4\r\n0,5\r\n');
  });
  it('aligns Pine values by timestamp, escapes names, and rejects malformed timestamps', () => {
    const result: RustExportedData = { metadata, schema: [{ type: 'time' }, { type: 'value', sourceType: 'series', plotTitle: 'close', sourceTitle: 'X' }],
      data: [Float64Array.from([60, 1]), Float64Array.from([120, 2]), Float64Array.from([180, 3])], displayedData: [] };
    expect(rawChartDataToCsv(result, [{ title: 'study, "plot"', times: [180, 60], values: [8, 4] }])).toBe('time_utc_seconds,close,"study, ""plot"""\r\n60,1,4\r\n120,2,\r\n180,3,8\r\n');
    expect(() => rawChartDataToCsv(result, [{ title: 'x', times: [60, 60], values: [1, 2] }])).toThrow('timestamps');
    const bars = [1, 2, 3].map((close, i) => ({ time: (i + 1) * 60000, open: close, high: close, low: close, close, volume: 1, isClosed: true }));
    expect(() => validateCsvSourceBars(result, bars)).not.toThrow();
    bars[0].close = 99;
    expect(() => validateCsvSourceBars(result, bars)).toThrow('changed');
  });
});
