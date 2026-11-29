/**
 * TradingOpen Pine Script Strategy Broker Emulator
 * Simulates trade execution, position management, stops, limits, trailing stops,
 * slippage, commissions, equity curve, and generates comprehensive StrategyReport.
 */

import {
  Bar,
  StrategyTrade,
  StrategyEquityPoint,
  StrategyMetrics,
  StrategyReport,
} from './types';

export interface BrokerOptions {
  initialCapital?: number;
  currency?: string;
  defaultQtyType?: 'cash' | 'contracts' | 'percent_of_equity';
  defaultQtyValue?: number;
  commissionType?: 'percent' | 'cash_per_order' | 'cash_per_contract';
  commissionValue?: number; // e.g. 0.001 for 0.1% or 1 for $1
  slippage?: number; // in price units
  pyramiding?: number;
}

export interface OrderRequest {
  id: string;
  direction: 'long' | 'short';
  qty?: number;
  limit?: number;
  stop?: number;
  comment?: string;
}

export interface ExitOrderRequest {
  id: string;
  fromEntry?: string;
  qty?: number;
  profit?: number; // ticks or points
  limit?: number;
  loss?: number;
  stop?: number;
  trailPoints?: number;
  trailOffset?: number;
  trailPrice?: number;
  comment?: string;
  trailActive?: boolean;
  trailPeak?: number;
  trailStopPrice?: number;
}

export class StrategyBroker {
  public initialCapital: number;
  public currency: string;
  public defaultQtyType: 'cash' | 'contracts' | 'percent_of_equity';
  public defaultQtyValue: number;
  public commissionType: 'percent' | 'cash_per_order' | 'cash_per_contract';
  public commissionValue: number;
  public slippage: number;
  public pyramiding: number;

  public currentCash: number;
  public currentEquity: number;
  public peakEquity: number;
  public maxDrawdown: number = 0;
  public maxDrawdownPercent: number = 0;

  public openPositions: StrategyTrade[] = [];
  public closedTrades: StrategyTrade[] = [];
  public equityCurve: StrategyEquityPoint[] = [];

  private pendingEntries: OrderRequest[] = [];
  private pendingExits: ExitOrderRequest[] = [];
  private tradeCounter = 0;

  constructor(options: BrokerOptions = {}) {
    this.initialCapital = options.initialCapital ?? 100000;
    this.currency = options.currency ?? 'USDT';
    this.defaultQtyType = options.defaultQtyType ?? 'cash';
    this.defaultQtyValue = options.defaultQtyValue ?? 10000;
    this.commissionType = options.commissionType ?? 'percent';
    this.commissionValue = options.commissionValue ?? 0.0004; // 0.04% default taker fee
    this.slippage = options.slippage ?? 0;
    this.pyramiding = options.pyramiding ?? 1;

    this.currentCash = this.initialCapital;
    this.currentEquity = this.initialCapital;
    this.peakEquity = this.initialCapital;
  }

  // --- Pine Strategy Methods ---

  public entry(
    id: string,
    direction: 'long' | 'short',
    qty?: number,
    limit?: number,
    stop?: number,
    comment?: string
  ): void {
    this.pendingEntries.push({ id, direction, qty, limit, stop, comment });
  }

  public close(id: string, comment?: string, qty?: number): void {
    this.pendingExits.push({ id: `close_${id}`, fromEntry: id, qty, comment });
  }

  public close_all(comment?: string): void {
    this.pendingExits.push({ id: `close_all`, comment });
  }

