/** Left edge used for history loading, including when all loaded bars are off-screen. */
export function historyRequestFrom(chart: {
  has_visible_data(): boolean;
  visible_from_time(): number;
  chart_bounds(): Float32Array;
  x_to_time(x: number): number;
}): number {
  if (chart.has_visible_data()) return chart.visible_from_time();
  const bounds = chart.chart_bounds();
  return bounds[2] > 0 ? chart.x_to_time(bounds[0]) : NaN;
}
