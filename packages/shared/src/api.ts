/**
 * API Data Transfer Objects (DTOs) & Models
 */

import type { ExchangeId, ResolutionString } from './market.js';
import type { PineDiagnostic } from './pine.js';

/**
 * ============================================================================
 * Auth & User DTOs
 * ============================================================================
 */
export type UserRole = 'user' | 'admin';

export interface User {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  avatarUrl?: string;
  bio?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterRequestDto {
  email: string;
  username: string;
  password: string;
}

export interface LoginRequestDto {
  emailOrUsername: string;
  password: string;
}

export interface AuthResponseDto {
  token: string;
  user: User;
}

export interface UserProfileDto {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  avatarUrl?: string;
  bio?: string;
  createdAt: string;
}

export interface UpdateProfileDto {
  email?: string;
  username?: string;
  password?: string;
  avatarUrl?: string;
  bio?: string;
}

/**
 * ============================================================================
 * Pine Script DTOs
 * ============================================================================
 */
export type PineScriptType = 'indicator' | 'strategy' | 'library';

export interface PineScript {
  id: string;
  title: string;
  description?: string;
  code: string;
  isPublic: boolean;
  authorId: string;
  authorUsername?: string;
  version: number; // e.g. 5 or 6
  type: PineScriptType;
  tags: string[];
  starsCount?: number;
  isStarred?: boolean;
  forkFromId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePineScriptDto {
  title: string;
  description?: string;
  code: string;
  isPublic?: boolean;
  version?: number;
  type?: PineScriptType;
  tags?: string[];
  forkFromId?: string;
}

export interface UpdatePineScriptDto {
  title?: string;
  description?: string;
  code?: string;
  isPublic?: boolean;
  version?: number;
  type?: PineScriptType;
  tags?: string[];
}

export interface PineScriptQueryDto {
  search?: string;
  type?: PineScriptType;
  isPublic?: boolean;
  authorId?: string;
  tag?: string;
  page?: number;
  limit?: number;
  sort?: 'recent' | 'stars' | 'title';
}

export interface PineValidationResponseDto {
  valid: boolean;
  diagnostics: PineDiagnostic[];
  scriptType?: PineScriptType;
  title?: string;
}

/**
 * ============================================================================
 * Watchlist DTOs
 * ============================================================================
 */
export interface WatchlistItem {
  symbol: string;
  exchange: ExchangeId;
  note?: string;
  order: number;
}

export interface Watchlist {
  id: string;
  userId: string;
  name: string;
  isDefault: boolean;
  items: WatchlistItem[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateWatchlistDto {
  name: string;
  isDefault?: boolean;
  items?: WatchlistItem[];
}

export interface UpdateWatchlistDto {
  name?: string;
  isDefault?: boolean;
  items?: WatchlistItem[];
}

/**
 * ============================================================================
 * Alert & WebhookLog DTOs
 * ============================================================================
 */
export type AlertConditionType =
  | 'cross'
  | 'cross_over'
  | 'cross_under'
  | 'greater_than'
  | 'less_than'
  | 'entering_channel'
  | 'exiting_channel'
  | 'inside_channel'
  | 'outside_channel'
  | 'moving_up'
  | 'moving_down'
  | 'alertcondition';

export type AlertFrequency =
  | 'once'
  | 'once_per_bar'
  | 'once_per_bar_close'
  | 'all';

export interface PineAlertCondition {
  conditionType: AlertConditionType;
  plotName?: string;
  targetValue?: number;
  messageTemplate: string;
  frequency: AlertFrequency;
}

export interface Alert {
  id: string;
  userId: string;
  name: string;
  symbol: string;
  exchange: ExchangeId;
  resolution: ResolutionString;
  scriptId?: string;
  /** Both fields are present for an alert bound to a saved layout chart. */
  layoutId?: string;
  chartId?: string;
  condition: PineAlertCondition;
  webhookUrl?: string;
  emailNotification?: boolean;
  isActive: boolean;
  triggeredCount: number;
  lastTriggeredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAlertDto {
  name: string;
  symbol: string;
  exchange: ExchangeId;
  resolution: ResolutionString;
  scriptId?: string;
  /** Both fields are present for an alert bound to a saved layout chart. */
  layoutId?: string;
  chartId?: string;
  condition: PineAlertCondition;
  webhookUrl?: string;
  emailNotification?: boolean;
  isActive?: boolean;
}

export interface UpdateAlertDto {
  name?: string;
  symbol?: string;
  exchange?: ExchangeId;
  resolution?: ResolutionString;
  scriptId?: string;
  condition?: PineAlertCondition;
  webhookUrl?: string;
  emailNotification?: boolean;
  isActive?: boolean;
}

export interface WebhookLog {
  id: string;
  alertId: string;
  userId: string;
  url: string;
  payload: Record<string, unknown>;
  status: number;
  responseBody?: string;
  success: boolean;
  triggeredAt: string;
  durationMs: number;
  errorMessage?: string;
}

export interface WebhookLogQueryDto {
  alertId?: string;
  page?: number;
  limit?: number;
}

/**
 * ============================================================================
 * Paper Trading DTOs (Account, Order, Position, Fill)
 * ============================================================================
 */
export type PaperOrderSide = 'buy' | 'sell';
export type PaperOrderType = 'market' | 'limit' | 'stop' | 'stop_limit';
export type PaperOrderStatus =
  | 'pending'
  | 'filled'
  | 'partially_filled'
  | 'cancelled'
  | 'rejected'
  | 'expired';

export interface PaperAccount {
  id: string;
  userId: string;
  name: string;
  initialBalance: number;
  balance: number;
  equity: number;
  currency: string;
  leverage: number;
  marginUsed: number;
  freeMargin: number;
  unrealizedPnl: number;
  realizedPnl: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaperOrder {
  id: string;
  accountId: string;
  userId: string;
  symbol: string;
  exchange: ExchangeId;
  side: PaperOrderSide;
  type: PaperOrderType;
  status: PaperOrderStatus;
  price?: number;
  stopPrice?: number;
  quantity: number;
  filledQuantity: number;
  avgFillPrice?: number;
  clientOrderId?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaperPosition {
  id: string;
  accountId: string;
  userId: string;
  symbol: string;
  exchange: ExchangeId;
  side: 'long' | 'short';
  size: number;
  entryPrice: number;
  currentPrice: number;
  liquidationPrice?: number;
  unrealizedPnl: number;
  realizedPnl: number;
  margin: number;
  leverage: number;
  updatedAt: string;
}

export interface PaperFill {
  id: string;
  orderId: string;
  accountId: string;
  symbol: string;
  exchange: ExchangeId;
  side: PaperOrderSide;
  price: number;
  quantity: number;
  fee: number;
  feeCurrency: string;
  timestamp: number;
}

export interface CreatePaperOrderDto {
  accountId?: string;
  symbol: string;
  exchange: ExchangeId;
  side: PaperOrderSide;
  type: PaperOrderType;
  price?: number;
  stopPrice?: number;
  quantity: number;
}

export interface CancelPaperOrderDto {
  orderId: string;
  accountId?: string;
}

export interface ResetPaperAccountDto {
  accountId?: string;
  initialBalance?: number;
}

/**
 * ============================================================================
 * TradingView Charting Library SaveLoadAdapter Contracts
 * ============================================================================
 */
export interface ChartLayout {
  id: string;
  userId: string;
  name: string;
  symbol: string;
  resolution: ResolutionString;
  content: string; // JSON string of chart state
  timestamp: number; // Unix timestamp in seconds
}

export interface ChartStudyTemplate {
  id: string;
  userId: string;
  name: string;
  content: string; // JSON string of study template
  timestamp: number;
}

export interface ChartDrawingTemplate {
  id: string;
  userId: string;
  name: string;
  tool: string; // Drawing tool name
  content: string;
  timestamp: number;
}

export interface SaveChartResponseDto {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
}

export interface GetChartsResponseDto {
  status: 'ok' | 'error';
  data: Array<{
    id: string;
    name: string;
    symbol: string;
    resolution: ResolutionString;
    timestamp: number;
  }>;
}

export interface GetChartContentResponseDto {
  status: 'ok' | 'error';
  data?: {
    id: string;
    name: string;
    symbol: string;
    resolution: ResolutionString;
    content: string;
    timestamp: number;
  };
  message?: string;
}

export interface SaveTemplateResponseDto {
  status: 'ok' | 'error';
  message?: string;
}

export interface GetStudyTemplatesResponseDto {
  status: 'ok' | 'error';
  data: Array<{
    name: string;
  }>;
}

export interface GetDrawingTemplatesResponseDto {
  status: 'ok' | 'error';
  data: Array<{
    name: string;
  }>;
}
