/**
 * Harmonic Pattern Scanner (DEMO04)
 *
 * Clean TypeScript port of TradingView `harmonic-pattern-detector.js`
 * supporting swing-pivot detection and all 6 harmonic patterns:
 * Gartley, Bat, Butterfly, Crab, Shark, Cypher.
 *
 * Outputs X/A/B/C/D `(timeSec, price)` anchors ready to render directly via `xabcd_pattern`.
 */

export type HarmonicPatternType =
  | 'gartley'
  | 'butterfly'
  | 'bat'
  | 'crab'
  | 'shark'
  | 'cypher';

export type HarmonicDirection = 'bullish' | 'bearish';

export interface HarmonicBar {
  /** Unix timestamp in seconds */
  time: number;
  open?: number;
  high: number;
  low: number;
  close?: number;
  volume?: number;
}

export interface SwingPoint {
  index: number;
  /** Unix timestamp in seconds */
  timeSec: number;
  /** Alias of timeSec for compatibility with TradingView bar objects */
  time: number;
  price: number;
  type: 'high' | 'low';
  bar: HarmonicBar;
}

export interface XabcdAnchor {
  timeSec: number;
  price: number;
}

export interface HarmonicRatioTargets {
  AB_XA: readonly [number] | readonly [number, number];
  BC_AB: readonly [number] | readonly [number, number];
  CD_BC: readonly [number] | readonly [number, number];
  AD_XA: readonly [number] | readonly [number, number];
}

export interface HarmonicPatternDefinition {
  type: HarmonicPatternType;
  name: string;
  description: string;
  ratios: HarmonicRatioTargets;
  color: string;
  priority: number;
}

export interface HarmonicRatios {
  AB_XA: number;
  BC_AB: number;
  CD_BC: number;
  AD_XA: number;
}

export interface HarmonicRatioValidation {
  isValid: boolean;
  ratios: HarmonicRatios;
  validations: {
    validAB: boolean;
    validBC: boolean;
    validCD: boolean;
    validAD: boolean;
  };
}

export interface PotentialReversalZone {
  entry: number;
  low: number;
  high: number;
  stopLoss: number;
  target1: number;
  target2: number;
}

export interface DetectedHarmonicPattern {
  type: HarmonicPatternType;
  name: string;
  description: string;
  direction: HarmonicDirection;
  color: string;
  priority: number;
  points: [SwingPoint, SwingPoint, SwingPoint, SwingPoint, SwingPoint];
  /** X, A, B, C, D anchors ready to render via `xabcd_pattern` */
  anchors: [XabcdAnchor, XabcdAnchor, XabcdAnchor, XabcdAnchor, XabcdAnchor];
  ratios: HarmonicRatios;
  confidence: number;
  prz: PotentialReversalZone;
  timestamp: number;
}

export interface XabcdDrawingSpec {
  tool: 'xabcd_pattern';
  patternType: HarmonicPatternType;
  label: string;
  direction: HarmonicDirection;
  color: string;
  points: [XabcdAnchor, XabcdAnchor, XabcdAnchor, XabcdAnchor, XabcdAnchor];
  confidence: number;
  prz: PotentialReversalZone;
}

export interface HarmonicScanSummary {
  total: number;
  byType: Partial<Record<HarmonicPatternType, number>>;
  byDirection: {
    bullish: number;
    bearish: number;
  };
  avgConfidence: number;
}

export interface HarmonicScanOptions {
  /** Fibonacci ratio tolerance (default: 0.05 = 5%) */
  tolerance?: number;
  /** Bars on each side required to confirm a swing pivot (default: 5) */
  minSwingSize?: number;
  /** Minimum confidence score 0-100 to include in results (default: 70) */
  minConfidence?: number;
  /** Restrict scan to specific pattern types (default: all 6) */
  patternTypes?: readonly HarmonicPatternType[];
}

export interface HarmonicScanResult {
  swings: SwingPoint[];
  patterns: DetectedHarmonicPattern[];
  summary: HarmonicScanSummary;
}