  public exit(
    id: string,
    fromEntry?: string,
    qty?: number,
    profit?: number,
    limit?: number,
    loss?: number,
    stop?: number,
    trailPoints?: number,
    trailOffset?: number,
    comment?: string,
    trailPrice?: number
  ): void {
    const existingIdx = this.pendingExits.findIndex((e) => e.id === id);
    const req: ExitOrderRequest = {
      id,
      fromEntry,
      qty,
      profit,
      limit,
      loss,
      stop,
      trailPoints,
      trailOffset,
      trailPrice,
      comment,
    };
    if (existingIdx !== -1) {
      req.trailActive = this.pendingExits[existingIdx].trailActive;
      req.trailPeak = this.pendingExits[existingIdx].trailPeak;
      req.trailStopPrice = this.pendingExits[existingIdx].trailStopPrice;
      this.pendingExits[existingIdx] = req;
    } else {
      this.pendingExits.push(req);
    }
  }

  // --- Bar Execution Step ---

  public onBar(bar: Bar, barIndex: number): void {
    // 1. Process Pending Exits first
    this.processPendingExits(bar, barIndex);

    // 2. Process Pending Entries
    this.processPendingEntries(bar, barIndex);

    // 3. Update Mark-to-Market Equity
    this.updateEquity(bar, barIndex);
  }

  private processPendingExits(bar: Bar, barIndex: number): void {
    const remainingExits: ExitOrderRequest[] = [];

    for (const exit of this.pendingExits) {
      if (this.openPositions.length === 0) continue;

      if (exit.id === 'close_all') {
        while (this.openPositions.length > 0) {
          const pos = this.openPositions.shift()!;
          this.executeExit(pos, bar.close, bar, barIndex, exit.comment || 'Close All');
        }
        continue;
      }

      // Find target position(s)
      const targets = exit.fromEntry
        ? this.openPositions.filter((p) => p.entryId === exit.fromEntry)
        : [...this.openPositions];

      if (targets.length === 0) {
        continue;
      }

      let orderFilled = false;

      for (const pos of targets) {
        let exitPrice: number | null = null;
        let reason = exit.comment || 'Exit';

        if (pos.direction === 'long') {
          // Profit / Limit
          const targetLimit = exit.limit !== undefined ? exit.limit : exit.profit !== undefined ? pos.entryPrice + exit.profit : undefined;
          if (targetLimit !== undefined && bar.high >= targetLimit) {
            exitPrice = Math.max(bar.open, targetLimit);
            reason = 'Take Profit';
          }

          // Loss / Stop
          const targetStop = exit.stop !== undefined ? exit.stop : exit.loss !== undefined ? pos.entryPrice - exit.loss : undefined;
          if (targetStop !== undefined && bar.low <= targetStop) {
            exitPrice = Math.min(bar.open, targetStop);
            reason = 'Stop Loss';
          }

          // Trailing stop
          if (exit.trailPoints !== undefined || exit.trailPrice !== undefined) {
            const offset = exit.trailOffset ?? 0;
            const activationPrice = exit.trailPrice !== undefined
              ? exit.trailPrice
              : pos.entryPrice + (exit.trailPoints ?? 0);

            if (!exit.trailActive && bar.high >= activationPrice) {
              exit.trailActive = true;
              exit.trailPeak = bar.high;
              exit.trailStopPrice = bar.high - offset;
            } else if (exit.trailActive) {
              if (exit.trailPeak === undefined || bar.high > exit.trailPeak) {
                exit.trailPeak = bar.high;
                exit.trailStopPrice = Math.max(exit.trailStopPrice ?? 0, bar.high - offset);
              }
            }

            if (exit.trailActive && exit.trailStopPrice !== undefined && bar.low <= exit.trailStopPrice) {
              exitPrice = Math.min(bar.open, exit.trailStopPrice);
              reason = 'Trailing Stop';
            }
          }
        } else {
          // Short direction
          const targetLimit = exit.limit !== undefined ? exit.limit : exit.profit !== undefined ? pos.entryPrice - exit.profit : undefined;
          if (targetLimit !== undefined && bar.low <= targetLimit) {
            exitPrice = Math.min(bar.open, targetLimit);
            reason = 'Take Profit';
          }

          const targetStop = exit.stop !== undefined ? exit.stop : exit.loss !== undefined ? pos.entryPrice + exit.loss : undefined;
          if (targetStop !== undefined && bar.high >= targetStop) {
            exitPrice = Math.max(bar.open, targetStop);
            reason = 'Stop Loss';
          }

          // Trailing stop for short
          if (exit.trailPoints !== undefined || exit.trailPrice !== undefined) {
            const offset = exit.trailOffset ?? 0;
            const activationPrice = exit.trailPrice !== undefined
              ? exit.trailPrice
              : pos.entryPrice - (exit.trailPoints ?? 0);

            if (!exit.trailActive && bar.low <= activationPrice) {
              exit.trailActive = true;
              exit.trailPeak = bar.low;
              exit.trailStopPrice = bar.low + offset;
            } else if (exit.trailActive) {
              if (exit.trailPeak === undefined || bar.low < exit.trailPeak) {
                exit.trailPeak = bar.low;
                exit.trailStopPrice = Math.min(exit.trailStopPrice ?? Infinity, bar.low + offset);
              }
            }

            if (exit.trailActive && exit.trailStopPrice !== undefined && bar.high >= exit.trailStopPrice) {
              exitPrice = Math.max(bar.open, exit.trailStopPrice);
              reason = 'Trailing Stop';
            }
          }
        }

        // If simple close (no condition specified)
        const isConditional =
          exit.limit !== undefined ||
          exit.stop !== undefined ||
          exit.profit !== undefined ||
          exit.loss !== undefined ||
          exit.trailPoints !== undefined ||
          exit.trailPrice !== undefined;

        if (exitPrice === null && !isConditional) {
          exitPrice = bar.close;
        }

        if (exitPrice !== null) {
          const idx = this.openPositions.indexOf(pos);
          if (idx !== -1) {
            this.openPositions.splice(idx, 1);
            this.executeExit(pos, exitPrice, bar, barIndex, reason);
            orderFilled = true;
          }
        }
      }

      // If this was a conditional exit order that did not trigger, and target position still open:
      if (!orderFilled) {
        const stillOpen = exit.fromEntry
          ? this.openPositions.some((p) => p.entryId === exit.fromEntry)
          : this.openPositions.length > 0;
        if (stillOpen) {
          remainingExits.push(exit);
        }
      }
    }

    this.pendingExits = remainingExits;
  }

