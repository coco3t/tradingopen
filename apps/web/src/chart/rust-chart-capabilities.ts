/** Rust-specific capability information; this is not part of TradingView's API. */
export type RustCapabilityStatus = 'available' | 'conditional' | 'unsupported';
export type RustCapability = Readonly<{ status: RustCapabilityStatus; detail: string }>;
export type RustChartCapabilities = Readonly<Record<
  | 'viewport' | 'symbol' | 'resolution' | 'chartStyle' | 'exportData'
  | 'studies' | 'studyListing' | 'studyInputs' | 'shape' | 'positionAndOrderLines'
  | 'lineQuantity' | 'lineBodyColors' | 'widgetOverrides' | 'screenshot',
  RustCapability
>>;

interface CapabilityContext {
  chartReady: boolean;
  disposed: boolean;
  hasBars: boolean;
  canSetSymbol: boolean;
  canSetResolution: boolean;
  canSetChartType: boolean;
}

/** A fresh snapshot: optional context hooks and chart readiness can change over time. */
export function getRustChartCapabilities(ctx: CapabilityContext): RustChartCapabilities {
  const conditional = (detail: string): RustCapability => ({ status: 'conditional', detail });
  const unsupported = (detail: string): RustCapability => ({ status: 'unsupported', detail });
  const hooked = (enabled: boolean, detail: string): RustCapability =>
    enabled && !ctx.disposed ? conditional(detail) : unsupported(ctx.disposed ? 'Adapter is disposed.' : 'Required context hook is unavailable.');
  const chartFeature = (detail: string): RustCapability => ctx.disposed
    ? unsupported('Adapter is disposed.')
    : conditional(ctx.chartReady ? detail : `Chart is not ready. ${detail}`);
  return {
    viewport: chartFeature('Chart must remain ready; ranges and scale modes have validation and data constraints.'),
    symbol: hooked(ctx.canSetSymbol, 'Changes complete after matching data loads; errors resolve false.'),
    resolution: hooked(ctx.canSetResolution, 'Changes complete after matching data loads; errors resolve false.'),
    chartStyle: hooked(ctx.canSetChartType, 'Depends on the configured chart style setter.'),
    exportData: ctx.hasBars ? chartFeature('Raw loaded or visible main-series bars with TradingView-compatible user time and displayed values; synthetic, study and comparison values are unsupported.') : unsupported('Raw bar data hook is unavailable.'),
    studies: conditional('Supported built-in studies and internal Pine bridge entities only.'),
    studyListing: { status: 'available', detail: 'Lists adapter-managed study entities.' },
    studyInputs: conditional('Built-in inputs update the Pine store; internal Pine bridge revision inputs are compatibility placeholders.'),
    shape: conditional('Only a horizontal price line and its text, color, style and width are rendered.'),
    positionAndOrderLines: conditional('Price, text, quantity, line style and body colors render; editing, callbacks and full TradingView styling remain unsupported.'),
    lineQuantity: chartFeature('Quantity is rendered as a separate badge; editing is unsupported.'),
    lineBodyColors: chartFeature('Body background, border and text colors apply to rendered badges.'),
    widgetOverrides: conditional('Only numeric mainSeriesProperties.style is supported; other keys throw.'),
    screenshot: chartFeature('Requires a ready chart and available canvas contexts.'),
  };
}