export const HARMONIC_FIB_RATIOS = {
  0.236: 0.236,
  0.382: 0.382,
  0.5: 0.5,
  0.618: 0.618,
  0.786: 0.786,
  0.886: 0.886,
  1.0: 1.0,
  1.13: 1.13,
  1.272: 1.272,
  1.414: 1.414,
  1.618: 1.618,
  2.0: 2.0,
  2.236: 2.236,
  2.618: 2.618,
  3.618: 3.618,
} as const;

export const HARMONIC_PATTERN_DEFINITIONS: Record<
  HarmonicPatternType,
  HarmonicPatternDefinition
> = {
  gartley: {
    type: 'gartley',
    name: 'Gartley',
    description: 'Classic 5-point harmonic pattern',
    ratios: {
      AB_XA: [0.618],
      BC_AB: [0.382, 0.886],
      CD_BC: [1.272, 1.618],
      AD_XA: [0.786],
    },
    color: '#FF6B6B',
    priority: 1,
  },
  butterfly: {
    type: 'butterfly',
    name: 'Butterfly',
    description: 'Extended harmonic pattern with 127%-161.8% extension',
    ratios: {
      AB_XA: [0.786],
      BC_AB: [0.382, 0.886],
      CD_BC: [1.618, 2.618],
      AD_XA: [1.272, 1.618],
    },
    color: '#4ECDC4',
    priority: 2,
  },
  bat: {
    type: 'bat',
    name: 'Bat',
    description: 'Conservative pattern with 88.6% retracement',
    ratios: {
      AB_XA: [0.382, 0.5],
      BC_AB: [0.382, 0.886],
      CD_BC: [1.618, 2.618],
      AD_XA: [0.886],
    },
    color: '#45B7D1',
    priority: 3,
  },
  crab: {
    type: 'crab',
    name: 'Crab',
    description: 'Extreme extension pattern with 161.8% target',
    ratios: {
      AB_XA: [0.382, 0.618],
      BC_AB: [0.382, 0.886],
      CD_BC: [2.236, 3.618],
      AD_XA: [1.618],
    },
    color: '#96CEB4',
    priority: 4,
  },
  shark: {
    type: 'shark',
    name: 'Shark',
    description: 'Alternative pattern with 88.6%-113% completion',
    ratios: {
      AB_XA: [0.382, 0.618],
      BC_AB: [1.13, 1.618],
      CD_BC: [1.618, 2.236],
      AD_XA: [0.886, 1.13],
    },
    color: '#FFEAA7',
    priority: 5,
  },
  cypher: {
    type: 'cypher',
    name: 'Cypher',
    description: "Scott Carney's Cypher pattern",
    ratios: {
      AB_XA: [0.382, 0.618],
      BC_AB: [1.13, 1.414],
      CD_BC: [1.272, 1.618],
      AD_XA: [0.786],
    },
    color: '#DDA0DD',
    priority: 6,
  },
};

const ALL_PATTERN_TYPES: readonly HarmonicPatternType[] = [
  'gartley',
  'butterfly',
  'bat',
  'crab',
  'shark',
  'cypher',
];

export class HarmonicPatternScanner {
  public tolerance: number;
  public minSwingSize: number;
  public minConfidence: number;
  public readonly patternDefinitions = HARMONIC_PATTERN_DEFINITIONS;

  constructor(options: HarmonicScanOptions = {}) {
    this.tolerance = options.tolerance ?? 0.05;
    this.minSwingSize = options.minSwingSize ?? 5;
    this.minConfidence = options.minConfidence ?? 70;
  }

  /**
   * Calculate Fibonacci ratio between three price points: |p3 - p2| / |p2 - p1|.
   */
  public calculateFibRatio(
    point1: number,
    point2: number,
    point3: number,
  ): number {
    const move1 = Math.abs(point2 - point1);
    const move2 = Math.abs(point3 - point2);
    return move1 === 0 ? 0 : move2 / move1;
  }