  private processPendingEntries(bar: Bar, barIndex: number): void {
    for (const entry of this.pendingEntries) {
      let executionPrice = bar.close;

      // Limit/Stop checks if provided
      if (entry.limit !== undefined) {
        if (entry.direction === 'long' && bar.low <= entry.limit) {
          executionPrice = Math.min(bar.open, entry.limit);
        } else if (entry.direction === 'short' && bar.high >= entry.limit) {
          executionPrice = Math.max(bar.open, entry.limit);
        } else {
          continue; // limit not reached
        }
      }

      // Apply slippage
      const fillPrice = entry.direction === 'long'
        ? executionPrice + this.slippage
        : executionPrice - this.slippage;

      // Determine size
      let qty = entry.qty;
      if (!qty || qty <= 0) {
        if (this.defaultQtyType === 'cash') {
          qty = this.defaultQtyValue / fillPrice;
        } else if (this.defaultQtyType === 'percent_of_equity') {
          qty = (this.currentEquity * (this.defaultQtyValue / 100)) / fillPrice;
        } else {
          qty = this.defaultQtyValue;
        }
      }

      // Check current position direction: if opposite, close out before opening new
      if (this.openPositions.length > 0 && this.openPositions[0].direction !== entry.direction) {
        while (this.openPositions.length > 0) {
          const pos = this.openPositions.shift()!;
          this.executeExit(pos, fillPrice, bar, barIndex, 'Reverse');
        }
      }

      // Pyramiding check
      const openInDir = this.openPositions.filter((p) => p.direction === entry.direction).length;
      if (openInDir >= this.pyramiding) {
        continue;
      }

      // Calculate entry commission
      const commission = this.calculateCommission(fillPrice, qty);
      this.currentCash -= commission;

      this.tradeCounter++;
      const trade: StrategyTrade = {
        tradeId: `trade_${this.tradeCounter}`,
        entryId: entry.id,
        entryIndex: barIndex,
        entryBarTime: bar.time,
        entryPrice: fillPrice,
        direction: entry.direction,
        size: qty,
        pnl: 0,
        pnlPercent: 0,
        commission,
        slippage: this.slippage,
        cumulativeProfit: 0,
        barsInTrade: 0,
        isOpen: true,
      };

      this.openPositions.push(trade);
    }

    this.pendingEntries = [];
  }

