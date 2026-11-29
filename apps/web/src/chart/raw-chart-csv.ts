import type { Bar } from '@tradingopen/shared';
import type { RustExportedData } from './rust-chart-adapter';

/** CSV uses UTC Unix seconds, raw numbers and an empty cell for missing values. */
export interface PineCsvColumn { title: string; times: number[]; values: (number | null)[]; alignment?: 'continuous' }

export function rawChartDataToCsv(result: RustExportedData, studies: PineCsvColumn[] = []): string {
  if (result.metadata?.values !== 'raw' || result.metadata.timeUnit !== 'seconds') {
    throw new Error('Raw chart data export is unavailable for this chart');
  }
  if (!result.data.length) throw new Error('No loaded bars in the selected range');
  const escape = (text: string) => /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  const headings = result.schema.map(field => field.type === 'time' ? 'time_utc_seconds' : field.type === 'userTime' ? 'time_user_seconds' :
    field.type === 'value' && field.sourceType === 'series' ? field.plotTitle : (() => { throw new Error('Unexpected export field'); })());
  const timeIndex = result.schema.findIndex(field => field.type === 'time');
  if (studies.length && timeIndex < 0) throw new Error('Study export requires timestamps');
  const studyMaps = studies.map(column => {
    if (column.times.length !== column.values.length || new Set(column.times).size !== column.times.length || column.times.some(time => !Number.isFinite(time))) throw new Error('Invalid Pine output timestamps');
    if (column.alignment === 'continuous') {
      const entries = column.times.map((time, index) => ({ time, value: column.values[index] })).sort((a, b) => a.time - b.time);
      let index = 0;
      let last: number | null | undefined;
      return (time: number) => {
        while (index < entries.length && entries[index].time <= time) last = entries[index++].value;
        return last;
      };
    }
    const values = new Map(column.times.map((time, index) => [time, column.values[index]]));
    return (time: number) => values.get(time);
  });
  let previousChartTime = Number.NEGATIVE_INFINITY;
  const rows = result.data.map(row => {
    if (row.length !== headings.length) throw new Error('Invalid exported row');
    if (timeIndex >= 0) {
      const time = row[timeIndex];
      if (!Number.isFinite(time) || time <= previousChartTime) {
        throw new Error('Chart export timestamps must be finite and strictly increasing');
      }
      previousChartTime = time;
    }
    const extra = studyMaps.map(valueAt => valueAt(row[timeIndex]));
    return [...Array.from(row), ...extra].map(value => typeof value === 'number' && Number.isFinite(value) ? String(value) : '').map(escape).join(',');
  });
  return [[...headings, ...studies.map(column => column.title)].map(escape).join(','), ...rows].join('\r\n') + '\r\n';
}

/** Verify the adapter exported the same bars owned by the chart session. */
export function validateCsvSourceBars(result: RustExportedData, bars: readonly Bar[]): void {
  const byTime = new Map(bars.map(bar => [bar.time / 1000, bar]));
  if (byTime.size !== bars.length) throw new Error('Duplicate chart timestamps');
  const timeIndex = result.schema.findIndex(field => field.type === 'time');
  if (timeIndex < 0) throw new Error('Chart timestamps unavailable');
  for (const row of result.data) {
    const bar = byTime.get(row[timeIndex]);
    if (!bar) throw new Error('Exported chart bars changed');
    result.schema.forEach((field, index) => {
      if (field.type !== 'value' || field.sourceType !== 'series') return;
      const name = field.plotTitle as keyof Bar;
      if (!['open', 'high', 'low', 'close', 'volume'].includes(name) ||
          !(Object.is(row[index], bar[name]) || (Number.isNaN(row[index]) && bar[name] == null)))
        throw new Error('Exported chart bars changed');
    });
  }
}
