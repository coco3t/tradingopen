import crypto from 'node:crypto';
import { eq, and, desc, sql, ilike, or } from 'drizzle-orm';
import { db, isPostgresConnected } from './index';
import * as schema from './schema';
import type {
  User,
  PineScript,
  PineScriptType,
  Watchlist,
  WatchlistItem,
  Alert,
  WebhookLog,
  PaperAccount,
  PaperPosition,
  PaperOrder,
  PaperFill,
  ChartLayout,
  ExchangeId,
  ResolutionString,
} from '@tradingopen/shared';

// In-memory data store for fallback or test environments
class InMemoryStore {
  users = new Map<string, any>();
  scripts = new Map<string, any>();
  chartLayouts = new Map<string, any>();
  studyTemplates = new Map<string, any>();
  drawingTemplates = new Map<string, any>();
  chartTemplates = new Map<string, any>();
  lineTools = new Map<string, any>();
  watchlists = new Map<string, any>();
  alerts = new Map<string, any>();
  alertLogs = new Map<string, any>();
  paperAccounts = new Map<string, any>();
  paperPositions = new Map<string, any>();
  paperOrders = new Map<string, any>();
  paperFills = new Map<string, any>();
}

const memory = new InMemoryStore();

export const store = {
  // --------------------------------------------------------------------------
  // Users
  // --------------------------------------------------------------------------
  async createUser(data: {
    email: string;
    username: string;
    passwordHash: string;
    role?: 'user' | 'admin';
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const userRecord = {
      id,
      email: data.email.toLowerCase(),
      username: data.username,
      passwordHash: data.passwordHash,
      role: data.role || 'user',
      avatarUrl: null,
      bio: null,
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.users).values(userRecord).returning();
      return inserted;
    }
    memory.users.set(id, userRecord);
    return userRecord;
  },

  async getUserById(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id));
      return user || null;
    }
    return memory.users.get(id) || null;
  },

  async getUserByEmailOrUsername(emailOrUsername: string): Promise<any | null> {
    const query = emailOrUsername.toLowerCase();
    if (isPostgresConnected && db) {
      const [user] = await db
        .select()
        .from(schema.users)
        .where(
          or(
            eq(sql`LOWER(${schema.users.email})`, query),
            eq(sql`LOWER(${schema.users.username})`, query)
          )
        );
      return user || null;
    }
    for (const u of memory.users.values()) {
      if (u.email.toLowerCase() === query || u.username.toLowerCase() === query) {
        return u;
      }
    }
    return null;
  },

  async updateUser(id: string, partial: Partial<typeof schema.users.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.users)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.users.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.users.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial, updatedAt: now };
    memory.users.set(id, updated);
    return updated;
  },

  // --------------------------------------------------------------------------
  // Pine Scripts
  // --------------------------------------------------------------------------
  async createScript(data: {
    userId: string;
    title: string;
    description?: string;
    code: string;
    version?: number;
    type?: PineScriptType;
    isPublic?: boolean;
    category?: string;
    tags?: string[];
    forkFromId?: string;
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      userId: data.userId,
      title: data.title,
      description: data.description || '',
      code: data.code,
      version: data.version || 5,
      type: data.type || 'indicator',
      isPublic: data.isPublic ?? false,
      likesCount: 0,
      category: data.category || 'trend',
      tags: data.tags || [],
      forkFromId: data.forkFromId || null,
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.pineScripts).values(record).returning();
      return inserted;
    }
    memory.scripts.set(id, record);
    return record;
  },

  async getScriptById(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [script] = await db.select().from(schema.pineScripts).where(eq(schema.pineScripts.id, id));
      return script || null;
    }
    return memory.scripts.get(id) || null;
  },

  async getUserScripts(userId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.pineScripts)
        .where(eq(schema.pineScripts.userId, userId))
        .orderBy(desc(schema.pineScripts.updatedAt));
    }
    return Array.from(memory.scripts.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  },

  async getPublicScripts(params?: {
    search?: string;
    category?: string;
    type?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ scripts: any[]; total: number }> {
    const limit = params?.limit || 20;
    const offset = params?.offset || 0;

    if (isPostgresConnected && db) {
      let conditions = [eq(schema.pineScripts.isPublic, true)];
      if (params?.category) {
        conditions.push(eq(schema.pineScripts.category, params.category));
      }
      if (params?.type) {
        conditions.push(eq(schema.pineScripts.type, params.type));
      }
      if (params?.search) {
        conditions.push(ilike(schema.pineScripts.title, `%${params.search}%`));
      }

      const list = await db
        .select()
        .from(schema.pineScripts)
        .where(and(...conditions))
        .orderBy(desc(schema.pineScripts.likesCount), desc(schema.pineScripts.createdAt))
        .limit(limit)
        .offset(offset);

      return { scripts: list, total: list.length };
    }

    let items = Array.from(memory.scripts.values()).filter((s) => s.isPublic);
    if (params?.category) {
      items = items.filter((s) => s.category.toLowerCase() === params.category!.toLowerCase());
    }
    if (params?.type) {
      items = items.filter((s) => s.type === params.type);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter((s) => s.title.toLowerCase().includes(q) || s.description?.toLowerCase().includes(q));
    }
    const total = items.length;
    items.sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0) || b.createdAt.getTime() - a.createdAt.getTime());
    return { scripts: items.slice(offset, offset + limit), total };
  },

  async updateScript(id: string, partial: Partial<typeof schema.pineScripts.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.pineScripts)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.pineScripts.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.scripts.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial, updatedAt: now };
    memory.scripts.set(id, updated);
    return updated;
  },

  async deleteScript(id: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      const result = await db.delete(schema.pineScripts).where(eq(schema.pineScripts.id, id));
      return true;
    }
    return memory.scripts.delete(id);
  },

  async toggleStarScript(id: string): Promise<any | null> {
    const script = await this.getScriptById(id);
    if (!script) return null;
    const likes = (script.likesCount || 0) + 1;
    return this.updateScript(id, { likesCount: likes });
  },

  // --------------------------------------------------------------------------
  // Charting Library Storage (IExternalSaveLoadAdapter)
  // --------------------------------------------------------------------------
  async saveChartLayout(data: {
    id?: string;
    userId: string;
    name: string;
    symbol: string;
    resolution: string;
    content: string;
  }): Promise<string> {
    const id = data.id || crypto.randomUUID();
    const now = new Date();
    const timestampSec = Math.floor(now.getTime() / 1000);

    const record = {
      id,
      userId: data.userId,
      name: data.name,
      symbol: data.symbol,
      resolution: data.resolution,
      content: data.content,
      timestamp: timestampSec,
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      await db
        .insert(schema.chartLayouts)
        .values(record)
        .onConflictDoUpdate({
          target: schema.chartLayouts.id,
          set: {
            name: data.name,
            symbol: data.symbol,
            resolution: data.resolution,
            content: data.content,
            timestamp: timestampSec,
            updatedAt: now,
          },
        });
      return id;
    }

    memory.chartLayouts.set(id, record);
    return id;
  },

  async getChartLayout(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [res] = await db.select().from(schema.chartLayouts).where(eq(schema.chartLayouts.id, id));
      return res || null;
    }
    return memory.chartLayouts.get(id) || null;
  },

  async getUserChartLayouts(userId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.chartLayouts)
        .where(eq(schema.chartLayouts.userId, userId))
        .orderBy(desc(schema.chartLayouts.updatedAt));
    }
    return Array.from(memory.chartLayouts.values())
      .filter((l) => l.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  },

  async deleteChartLayout(id: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db.delete(schema.chartLayouts).where(eq(schema.chartLayouts.id, id));
      return true;
    }
    return memory.chartLayouts.delete(id);
  },

  // Study templates
  async saveStudyTemplate(userId: string, name: string, content: string): Promise<void> {
    const now = new Date();
    const timestampSec = Math.floor(now.getTime() / 1000);
    const key = `${userId}:${name}`;

    if (isPostgresConnected && db) {
      const [existing] = await db
        .select()
        .from(schema.studyTemplates)
        .where(and(eq(schema.studyTemplates.userId, userId), eq(schema.studyTemplates.name, name)));

      if (existing) {
        await db
          .update(schema.studyTemplates)
          .set({ content, timestamp: timestampSec, updatedAt: now })
          .where(eq(schema.studyTemplates.id, existing.id));
      } else {
        await db.insert(schema.studyTemplates).values({
          id: crypto.randomUUID(),
          userId,
          name,
          content,
          timestamp: timestampSec,
          createdAt: now,
          updatedAt: now,
        });
      }
      return;
    }

    memory.studyTemplates.set(key, {
      userId,
      name,
      content,
      timestamp: timestampSec,
      createdAt: now,
      updatedAt: now,
    });
  },

  async getStudyTemplate(userId: string, name: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [res] = await db
        .select()
        .from(schema.studyTemplates)
        .where(and(eq(schema.studyTemplates.userId, userId), eq(schema.studyTemplates.name, name)));
      return res || null;
    }
    return memory.studyTemplates.get(`${userId}:${name}`) || null;
  },

  async getUserStudyTemplates(userId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.studyTemplates)
        .where(eq(schema.studyTemplates.userId, userId))
        .orderBy(desc(schema.studyTemplates.updatedAt));
    }
    return Array.from(memory.studyTemplates.values()).filter((t) => t.userId === userId);
  },

  async deleteStudyTemplate(userId: string, name: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db
        .delete(schema.studyTemplates)
        .where(and(eq(schema.studyTemplates.userId, userId), eq(schema.studyTemplates.name, name)));
      return true;
    }
    return memory.studyTemplates.delete(`${userId}:${name}`);
  },

  // Drawing templates
  async saveDrawingTemplate(userId: string, toolName: string, templateName: string, content: string): Promise<void> {
    const key = `${userId}:${toolName}:${templateName}`;
    const now = new Date();
    const timestampSec = Math.floor(now.getTime() / 1000);

    if (isPostgresConnected && db) {
      const [existing] = await db
        .select()
        .from(schema.drawingTemplates)
        .where(
          and(
            eq(schema.drawingTemplates.userId, userId),
            eq(schema.drawingTemplates.toolName, toolName),
            eq(schema.drawingTemplates.templateName, templateName)
          )
        );

      if (existing) {
        await db
          .update(schema.drawingTemplates)
          .set({ content, timestamp: timestampSec, updatedAt: now })
          .where(eq(schema.drawingTemplates.id, existing.id));
      } else {
        await db.insert(schema.drawingTemplates).values({
          id: crypto.randomUUID(),
          userId,
          toolName,
          templateName,
          content,
          timestamp: timestampSec,
          createdAt: now,
          updatedAt: now,
        });
      }
      return;
    }

    memory.drawingTemplates.set(key, {
      userId,
      toolName,
      templateName,
      content,
      timestamp: timestampSec,
      createdAt: now,
      updatedAt: now,
    });
  },

  async getDrawingTemplate(userId: string, toolName: string, templateName: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [res] = await db
        .select()
        .from(schema.drawingTemplates)
        .where(
          and(
            eq(schema.drawingTemplates.userId, userId),
            eq(schema.drawingTemplates.toolName, toolName),
            eq(schema.drawingTemplates.templateName, templateName)
          )
        );
      return res || null;
    }
    return memory.drawingTemplates.get(`${userId}:${toolName}:${templateName}`) || null;
  },

  async getUserDrawingTemplates(userId: string, toolName: string): Promise<string[]> {
    if (isPostgresConnected && db) {
      const list = await db
        .select({ name: schema.drawingTemplates.templateName })
        .from(schema.drawingTemplates)
        .where(and(eq(schema.drawingTemplates.userId, userId), eq(schema.drawingTemplates.toolName, toolName)));
      return list.map((l) => l.name);
    }
    const names: string[] = [];
    for (const v of memory.drawingTemplates.values()) {
      if (v.userId === userId && v.toolName === toolName) {
        names.push(v.templateName);
      }
    }
    return names;
  },

  async deleteDrawingTemplate(userId: string, toolName: string, templateName: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db
        .delete(schema.drawingTemplates)
        .where(
          and(
            eq(schema.drawingTemplates.userId, userId),
            eq(schema.drawingTemplates.toolName, toolName),
            eq(schema.drawingTemplates.templateName, templateName)
          )
        );
      return true;
    }
    return memory.drawingTemplates.delete(`${userId}:${toolName}:${templateName}`);
  },

  // Chart templates
  async saveChartTemplate(userId: string, templateName: string, content: string): Promise<void> {
    const key = `${userId}:${templateName}`;
    const now = new Date();

    if (isPostgresConnected && db) {
      const [existing] = await db
        .select()
        .from(schema.chartTemplates)
        .where(
          and(
            eq(schema.chartTemplates.userId, userId),
            eq(schema.chartTemplates.templateName, templateName)
          )
        );

      if (existing) {
        await db
          .update(schema.chartTemplates)
          .set({ content, updatedAt: now })
          .where(eq(schema.chartTemplates.id, existing.id));
      } else {
        await db.insert(schema.chartTemplates).values({
          id: crypto.randomUUID(),
          userId,
          templateName,
          content,
          createdAt: now,
          updatedAt: now,
        });
      }
      return;
    }

    memory.chartTemplates.set(key, { userId, templateName, content, createdAt: now, updatedAt: now });
  },

  async getChartTemplate(userId: string, templateName: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [res] = await db
        .select()
        .from(schema.chartTemplates)
        .where(
          and(
            eq(schema.chartTemplates.userId, userId),
            eq(schema.chartTemplates.templateName, templateName)
          )
        );
      return res || null;
    }
    return memory.chartTemplates.get(`${userId}:${templateName}`) || null;
  },

  async getUserChartTemplates(userId: string): Promise<string[]> {
    if (isPostgresConnected && db) {
      const list = await db
        .select({ name: schema.chartTemplates.templateName })
        .from(schema.chartTemplates)
        .where(eq(schema.chartTemplates.userId, userId));
      return list.map((l) => l.name);
    }
    const names: string[] = [];
    for (const v of memory.chartTemplates.values()) {
      if (v.userId === userId) {
        names.push(v.templateName);
      }
    }
    return names;
  },

  async deleteChartTemplate(userId: string, templateName: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db
        .delete(schema.chartTemplates)
        .where(
          and(
            eq(schema.chartTemplates.userId, userId),
            eq(schema.chartTemplates.templateName, templateName)
          )
        );
      return true;
    }
    return memory.chartTemplates.delete(`${userId}:${templateName}`);
  },

  // Line tools state
  async saveLineTools(userId: string, layoutId: string | undefined, chartId: string, state: string): Promise<void> {
    const key = `${userId}:${layoutId || 'default'}:${chartId}`;
    const now = new Date();

    if (isPostgresConnected && db) {
      const [existing] = await db
        .select()
        .from(schema.lineToolsState)
        .where(
          and(
            eq(schema.lineToolsState.userId, userId),
            eq(schema.lineToolsState.chartId, chartId),
            layoutId ? eq(schema.lineToolsState.layoutId, layoutId) : sql`layout_id IS NULL`
          )
        );

      if (existing) {
        await db
          .update(schema.lineToolsState)
          .set({ state, updatedAt: now })
          .where(eq(schema.lineToolsState.id, existing.id));
      } else {
        await db.insert(schema.lineToolsState).values({
          id: crypto.randomUUID(),
          userId,
          layoutId: layoutId || null,
          chartId,
          state,
          createdAt: now,
          updatedAt: now,
        });
      }
      return;
    }

    memory.lineTools.set(key, { userId, layoutId, chartId, state, updatedAt: now });
  },

  async getLineTools(userId: string, layoutId: string | undefined, chartId: string): Promise<string | null> {
    const key = `${userId}:${layoutId || 'default'}:${chartId}`;
    if (isPostgresConnected && db) {
      const [res] = await db
        .select()
        .from(schema.lineToolsState)
        .where(
          and(
            eq(schema.lineToolsState.userId, userId),
            eq(schema.lineToolsState.chartId, chartId),
            layoutId ? eq(schema.lineToolsState.layoutId, layoutId) : sql`layout_id IS NULL`
          )
        );
      return res ? res.state : null;
    }
    const item = memory.lineTools.get(key);
    return item ? item.state : null;
  },

  // --------------------------------------------------------------------------
  // Watchlists
  // --------------------------------------------------------------------------
  async getUserWatchlists(userId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.watchlists)
        .where(eq(schema.watchlists.userId, userId))
        .orderBy(desc(schema.watchlists.isDefault), desc(schema.watchlists.createdAt));
    }
    return Array.from(memory.watchlists.values())
      .filter((w) => w.userId === userId)
      .sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
  },

  async getWatchlistById(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [wl] = await db.select().from(schema.watchlists).where(eq(schema.watchlists.id, id));
      return wl || null;
    }
    return memory.watchlists.get(id) || null;
  },

  async createWatchlist(data: {
    userId: string;
    name: string;
    isDefault?: boolean;
    items?: WatchlistItem[];
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      userId: data.userId,
      name: data.name,
      isDefault: data.isDefault ?? false,
      items: data.items || [],
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.watchlists).values(record).returning();
      return inserted;
    }
    memory.watchlists.set(id, record);
    return record;
  },

  async updateWatchlist(id: string, partial: Partial<typeof schema.watchlists.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.watchlists)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.watchlists.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.watchlists.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial, updatedAt: now };
    memory.watchlists.set(id, updated);
    return updated;
  },

  async deleteWatchlist(id: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db.delete(schema.watchlists).where(eq(schema.watchlists.id, id));
      return true;
    }
    return memory.watchlists.delete(id);
  },

  // --------------------------------------------------------------------------
  // Alerts & Webhook Logs
  // --------------------------------------------------------------------------
  async createAlert(data: {
    userId: string;
    name: string;
    symbol: string;
    exchange?: ExchangeId;
    resolution?: ResolutionString;
    scriptId?: string;
    layoutId?: string;
    chartId?: string;
    condition: any;
    webhookUrl?: string;
    emailNotification?: boolean;
    isActive?: boolean;
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      userId: data.userId,
      name: data.name,
      symbol: data.symbol.toUpperCase(),
      exchange: data.exchange || 'BINANCE',
      resolution: data.resolution || '1',
      scriptId: data.scriptId || null,
      layoutId: data.layoutId ?? null,
      chartId: data.chartId ?? null,
      condition: data.condition,
      webhookUrl: data.webhookUrl || null,
      emailNotification: data.emailNotification ?? false,
      isActive: data.isActive ?? true,
      triggeredCount: 0,
      lastTriggeredAt: null,
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.alerts).values(record).returning();
      return inserted;
    }
    memory.alerts.set(id, record);
    return record;
  },

  async getAlertById(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [a] = await db.select().from(schema.alerts).where(eq(schema.alerts.id, id));
      return a || null;
    }
    return memory.alerts.get(id) || null;
  },

  async getUserAlerts(userId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.alerts)
        .where(eq(schema.alerts.userId, userId))
        .orderBy(desc(schema.alerts.createdAt));
    }
    return Array.from(memory.alerts.values())
      .filter((a) => a.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  },

  async getActiveAlerts(): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db.select().from(schema.alerts).where(eq(schema.alerts.isActive, true));
    }
    return Array.from(memory.alerts.values()).filter((a) => a.isActive);
  },

  async updateAlert(id: string, partial: Partial<typeof schema.alerts.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.alerts)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.alerts.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.alerts.get(id);
    if (!existing) return null;
    const changes = Object.fromEntries(Object.entries(partial).filter(([, value]) => value !== undefined));
    const updated = { ...existing, ...changes, updatedAt: now };
    memory.alerts.set(id, updated);
    return updated;
  },

  async deleteAlert(id: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db.delete(schema.alerts).where(eq(schema.alerts.id, id));
      return true;
    }
    return memory.alerts.delete(id);
  },

  async createWebhookLog(data: {
    alertId: string;
    userId: string;
    url: string;
    payload: any;
    status: number;
    responseBody?: string;
    success: boolean;
    durationMs: number;
    errorMessage?: string;
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      alertId: data.alertId,
      userId: data.userId,
      url: data.url,
      payload: data.payload,
      status: data.status,
      responseBody: data.responseBody || null,
      success: data.success,
      durationMs: data.durationMs,
      errorMessage: data.errorMessage || null,
      triggeredAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.alertLogs).values(record).returning();
      return inserted;
    }
    memory.alertLogs.set(id, record);
    return record;
  },

  async getAlertWebhookLogs(alertId: string, limit = 50): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.alertLogs)
        .where(eq(schema.alertLogs.alertId, alertId))
        .orderBy(desc(schema.alertLogs.triggeredAt))
        .limit(limit);
    }
    return Array.from(memory.alertLogs.values())
      .filter((l) => l.alertId === alertId)
      .sort((a, b) => b.triggeredAt.getTime() - a.triggeredAt.getTime())
      .slice(0, limit);
  },

  // --------------------------------------------------------------------------
  // Paper Trading (Account, Positions, Orders, Fills)
  // --------------------------------------------------------------------------
  async getOrCreatePaperAccount(userId: string): Promise<any> {
    if (isPostgresConnected && db) {
      const [existing] = await db
        .select()
        .from(schema.paperAccounts)
        .where(eq(schema.paperAccounts.userId, userId));
      if (existing) return existing;

      const [created] = await db
        .insert(schema.paperAccounts)
        .values({
          id: crypto.randomUUID(),
          userId,
          name: 'Primary Paper Account',
          initialBalance: '100000.00000000',
          balance: '100000.00000000',
          currency: 'USDT',
          leverage: 1,
        })
        .returning();
      return created;
    }

    for (const acc of memory.paperAccounts.values()) {
      if (acc.userId === userId) return acc;
    }
    const id = crypto.randomUUID();
    const now = new Date();
    const account = {
      id,
      userId,
      name: 'Primary Paper Account',
      initialBalance: '100000.00000000',
      balance: '100000.00000000',
      currency: 'USDT',
      leverage: 1,
      createdAt: now,
      updatedAt: now,
    };
    memory.paperAccounts.set(id, account);
    return account;
  },

  async updatePaperAccount(id: string, partial: Partial<typeof schema.paperAccounts.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.paperAccounts)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.paperAccounts.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.paperAccounts.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial, updatedAt: now };
    memory.paperAccounts.set(id, updated);
    return updated;
  },

  async resetPaperAccount(id: string, initialBalance = 100000): Promise<any> {
    const balStr = initialBalance.toFixed(8);
    const now = new Date();

    if (isPostgresConnected && db) {
      // Delete orders, positions, fills for this account
      await db.delete(schema.paperOrders).where(eq(schema.paperOrders.accountId, id));
      await db.delete(schema.paperPositions).where(eq(schema.paperPositions.accountId, id));
      await db.delete(schema.paperFills).where(eq(schema.paperFills.accountId, id));

      const [updated] = await db
        .update(schema.paperAccounts)
        .set({
          initialBalance: balStr,
          balance: balStr,
          updatedAt: now,
        })
        .where(eq(schema.paperAccounts.id, id))
        .returning();
      return updated;
    }

    for (const [k, ord] of memory.paperOrders.entries()) {
      if (ord.accountId === id) memory.paperOrders.delete(k);
    }
    for (const [k, pos] of memory.paperPositions.entries()) {
      if (pos.accountId === id) memory.paperPositions.delete(k);
    }
    for (const [k, fill] of memory.paperFills.entries()) {
      if (fill.accountId === id) memory.paperFills.delete(k);
    }

    const acc = memory.paperAccounts.get(id);
    if (acc) {
      acc.initialBalance = balStr;
      acc.balance = balStr;
      acc.updatedAt = now;
    }
    return acc;
  },

  // Positions
  async getAccountPositions(accountId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.paperPositions)
        .where(eq(schema.paperPositions.accountId, accountId));
    }
    return Array.from(memory.paperPositions.values()).filter((p) => p.accountId === accountId);
  },

  async getPosition(accountId: string, symbol: string): Promise<any | null> {
    const sym = symbol.toUpperCase().replace(/[-_/]/g, '');
    if (isPostgresConnected && db) {
      const [pos] = await db
        .select()
        .from(schema.paperPositions)
        .where(
          and(
            eq(schema.paperPositions.accountId, accountId),
            eq(schema.paperPositions.symbol, sym)
          )
        );
      return pos || null;
    }
    for (const p of memory.paperPositions.values()) {
      if (p.accountId === accountId && p.symbol.toUpperCase().replace(/[-_/]/g, '') === sym) {
        return p;
      }
    }
    return null;
  },

  async savePosition(position: typeof schema.paperPositions.$inferInsert): Promise<any> {
    const now = new Date();
    if (isPostgresConnected && db) {
      if (position.id) {
        const [updated] = await db
          .update(schema.paperPositions)
          .set({ ...position, updatedAt: now })
          .where(eq(schema.paperPositions.id, position.id))
          .returning();
        return updated;
      }
      const [inserted] = await db
        .insert(schema.paperPositions)
        .values({ ...position, id: crypto.randomUUID(), updatedAt: now })
        .returning();
      return inserted;
    }

    const id = position.id || crypto.randomUUID();
    const record = { ...position, id, updatedAt: now };
    memory.paperPositions.set(id, record);
    return record;
  },

  async deletePosition(id: string): Promise<boolean> {
    if (isPostgresConnected && db) {
      await db.delete(schema.paperPositions).where(eq(schema.paperPositions.id, id));
      return true;
    }
    return memory.paperPositions.delete(id);
  },

  // Orders
  async createPaperOrder(data: {
    accountId: string;
    userId: string;
    symbol: string;
    exchange?: ExchangeId;
    side: 'buy' | 'sell';
    type: 'market' | 'limit' | 'stop' | 'stop_limit';
    price?: number;
    stopPrice?: number;
    quantity: number;
    stopLoss?: number;
    takeProfit?: number;
    status?: string;
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      accountId: data.accountId,
      userId: data.userId,
      symbol: data.symbol.toUpperCase().replace(/[-_/]/g, ''),
      exchange: data.exchange || 'BINANCE',
      side: data.side,
      type: data.type,
      status: data.status || 'pending',
      price: data.price !== undefined ? data.price.toString() : null,
      stopPrice: data.stopPrice !== undefined ? data.stopPrice.toString() : null,
      quantity: data.quantity.toString(),
      filledQuantity: '0',
      avgFillPrice: null,
      stopLoss: data.stopLoss !== undefined ? data.stopLoss.toString() : null,
      takeProfit: data.takeProfit !== undefined ? data.takeProfit.toString() : null,
      clientOrderId: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.paperOrders).values(record).returning();
      return inserted;
    }
    memory.paperOrders.set(id, record);
    return record;
  },

  async getPaperOrderById(id: string): Promise<any | null> {
    if (isPostgresConnected && db) {
      const [ord] = await db.select().from(schema.paperOrders).where(eq(schema.paperOrders.id, id));
      return ord || null;
    }
    return memory.paperOrders.get(id) || null;
  },

  async getAccountOrders(accountId: string, status?: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      const conditions = [eq(schema.paperOrders.accountId, accountId)];
      if (status) {
        conditions.push(eq(schema.paperOrders.status, status));
      }
      return db
        .select()
        .from(schema.paperOrders)
        .where(and(...conditions))
        .orderBy(desc(schema.paperOrders.createdAt));
    }
    return Array.from(memory.paperOrders.values())
      .filter((o) => o.accountId === accountId && (!status || o.status === status))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  },

  async getPendingOrders(): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db.select().from(schema.paperOrders).where(eq(schema.paperOrders.status, 'pending'));
    }
    return Array.from(memory.paperOrders.values()).filter((o) => o.status === 'pending');
  },

  async updatePaperOrder(id: string, partial: Partial<typeof schema.paperOrders.$inferInsert>): Promise<any | null> {
    const now = new Date();
    if (isPostgresConnected && db) {
      const [updated] = await db
        .update(schema.paperOrders)
        .set({ ...partial, updatedAt: now })
        .where(eq(schema.paperOrders.id, id))
        .returning();
      return updated || null;
    }
    const existing = memory.paperOrders.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...partial, updatedAt: now };
    memory.paperOrders.set(id, updated);
    return updated;
  },

  // Fills
  async createPaperFill(data: {
    orderId: string;
    accountId: string;
    userId: string;
    symbol: string;
    exchange?: ExchangeId;
    side: 'buy' | 'sell';
    price: number;
    quantity: number;
    fee?: number;
    feeCurrency?: string;
  }): Promise<any> {
    const id = crypto.randomUUID();
    const now = new Date();
    const record = {
      id,
      orderId: data.orderId,
      accountId: data.accountId,
      userId: data.userId,
      symbol: data.symbol,
      exchange: data.exchange || 'BINANCE',
      side: data.side,
      price: data.price.toString(),
      quantity: data.quantity.toString(),
      fee: (data.fee || 0).toString(),
      feeCurrency: data.feeCurrency || 'USDT',
      timestamp: now,
    };

    if (isPostgresConnected && db) {
      const [inserted] = await db.insert(schema.paperFills).values(record).returning();
      return inserted;
    }
    memory.paperFills.set(id, record);
    return record;
  },

  async getAccountFills(accountId: string): Promise<any[]> {
    if (isPostgresConnected && db) {
      return db
        .select()
        .from(schema.paperFills)
        .where(eq(schema.paperFills.accountId, accountId))
        .orderBy(desc(schema.paperFills.timestamp));
    }
    return Array.from(memory.paperFills.values())
      .filter((f) => f.accountId === accountId)
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  },
};
