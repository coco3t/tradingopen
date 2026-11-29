/** A settings draft applies only to the chart and market for which it was opened. */
export interface ChartSettingsTarget {
  chartId: string;
  widget: unknown;
  chart: unknown;
  symbol: string;
  interval: string;
  layoutRevision: number;
}

export function sameChartSettingsTarget(a: ChartSettingsTarget | null, b: ChartSettingsTarget | null): boolean {
  return !!a && !!b && a.chartId === b.chartId && a.widget === b.widget && a.chart === b.chart && a.symbol === b.symbol && a.interval === b.interval && a.layoutRevision === b.layoutRevision;
}
