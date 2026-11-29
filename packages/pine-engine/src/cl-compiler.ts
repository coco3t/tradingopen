/**
 * TradingOpen Charting Library v29 StudyMetaInfo Compiler
 * Converts analyzed Pine script metadata into TradingView Charting Library v29 StudyMetaInfo (_metainfoVersion: 53)
 * and generates deterministic metainfoHash.
 */

import {
  StudyMetaInfo,
  StudyMetaInfoPlot,
  StudyMetaInfoStyle,
  StudyMetaInfoDefaultStyle,
  StudyMetaInfoInput,
  StudyMetaInfoBand,
  StudyMetaInfoFilledArea,
  PinePlotStyleMeta,
  PineStyleOverrides,
} from './types';
import { AnalysisResult } from './analyzer';

// Simple deterministic 32-bit FNV-1a hash formatted as hex string
export function computeMetaInfoHash(obj: any): string {
  const str = JSON.stringify(obj, Object.keys(obj).sort());
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x01000193);
  }

  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

export function compilePlotStyles(
  analysis: AnalysisResult,
  overrides?: PineStyleOverrides
): Record<string, PinePlotStyleMeta> {
  const plotStyles: Record<string, PinePlotStyleMeta> = {};
  const defaultPalette = ['#2196F3', '#FF9800', '#4CAF50', '#E91E63', '#9C27B0', '#00BCD4', '#FFEB3B'];

  analysis.plots.forEach((p, idx) => {
    let typeName = 'line';
    if (p.type === 'histogram') typeName = 'histogram';
    else if (p.type === 'cross') typeName = 'cross';
    else if (p.type === 'circles') typeName = 'circles';
    else if (p.type === 'columns') typeName = 'columns';
    else if (p.type === 'area') typeName = 'area';
    else if (p.type === 'shape') typeName = 'shapes';
    else if (p.type === 'char') typeName = 'chars';
    else if (p.type === 'arrow_up' || p.type === 'arrow_down') typeName = 'arrows';
    else if (p.type === 'barcolor') typeName = 'barcolor';
    else if (p.type === 'bgcolor') typeName = 'bgcolor';

    const defaultColor = p.color || defaultPalette[idx % defaultPalette.length];
    const defaultWidth = p.linewidth || 1;
    const override = overrides?.[p.id];

    plotStyles[p.id] = {
      id: p.id,
      title: p.title || `Plot ${idx + 1}`,
      type: typeName,
      defaultColor: override?.color || defaultColor,
      defaultWidth: override?.linewidth !== undefined ? override.linewidth : defaultWidth,
      visible: override?.visible !== undefined ? override.visible : (p.display !== 0),
      transparency: override?.transparency ?? p.transp ?? 0,
    };
  });

  // Hlines as style entries
  analysis.hlines.forEach((h) => {
    const override = overrides?.[h.id];
    plotStyles[h.id] = {
      id: h.id,
      title: h.title,
      type: 'line',
      defaultColor: override?.color || h.color || '#787B86',
      defaultWidth: override?.linewidth !== undefined ? override.linewidth : (h.linewidth || 1),
      visible: override?.visible !== undefined ? override.visible : true,
    };
  });

  return plotStyles;
}

