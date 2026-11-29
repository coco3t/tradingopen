import type { SaveLoadAdapter } from './save-load-adapter';
import { parseCandleStyle, type CandleStyle } from './candle-style';

const PREFIX = '__rust_chart_style_v1__:';
const STYLES = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21]);
type Adapter = Pick<SaveLoadAdapter, 'getAllChartTemplates' | 'getChartTemplateContent' | 'saveChartTemplate' | 'removeChartTemplate'>;
type LineSource = 'open' | 'high' | 'low' | 'close';
const LINE_SOURCES = new Set<LineSource>(['open', 'high', 'low', 'close']);
type PriceSources = { line: LineSource; baseline: LineSource; stepline: LineSource; area: LineSource; column: LineSource; lineWithMarkers: LineSource };
export interface ChartStyleTarget { chartId: string; chart: { chartType(): number; setChartType(style: number): void; getCandleStyle?(): CandleStyle; setCandleStyle?(style: CandleStyle): void; getLinePriceSource?(): LineSource; setLinePriceSource?(source: LineSource): void; getBaselineBaseLevelPercentage?(): number; setBaselineBaseLevelPercentage?(value: number): void; getMainSeriesPriceSources?(): PriceSources; setMainSeriesPriceSources?(sources: PriceSources): void; getTimeScale?(): { rightOffset(): number; setRightOffset(offset: number): void } } }
interface Template { style: number; candleStyle?: CandleStyle; priceSource?: LineSource; priceSources?: PriceSources; baselineBaseLevelPercentage?: number; rightOffset?: number }
export class ChartTemplateService {
  constructor(private adapter: Adapter, private currentTarget: () => ChartStyleTarget) {}
  async list(): Promise<string[]> {
    return (await this.adapter.getAllChartTemplates()).filter(name => name.startsWith(PREFIX)).map(name => name.slice(PREFIX.length));
  }
  async save(name: string): Promise<void> {
    name = name.trim();
    if (!name) throw new Error('Enter a template name.');
    const chart = this.currentTarget().chart;
    const style = chart.chartType();
    if (!STYLES.has(style)) throw new Error('The current chart style cannot be saved.');
    const candleStyle = chart.getCandleStyle && chart.setCandleStyle ? parseCandleStyle(chart.getCandleStyle()) : undefined;
    if (chart.getCandleStyle && chart.setCandleStyle && !candleStyle) throw new Error('The current candle style cannot be saved.');
    const priceSource = chart.getLinePriceSource && chart.setLinePriceSource ? chart.getLinePriceSource() : undefined;
    if (priceSource && !LINE_SOURCES.has(priceSource)) throw new Error('The current main series price source cannot be saved.');
    const baselineBaseLevelPercentage = chart.getBaselineBaseLevelPercentage && chart.setBaselineBaseLevelPercentage ? chart.getBaselineBaseLevelPercentage() : undefined;
    if (baselineBaseLevelPercentage !== undefined && (!Number.isFinite(baselineBaseLevelPercentage) || baselineBaseLevelPercentage < 0 || baselineBaseLevelPercentage > 100)) throw new Error('The current Baseline level cannot be saved.');
    const priceSources = chart.getMainSeriesPriceSources && chart.setMainSeriesPriceSources ? chart.getMainSeriesPriceSources() : undefined;
    if (priceSources && (Object.values(priceSources) as LineSource[]).some(source => !LINE_SOURCES.has(source))) throw new Error('The current main series price sources cannot be saved.');
    const rightOffset = chart.getTimeScale?.().rightOffset();
    if (rightOffset !== undefined && !Number.isFinite(rightOffset)) throw new Error('The current time scale offset cannot be saved.');
    const key = PREFIX + name;
    if ((await this.adapter.getAllChartTemplates()).includes(key)) throw new Error('A template with this name already exists.');
    await this.adapter.saveChartTemplate(key, rightOffset !== undefined
      ? { kind: 'rust-chart-style', version: 6, mainSourceProperties: { style, ...(candleStyle ? { candleStyle } : {}), ...(priceSource ? { priceSource } : {}), ...(priceSources ? { priceSources } : {}), ...(baselineBaseLevelPercentage !== undefined ? { baselineBaseLevelPercentage } : {}) }, chartProperties: { paneProperties: {}, scalesProperties: { rightOffset } } }
      : candleStyle && (priceSource || priceSources) && (baselineBaseLevelPercentage !== undefined || priceSources)
      ? { kind: 'rust-chart-style', version: 5, mainSourceProperties: { style, candleStyle, ...(priceSource ? { priceSource } : {}), ...(priceSources ? { priceSources } : {}), ...(baselineBaseLevelPercentage !== undefined ? { baselineBaseLevelPercentage } : {}) } }
      : candleStyle && priceSource
      ? { kind: 'rust-chart-style', version: 4, mainSourceProperties: { style, candleStyle, priceSource } }
      : candleStyle
      ? { kind: 'rust-chart-style', version: 2, mainSourceProperties: { style, candleStyle } }
      : { kind: 'rust-chart-style', version: 1, mainSourceProperties: { style } });
  }
  private async read(name: string): Promise<Template> {
    const result = await this.adapter.getChartTemplateContent(PREFIX + name);
    const content = result?.content;
    const version = content?.version;
    const chartProperties = content?.chartProperties;
    if (!content || content.kind !== 'rust-chart-style' || (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6) ||
      !STYLES.has(content.mainSourceProperties?.style) ||
      Object.keys(content).some(key => !['kind', 'version', 'mainSourceProperties', ...(version >= 6 ? ['chartProperties'] : [])].includes(key)) ||
      Object.keys(content.mainSourceProperties).some(key => !['style', ...(version >= 2 ? ['candleStyle'] : []), ...(version === 3 ? ['linePriceSource'] : []), ...(version >= 4 ? ['priceSource'] : []), ...(version >= 5 ? ['baselineBaseLevelPercentage', 'priceSources'] : [])].includes(key)) ||
      (version >= 6 && (!chartProperties || Object.keys(chartProperties).some(key => !['paneProperties', 'scalesProperties'].includes(key)) || !chartProperties.scalesProperties || Object.keys(chartProperties.scalesProperties).some(key => key !== 'rightOffset')))) {
      throw new Error('This chart template is invalid or unsupported.');
    }
    const candleStyle = version >= 2 && (version < 6 || content.mainSourceProperties.candleStyle !== undefined) ? parseCandleStyle(content.mainSourceProperties.candleStyle) : undefined;
    const priceSource = version === 3 ? content.mainSourceProperties.linePriceSource : version >= 4 ? content.mainSourceProperties.priceSource : undefined;
    const currentPriceSource = priceSource;
    const baselineBaseLevelPercentage = version >= 5 ? content.mainSourceProperties.baselineBaseLevelPercentage : undefined;
    const priceSources = version >= 5 ? content.mainSourceProperties.priceSources : undefined;
    const rightOffset = version >= 6 ? chartProperties?.scalesProperties?.rightOffset : undefined;
    if ((version >= 2 && version < 6 && (!candleStyle || Object.keys(content.mainSourceProperties.candleStyle).length !== 9)) || (version >= 6 && content.mainSourceProperties.candleStyle !== undefined && (!candleStyle || Object.keys(content.mainSourceProperties.candleStyle).length !== 9)) || (version >= 3 && version < 6 && !LINE_SOURCES.has(currentPriceSource)) || (version >= 6 && currentPriceSource !== undefined && !LINE_SOURCES.has(currentPriceSource)) || (version >= 5 && baselineBaseLevelPercentage !== undefined && (typeof baselineBaseLevelPercentage !== 'number' || !Number.isFinite(baselineBaseLevelPercentage) || baselineBaseLevelPercentage < 0 || baselineBaseLevelPercentage > 100)) || (priceSources !== undefined && (!priceSources || Object.keys(priceSources).length !== 6 || (Object.values(priceSources) as LineSource[]).some(source => !LINE_SOURCES.has(source)))) || (rightOffset !== undefined && (typeof rightOffset !== 'number' || !Number.isFinite(rightOffset)))) throw new Error('This chart template is invalid or unsupported.');
    return { style: content.mainSourceProperties.style, candleStyle, priceSource: currentPriceSource, priceSources, baselineBaseLevelPercentage, rightOffset };
  }
  async apply(name: string): Promise<void> {
    const target = this.currentTarget();
    const template = await this.read(name);
    const current = this.currentTarget();
    if (current.chartId !== target.chartId || current.chart !== target.chart) throw new Error('The active chart changed. Try again.');
    if (!template.candleStyle && !template.priceSource && !template.priceSources && template.baselineBaseLevelPercentage === undefined && template.rightOffset === undefined) { current.chart.setChartType(template.style); return; }
    if (template.candleStyle && (!current.chart.getCandleStyle || !current.chart.setCandleStyle)) throw new Error('Candle style templates are unavailable for this chart.');
    if (template.priceSource && (!current.chart.getLinePriceSource || !current.chart.setLinePriceSource)) throw new Error('Main series price source templates are unavailable for this chart.');
    if (template.baselineBaseLevelPercentage !== undefined && (!current.chart.getBaselineBaseLevelPercentage || !current.chart.setBaselineBaseLevelPercentage)) throw new Error('Baseline level templates are unavailable for this chart.');
    if (template.priceSources && (!current.chart.getMainSeriesPriceSources || !current.chart.setMainSeriesPriceSources)) throw new Error('Main series price source templates are unavailable for this chart.');
    if (template.rightOffset !== undefined && !current.chart.getTimeScale) throw new Error('Time scale templates are unavailable for this chart.');
    const previousStyle = current.chart.chartType();
    const previousCandleStyle = template.candleStyle ? current.chart.getCandleStyle!() : undefined;
    const previousLineSource = template.priceSource ? current.chart.getLinePriceSource!() : undefined;
    const previousBaselineLevel = template.baselineBaseLevelPercentage !== undefined ? current.chart.getBaselineBaseLevelPercentage!() : undefined;
    const previousPriceSources = template.priceSources ? current.chart.getMainSeriesPriceSources!() : undefined;
    const previousRightOffset = template.rightOffset !== undefined ? current.chart.getTimeScale!().rightOffset() : undefined;
    let chartTypeApplied = false;
    try {
      current.chart.setChartType(template.style);
      chartTypeApplied = true;
      if (template.candleStyle) current.chart.setCandleStyle!(template.candleStyle);
      if (template.priceSource) current.chart.setLinePriceSource!(template.priceSource);
      if (template.priceSources) current.chart.setMainSeriesPriceSources!(template.priceSources);
      if (template.baselineBaseLevelPercentage !== undefined) current.chart.setBaselineBaseLevelPercentage!(template.baselineBaseLevelPercentage);
      if (template.rightOffset !== undefined) current.chart.getTimeScale!().setRightOffset(template.rightOffset);
    } catch (error) {
      let restoreFailed = false;
      if (chartTypeApplied) {
        try { current.chart.setChartType(previousStyle); } catch { restoreFailed = true; }
        if (previousCandleStyle) try { current.chart.setCandleStyle!(previousCandleStyle); } catch { restoreFailed = true; }
        if (previousLineSource) try { current.chart.setLinePriceSource!(previousLineSource); } catch { restoreFailed = true; }
        if (previousBaselineLevel !== undefined) try { current.chart.setBaselineBaseLevelPercentage!(previousBaselineLevel); } catch { restoreFailed = true; }
        if (previousPriceSources) try { current.chart.setMainSeriesPriceSources!(previousPriceSources); } catch { restoreFailed = true; }
        if (previousRightOffset !== undefined) try { current.chart.getTimeScale!().setRightOffset(previousRightOffset); } catch { restoreFailed = true; }
      }
      if (restoreFailed) throw new Error('Applying the template failed and the previous chart settings could not be fully restored.');
      throw error;
    }
  }
  async remove(name: string): Promise<void> {
    if (!(await this.list()).includes(name)) throw new Error('Template not found.');
    await this.read(name); // Do not delete an unrelated or unsupported legacy record.
    await this.adapter.removeChartTemplate(PREFIX + name);
  }
}
