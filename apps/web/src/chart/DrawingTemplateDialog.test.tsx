import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DrawingTemplateDialog } from './DrawingTemplateDialog';
import type { DrawingTemplateService } from './drawing-template-service';
import type { ChartDrawing } from './DrawingToolbar';

const service = {} as DrawingTemplateService;
const render = (tool: ChartDrawing['type'], locale: string) => renderToStaticMarkup(
  <DrawingTemplateDialog service={service} tool={tool} locale={locale} isCurrent={() => true} onClose={() => {}} />,
);

describe('drawing template description', () => {
  it('describes note text in both languages', () => {
    expect(render('text_note', 'zh')).toContain('线型和文字');
    expect(render('text_note', 'en')).toContain('line style and text');
  });
  it('describes line styles without promising text for other tools', () => {
    expect(render('trendline', 'zh')).toContain('颜色、线宽和线型');
    expect(render('trendline', 'zh')).not.toContain('线型和文字');
    expect(render('trendline', 'en')).toContain('color, line width and line style are saved');
    expect(render('trendline', 'en')).not.toContain('line style and text');
  });
  it.each(['dot', 'price_label'] as const)('describes only color for %s', tool => {
    expect(render(tool, 'zh')).toContain('仅保存当前绘图的颜色');
    expect(render(tool, 'zh')).not.toContain('线宽');
    expect(render(tool, 'zh')).not.toContain('线型');
    expect(render(tool, 'en')).toContain('Only the selected drawing’s color is saved');
    expect(render(tool, 'en')).not.toContain('line width');
    expect(render(tool, 'en')).not.toContain('line style');
  });
});
