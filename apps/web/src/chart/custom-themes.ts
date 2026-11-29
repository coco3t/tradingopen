import type { ColorGradient, CustomThemeColors, CustomThemes, ICustomThemesApi } from 'charting_library';

export type ThemeMode = 'dark' | 'light';
export type ThemePresetId = 'dark' | 'light' | 'high-contrast';

/** Normalized `[r, g, b, a]` in `0..1`, matching Rust `ChartTheme` (`rust-charts/src/data/theme.rs`). */
export type RgbaTuple = [number, number, number, number];

/**
 * TypeScript mirror of `rust_charts::data::theme::ChartTheme`.
 */
export interface RustChartThemePayload {
  background: RgbaTuple;
  surface: RgbaTuple;
  text_muted: RgbaTuple;
  grid: RgbaTuple;
  border: RgbaTuple;
  crosshair: RgbaTuple;
  up_candle: RgbaTuple;
  down_candle: RgbaTuple;
  up_wick: RgbaTuple;
  down_wick: RgbaTuple;
  crosshair_line: RgbaTuple;
  crosshair_badge_bg: RgbaTuple;
  crosshair_badge_text: RgbaTuple;
  last_price_badge_text: RgbaTuple;
  last_price_up: RgbaTuple;
  last_price_down: RgbaTuple;
  crosshair_dash: [number, number];
  last_price_dash: [number, number];
  font_family: string;
  font_size: number;
}

/**
 * TradingView-style chart property override map derived from the active theme.
 */
export interface ChartThemeOverrides {
  'paneProperties.background': string;
  'paneProperties.vertGridProperties.color': string;
  'paneProperties.horzGridProperties.color': string;
  'scalesProperties.textColor': string;
  'scalesProperties.lineColor': string;
  'mainSeriesProperties.candleStyle.upColor': string;
  'mainSeriesProperties.candleStyle.downColor': string;
  'mainSeriesProperties.candleStyle.wickUpColor': string;
  'mainSeriesProperties.candleStyle.wickDownColor': string;
  'crossHairProperties.color': string;
  'crossHairProperties.labelBackgroundColor': string;
}

export interface PresetPaletteHex {
  id: ThemePresetId;
  label: string;
  mode: ThemeMode;
  background: string;
  surface: string;
  grid: string;
  border: string;
  textMuted: string;
  upCandle: string;
  downCandle: string;
  crosshairLine: string;
  crosshairBadgeBg: string;
  badgeText: string;
  accent: string;
}

export const CUSTOM_THEMES_STORAGE_KEY = 'tradingopen.custom-themes.v1';

const DEFAULT_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
const DEFAULT_FONT_SIZE = 12;
const DEFAULT_CROSSHAIR_DASH: [number, number] = [5, 6];
const DEFAULT_LAST_PRICE_DASH: [number, number] = [1, 2];

const GRADIENT_LENGTH = 19;

/**
 * Built-in presets matching `rust-charts/src/data/theme.rs` (`dark` and `light`) plus `high-contrast`.
 */
export const PRESET_THEMES: Readonly<Record<ThemePresetId, PresetPaletteHex>> = {
  dark: {
    id: 'dark',
    label: 'Dark',
    mode: 'dark',
    background: '#131722',
    surface: '#1E222D',
    grid: '#1E222D',
    border: '#2A2E39',
    textMuted: '#787B86',
    upCandle: '#089981',
    downCandle: '#F23645',
    crosshairLine: '#9C9C9C',
    crosshairBadgeBg: '#3D3D3D',
    badgeText: '#FFFFFF',
    accent: '#2962FF',
  },
  light: {
    id: 'light',
    label: 'Light',
    mode: 'light',
    background: '#FFFFFF',
    surface: '#F0F3FA',
    grid: '#F0F3FA',
    border: '#E0E3EB',
    textMuted: '#6A6D78',
    upCandle: '#089981',
    downCandle: '#F23645',
    crosshairLine: '#758696',
    crosshairBadgeBg: '#4C525E',
    badgeText: '#FFFFFF',
    accent: '#2962FF',
  },
  'high-contrast': {
    id: 'high-contrast',
    label: 'High Contrast',
    mode: 'dark',
    background: '#000000',
    surface: '#141414',
    grid: '#262626',
    border: '#595959',
    textMuted: '#E5E5E5',
    upCandle: '#00E676',
    downCandle: '#FF1744',
    crosshairLine: '#FFD600',
    crosshairBadgeBg: '#262626',
    badgeText: '#FFFFFF',
    accent: '#40C4FF',
  },
};

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_RE =
  /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+|1\.0+))?\s*\)$/i;