  /**
   * Check whether an actual ratio satisfies a target ratio or [min, max] range within tolerance.
   */
  public isValidRatio(
    actualRatio: number,
    targetRatios: readonly [number] | readonly [number, number],
    customTolerance?: number,
  ): boolean {
    const tol = customTolerance ?? this.tolerance;
    if (targetRatios.length === 2) {
      const [minTarget, maxTarget] = targetRatios;
      return actualRatio >= minTarget - tol && actualRatio <= maxTarget + tol;
    }
    return Math.abs(actualRatio - targetRatios[0]) <= tol;
  }

  /**
   * Detect swing high/low pivot points across OHLC bars.
   */
  public detectSwingPoints(
    bars: readonly HarmonicBar[],
    minSwingSize?: number,
  ): SwingPoint[] {
    const swingSize = minSwingSize ?? this.minSwingSize;
    const swings: SwingPoint[] = [];

    if (swingSize < 1 || bars.length < swingSize * 2 + 1) {
      return swings;
    }

    for (let i = swingSize; i < bars.length - swingSize; i++) {
      const currentHigh = bars[i].high;
      const currentLow = bars[i].low;

      let isSwingHigh = true;
      let isSwingLow = true;

      for (let j = i - swingSize; j <= i + swingSize; j++) {
        if (j !== i) {
          if (bars[j].high >= currentHigh) isSwingHigh = false;
          if (bars[j].low <= currentLow) isSwingLow = false;
        }
      }

      if (isSwingHigh && !isSwingLow) {
        swings.push({
          index: i,
          timeSec: bars[i].time,
          time: bars[i].time,
          price: currentHigh,
          type: 'high',
          bar: bars[i],
        });
      } else if (isSwingLow && !isSwingHigh) {
        swings.push({
          index: i,
          timeSec: bars[i].time,
          time: bars[i].time,
          price: currentLow,
          type: 'low',
          bar: bars[i],
        });
      }
    }

    return swings.sort((a, b) => a.timeSec - b.timeSec);
  }

  /**
   * Validate whether 5 swing points satisfy a pattern's Fibonacci ratio constraints.
   */
  public validateHarmonicPattern(
    X: SwingPoint,
    A: SwingPoint,
    B: SwingPoint,
    C: SwingPoint,
    D: SwingPoint,
    patternDef: HarmonicPatternDefinition,
    customTolerance?: number,
  ): HarmonicRatioValidation {
    const AB_XA = this.calculateFibRatio(X.price, A.price, B.price);
    const BC_AB = this.calculateFibRatio(A.price, B.price, C.price);
    const CD_BC = this.calculateFibRatio(B.price, C.price, D.price);
    const AD_XA = this.calculateFibRatio(X.price, A.price, D.price);

    const { ratios } = patternDef;
    const validAB = this.isValidRatio(AB_XA, ratios.AB_XA, customTolerance);
    const validBC = this.isValidRatio(BC_AB, ratios.BC_AB, customTolerance);
    const validCD = this.isValidRatio(CD_BC, ratios.CD_BC, customTolerance);
    const validAD = this.isValidRatio(AD_XA, ratios.AD_XA, customTolerance);

    return {
      isValid: validAB && validBC && validCD && validAD,
      ratios: { AB_XA, BC_AB, CD_BC, AD_XA },
      validations: { validAB, validBC, validCD, validAD },
    };
  }

  /**
   * Check whether 5 swing points strictly alternate high/low (X=B=D != A=C).
   */
  public isValidSwingSequence(
    X: SwingPoint,
    A: SwingPoint,
    B: SwingPoint,
    C: SwingPoint,
    D: SwingPoint,
  ): boolean {
    return (
      X.type === B.type &&
      X.type === D.type &&
      A.type === C.type &&
      A.type !== X.type
    );
  }

  /**
   * Determine whether a pattern is bullish (X=low, A=high) or bearish (X=high, A=low).
   */
  public getPatternDirection(X: SwingPoint, A: SwingPoint): HarmonicDirection {
    return X.type === 'low' && A.type === 'high' ? 'bullish' : 'bearish';
  }

