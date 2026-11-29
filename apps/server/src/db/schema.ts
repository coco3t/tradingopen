import { pgTable, text, timestamp, boolean, integer, numeric, jsonb } from 'drizzle-orm/pg-core';

// 1. Users table
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('user'),
  avatarUrl: text('avatar_url'),
  bio: text('bio'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. Pine scripts table
export const pineScripts = pgTable('pine_scripts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  code: text('code').notNull(),
  version: integer('version').notNull().default(5),
  type: text('type').notNull().default('indicator'), // 'indicator' | 'strategy' | 'library'
  isPublic: boolean('is_public').notNull().default(false),
  likesCount: integer('likes_count').notNull().default(0),
  category: text('category').notNull().default('trend'),
  tags: jsonb('tags').notNull().default([]),
  forkFromId: text('fork_from_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 3. Chart layouts (TradingView IExternalSaveLoadAdapter)
export const chartLayouts = pgTable('chart_layouts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  symbol: text('symbol').notNull(),
  resolution: text('resolution').notNull(),
  content: text('content').notNull(),
  timestamp: integer('timestamp').notNull(), // Unix timestamp in seconds
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 4. Study templates (TradingView IExternalSaveLoadAdapter)
export const studyTemplates = pgTable('study_templates', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  content: text('content').notNull(),
  timestamp: integer('timestamp').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 5. Drawing templates (TradingView IExternalSaveLoadAdapter)
export const drawingTemplates = pgTable('drawing_templates', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  toolName: text('tool_name').notNull(),
  templateName: text('template_name').notNull(),
  content: text('content').notNull(),
  timestamp: integer('timestamp').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 6. Chart templates (TradingView IExternalSaveLoadAdapter)
export const chartTemplates = pgTable('chart_templates', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  templateName: text('template_name').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 7. Line tools and groups state (TradingView IExternalSaveLoadAdapter)
export const lineToolsState = pgTable('line_tools_state', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  layoutId: text('layout_id'),
  chartId: text('chart_id').notNull(),
  state: text('state').notNull(), // JSON string of LineToolsAndGroupsState
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 8. Watchlists
export const watchlists = pgTable('watchlists', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  items: jsonb('items').notNull().default([]), // WatchlistItem[]
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 9. Alerts
export const alerts = pgTable('alerts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  symbol: text('symbol').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  resolution: text('resolution').notNull().default('1'),
  scriptId: text('script_id'),
  layoutId: text('layout_id'),
  chartId: text('chart_id'),
  condition: jsonb('condition').notNull(), // PineAlertCondition
  webhookUrl: text('webhook_url'),
  emailNotification: boolean('email_notification').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  triggeredCount: integer('triggered_count').notNull().default(0),
  lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 10. Alert logs
export const alertLogs = pgTable('alert_logs', {
  id: text('id').primaryKey(),
  alertId: text('alert_id').notNull().references(() => alerts.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  payload: jsonb('payload').notNull(),
  status: integer('status').notNull(),
  responseBody: text('response_body'),
  success: boolean('success').notNull(),
  durationMs: integer('duration_ms').notNull(),
  errorMessage: text('error_message'),
  triggeredAt: timestamp('triggered_at', { withTimezone: true }).notNull().defaultNow(),
});

// 11. Paper accounts ($100,000 initial)
export const paperAccounts = pgTable('paper_accounts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default('Default Paper Account'),
  initialBalance: numeric('initial_balance', { precision: 20, scale: 8 }).notNull().default('100000.00000000'),
  balance: numeric('balance', { precision: 20, scale: 8 }).notNull().default('100000.00000000'),
  currency: text('currency').notNull().default('USDT'),
  leverage: integer('leverage').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 12. Paper positions
export const paperPositions = pgTable('paper_positions', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => paperAccounts.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  side: text('side').notNull(), // 'long' | 'short'
  size: numeric('size', { precision: 20, scale: 8 }).notNull(),
  entryPrice: numeric('entry_price', { precision: 20, scale: 8 }).notNull(),
  currentPrice: numeric('current_price', { precision: 20, scale: 8 }).notNull(),
  realizedPnl: numeric('realized_pnl', { precision: 20, scale: 8 }).notNull().default('0'),
  leverage: integer('leverage').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 13. Paper orders
export const paperOrders = pgTable('paper_orders', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => paperAccounts.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  side: text('side').notNull(), // 'buy' | 'sell'
  type: text('type').notNull(), // 'market' | 'limit' | 'stop' | 'stop_limit'
  status: text('status').notNull().default('pending'), // 'pending' | 'filled' | 'cancelled' | 'rejected'
  price: numeric('price', { precision: 20, scale: 8 }),
  stopPrice: numeric('stop_price', { precision: 20, scale: 8 }),
  quantity: numeric('quantity', { precision: 20, scale: 8 }).notNull(),
  filledQuantity: numeric('filled_quantity', { precision: 20, scale: 8 }).notNull().default('0'),
  avgFillPrice: numeric('avg_fill_price', { precision: 20, scale: 8 }),
  stopLoss: numeric('stop_loss', { precision: 20, scale: 8 }),
  takeProfit: numeric('take_profit', { precision: 20, scale: 8 }),
  clientOrderId: text('client_order_id'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 14. Paper fills
export const paperFills = pgTable('paper_fills', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => paperOrders.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull().references(() => paperAccounts.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  symbol: text('symbol').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  side: text('side').notNull(),
  price: numeric('price', { precision: 20, scale: 8 }).notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 8 }).notNull(),
  fee: numeric('fee', { precision: 20, scale: 8 }).notNull().default('0'),
  feeCurrency: text('fee_currency').notNull().default('USDT'),
  timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
});