/**
 * Strictly validates hex (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`) and `rgb()`/`rgba()` color strings.
 * Rejects CSS injection vectors, out-of-range channels, and arbitrary expressions.
 */
export function isValidColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed)) return true;
  const match = RGB_COLOR_RE.exec(trimmed);
  if (!match) return false;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const hasAlpha = match[4] !== undefined;
  const isRgba = trimmed.toLowerCase().startsWith('rgba(');
  if (isRgba && !hasAlpha) return false;
  if (!isRgba && hasAlpha) return false;
  if (r > 255 || g > 255 || b > 255) return false;
  if (hasAlpha) {
    const a = Number(match[4]);
    if (!Number.isFinite(a) || a < 0 || a > 1) return false;
  }
  return true;
}

/**
 * Parses a validated hex or rgb/rgba color into Rust-compatible normalized `[r, g, b, a]` floats.
 */
export function parseColorToRgba(value: string): RgbaTuple | null {
  if (!isValidColor(value)) return null;
  const trimmed = value.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16) / 255;
      const g = parseInt(hex[1] + hex[1], 16) / 255;
      const b = parseInt(hex[2] + hex[2], 16) / 255;
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return [r, g, b, a];
    }
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }

  const match = RGB_COLOR_RE.exec(trimmed);
  if (!match) return null;
  const r = Number(match[1]) / 255;
  const g = Number(match[2]) / 255;
  const b = Number(match[3]) / 255;
  const a = match[4] !== undefined ? Number(match[4]) : 1;
  return [r, g, b, a];
}

function mustParseRgba(color: string, fallback: string): RgbaTuple {
  return parseColorToRgba(color) ?? parseColorToRgba(fallback) ?? [0, 0, 0, 1];
}

function validateColorGradient(gradient: unknown, path: string, errors: string[]): void {
  if (!Array.isArray(gradient) || gradient.length !== GRADIENT_LENGTH) {
    errors.push(`${path} must be a 19-color gradient tuple`);
    return;
  }
  for (let i = 0; i < gradient.length; i++) {
    if (!isValidColor(gradient[i])) {
      errors.push(`${path}[${i}] is not a valid hex/rgba color`);
    }
  }
}

function validateThemeColors(colors: unknown, path: string, errors: string[]): void {
  if (!colors || typeof colors !== 'object') {
    errors.push(`${path} must be an object`);
    return;
  }
  const record = colors as Record<string, unknown>;
  for (const key of ['color1', 'color2', 'color3', 'color4', 'color5', 'color6', 'color7'] as const) {
    validateColorGradient(record[key], `${path}.${key}`, errors);
  }
  if (!isValidColor(record.white)) errors.push(`${path}.white is not a valid hex/rgba color`);
  if (!isValidColor(record.black)) errors.push(`${path}.black is not a valid hex/rgba color`);
}

/**
 * Validates a TradingView `CustomThemes` payload (`light` + `dark` palettes).
 */
export function validateCustomThemes(themes: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!themes || typeof themes !== 'object') {
    return { valid: false, errors: ['customThemes must be an object with light and dark palettes'] };
  }
  const record = themes as Record<string, unknown>;
  validateThemeColors(record.light, 'light', errors);
  validateThemeColors(record.dark, 'dark', errors);
  return { valid: errors.length === 0, errors };
}