  /**
   * Calculate pattern confidence (0-100) based on closeness to ideal Fibonacci ratios.
   */
  public calculatePatternConfidence(
    actualRatios: HarmonicRatios,
    patternDef: HarmonicPatternDefinition,
    customTolerance?: number,
  ): number {
    const tol = customTolerance ?? this.tolerance;
    const keys: (keyof HarmonicRatios)[] = ['AB_XA', 'BC_AB', 'CD_BC', 'AD_XA'];
    let totalScore = 0;

    for (const key of keys) {
      const actual = actualRatios[key];
      const target = patternDef.ratios[key];

      let score: number;
      if (target.length === 2) {
        const [minT, maxT] = target;
        if (actual >= minT && actual <= maxT) {
          score = 1;
        } else {
          const bound = actual < minT ? minT : maxT;
          const deviation = Math.abs(actual - bound) / bound;
          score = tol > 0 ? Math.max(0, 1 - deviation / tol) : 0;
        }
      } else {
        const t = target[0];
        const deviation = Math.abs(actual - t) / t;
        score = tol > 0 ? Math.max(0, 1 - deviation / tol) : actual === t ? 1 : 0;
      }

      totalScore += score;
    }

    return (totalScore / keys.length) * 100;
  }

  /**
   * Compute Potential Reversal Zone (PRZ) around point D.
   */
  public getReversalZones(
    points: readonly [SwingPoint, SwingPoint, SwingPoint, SwingPoint, SwingPoint],
    direction: HarmonicDirection,
  ): PotentialReversalZone {
    const X = points[0];
    const A = points[1];
    const D = points[4];
    const priceRange = Math.abs(A.price - X.price) * 0.1;
    const przHalfBand = priceRange * 0.25;

    return {
      entry: D.price,
      low: D.price - przHalfBand,
      high: D.price + przHalfBand,
      stopLoss:
        direction === 'bullish' ? D.price - priceRange : D.price + priceRange,
      target1:
        direction === 'bullish' ? D.price + priceRange : D.price - priceRange,
      target2:
        direction === 'bullish'
          ? D.price + priceRange * 2
          : D.price - priceRange * 2,
    };
  }

  /**
   * Find all harmonic patterns of a specific type from detected swing points.
   */
  public findHarmonicPatterns(
    swings: readonly SwingPoint[],
    patternType: HarmonicPatternType,
    options: Pick<HarmonicScanOptions, 'tolerance' | 'minConfidence'> = {},
  ): DetectedHarmonicPattern[] {
    const patternDef = this.patternDefinitions[patternType];
    if (!patternDef || swings.length < 5) {
      return [];
    }

    const patterns: DetectedHarmonicPattern[] = [];

    for (let i = 0; i <= swings.length - 5; i++) {
      for (let j = i + 1; j <= swings.length - 4; j++) {
        for (let k = j + 1; k <= swings.length - 3; k++) {
          for (let l = k + 1; l <= swings.length - 2; l++) {
            for (let m = l + 1; m < swings.length; m++) {
              const X = swings[i];
              const A = swings[j];
              const B = swings[k];
              const C = swings[l];
              const D = swings[m];

              if (!this.isValidSwingSequence(X, A, B, C, D)) continue;

              const validation = this.validateHarmonicPattern(
                X,
                A,
                B,
                C,
                D,
                patternDef,
                options.tolerance,
              );

              if (validation.isValid) {
                const points: [
                  SwingPoint,
                  SwingPoint,
                  SwingPoint,
                  SwingPoint,
                  SwingPoint,
                ] = [X, A, B, C, D];
                const direction = this.getPatternDirection(X, A);
                const confidence = this.calculatePatternConfidence(
                  validation.ratios,
                  patternDef,
                  options.tolerance,
                );
                const anchors: [
                  XabcdAnchor,
                  XabcdAnchor,
                  XabcdAnchor,
                  XabcdAnchor,
                  XabcdAnchor,
                ] = [
                  { timeSec: X.timeSec, price: X.price },
                  { timeSec: A.timeSec, price: A.price },
                  { timeSec: B.timeSec, price: B.price },
                  { timeSec: C.timeSec, price: C.price },
                  { timeSec: D.timeSec, price: D.price },
                ];

                patterns.push({
                  type: patternType,
                  name: patternDef.name,
                  description: patternDef.description,
                  direction,
                  color: patternDef.color,
                  priority: patternDef.priority,
                  points,
                  anchors,
                  ratios: validation.ratios,
                  confidence,
                  prz: this.getReversalZones(points, direction),
                  timestamp: Date.now(),
                });
              }
            }
          }
        }
      }
    }

    return this.filterAndSortPatterns(patterns, options.minConfidence);
  }

