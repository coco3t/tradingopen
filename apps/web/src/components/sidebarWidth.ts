export const SIDEBAR_WIDTH_KEY = 'tradingopen_right_sidebar_width';
export const SIDEBAR_DEFAULT_WIDTH = 300;
export const SIDEBAR_MIN_WIDTH = 240;
export const SIDEBAR_MAX_WIDTH = 600;
const CHART_MIN_WIDTH = 400;
const RAIL_WIDTH = 44;
const HANDLE_WIDTH = 4;

export function clampSidebarWidth(width: number): number {
  return Number.isFinite(width)
    ? Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)))
    : SIDEBAR_DEFAULT_WIDTH;
}

export function parseSidebarWidth(value: string | null): number {
  if (value === null || value.trim() === '') return SIDEBAR_DEFAULT_WIDTH;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= SIDEBAR_MIN_WIDTH && parsed <= SIDEBAR_MAX_WIDTH
    ? clampSidebarWidth(parsed) : SIDEBAR_DEFAULT_WIDTH;
}

export function sidebarWidthLimit(viewportWidth: number): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.floor(viewportWidth - CHART_MIN_WIDTH - RAIL_WIDTH - HANDLE_WIDTH)));
}