function makeSolidGradient(base: string, overrides?: Partial<Record<number, string>>): ColorGradient {
  const arr = Array.from({ length: GRADIENT_LENGTH }, (_, idx) => overrides?.[idx] ?? base);
  return arr as unknown as ColorGradient;
}

/**
 * Generates a valid TradingView `CustomThemes` object for a built-in preset.
 * Gradient index mapping (TV v29.4.0 19 steps: 50,100,150,200,250,300,350,400,450,500,550,600,650,700,750,800,850,900,950):
 * - color1 (blue): accent
 * - color2 (grey): neutral surfaces / grid / border / muted text
 * - color3 (red): down candle / danger
 * - color4 (green): up candle / success
 */
export function createPresetCustomThemes(preset: ThemePresetId): CustomThemes {
  const lightBase = PRESET_THEMES.light;
  const darkBase = preset === 'high-contrast' ? PRESET_THEMES['high-contrast'] : PRESET_THEMES.dark;

  const lightColors: CustomThemeColors = {
    color1: makeSolidGradient(lightBase.accent),
    color2: makeSolidGradient(lightBase.textMuted, {
      0: lightBase.surface, // 50
      1: lightBase.grid, // 100
      2: lightBase.border, // 150
      3: lightBase.border, // 200
      9: lightBase.crosshairLine, // 500
      10: lightBase.textMuted, // 550
      13: lightBase.crosshairBadgeBg, // 700
    }),
    color3: makeSolidGradient(lightBase.downCandle),
    color4: makeSolidGradient(lightBase.upCandle),
    color5: makeSolidGradient('#FF9800'),
    color6: makeSolidGradient('#9C27B0'),
    color7: makeSolidGradient('#FDD835'),
    white: lightBase.background,
    black: '#131722',
  };

  const darkColors: CustomThemeColors = {
    color1: makeSolidGradient(darkBase.accent),
    color2: makeSolidGradient(darkBase.textMuted, {
      8: darkBase.crosshairLine, // 450
      10: darkBase.textMuted, // 550
      13: darkBase.crosshairBadgeBg, // 700
      14: darkBase.border, // 750
      15: darkBase.grid, // 800
      16: darkBase.surface, // 850
      17: darkBase.background, // 900
    }),
    color3: makeSolidGradient(darkBase.downCandle),
    color4: makeSolidGradient(darkBase.upCandle),
    color5: makeSolidGradient('#FF9800'),
    color6: makeSolidGradient('#9C27B0'),
    color7: makeSolidGradient('#FDD835'),
    white: darkBase.badgeText,
    black: darkBase.background,
  };

  return { light: lightColors, dark: darkColors };
}

function resolvePaletteHex(
  customThemes: CustomThemes | null,
  mode: ThemeMode,
  preset: ThemePresetId = mode,
): PresetPaletteHex {
  const fallback = PRESET_THEMES[preset] ?? PRESET_THEMES[mode];
  if (!customThemes) return fallback;

  const palette = mode === 'dark' ? customThemes.dark : customThemes.light;
  if (!palette) return fallback;

  if (mode === 'dark') {
    return {
      ...fallback,
      mode: 'dark',
      background: palette.black,
      surface: palette.color2[16], // lightness850
      grid: palette.color2[15], // lightness800
      border: palette.color2[14], // lightness750
      textMuted: palette.color2[10], // lightness550
      upCandle: palette.color4[9], // lightness500
      downCandle: palette.color3[9], // lightness500
      crosshairLine: palette.color2[8], // lightness450
      crosshairBadgeBg: palette.color2[13], // lightness700
      badgeText: palette.white,
      accent: palette.color1[9], // lightness500
    };
  }

  return {
    ...fallback,
    mode: 'light',
    background: palette.white,
    surface: palette.color2[0], // lightness50
    grid: palette.color2[1], // lightness100
    border: palette.color2[2], // lightness150
    textMuted: palette.color2[10], // lightness550
    upCandle: palette.color4[9], // lightness500
    downCandle: palette.color3[9], // lightness500
    crosshairLine: palette.color2[9], // lightness500
    crosshairBadgeBg: palette.color2[13], // lightness700
    badgeText: '#FFFFFF',
    accent: palette.color1[9], // lightness500
  };
}