export function compileStudyMetaInfo(
  analysis: AnalysisResult,
  overrides?: PineStyleOverrides
): { metaInfo: StudyMetaInfo; metainfoHash: string } {
  const { header, inputs, plots, hlines, fills } = analysis;

  const safeName = header.shortTitle.replace(/[^a-zA-Z0-9_]/g, '_');
  const studyId = `${safeName}@tv-basicstudies-1`;

  const metaPlots: StudyMetaInfoPlot[] = [];
  const styles: Record<string, StudyMetaInfoStyle> = {};
  const defaultStyles: Record<string, StudyMetaInfoDefaultStyle> = {};
  const palettes: Record<string, any> = {};
  const defaultPalette = ['#2196F3', '#FF9800', '#4CAF50', '#E91E63', '#9C27B0', '#00BCD4', '#FFEB3B'];

  // Compile Plots
  plots.forEach((p, idx) => {
    let plotType = 'line';
    if (p.type === 'histogram') plotType = 'histogram';
    else if (p.type === 'cross') plotType = 'cross';
    else if (p.type === 'circles') plotType = 'circles';
    else if (p.type === 'columns') plotType = 'columns';
    else if (p.type === 'area') plotType = 'area';
    else if (p.type === 'shape') plotType = 'shapes';
    else if (p.type === 'char') plotType = 'chars';
    else if (p.type === 'arrow_up' || p.type === 'arrow_down') plotType = 'arrows';
    else if (p.type === 'barcolor') plotType = 'barColorer';
    else if (p.type === 'bgcolor') plotType = 'bgColorer';

    const override = overrides?.[p.id];
    const defaultColor = p.color || defaultPalette[idx % defaultPalette.length];
    const color = override?.color || defaultColor;
    const linewidth = override?.linewidth !== undefined ? override.linewidth : (p.linewidth || 1);
    const visible = override?.visible !== undefined ? override.visible : (p.display !== 0);
    const transparency = override?.transparency ?? p.transp ?? 0;

    if (p.type === 'barcolor' || p.type === 'bgcolor') {
      const palId = `palette_${p.id}`;
      metaPlots.push({
        id: p.id,
        type: plotType,
        ...({ palette: palId } as any),
      });
      palettes[palId] = {
        colors: {
          0: { name: 'Color 0' },
          1: { name: 'Color 1' },
        },
      };
    } else {
      metaPlots.push({
        id: p.id,
        type: plotType,
      });

      styles[p.id] = {
        title: p.title || `Plot ${idx + 1}`,
        histogramBase: 0,
        joinPoints: true,
        isHidden: !visible,
      };

      let plottype = 0;
      if (p.type === 'histogram') plottype = 1;
      else if (p.type === 'cross') plottype = 3;
      else if (p.type === 'area') plottype = 4;
      else if (p.type === 'columns') plottype = 5;
      else if (p.type === 'circles') plottype = 2;

      defaultStyles[p.id] = {
        color,
        linewidth,
        linestyle: 0,
        plottype,
        transparency,
        visible,
      };
    }
  });

  // Compile Inputs
  const metaInputs: StudyMetaInfoInput[] = [];
  const defaultInputs: Record<string, unknown> = {};

  inputs.forEach((inp) => {
    let inpType = 'text';
    if (inp.type === 'bool') inpType = 'bool';
    else if (inp.type === 'integer') inpType = 'integer';
    else if (inp.type === 'float') inpType = 'float';
    else if (inp.type === 'color') inpType = 'color';
    else if (inp.type === 'source') inpType = 'source';
    else if (inp.type === 'resolution') inpType = 'resolution';
    else if (inp.type === 'session') inpType = 'session';

    const defval = inp.default !== undefined ? inp.default : inp.value;

    metaInputs.push({
      id: inp.id,
      name: inp.title || inp.name || inp.id,
      type: inpType,
      defval: defval,
      min: inp.minval,
      max: inp.maxval,
      step: inp.step,
      options: inp.options as any,
    });

    defaultInputs[inp.id] = defval;
  });

  // Compile Bands (Hlines)
  const bands: StudyMetaInfoBand[] = [];
  const defaultBands: Array<{ color: string; linestyle: number; linewidth: number; value: number }> = [];

  hlines.forEach((h) => {
    const override = overrides?.[h.id];
    const color = override?.color || h.color || '#787B86';
    const linewidth = override?.linewidth !== undefined ? override.linewidth : (h.linewidth || 1);

    bands.push({
      id: h.id,
      name: h.title,
      defval: h.price,
    });
    defaultBands.push({
      color,
      linestyle: 2, // dashed
      linewidth,
      value: h.price,
    });
  });

  // Compile Filled Areas
  const filledAreas: StudyMetaInfoFilledArea[] = [];
  const filledAreasStyle: Record<string, { color: string; transparency: number; visible: boolean }> = {};

  fills.forEach((f) => {
    filledAreas.push({
      id: f.id,
      objAId: f.plot1,
      objBId: f.plot2,
      type: 'plot_plot',
      title: f.title || 'Filled Area',
    });
    filledAreasStyle[f.id] = {
      color: f.color || '#2196F3',
      transparency: f.transp || 80,
      visible: true,
    };
  });

  const metaInfo: StudyMetaInfo = {
    _metainfoVersion: 53,
    id: studyId,
    name: header.title,
    description: header.title,
    shortDescription: header.shortTitle,
    is_price_study: header.overlay,
    isCustomIndicator: true,
    format: {
      type: (header.format as any) || 'price',
      precision: header.precision !== undefined ? header.precision : 2,
    },
    plots: metaPlots,
    styles,
    defaults: {
      styles: defaultStyles,
      inputs: defaultInputs,
      precision: header.precision !== undefined ? header.precision : 2,
      palettes: Object.keys(palettes).length > 0 ? palettes : undefined,
      bands: defaultBands.length > 0 ? (defaultBands as any) : undefined,
      filledAreasStyle: Object.keys(filledAreasStyle).length > 0 ? (filledAreasStyle as any) : undefined,
    } as any,
    inputs: metaInputs,
    palettes: Object.keys(palettes).length > 0 ? palettes : undefined,
    bands: bands.length > 0 ? bands : undefined,
    filledAreas: filledAreas.length > 0 ? filledAreas : undefined,
  };

  const metainfoHash = computeMetaInfoHash(metaInfo);

  return {
    metaInfo,
    metainfoHash,
  };
}
