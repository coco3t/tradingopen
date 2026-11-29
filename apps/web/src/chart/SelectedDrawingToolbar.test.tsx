import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { checkPosition, defaultPosition, getSelectedDrawingToolbarStorageKey, SelectedDrawingToolbar } from './SelectedDrawingToolbar';
import type { ChartDrawing } from './DrawingToolbar';

const drawing: ChartDrawing = { id: 'selected-1', type: 'trendline', points: [{ timeSec: 1, price: 10 }, { timeSec: 2, price: 12 }], color: '#2962ff' };

function render(value = drawing) {
  return renderToStaticMarkup(<SelectedDrawingToolbar drawing={value} position={{ left: 20, top: 30 }} onApplyStyle={vi.fn()} onEditProperties={vi.fn()} onToggleLock={vi.fn()} onToggleVisibility={vi.fn()} onClone={vi.fn()} onDelete={vi.fn()} onSaveTemplate={vi.fn()} />);
}

describe('selected drawing toolbar', () => {
  it('uses a stable default and clamps positions to the measured viewport', () => {
    expect(defaultPosition({ left: Number.NaN, top: 24 })).toEqual({ left: 8, top: 24 });
    expect(checkPosition({ left: 900, top: -12 }, { width: 500, height: 300 }, { width: 180, height: 60 })).toEqual({ left: 312, top: 8 });
  });

  it('isolates stored positions by chart and drawing identity', () => {
    expect(getSelectedDrawingToolbarStorageKey('chart:1', 'drawing/1')).not.toBe(getSelectedDrawingToolbarStorageKey('chart:2', 'drawing/1'));
    expect(getSelectedDrawingToolbarStorageKey('chart:1', 'drawing/1')).not.toBe(getSelectedDrawingToolbarStorageKey('chart:1', 'drawing/2'));
  });

  it('exposes quick style controls, lock, delete and overflow actions', () => {
    const markup = render();
    expect(markup).toContain('role="toolbar"');
    expect(markup).toMatch(/(Drag toolbar|拖动工具栏)/);
    expect(markup).toContain('绘图颜色');
    expect(markup).toContain('线宽');
    expect(markup).toContain('线型');
    expect(markup).toContain('锁定绘图');
    expect(markup).toContain('复制绘图');
    expect(markup).toContain('隐藏绘图');
    expect(markup).toContain('删除绘图');
    expect(markup).toContain('绘图属性');
    expect(markup).toContain('更多绘图操作');
  });

  it('keeps locked drawings manageable while omitting style and delete controls', () => {
    const markup = render({ ...drawing, locked: true });
    expect(markup).toContain('解锁绘图');
    expect(markup).toContain('复制绘图');
    expect(markup).toContain('隐藏绘图');
    expect(markup).not.toContain('线宽');
    expect(markup).not.toContain('删除绘图');
    expect(markup).not.toContain('绘图属性');
  });

  it('shows font size for text drawings while keeping it off line drawings', () => {
    expect(render({ ...drawing, type: 'text', text: 'Label' })).toContain('字体大小');
    expect(render()).not.toContain('字体大小');
  });
});
