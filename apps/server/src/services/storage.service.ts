import { store } from '../db/store';
import type { ChartLayout, ResolutionString } from '@tradingopen/shared';

export async function getAllCharts(userId: string): Promise<Array<{
  id: string;
  name: string;
  symbol: string;
  resolution: ResolutionString;
  timestamp: number;
}>> {
  const layouts = await store.getUserChartLayouts(userId);
  return layouts.map((l) => ({
    id: l.id,
    name: l.name,
    symbol: l.symbol,
    resolution: l.resolution as ResolutionString,
    timestamp: l.timestamp,
  }));
}

export async function getChartContent(userId: string, id: string): Promise<string | null> {
  const layout = await store.getChartLayout(id);
  if (!layout) return null;
  return layout.content;
}

export async function saveChart(
  userId: string,
  data: {
    id?: string;
    name: string;
    symbol: string;
    resolution: string;
    content: string;
  }
): Promise<string> {
  return store.saveChartLayout({
    id: data.id,
    userId,
    name: data.name,
    symbol: data.symbol,
    resolution: data.resolution,
    content: data.content,
  });
}

export async function removeChart(userId: string, id: string): Promise<boolean> {
  const layout = await store.getChartLayout(id);
  if (!layout) return false;
  return store.deleteChartLayout(id);
}

// Study Templates
export async function getAllStudyTemplates(userId: string): Promise<Array<{ name: string }>> {
  const list = await store.getUserStudyTemplates(userId);
  return list.map((t) => ({ name: t.name }));
}

export async function getStudyTemplateContent(userId: string, name: string): Promise<string | null> {
  const template = await store.getStudyTemplate(userId, name);
  return template ? template.content : null;
}

export async function saveStudyTemplate(userId: string, name: string, content: string): Promise<void> {
  return store.saveStudyTemplate(userId, name, content);
}

export async function removeStudyTemplate(userId: string, name: string): Promise<boolean> {
  return store.deleteStudyTemplate(userId, name);
}

// Drawing Templates
export async function getDrawingTemplates(userId: string, toolName: string): Promise<string[]> {
  return store.getUserDrawingTemplates(userId, toolName);
}

export async function loadDrawingTemplate(
  userId: string,
  toolName: string,
  templateName: string
): Promise<string | null> {
  const tpl = await store.getDrawingTemplate(userId, toolName, templateName);
  return tpl ? tpl.content : null;
}

export async function saveDrawingTemplate(
  userId: string,
  toolName: string,
  templateName: string,
  content: string
): Promise<void> {
  return store.saveDrawingTemplate(userId, toolName, templateName, content);
}

export async function removeDrawingTemplate(
  userId: string,
  toolName: string,
  templateName: string
): Promise<boolean> {
  return store.deleteDrawingTemplate(userId, toolName, templateName);
}

// Chart Templates
export async function getAllChartTemplates(userId: string): Promise<string[]> {
  return store.getUserChartTemplates(userId);
}

export async function getChartTemplateContent(userId: string, templateName: string): Promise<string | null> {
  const tpl = await store.getChartTemplate(userId, templateName);
  return tpl ? tpl.content : null;
}

export async function saveChartTemplate(userId: string, templateName: string, content: string): Promise<void> {
  return store.saveChartTemplate(userId, templateName, content);
}

export async function removeChartTemplate(userId: string, templateName: string): Promise<boolean> {
  return store.deleteChartTemplate(userId, templateName);
}

// Line tools and drawings state
export async function saveLineToolsAndGroups(
  userId: string,
  layoutId: string | undefined,
  chartId: string,
  state: any
): Promise<void> {
  const stateStr = typeof state === 'string' ? state : JSON.stringify(state);
  return store.saveLineTools(userId, layoutId, chartId, stateStr);
}

export async function loadLineToolsAndGroups(
  userId: string,
  layoutId: string | undefined,
  chartId: string,
  requestType?: string
): Promise<any | null> {
  const stateStr = await store.getLineTools(userId, layoutId, chartId);
  if (!stateStr) return null;
  try {
    return JSON.parse(stateStr);
  } catch {
    return stateStr;
  }
}
