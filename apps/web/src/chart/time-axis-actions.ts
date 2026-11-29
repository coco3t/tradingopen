/** Default time-axis values used by Rust's TimeScale::reset(). */
export const DEFAULT_TIME_AXIS_BAR_SPACING = 6;
export const DEFAULT_TIME_AXIS_RIGHT_OFFSET = 10;

export const TIME_AXIS_ACTION_IDS = {
  goToLatest: 'chartGoToLatest',
  zoomIn: 'chartTimeAxisZoomIn',
  zoomOut: 'chartTimeAxisZoomOut',
  reset: 'chartResetTimeAxis',
} as const;

/** Multiplicative step used by the bottom-toolbar zoom controls. */
export const TIME_AXIS_ZOOM_FACTOR = 1.2;

export interface TimeAxisChart {
  get_bar_spacing(): number;
  set_bar_spacing(spacing: number): boolean;
  set_right_offset(offset: number): boolean;
}

/**
 * Creates bottom-navigation actions without resetting the chart's price-scale mode or range.
 * Rust still applies its normal auto-scale policy when the horizontal viewport changes.
 * The chart is resolved at invocation time so actions always target the mounted instance.
 */
export function createTimeAxisActionHandlers(
  getChart: () => TimeAxisChart | null,
  saveViewport: () => void,
  scheduleRender: () => void,
) {
  const requireChart = (): TimeAxisChart => {
    const chart = getChart();
    if (!chart) throw new Error('Chart is not ready');
    return chart;
  };

  const finishAction = () => {
    saveViewport();
    scheduleRender();
  };

  return {
    [TIME_AXIS_ACTION_IDS.goToLatest]: () => {
      requireChart().set_right_offset(DEFAULT_TIME_AXIS_RIGHT_OFFSET);
      finishAction();
    },
    [TIME_AXIS_ACTION_IDS.zoomIn]: () => {
      const chart = requireChart();
      chart.set_bar_spacing(chart.get_bar_spacing() * TIME_AXIS_ZOOM_FACTOR);
      finishAction();
    },
    [TIME_AXIS_ACTION_IDS.zoomOut]: () => {
      const chart = requireChart();
      chart.set_bar_spacing(chart.get_bar_spacing() / TIME_AXIS_ZOOM_FACTOR);
      finishAction();
    },
    [TIME_AXIS_ACTION_IDS.reset]: () => {
      const chart = requireChart();
      chart.set_bar_spacing(DEFAULT_TIME_AXIS_BAR_SPACING);
      chart.set_right_offset(DEFAULT_TIME_AXIS_RIGHT_OFFSET);
      finishAction();
    },
  };
}