/**
 * Converts active custom themes (or preset) into a Rust `ChartTheme` payload.
 */
export function customThemesToRustChartTheme(
  customThemes: CustomThemes | null,
  mode: ThemeMode,
  preset: ThemePresetId = mode,
): RustChartThemePayload {
  const hex = resolvePaletteHex(customThemes, mode, preset);
  const up = mustParseRgba(hex.upCandle, '#089981');
  const down = mustParseRgba(hex.downCandle, '#F23645');
  const crosshair = mustParseRgba(hex.crosshairLine, '#9C9C9C');
  const badgeText = mustParseRgba(hex.badgeText, '#FFFFFF');

  return {
    background: mustParseRgba(hex.background, '#131722'),
    surface: mustParseRgba(hex.surface, '#1E222D'),
    text_muted: mustParseRgba(hex.textMuted, '#787B86'),
    grid: mustParseRgba(hex.grid, '#1E222D'),
    border: mustParseRgba(hex.border, '#2A2E39'),
    crosshair,
    up_candle: up,
    down_candle: down,
    up_wick: up,
    down_wick: down,
    crosshair_line: crosshair,
    crosshair_badge_bg: mustParseRgba(hex.crosshairBadgeBg, '#3D3D3D'),
    crosshair_badge_text: badgeText,
    last_price_badge_text: badgeText,
    last_price_up: up,
    last_price_down: down,
    crosshair_dash: [...DEFAULT_CROSSHAIR_DASH],
    last_price_dash: [...DEFAULT_LAST_PRICE_DASH],
    font_family: DEFAULT_FONT_FAMILY,
    font_size: DEFAULT_FONT_SIZE,
  };
}

/**
 * Converts active custom themes (or preset) into TradingView-style override key/values.
 */
export function customThemesToOverrides(
  customThemes: CustomThemes | null,
  mode: ThemeMode,
  preset: ThemePresetId = mode,
): ChartThemeOverrides {
  const hex = resolvePaletteHex(customThemes, mode, preset);
  return {
    'paneProperties.background': hex.background,
    'paneProperties.vertGridProperties.color': hex.grid,
    'paneProperties.horzGridProperties.color': hex.grid,
    'scalesProperties.textColor': hex.textMuted,
    'scalesProperties.lineColor': hex.border,
    'mainSeriesProperties.candleStyle.upColor': hex.upCandle,
    'mainSeriesProperties.candleStyle.downColor': hex.downCandle,
    'mainSeriesProperties.candleStyle.wickUpColor': hex.upCandle,
    'mainSeriesProperties.candleStyle.wickDownColor': hex.downCandle,
    'crossHairProperties.color': hex.crosshairLine,
    'crossHairProperties.labelBackgroundColor': hex.crosshairBadgeBg,
  };
}

export interface CustomThemeSnapshot {
  mode: ThemeMode;
  preset: ThemePresetId;
  customThemes: CustomThemes | null;
  rustTheme: RustChartThemePayload;
  overrides: ChartThemeOverrides;
}

export type CustomThemeChangeListener = (snapshot: CustomThemeSnapshot) => void;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface PersistedThemeState {
  mode: ThemeMode;
  preset: ThemePresetId;
  customThemes: CustomThemes | null;
}

