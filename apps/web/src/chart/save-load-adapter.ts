/**
 * IExternalSaveLoadAdapter implementation for TradingView Charting Library
 * Syncs charts, study templates, and drawing templates to backend server when authenticated,
 * and uses browser localStorage for guest users. Account failures propagate to callers.
 */

import type {
  IExternalSaveLoadAdapter,
  ChartMetaInfo,
  ChartData,
  StudyTemplateMetaInfo,
  StudyTemplateData,
  ChartTemplate,
  ChartTemplateContent,
  LineToolsAndGroupsState,
  LineToolsAndGroupsLoadRequestType,
  LineToolsAndGroupsLoadRequestContext,
} from 'charting_library';
import type { WorkspaceLayout } from './workspace-layout';
import { api } from '../services/api';

const LOCAL_CHARTS_KEY = 'tradingopen_guest_charts';
const LOCAL_WORKSPACES_KEY = 'tradingopen_guest_rust_workspaces';
const LOCAL_STUDIES_KEY = 'tradingopen_guest_study_templates';
const LOCAL_DRAWINGS_KEY = 'tradingopen_guest_drawing_templates';

interface LocalChartEntry {
  id: string;
  name: string;
  symbol: string;
  resolution: string;
  timestamp: number;
  content: string;
}

export interface SavedWorkspaceInfo {
  id: string;
  name: string;
  symbol: string;
  resolution: string;
  timestamp: number;
  source: 'server' | 'local';
}

interface LocalStudyEntry {
  name: string;
  content: string;
}

export class SaveLoadAdapter implements IExternalSaveLoadAdapter {
  private isUserLoggedIn(): boolean {
    return Boolean(api.getToken());
  }

  getWorkspaceStorageSource(): 'server' | 'local' {
    return this.isUserLoggedIn() ? 'server' : 'local';
  }

  async listWorkspaces(): Promise<SavedWorkspaceInfo[]> {
    if (this.isUserLoggedIn()) {
      const layouts = await api.getAllCharts();
      return layouts.map((layout) => ({
        id: layout.id, name: layout.name, symbol: layout.symbol,
        resolution: layout.resolution, timestamp: layout.timestamp, source: 'server',
      }));
    }
    const charts = this.readLocalWorkspaces();
    return charts.map(({ id, name, symbol, resolution, timestamp }) => ({
      id, name, symbol, resolution, timestamp, source: 'local',
    }));
  }

  async saveWorkspace(name: string, workspace: WorkspaceLayout, id?: string): Promise<SavedWorkspaceInfo> {
    const normalizedName = name.trim();
    if (!normalizedName) throw new Error('Enter a layout name before saving.');
    const content = JSON.stringify(workspace);
    const active = workspace.charts[workspace.activeChartIndex] ?? workspace.charts[0];
    const timestamp = Math.floor(Date.now() / 1000);
    const source = this.isUserLoggedIn() ? 'server' : 'local';

    if (source === 'server') {
      const result = await api.saveChart({
        id, name: normalizedName, symbol: active.symbol, resolution: active.interval,
        content, timestamp,
      });
      return {
        id: result.id, name: normalizedName, symbol: active.symbol,
        resolution: active.interval, timestamp, source,
      };
    }

    const charts = this.readLocalWorkspaces();
    const chartId = id || this.createChartId();
    const entry: LocalChartEntry = {
      id: chartId, name: normalizedName, symbol: active.symbol,
      resolution: active.interval, timestamp, content,
    };
    const index = charts.findIndex((chart) => chart.id === chartId);
    if (index < 0) charts.push(entry);
    else charts[index] = entry;
    localStorage.setItem(LOCAL_WORKSPACES_KEY, JSON.stringify(charts));
    return { id: chartId, name: normalizedName, symbol: active.symbol, resolution: active.interval, timestamp, source };
  }

  async loadWorkspace(id: string): Promise<string> {
    if (this.isUserLoggedIn()) return api.getChartContent(id);
    const chart = this.readLocalWorkspaces().find((entry) => entry.id === id);
    if (!chart) throw new Error(`Saved layout “${id}” was not found on this device.`);
    return chart.content;
  }

