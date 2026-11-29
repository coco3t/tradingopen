import { describe, expect, it } from 'vitest';
import { clampSidebarWidth, parseSidebarWidth, sidebarWidthLimit } from '../src/components/sidebarWidth';

describe('sidebar width', () => {
  it('rejects invalid persisted values and clamps runtime input', () => {
    for (const value of [null, '', 'NaN', 'Infinity', '0', '601', '300px']) {
      expect(parseSidebarWidth(value)).toBe(300);
    }
    expect(parseSidebarWidth('375.4')).toBe(375);
    expect(clampSidebarWidth(-1)).toBe(240);
    expect(clampSidebarWidth(1000)).toBe(600);
    expect(clampSidebarWidth(NaN)).toBe(300);
  });
  it('preserves chart space while bounding the panel', () => {
    expect(sidebarWidthLimit(960)).toBe(512);
    expect(sidebarWidthLimit(2000)).toBe(600);
    expect(sidebarWidthLimit(500)).toBe(240);
  });
});