export interface CustomThemesManagerOptions {
  initialMode?: ThemeMode;
  storageKey?: string;
  storage?: StorageLike | null;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

function cloneCustomThemes(themes: CustomThemes): CustomThemes {
  return JSON.parse(JSON.stringify(themes)) as CustomThemes;
}

/**
 * Implements TradingView v29.4.0 `ICustomThemesApi` with preset support, validation,
 * localStorage persistence, and Rust `ChartTheme` / TV override conversion.
 */
export class CustomThemesManager implements ICustomThemesApi {
  private mode: ThemeMode;
  private preset: ThemePresetId;
  private customThemes: CustomThemes | null = null;
  private readonly storageKey: string;
  private readonly storage: StorageLike | null;
  private readonly listeners = new Set<CustomThemeChangeListener>();

  constructor(options: CustomThemesManagerOptions = {}) {
    this.mode = options.initialMode ?? 'dark';
    this.preset = this.mode;
    this.storageKey = options.storageKey ?? CUSTOM_THEMES_STORAGE_KEY;
    this.storage = options.storage !== undefined ? options.storage : getDefaultStorage();
    this.loadFromStorage();
  }

  async applyCustomThemes(customThemes: CustomThemes): Promise<void> {
    const validation = validateCustomThemes(customThemes);
    if (!validation.valid) {
      throw new Error(`Invalid custom themes: ${validation.errors.join('; ')}`);
    }
    this.customThemes = cloneCustomThemes(customThemes);
    this.persist();
    this.notify();
  }

  async resetCustomThemes(): Promise<void> {
    this.customThemes = null;
    this.preset = this.mode;
    this.persist();
    this.notify();
  }

  async applyPreset(preset: ThemePresetId): Promise<void> {
    const def = PRESET_THEMES[preset];
    if (!def) {
      throw new Error(`Unknown theme preset: ${String(preset)}`);
    }
    this.preset = preset;
    this.mode = def.mode;
    this.customThemes = preset === 'high-contrast' ? createPresetCustomThemes('high-contrast') : null;
    this.persist();
    this.notify();
  }

  setThemeMode(mode: ThemeMode): void {
    if (this.mode === mode && this.preset !== 'high-contrast') return;
    this.mode = mode;
    if (this.preset !== 'high-contrast' || mode === 'light') {
      this.preset = mode;
    }
    this.persist();
    this.notify();
  }

  getThemeMode(): ThemeMode {
    return this.mode;
  }

  getActivePreset(): ThemePresetId {
    return this.preset;
  }

  getCustomThemes(): CustomThemes | null {
    return this.customThemes ? cloneCustomThemes(this.customThemes) : null;
  }

  getRustChartTheme(): RustChartThemePayload {
    return customThemesToRustChartTheme(this.customThemes, this.mode, this.preset);
  }

  getOverrides(): ChartThemeOverrides {
    return customThemesToOverrides(this.customThemes, this.mode, this.preset);
  }

  getSnapshot(): CustomThemeSnapshot {
    return {
      mode: this.mode,
      preset: this.preset,
      customThemes: this.getCustomThemes(),
      rustTheme: this.getRustChartTheme(),
      overrides: this.getOverrides(),
    };
  }

  subscribe(listener: CustomThemeChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((listener) => listener(snapshot));
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      const payload: PersistedThemeState = {
        mode: this.mode,
        preset: this.preset,
        customThemes: this.customThemes,
      };
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota or privacy-mode storage failures
    }
  }

  private loadFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedThemeState>;
      if (parsed.mode === 'dark' || parsed.mode === 'light') {
        this.mode = parsed.mode;
      }
      if (parsed.preset === 'dark' || parsed.preset === 'light' || parsed.preset === 'high-contrast') {
        this.preset = parsed.preset;
      } else {
        this.preset = this.mode;
      }
      if (parsed.customThemes !== null && parsed.customThemes !== undefined) {
        const validation = validateCustomThemes(parsed.customThemes);
        this.customThemes = validation.valid ? cloneCustomThemes(parsed.customThemes) : null;
      }
    } catch {
      this.customThemes = null;
    }
  }
}

export function createCustomThemesApi(options?: CustomThemesManagerOptions): CustomThemesManager {
  return new CustomThemesManager(options);
}

export const customThemesManager = new CustomThemesManager();