  private executeExit(
    pos: StrategyTrade,
    rawExitPrice: number,
    bar: Bar,
    barIndex: number,
    reason: string
  ): void {
    const exitPrice = pos.direction === 'long'
      ? rawExitPrice - this.slippage
      : rawExitPrice + this.slippage;

    const exitCommission = this.calculateCommission(exitPrice, pos.size);
    const totalCommission = pos.commission + exitCommission;

    const grossPnl = pos.direction === 'long'
      ? (exitPrice - pos.entryPrice) * pos.size
      : (pos.entryPrice - exitPrice) * pos.size;

    const netPnl = grossPnl - totalCommission;
    const pnlPercent = (netPnl / (pos.entryPrice * pos.size)) * 100;

    pos.exitId = reason;
    pos.exitIndex = barIndex;
    pos.exitBarTime = bar.time;
    pos.exitPrice = exitPrice;
    pos.pnl = netPnl;
    pos.pnlPercent = pnlPercent;
    pos.commission = totalCommission;
    pos.barsInTrade = barIndex - pos.entryIndex;
    pos.isOpen = false;

    this.currentCash += netPnl;
    this.closedTrades.push(pos);
  }

  private updateEquity(bar: Bar, barIndex: number): void {
    let unrealizedPnl = 0;
    for (const pos of this.openPositions) {
      pos.barsInTrade = barIndex - pos.entryIndex;
      const currentPrice = bar.close;
      const pnl = pos.direction === 'long'
        ? (currentPrice - pos.entryPrice) * pos.size
        : (pos.entryPrice - currentPrice) * pos.size;
      unrealizedPnl += pnl;
    }

    this.currentEquity = this.currentCash + unrealizedPnl;
    if (this.currentEquity > this.peakEquity) {
      this.peakEquity = this.currentEquity;
    }

    const drawdown = Math.max(0, this.peakEquity - this.currentEquity);
    const drawdownPercent = this.peakEquity > 0 ? (drawdown / this.peakEquity) * 100 : 0;

    if (drawdown > this.maxDrawdown) this.maxDrawdown = drawdown;
    if (drawdownPercent > this.maxDrawdownPercent) this.maxDrawdownPercent = drawdownPercent;

    this.equityCurve.push({
      time: bar.time,
      barIndex,
      equity: this.currentEquity,
      drawdown,
      drawdownPercent,
    });
  }

  private calculateCommission(price: number, size: number): number {
    if (this.commissionType === 'percent') {
      return price * size * this.commissionValue;
    } else if (this.commissionType === 'cash_per_contract') {
      return size * this.commissionValue;
    } else {
      return this.commissionValue;
    }
  }

  // --- Final Report Compilation ---

