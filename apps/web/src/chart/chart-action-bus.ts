/** Synchronous commands owned by one mounted chart instance. */
export type ChartActionHandlers = Readonly<Record<string, () => void>>;

const registrations = new Map<string, ChartActionHandlers>();

/**
 * Register the actions for a chart. A newer registration replaces the previous
 * instance; its cleanup cannot accidentally unregister that newer instance.
 */
export function registerChartActions(chartId: string, handlers: ChartActionHandlers): () => void {
  if (!chartId) throw new Error('A chart ID is required to register chart actions');
  // Copy handlers so later mutations cannot alter a live registration.
  const registration = Object.freeze({ ...handlers });
  registrations.set(chartId, registration);
  return () => {
    if (registrations.get(chartId) === registration) registrations.delete(chartId);
  };
}

/** Dispatch only to the currently registered instance of the requested chart. */
export function executeChartAction(chartId: string, actionId: string): void {
  const registration = registrations.get(chartId);
  if (!registration) throw new Error(`Chart actions are unavailable for chart "${chartId}"`);
  if (!Object.hasOwn(registration, actionId) || typeof registration[actionId] !== 'function') {
    throw new Error(`Unknown chart action "${actionId}" for chart "${chartId}"`);
  }
  registration[actionId]();
}
