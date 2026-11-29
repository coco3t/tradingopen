/**
 * TradingOpen Pine Script Main Engine Facade
 * Unifies lexing, parsing, semantic analysis, Charting Library compilation, and runtime execution.
 */

import { compileWithPineTS, executeWithPineTS } from './pinets-adapter';
import {
  Bar,
  CompiledPineProgram,
  PineExecutionResult,
  PineStyleOverrides,
  PineCompilationResult,
  PineRuntimeOptions,
} from './types';
import { PINE_TEMPLATES, PineTemplate } from './templates';

export type { PineCompilationResult, PineRuntimeOptions };

interface CacheEntry {
  compiled: CompiledPineProgram;
}

const MAX_CACHE_SIZE = 128;
const compileCache = new Map<string, CacheEntry>();

export class PineEngine {
  /**
   * Compiles Pine Script source code using LuxAlgo/PineTS transpiler & metadata scanner,
   * compiles Charting Library v29 StudyMetaInfo, and computes metainfoHash.
   * Employs internal LRU compilation cache.
   */
  public static compile(source: string, overrides?: PineStyleOverrides): CompiledPineProgram {
    const cacheKey = `${source}:::${JSON.stringify(overrides || {})}`;

    if (compileCache.has(cacheKey)) {
      const entry = compileCache.get(cacheKey)!;
      // Refresh LRU order
      compileCache.delete(cacheKey);
      compileCache.set(cacheKey, entry);
      return { ...entry.compiled };
    }

    const compiled = compileWithPineTS(source, overrides);

    if (compileCache.size >= MAX_CACHE_SIZE) {
      const oldestKey = compileCache.keys().next().value;
      if (oldestKey) compileCache.delete(oldestKey);
    }
    compileCache.set(cacheKey, { compiled });

    return { ...compiled };
  }

  /**
   * Executes a pre-compiled Pine program on historical bars using LuxAlgo/PineTS runtime.
   */
  public static async executeCompiled(
    compiled: PineCompilationResult,
    bars: Bar[],
    options: PineRuntimeOptions = {}
  ): Promise<PineExecutionResult> {
    return executeWithPineTS(compiled, bars, options);
  }

  /**
   * Compiles and executes Pine Script on historical bars using LuxAlgo/PineTS runtime.
   * Reuses compilation cache when source code is unchanged.
   */
  public static async execute(
    source: string,
    bars: Bar[],
    options: PineRuntimeOptions = {}
  ): Promise<PineExecutionResult> {
    const compiled = PineEngine.compile(source, options.styleOverrides);
    return PineEngine.executeCompiled(compiled, bars, options);
  }

  /**
   * Clears the compilation cache.
   */
  public static clearCache(): void {
    compileCache.clear();
  }

  /**
   * Returns current cache size.
   */
  public static getCacheSize(): number {
    return compileCache.size;
  }

  /**
   * Returns all standard built-in Pine templates.
   */
  public static getTemplates(): PineTemplate[] {
    return PINE_TEMPLATES;
  }

  /**
   * Retrieves a built-in Pine template by ID.
   */
  public static getTemplateById(id: string): PineTemplate | undefined {
    return PINE_TEMPLATES.find((t) => t.id === id);
  }
}

/**
 * Top-level export of executeCompiled for direct import
 */
export async function executeCompiled(
  compiled: PineCompilationResult,
  bars: Bar[],
  options?: PineRuntimeOptions
): Promise<PineExecutionResult> {
  return PineEngine.executeCompiled(compiled, bars, options);
}