  public generateReport(): StrategyReport {
    let netProfit = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let winningTrades = 0;
    let losingTrades = 0;
    let evenTrades = 0;

    let consecutiveWins = 0;
    let maxConsecutiveWins = 0;
    let consecutiveLosses = 0;
    let maxConsecutiveLosses = 0;

    let cumProfit = 0;
    for (const t of this.closedTrades) {
      cumProfit += t.pnl;
      t.cumulativeProfit = cumProfit;
      netProfit += t.pnl;

      if (t.pnl > 0) {
        grossProfit += t.pnl;
        winningTrades++;
        consecutiveWins++;
        consecutiveLosses = 0;
        if (consecutiveWins > maxConsecutiveWins) maxConsecutiveWins = consecutiveWins;
      } else if (t.pnl < 0) {
        grossLoss += Math.abs(t.pnl);
        losingTrades++;
        consecutiveLosses++;
        consecutiveWins = 0;
        if (consecutiveLosses > maxConsecutiveLosses) maxConsecutiveLosses = consecutiveLosses;
      } else {
        evenTrades++;
      }
    }

    const totalTrades = this.closedTrades.length;
    const winRate = totalTrades > 0 ? winningTrades / totalTrades : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    const netProfitPercent = (netProfit / this.initialCapital) * 100;
    const avgTrade = totalTrades > 0 ? netProfit / totalTrades : 0;
    const avgTradePercent = totalTrades > 0 ? netProfitPercent / totalTrades : 0;
    const avgWinTrade = winningTrades > 0 ? grossProfit / winningTrades : 0;
    const avgLossTrade = losingTrades > 0 ? grossLoss / losingTrades : 0;
    const winLossRatio = avgLossTrade > 0 ? avgWinTrade / avgLossTrade : 0;

    // Calculate Sharpe & Sortino ratios from periodic equity returns
    const returns: number[] = [];
    for (let i = 1; i < this.equityCurve.length; i++) {
      const prev = this.equityCurve[i - 1].equity;
      const curr = this.equityCurve[i].equity;
      returns.push(prev > 0 ? (curr - prev) / prev : 0);
    }

    const meanReturn = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
    let variance = 0;
    let downsideVariance = 0;

    for (const r of returns) {
      variance += (r - meanReturn) * (r - meanReturn);
      if (r < 0) {
        downsideVariance += r * r;
      }
    }

    variance = returns.length > 1 ? variance / returns.length : 0;
    downsideVariance = returns.length > 1 ? downsideVariance / returns.length : 0;

    const stdDev = Math.sqrt(variance);
    const downsideStdDev = Math.sqrt(downsideVariance);

    const annualFactor = Math.sqrt(252);
    const sharpeRatio = stdDev > 0 ? (meanReturn / stdDev) * annualFactor : 0;
    const sortinoRatio = downsideStdDev > 0 ? (meanReturn / downsideStdDev) * annualFactor : 0;
    const calmarRatio = this.maxDrawdownPercent > 0 ? netProfitPercent / this.maxDrawdownPercent : 0;

    const metrics: StrategyMetrics = {
      netProfit,
      netProfitPercent,
      grossProfit,
      grossLoss,
      profitFactor,
      maxDrawdown: this.maxDrawdown,
      maxDrawdownPercent: this.maxDrawdownPercent,
      totalTrades,
      winningTrades,
      losingTrades,
      evenTrades,
      winRate,
      avgTrade,
      avgTradePercent,
      avgWinTrade,
      avgLossTrade,
      winLossRatio,
      sharpeRatio: Number.isNaN(sharpeRatio) ? 0 : sharpeRatio,
      sortinoRatio: Number.isNaN(sortinoRatio) ? 0 : sortinoRatio,
      calmarRatio: Number.isNaN(calmarRatio) ? 0 : calmarRatio,
      maxConsecutiveWins,
      maxConsecutiveLosses,
      equityCurve: this.equityCurve,
    };

    return {
      trades: this.closedTrades,
      metrics,
      initialCapital: this.initialCapital,
      currency: this.currency,
      commission: this.commissionValue,
      commissionType: this.commissionType,
      slippage: this.slippage,
      pyramiding: this.pyramiding,
      defaultQty: this.defaultQtyValue,
      defaultQtyType: this.defaultQtyType === 'contracts' ? 'fixed' : this.defaultQtyType,
    };
  }
}