  /**
   * Filter patterns below minimum confidence and sort highest confidence first.
   */
  public filterAndSortPatterns(
    patterns: readonly DetectedHarmonicPattern[],
    minConfidence?: number,
  ): DetectedHarmonicPattern[] {
    const threshold = minConfidence ?? this.minConfidence;
    return patterns
      .filter((p) => p.confidence >= threshold)
      .sort((a, b) => b.confidence - a.confidence || a.priority - b.priority);
  }

  /**
   * Scan bars for all configured harmonic pattern types.
   */
  public scanAllPatterns(
    bars: readonly HarmonicBar[],
    options: HarmonicScanOptions = {},
  ): HarmonicScanResult {
    const swings = this.detectSwingPoints(bars, options.minSwingSize);
    const types = options.patternTypes ?? ALL_PATTERN_TYPES;
    const allPatterns: DetectedHarmonicPattern[] = [];

    for (const patternType of types) {
      const found = this.findHarmonicPatterns(swings, patternType, {
        tolerance: options.tolerance,
        minConfidence: options.minConfidence,
      });
      allPatterns.push(...found);
    }

    const sorted = this.filterAndSortPatterns(
      allPatterns,
      options.minConfidence,
    );

    return {
      swings,
      patterns: sorted,
      summary: this.generatePatternSummary(sorted),
    };
  }

  /**
   * Generate summary statistics for detected patterns.
   */
  public generatePatternSummary(
    patterns: readonly DetectedHarmonicPattern[],
  ): HarmonicScanSummary {
    const summary: HarmonicScanSummary = {
      total: patterns.length,
      byType: {},
      byDirection: { bullish: 0, bearish: 0 },
      avgConfidence: 0,
    };

    for (const pattern of patterns) {
      summary.byType[pattern.type] = (summary.byType[pattern.type] ?? 0) + 1;
      summary.byDirection[pattern.direction]++;
      summary.avgConfidence += pattern.confidence;
    }

    if (patterns.length > 0) {
      summary.avgConfidence /= patterns.length;
    }

    return summary;
  }
}

/**
 * Convert a detected harmonic pattern into a ready-to-render `xabcd_pattern` drawing spec.
 */
export function toXabcdDrawingSpec(
  pattern: DetectedHarmonicPattern,
): XabcdDrawingSpec {
  const dirLabel = pattern.direction === 'bullish' ? 'Bullish' : 'Bearish';
  return {
    tool: 'xabcd_pattern',
    patternType: pattern.type,
    label: `${dirLabel} ${pattern.name} (${Math.round(pattern.confidence)}%)`,
    direction: pattern.direction,
    color: pattern.color,
    points: pattern.anchors,
    confidence: pattern.confidence,
    prz: pattern.prz,
  };
}

/**
 * Convenience helper to scan OHLC bars for harmonic patterns in one call.
 */
export function scanHarmonicPatterns(
  bars: readonly HarmonicBar[],
  options: HarmonicScanOptions = {},
): HarmonicScanResult {
  const scanner = new HarmonicPatternScanner(options);
  return scanner.scanAllPatterns(bars, options);
}
