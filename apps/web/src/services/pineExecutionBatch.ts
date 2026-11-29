import { PineEngine, PineExecutionSession, type Bar, type PineCompilationResult, type PineExecutionResult, type PineStyleOverrides, type PineSymbolInfo, type PineMarketRequest, type PineMarketDependency } from '@tradingopen/pine-engine';
import type { ExchangeId } from '@tradingopen/shared';
import { loadPineMarketBars } from './pineMarketData';

export type PineExecutionMode = 'legacy' | 'full' | 'incremental';

export interface PineChartContext {
  generation: number;
  symbol: string;
  exchange?: ExchangeId;
  timeframe: string;
  endTime?: number;
  replayEpoch?: number;
  externalMarket?: boolean;
  symbolInfo?: PineSymbolInfo;
}

export interface PineStudyRequest {
  id: string;
  code: string;
  inputs: Record<string, unknown>;
  styles: PineStyleOverrides;
  baseBatch?: number;
}

export type PineBarUpdate = { bars: Bar[]; from?: undefined } | { bars: Bar[]; from: number };

export interface PineBatchRequest {
  id: number;
  mode: PineExecutionMode;
  context: PineChartContext;
  update: PineBarUpdate;
  studies: PineStudyRequest[];
  activeIds: string[];
}

type PineCompileInfo = Pick<PineCompilationResult, 'diagnostics' | 'version' | 'overlay' | 'inputs' | 'plots' | 'hlines' | 'fills'> & {
  title: string;
};

export interface PineStudyResult {
  id: string;
  compiled?: PineCompileInfo;
  inputs?: Record<string, unknown>;
  result?: PineExecutionResult;
  tailFrom?: number;
  /** Tentative full-execution discoveries. The chart owner must validate and
   * commit them with this study result; absence means no replacement is safe. */
  secondaryDependencies?: PineMarketDependency[];
  error?: string;
}

export interface PineBatchResponse {
  id: number;
  studies: PineStudyResult[];
  duration: number;
}

type PreparedStudy = {
  key: string;
  compiled: PineCompileInfo;
  inputs?: Record<string, unknown>;
  session?: PineExecutionSession;
  lastBatch?: number;
  collectingDependencies?: Map<string, PineMarketDependency>;
};

export class PineBatchExecutor {
  constructor(private readonly externalLoadBars?: (request: PineMarketRequest) => Promise<Bar[]>) {}
  private context?: string;
  private mode?: PineExecutionMode;
  private bars: Bar[] = [];
  private previousBatch?: number;
  private studies = new Map<string, PreparedStudy>();

  async run(request: PineBatchRequest): Promise<PineBatchResponse> {
    const started = performance.now();
    const context = JSON.stringify(request.context);
    if (this.context !== context || this.mode !== request.mode) {
      this.context = context;
      this.mode = request.mode;
      this.studies.clear();
      this.bars = [];
      this.previousBatch = undefined;
    }
    const previousBatch = this.previousBatch;
    this.previousBatch = undefined;
    const { update } = request;
    if (update.from === undefined) {
      this.bars = update.bars.slice();
    } else {
      if (update.from !== this.bars.length - 1 || this.bars[update.from]?.time !== update.bars[0]?.time) {
        throw new Error('Pine Worker requires a fresh candle snapshot.');
      }
      this.bars.splice(update.from, this.bars.length - update.from, ...update.bars);
    }
    const active = new Set(request.activeIds);
    for (const id of this.studies.keys()) {
      if (!active.has(id)) this.studies.delete(id);
    }

    const studies: PineStudyResult[] = [];
    for (const study of request.studies) {
      try {
        const prepared = this.prepare(study, request);
        if (!prepared.session) {
          studies.push({ id: study.id, compiled: prepared.compiled });
          continue;
        }
        const changedFrom = study.baseBatch !== undefined && study.baseBatch === prepared.lastBatch &&
          study.baseBatch === previousBatch ? update.from : undefined;
        prepared.lastBatch = undefined;
        const dependencies = new Map<string, PineMarketDependency>();
        prepared.collectingDependencies = dependencies;
        let result: Awaited<ReturnType<PineExecutionSession['run']>>;
        try {
          result = await prepared.session.run(this.bars, changedFrom);
        } finally {
          prepared.collectingDependencies = undefined;
        }
        prepared.lastBatch = request.id;
        // A tail can observe only part of a study. Even if it falls back to a
        // full run, earlier partial accesses may have entered this collection.
        const secondaryDependencies = changedFrom === undefined && result.tailFrom === undefined
          ? [...dependencies.values()] : undefined;
        studies.push({ id: study.id, compiled: prepared.compiled, inputs: prepared.inputs, ...result, secondaryDependencies });
      } catch (error) {
        this.studies.delete(study.id);
        studies.push({ id: study.id, error: error instanceof Error ? error.message : String(error) });
      }
    }

    this.previousBatch = request.id;
    return { id: request.id, studies, duration: performance.now() - started };
  }

  private prepare(study: PineStudyRequest, request: PineBatchRequest): PreparedStudy {
    const key = JSON.stringify([study.code, study.inputs, study.styles]);
    const cached = this.studies.get(study.id);
    if (cached?.key === key) return cached;

    const program = PineEngine.compile(study.code, study.styles);
    const { diagnostics, inputs, plots, hlines, fills, version, overlay } = program;
    const compiled = { title: program.metaInfo.description, diagnostics, inputs, plots, hlines, fills, version, overlay };
    const prepared: PreparedStudy = { key, compiled };
    if (!diagnostics.some(diagnostic => diagnostic.severity === 'error')) {
      prepared.inputs = Object.fromEntries(inputs.map(input => [
        input.id,
        Object.hasOwn(study.inputs, input.id) ? study.inputs[input.id] : input.default,
      ]));
      prepared.session = new PineExecutionSession(program, {
        ...request.context,
        inputs: prepared.inputs,
        styleOverrides: study.styles,
        onSecondaryDependency: dependency => {
          const key = JSON.stringify([dependency.exchange, dependency.symbol, dependency.timeframe]);
          prepared.collectingDependencies?.set(key, dependency);
        },
        externalLoadBars: request.context.externalMarket ? this.externalLoadBars : undefined,
        loadBars: request.context.externalMarket ? undefined : loadPineMarketBars,
      }, request.mode === 'incremental');
    }
    this.studies.set(study.id, prepared);
    return prepared;
  }
}
