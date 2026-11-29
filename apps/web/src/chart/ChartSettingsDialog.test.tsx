import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChartSettingsDialog, type ChartSettings } from './ChartSettingsDialog';

const value: ChartSettings = {
  showCountdown: false,
  renkoBrickSize: 1,
  renkoAtrLength: 0,
  kagiReversal: 1,
  pointFigureBoxSize: 1,
  pointFigureReversalBoxes: 3,
  priceScaleMode: 0,
  autoScale: false,
  inverted: false,
  priceRange: { from: 90, to: 110 },
  theme: 'dark',
};

describe('ChartSettingsDialog', () => {
  it('disables the saved fixed brick size in ATR mode', () => {
    const markup = renderToStaticMarkup(
      <ChartSettingsDialog open value={{ ...value, renkoAtrLength: 14 }} onClose={vi.fn()} onApply={vi.fn()} />,
    );
    expect(markup).toContain('ATR length');
    expect(markup).toMatch(/<input type="number" step="any" disabled=""[^>]*value="1"/);
    expect(markup).toContain('Used only in fixed mode');
  });

  it('keeps all settings reachable in a viewport-height scroll area', () => {
    const markup = renderToStaticMarkup(
      <ChartSettingsDialog open value={value} onClose={vi.fn()} onApply={vi.fn()} />,
    );

    expect(markup).toContain('role="dialog" aria-modal="true"');
    expect(markup).toContain('max-h-[calc(100dvh-2rem)]');
    expect(markup).toContain('overflow-y-auto overscroll-contain');
    expect(markup.indexOf('aria-label="Close"')).toBeLessThan(markup.indexOf('<input'));
    expect(markup.indexOf('aria-label="Close"')).toBeLessThan(markup.indexOf('<select'));
    expect(markup).toContain('Renko box method');
    expect(markup).toContain('Show countdown to bar close');
    expect(markup).toContain('Renko price source');
    expect(markup).toContain('>High/Low</option>');
    expect(markup).toContain('>ATR</option>');
    expect(markup).toContain('Minimum price');
    expect(markup).toContain('Maximum price');
    expect(markup).toContain('>Cancel</button>');
    expect(markup).toContain('>Apply</button>');
    expect(markup).toContain('>Asia/Kolkata</option>');
    expect(markup).toContain('>Europe/Zurich</option>');
    expect(markup).toContain('>Pacific/Auckland</option>');
  });

  it('exposes canvas, legend, and draft restore controls', () => {
    const markup = renderToStaticMarkup(
      <ChartSettingsDialog open value={{ ...value, canvas: { showGrid: false, showCrosshair: true }, legend: { showMainSeries: true, showStudies: false, showComparisons: true } }} onClose={vi.fn()} onApply={vi.fn()} />,
    );
    expect(markup).toContain('Canvas');
    expect(markup).toContain('Show grid lines');
    expect(markup).toContain('Show crosshair');
    expect(markup).toContain('Legend');
    expect(markup).toContain('Study legend');
    expect(markup).toContain('Restore defaults');
  });
});
