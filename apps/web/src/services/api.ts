/**
 * HTTP API Service for TradingOpen Web Workbench
 */

import type {
  AuthResponseDto,
  LoginRequestDto,
  RegisterRequestDto,
  User,
  PineScript,
  CreatePineScriptDto,
  UpdatePineScriptDto,
  Watchlist,
  CreateWatchlistDto,
  UpdateWatchlistDto,
  Alert,
  CreateAlertDto,
  UpdateAlertDto,
  WebhookLog,
  PaperAccount,
  PaperOrder,
  PaperPosition,
  PaperFill,
  CreatePaperOrderDto,
  ResetPaperAccountDto,
  Bar,
  SymbolMeta,
  TickerQuote,
  ExchangeId,
  ResolutionString,
  ChartLayout,
  ChartStudyTemplate,
  ChartDrawingTemplate,
} from '@tradingopen/shared';

const API_BASE = '/api';

class ApiClient {
  private token: string | null = null;

  constructor() {
    this.token = localStorage.getItem('tradingopen_auth_token');
  }

  setToken(token: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('tradingopen_auth_token', token);
    } else {
      localStorage.removeItem('tradingopen_auth_token');
    }
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers || {});
    if (options.body != null && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText }));
      throw new Error(errorData.message || errorData.error || `Request failed with status ${response.status}`);
    }

    return response.json();
  }

  // --- Auth Endpoints ---
  async login(dto: LoginRequestDto): Promise<AuthResponseDto> {
    const res = await this.request<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
    this.setToken(res.token);
    return res;
  }

  async register(dto: RegisterRequestDto): Promise<AuthResponseDto> {
    const res = await this.request<AuthResponseDto>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
    this.setToken(res.token);
    return res;
  }

  async getMe(): Promise<User> {
    return (await this.request<{ user: User }>('/auth/me')).user;
  }

  logout() {
    this.setToken(null);
  }

  // --- Market Data Endpoints ---
  async getSymbols(exchange?: ExchangeId, search?: string, signal?: AbortSignal): Promise<SymbolMeta[]> {
    return (await this.getSymbolsWithSource(exchange, search, signal)).symbols;
  }

  async getSymbolsWithSource(exchange?: ExchangeId, search?: string, signal?: AbortSignal): Promise<{ symbols: SymbolMeta[]; source: string | null }> {
    const params = new URLSearchParams();
    if (exchange) params.append('exchange', exchange);
    if (search) params.append('search', search);
    const res = await this.request<any>(`/market/symbols?${params.toString()}`, { signal });
    if (Array.isArray(res)) return { symbols: res, source: null };
    if (res && Array.isArray(res.symbols)) return { symbols: res.symbols, source: typeof res.source === 'string' ? res.source : null };
    throw new Error('Invalid market symbols response');
  }

  async getHistory(
    symbol: string,
    resolution: ResolutionString,
    from: number,
    to: number,
    exchange: ExchangeId = 'BINANCE',
    countBack?: number
  ): Promise<Bar[]> {
    return (await this.getHistoryWithSource(symbol, resolution, from, to, exchange, countBack)).bars;
  }

  async getHistoryWithSource(
    symbol: string, resolution: ResolutionString, from: number, to: number,
    exchange: ExchangeId = 'BINANCE', countBack?: number
  ): Promise<{ bars: Bar[]; source: string | null }> {
    const fromSec = from > 1e11 ? Math.floor(from / 1000) : from;
    const toSec = to > 1e11 ? Math.floor(to / 1000) : to;
    const params = new URLSearchParams({
      symbol,
      resolution,
      from: fromSec.toString(),
      to: toSec.toString(),
      exchange,
    });
    if (countBack) {
      params.append('countBack', countBack.toString());
    }
    const res = await this.request<any>(`/market/bars?${params.toString()}`);
    if (Array.isArray(res)) return { bars: res, source: null };
    if (res && Array.isArray(res.bars)) return { bars: res.bars, source: typeof res.source === 'string' ? res.source : null };
    throw new Error('Invalid market history response');
  }

  async getQuote(symbol: string, exchange: ExchangeId = 'BINANCE'): Promise<TickerQuote | null> {
    return (await this.getQuoteWithSource(symbol, exchange)).quote;
  }

  async getQuoteWithSource(symbol: string, exchange: ExchangeId = 'BINANCE'): Promise<{ quote: TickerQuote; source: string | null }> {
    const res = await this.request<any>(`/market/ticker?symbol=${encodeURIComponent(symbol)}&exchange=${exchange}`);
    const quote = res?.quote ?? res;
    if (!quote || !Number.isFinite(quote.lastPrice)) throw new Error('Invalid market ticker response');
    return { quote, source: typeof res.source === 'string' ? res.source : null };
  }

  // --- Pine Scripts Endpoints ---
  async getScripts(authorId?: string): Promise<PineScript[]> {
    const params = authorId ? `?authorId=${authorId}` : '';
    const res = await this.request<any>(`/scripts${params}`).catch(() => null);
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.scripts)) return res.scripts;
    return [];
  }

  async getCommunityScripts(): Promise<PineScript[]> {
    const res = await this.request<any>('/scripts/community').catch(() => null);
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.scripts)) return res.scripts;
    if (res && Array.isArray(res.items)) return res.items;
    return [];
  }

  async getTemplates(): Promise<PineScript[]> {
    const res = await this.request<any>('/scripts/templates').catch(() => null);
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.templates)) return res.templates;
    return [];
  }

  async getScriptById(id: string): Promise<PineScript> {
    return this.request<PineScript>(`/scripts/${id}`);
  }

  async createScript(dto: CreatePineScriptDto): Promise<PineScript> {
    return this.request<PineScript>('/scripts', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async updateScript(id: string, dto: UpdatePineScriptDto): Promise<PineScript> {
    return this.request<PineScript>(`/scripts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    });
  }

  async deleteScript(id: string): Promise<void> {
    return this.request<void>(`/scripts/${id}`, { method: 'DELETE' });
  }

  // --- Storage Endpoints (IExternalSaveLoadAdapter backend) ---
  async getAllCharts(): Promise<Array<Pick<ChartLayout, 'id' | 'name' | 'symbol' | 'resolution' | 'timestamp'>>> {
    const response = await this.request<{ data: Array<Pick<ChartLayout, 'id' | 'name' | 'symbol' | 'resolution' | 'timestamp'>> }>('/storage/charts');
    return response.data;
  }

  async saveChart(chart: Partial<ChartLayout>): Promise<{ id: string }> {
    return this.request<{ id: string }>('/storage/charts', {
      method: 'POST',
      body: JSON.stringify(chart),
    });
  }

  async getChartContent(chartId: string | number): Promise<string> {
    const res = await this.request<{ content: string }>(`/storage/charts/${encodeURIComponent(chartId)}`);
    return res.content;
  }

  async removeChart(chartId: string | number): Promise<void> {
    return this.request<void>(`/storage/charts/${encodeURIComponent(chartId)}`, { method: 'DELETE' });
  }

  async getAllStudyTemplates(): Promise<ChartStudyTemplate[]> {
    const response = await this.request<{ data: ChartStudyTemplate[] }>('/storage/study-templates');
    return response.data;
  }

  async saveStudyTemplate(template: Partial<ChartStudyTemplate>): Promise<void> {
    return this.request<void>('/storage/study-templates', {
      method: 'POST',
      body: JSON.stringify(template),
    });
  }

  async getStudyTemplateContent(name: string): Promise<string> {
    const res = await this.request<{ content: string }>(`/storage/study-templates/${encodeURIComponent(name)}`);
    return res.content;
  }

  async removeStudyTemplate(name: string): Promise<void> {
    return this.request<void>(`/storage/study-templates/${encodeURIComponent(name)}`, { method: 'DELETE' });
  }

  async getDrawingTemplates(toolName: string): Promise<string[]> {
    const response = await this.request<{ data: string[] }>(`/storage/drawing-templates/${encodeURIComponent(toolName)}`);
    return response.data;
  }

  async saveDrawingTemplate(tool: string, name: string, content: string): Promise<void> {
    return this.request<void>('/storage/drawing-templates', {
      method: 'POST',
      body: JSON.stringify({ toolName: tool, templateName: name, content }),
    });
  }

  async loadDrawingTemplate(tool: string, name: string): Promise<string> {
    const res = await this.request<{ content: string }>(
      `/storage/drawing-templates/${encodeURIComponent(tool)}/${encodeURIComponent(name)}`
    );
    return res.content;
  }

  async removeDrawingTemplate(tool: string, name: string): Promise<void> {
    return this.request<void>(
      `/storage/drawing-templates/${encodeURIComponent(tool)}/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    );
  }

  async getAllChartTemplates(): Promise<string[]> {
    return (await this.request<{ data: string[] }>('/storage/chart-templates')).data;
  }

  async getChartTemplateContent(name: string): Promise<string> {
    return (await this.request<{ content: string }>(`/storage/chart-templates/${encodeURIComponent(name)}`)).content;
  }

  async saveChartTemplate(templateName: string, content: string): Promise<void> {
    await this.request('/storage/chart-templates', { method: 'POST', body: JSON.stringify({ templateName, content }) });
  }

  async removeChartTemplate(name: string): Promise<void> {
    await this.request(`/storage/chart-templates/${encodeURIComponent(name)}`, { method: 'DELETE' });
  }

  async saveLineTools(layoutId: string | undefined, chartId: string, state: unknown): Promise<void> {
    await this.request('/storage/line-tools', { method: 'POST', body: JSON.stringify({ layoutId, chartId, state }) });
  }

  async loadLineTools(layoutId: string | undefined, chartId: string, requestType: string): Promise<unknown> {
    const params = new URLSearchParams({ chartId, requestType });
    if (layoutId) params.set('layoutId', layoutId);
    return (await this.request<{ data: unknown }>(`/storage/line-tools?${params}`)).data;
  }

  // --- Watchlists Endpoints ---
  async getWatchlists(): Promise<Watchlist[]> {
    return this.request<Watchlist[]>('/watchlists').catch(() => []);
  }

  async createWatchlist(dto: CreateWatchlistDto): Promise<Watchlist> {
    return this.request<Watchlist>('/watchlists', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async updateWatchlist(id: string, dto: UpdateWatchlistDto): Promise<Watchlist> {
    return this.request<Watchlist>(`/watchlists/${id}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    });
  }

  async deleteWatchlist(id: string): Promise<void> {
    return this.request<void>(`/watchlists/${id}`, { method: 'DELETE' });
  }

  // --- Alerts Endpoints ---
  async getAlerts(): Promise<Alert[]> {
    return (await this.request<{ alerts: Alert[] }>('/alerts')).alerts;
  }

  async triggerPineAlert(alertId: string, message: string, price: number, scope?: { layoutId: string; chartId: string }): Promise<void> {
    await this.request('/alerts/trigger', {
      method: 'POST',
      body: JSON.stringify({ alertId, message, price, ...scope }),
    });
  }

  async createAlert(dto: CreateAlertDto): Promise<Alert> {
    return this.request<Alert>('/alerts', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async updateAlert(id: string, dto: UpdateAlertDto): Promise<Alert> {
    return this.request<Alert>(`/alerts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    });
  }

  async deleteAlert(id: string): Promise<void> {
    return this.request<void>(`/alerts/${id}`, { method: 'DELETE' });
  }

  async getWebhookLogs(alertId?: string): Promise<WebhookLog[]> {
    const params = alertId ? `?alertId=${alertId}` : '';
    return this.request<WebhookLog[]>(`/alerts/logs${params}`).catch(() => []);
  }

  // --- Paper Trading Endpoints ---
  async getPaperAccount(): Promise<PaperAccount> {
    return this.request<PaperAccount>('/paper/account');
  }

  async getPaperPositions(): Promise<PaperPosition[]> {
    return this.request<PaperPosition[]>('/paper/positions').catch(() => []);
  }

  async getPaperOrders(): Promise<PaperOrder[]> {
    return this.request<PaperOrder[]>('/paper/orders').catch(() => []);
  }

  async getPaperFills(): Promise<PaperFill[]> {
    return this.request<PaperFill[]>('/paper/fills').catch(() => []);
  }

  async createPaperOrder(dto: CreatePaperOrderDto): Promise<PaperOrder> {
    return this.request<PaperOrder>('/paper/orders', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  async cancelPaperOrder(orderId: string): Promise<void> {
    return this.request<void>(`/paper/orders/${orderId}`, { method: 'DELETE' });
  }

  async closePaperPosition(symbol: string): Promise<void> {
    return this.request<void>(`/paper/positions/${encodeURIComponent(symbol)}/close`, {
      method: 'POST',
    });
  }

  async reversePaperPosition(symbol: string): Promise<void> {
    return this.request<void>(`/paper/positions/${encodeURIComponent(symbol)}/reverse`, {
      method: 'POST',
    });
  }

  async resetPaperAccount(dto: ResetPaperAccountDto = {}): Promise<PaperAccount> {
    return this.request<PaperAccount>('/paper/reset', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }
}

export const api = new ApiClient();
