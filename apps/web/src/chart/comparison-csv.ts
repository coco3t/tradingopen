import { comparisonSourceValue, type ComparisonSeriesManager } from './comparison-series';
import type { PineCsvColumn } from './raw-chart-csv';
import { barTimeToSeconds } from './bar-time';

interface Owner { widget: object; symbol: string; interval: string; config: string; manager: ComparisonSeriesManager }
const owners = new Map<string, Owner>();

/** Bind a comparison manager to exactly one chart session. */
export function registerComparisonCsvOwner(chartId: string, owner: Owner): () => void {
  owners.set(chartId, owner);
  return () => { if (owners.get(chartId) === owner) owners.delete(chartId); };
}

export function getComparisonCsvSnapshot(chartId: string, widget: object, symbol: string, interval: string, config: string): { owner: object; revision: number; columns: PineCsvColumn[] } {
  const owner = owners.get(chartId);
  if (!owner || owner.widget !== widget || owner.symbol !== symbol || owner.interval !== interval || owner.config !== config)
    throw new Error('Comparison chart session is unavailable');
  const series = owner.manager.getSeries();
  const configured = JSON.parse(config) as unknown[];
  if (series.length !== configured.length) throw new Error('Comparison data is not ready');
  const columns = series.map(item => {
    if (item.status !== 'ready' && item.status !== 'empty') throw new Error('Comparison data is not ready');
    const bars = item.bars.filter(bar => Number.isFinite(bar.close) && Number.isFinite(comparisonSourceValue(bar, item.priceSource)));
    return { title: `Comparison ${item.id} ${item.priceSource ?? 'close'}`, times: bars.map(bar => barTimeToSeconds(bar.time)), values: bars.map(bar => comparisonSourceValue(bar, item.priceSource)), alignment: 'continuous' as const };
  });
  return { owner, revision: owner.manager.getRevision(), columns };
}