  async deleteWorkspace(id: string): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.removeChart(id);
      return;
    }
    const charts = this.readLocalWorkspaces();
    const next = charts.filter((chart) => chart.id !== id);
    if (next.length === charts.length) throw new Error('Saved layout was not found on this device.');
    localStorage.setItem(LOCAL_WORKSPACES_KEY, JSON.stringify(next));
  }

  async renameWorkspace(id: string, name: string): Promise<SavedWorkspaceInfo> {
    const normalizedName = name.trim();
    if (!normalizedName) throw new Error('Enter a layout name before renaming.');
    const timestamp = Math.floor(Date.now() / 1000);
    if (this.isUserLoggedIn()) {
      const existing = (await api.getAllCharts()).find((layout) => layout.id === id);
      if (!existing) throw new Error('Saved layout was not found in your account.');
      const content = await api.getChartContent(id);
      const result = await api.saveChart({
        id, name: normalizedName, symbol: existing.symbol,
        resolution: existing.resolution, content, timestamp,
      });
      return { id: result.id, name: normalizedName, symbol: existing.symbol, resolution: existing.resolution, timestamp, source: 'server' };
    }
    const charts = this.readLocalWorkspaces();
    const existing = charts.find((chart) => chart.id === id);
    if (!existing) throw new Error('Saved layout was not found on this device.');
    existing.name = normalizedName;
    existing.timestamp = timestamp;
    localStorage.setItem(LOCAL_WORKSPACES_KEY, JSON.stringify(charts));
    return { id, name: normalizedName, symbol: existing.symbol, resolution: existing.resolution, timestamp, source: 'local' };
  }

  private readLocalWorkspaces(): LocalChartEntry[] {
    const raw = localStorage.getItem(LOCAL_WORKSPACES_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) throw new Error('Saved layouts on this device are corrupted.');
    return value as LocalChartEntry[];
  }

  private createChartId(): string {
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `chart_${crypto.randomUUID()}`
      : `chart_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }

  // --- Charts API ---

  async getAllCharts(): Promise<ChartMetaInfo[]> {
    if (this.isUserLoggedIn()) {
      const layouts = await api.getAllCharts();
      return layouts.map((l) => ({
        id: l.id,
        name: l.name,
        symbol: l.symbol,
        resolution: l.resolution as any,
        timestamp: l.timestamp,
      }));
    }

    const localCharts: LocalChartEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_CHARTS_KEY) || '[]'
    );
    return localCharts.map((c) => ({
      id: c.id,
      name: c.name,
      symbol: c.symbol,
      resolution: c.resolution as any,
      timestamp: c.timestamp,
    }));
  }

  async removeChart(id: string | number): Promise<void> {
    const idStr = String(id);
    if (this.isUserLoggedIn()) {
      await api.removeChart(idStr);
      return;
    }

    const localCharts: LocalChartEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_CHARTS_KEY) || '[]'
    );
    const filtered = localCharts.filter((c) => c.id !== idStr);
    localStorage.setItem(LOCAL_CHARTS_KEY, JSON.stringify(filtered));
  }

  async saveChart(chartData: ChartData): Promise<string | number> {
    const chartId = chartData.id ? String(chartData.id) : `chart_${crypto.randomUUID()}`;
    const payload = {
      id: chartId,
      name: chartData.name,
      symbol: chartData.symbol,
      resolution: chartData.resolution,
      content: chartData.content,
      timestamp: Math.floor(Date.now() / 1000),
    };

    if (this.isUserLoggedIn()) {
      const res = await api.saveChart(payload);
      return res.id || chartId;
    }

    const localCharts: LocalChartEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_CHARTS_KEY) || '[]'
    );
    const existingIndex = localCharts.findIndex((c) => c.id === chartId);
    if (existingIndex >= 0) {
      localCharts[existingIndex] = payload;
    } else {
      localCharts.push(payload);
    }
    localStorage.setItem(LOCAL_CHARTS_KEY, JSON.stringify(localCharts));

    return chartId;
  }

  async getChartContent(chartId: number | string): Promise<string> {
    const idStr = String(chartId);
    if (this.isUserLoggedIn()) {
      const content = await api.getChartContent(idStr);
      if (content) return content;
    }

    const localCharts: LocalChartEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_CHARTS_KEY) || '[]'
    );
    const found = localCharts.find((c) => c.id === idStr);
    if (found) {
      return found.content;
    }
    throw new Error(`Chart with id ${chartId} not found`);
  }

  // --- Study Templates API ---

  async getAllStudyTemplates(): Promise<StudyTemplateMetaInfo[]> {
    if (this.isUserLoggedIn()) {
      const templates = await api.getAllStudyTemplates();
      return templates.map((t) => ({ name: t.name }));
    }

    const localStudies: LocalStudyEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_STUDIES_KEY) || '[]'
    );
    return localStudies.map((s) => ({ name: s.name }));
  }

  async removeStudyTemplate(studyTemplateInfo: StudyTemplateMetaInfo): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.removeStudyTemplate(studyTemplateInfo.name);
      return;
    }

    const localStudies: LocalStudyEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_STUDIES_KEY) || '[]'
    );
    const filtered = localStudies.filter((s) => s.name !== studyTemplateInfo.name);
    localStorage.setItem(LOCAL_STUDIES_KEY, JSON.stringify(filtered));
  }

  async saveStudyTemplate(studyTemplateData: StudyTemplateData): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.saveStudyTemplate({
        name: studyTemplateData.name,
        content: studyTemplateData.content,
      });
      return;
    }

    const localStudies: LocalStudyEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_STUDIES_KEY) || '[]'
    );
    const existing = localStudies.findIndex((s) => s.name === studyTemplateData.name);
    if (existing >= 0) {
      localStudies[existing].content = studyTemplateData.content;
    } else {
      localStudies.push({
        name: studyTemplateData.name,
        content: studyTemplateData.content,
      });
    }
    localStorage.setItem(LOCAL_STUDIES_KEY, JSON.stringify(localStudies));
  }

  async getStudyTemplateContent(studyTemplateInfo: StudyTemplateMetaInfo): Promise<string> {
    if (this.isUserLoggedIn()) {
      return api.getStudyTemplateContent(studyTemplateInfo.name);
    }

    const localStudies: LocalStudyEntry[] = JSON.parse(
      localStorage.getItem(LOCAL_STUDIES_KEY) || '[]'
    );
    const found = localStudies.find((s) => s.name === studyTemplateInfo.name);
    if (found) {
      return found.content;
    }
    throw new Error(`Study template ${studyTemplateInfo.name} not found`);
  }

  // --- Drawing Templates API ---

  async getDrawingTemplates(toolName: string): Promise<string[]> {
    if (this.isUserLoggedIn()) {
      return await api.getDrawingTemplates(toolName);
    }

    const localDrawings: Record<string, Record<string, string>> = JSON.parse(
      localStorage.getItem(LOCAL_DRAWINGS_KEY) || '{}'
    );
    return Object.keys(localDrawings[toolName] || {});
  }

  async loadDrawingTemplate(toolName: string, templateName: string): Promise<string> {
    if (this.isUserLoggedIn()) {
      return await api.loadDrawingTemplate(toolName, templateName);
    }

    const localDrawings: Record<string, Record<string, string>> = JSON.parse(
      localStorage.getItem(LOCAL_DRAWINGS_KEY) || '{}'
    );
    const content = localDrawings[toolName]?.[templateName];
    if (content) return content;
    throw new Error(`Drawing template ${templateName} for ${toolName} not found`);
  }

  async removeDrawingTemplate(toolName: string, templateName: string): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.removeDrawingTemplate(toolName, templateName);
      return;
    }

    const localDrawings: Record<string, Record<string, string>> = JSON.parse(
      localStorage.getItem(LOCAL_DRAWINGS_KEY) || '{}'
    );
    if (localDrawings[toolName]) {
      delete localDrawings[toolName][templateName];
      localStorage.setItem(LOCAL_DRAWINGS_KEY, JSON.stringify(localDrawings));
    }
  }

  async saveDrawingTemplate(
    toolName: string,
    templateName: string,
    content: string
  ): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.saveDrawingTemplate(toolName, templateName, content);
      return;
    }

    const localDrawings: Record<string, Record<string, string>> = JSON.parse(
      localStorage.getItem(LOCAL_DRAWINGS_KEY) || '{}'
    );
    if (!localDrawings[toolName]) {
      localDrawings[toolName] = {};
    }
    localDrawings[toolName][templateName] = content;
    localStorage.setItem(LOCAL_DRAWINGS_KEY, JSON.stringify(localDrawings));
  }

  async getChartTemplateContent(templateName: string): Promise<ChartTemplate> {
    if (this.isUserLoggedIn()) {
      return JSON.parse(await api.getChartTemplateContent(templateName));
    }
    const raw = localStorage.getItem(`chart_tpl_${templateName}`);
    if (raw) {
      return JSON.parse(raw);
    }
    throw new Error(`Chart template ${templateName} not found`);
  }

  async getAllChartTemplates(): Promise<string[]> {
    if (this.isUserLoggedIn()) return api.getAllChartTemplates();
    const raw = localStorage.getItem('tradingopen_chart_templates_list') || '[]';
    return JSON.parse(raw);
  }

  async saveChartTemplate(newName: string, theme: ChartTemplateContent): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.saveChartTemplate(newName, JSON.stringify({ content: theme }));
      return;
    }
    const list: string[] = JSON.parse(localStorage.getItem('tradingopen_chart_templates_list') || '[]');
    localStorage.setItem(`chart_tpl_${newName}`, JSON.stringify({ content: theme }));
    if (!list.includes(newName)) {
      list.push(newName);
      localStorage.setItem('tradingopen_chart_templates_list', JSON.stringify(list));
    }
  }

  async removeChartTemplate(templateName: string): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.removeChartTemplate(templateName);
      return;
    }
    const list: string[] = JSON.parse(localStorage.getItem('tradingopen_chart_templates_list') || '[]');
    const next = list.filter((t) => t !== templateName);
    localStorage.setItem('tradingopen_chart_templates_list', JSON.stringify(next));
    localStorage.removeItem(`chart_tpl_${templateName}`);
  }

  async saveLineToolsAndGroups(
    layoutId: string | undefined,
    chartId: string | number,
    state: LineToolsAndGroupsState
  ): Promise<void> {
    if (this.isUserLoggedIn()) {
      await api.saveLineTools(layoutId, String(chartId), serializeLineToolsState(state));
      return;
    }
    const key = `linetools_${layoutId || 'default'}_${chartId}`;
    localStorage.setItem(key, JSON.stringify(serializeLineToolsState(state)));
  }

  async loadLineToolsAndGroups(
    layoutId: string | undefined,
    chartId: string | number,
    requestType: LineToolsAndGroupsLoadRequestType,
    requestContext: LineToolsAndGroupsLoadRequestContext
  ): Promise<Partial<LineToolsAndGroupsState> | null> {
    if (this.isUserLoggedIn()) {
      return deserializeLineToolsState(await api.loadLineTools(layoutId, String(chartId), requestType));
    }
    const key = `linetools_${layoutId || 'default'}_${chartId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    try {
      return deserializeLineToolsState(JSON.parse(raw));
    } catch {
      return null;
    }
  }
}

function serializeLineToolsState(state: LineToolsAndGroupsState): unknown {
  return { ...state, sources: state.sources ? Array.from(state.sources.entries()) : undefined };
}

function deserializeLineToolsState(input: unknown): Partial<LineToolsAndGroupsState> | null {
  if (!input || typeof input !== 'object') return null;
  const state = input as Record<string, unknown>;
  return {
    ...state,
    sources: Array.isArray(state.sources) ? new Map(state.sources) : undefined,
  } as Partial<LineToolsAndGroupsState>;
}
