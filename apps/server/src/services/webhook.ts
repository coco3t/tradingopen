import { fetch } from 'undici';
import { getUndiciDispatcher } from '../market/proxy';
import { store } from '../db/store';
import { config } from '../config';

// SSRF Safety validator
export function isSsrfSafeUrl(rawUrl: string, allowLocalForTesting = false): { safe: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { safe: false, reason: `Unsupported protocol: ${parsed.protocol}` };
    }

    let host = parsed.hostname.toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) {
      host = host.slice(1, -1);
    }

    // In unit/integration tests with a local mock server, allow loopback if requested
    if (allowLocalForTesting || (config.isTest && process.env.ALLOW_LOCAL_WEBHOOKS === 'true')) {
      return { safe: true };
    }

    // Block loopback addresses
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local')
    ) {
      return { safe: false, reason: 'Loopback and localhost destinations are prohibited' };
    }

    // Block AWS / Cloud metadata service
    if (host === '169.254.169.254' || host === 'metadata.google.internal') {
      return { safe: false, reason: 'Cloud metadata IP access is strictly prohibited' };
    }

    // Block Private IPv4 ranges
    const ipv4Regex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
    const match = host.match(ipv4Regex);
    if (match) {
      const b0 = parseInt(match[1], 10);
      const b1 = parseInt(match[2], 10);

      // 10.0.0.0/8
      if (b0 === 10) return { safe: false, reason: 'Private network (10.0.0.0/8) is prohibited' };
      // 172.16.0.0/12
      if (b0 === 172 && b1 >= 16 && b1 <= 31) return { safe: false, reason: 'Private network (172.16.0.0/12) is prohibited' };
      // 192.168.0.0/16
      if (b0 === 192 && b1 === 168) return { safe: false, reason: 'Private network (192.168.0.0/16) is prohibited' };
      // 169.254.0.0/16
      if (b0 === 169 && b1 === 254) return { safe: false, reason: 'Link-local IP (169.254.0.0/16) is prohibited' };
      // 127.0.0.0/8
      if (b0 === 127) return { safe: false, reason: 'Loopback network is prohibited' };
    }

    return { safe: true };
  } catch (e: any) {
    return { safe: false, reason: `Invalid URL format: ${e.message}` };
  }
}

export interface WebhookDispatchResult {
  success: boolean;
  status: number;
  responseBody?: string;
  durationMs: number;
  errorMessage?: string;
}

export async function dispatchWebhook(params: {
  alertId: string;
  userId: string;
  url: string;
  payload: Record<string, unknown>;
  allowLocalForTesting?: boolean;
}): Promise<WebhookDispatchResult> {
  const startTime = Date.now();
  const check = isSsrfSafeUrl(params.url, params.allowLocalForTesting);

  if (!check.safe) {
    const result: WebhookDispatchResult = {
      success: false,
      status: 400,
      durationMs: Date.now() - startTime,
      errorMessage: `SSRF Security Block: ${check.reason}`,
    };

    await store.createWebhookLog({
      alertId: params.alertId,
      userId: params.userId,
      url: params.url,
      payload: params.payload,
      status: result.status,
      success: false,
      durationMs: result.durationMs,
      errorMessage: result.errorMessage,
    });

    return result;
  }

  const dispatcher = getUndiciDispatcher();
  try {
    const res = await fetch(params.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'TradingOpen-Webhook-Dispatcher/1.0',
      },
      body: JSON.stringify(params.payload),
      dispatcher,
      signal: AbortSignal.timeout(5000), // Strict 5-second timeout
    });

    const durationMs = Date.now() - startTime;
    let bodyText = '';
    try {
      bodyText = (await res.text()).slice(0, 1000); // Truncate response
    } catch {}

    const success = res.ok;
    const result: WebhookDispatchResult = {
      success,
      status: res.status,
      responseBody: bodyText,
      durationMs,
      errorMessage: success ? undefined : `HTTP error ${res.status}: ${res.statusText}`,
    };

    await store.createWebhookLog({
      alertId: params.alertId,
      userId: params.userId,
      url: params.url,
      payload: params.payload,
      status: result.status,
      responseBody: result.responseBody,
      success,
      durationMs,
      errorMessage: result.errorMessage,
    });

    return result;
  } catch (err: any) {
    const durationMs = Date.now() - startTime;
    const isTimeout = err.name === 'TimeoutError' || err.name === 'AbortError';
    const errorMsg = isTimeout ? 'Webhook timed out after 5000ms' : (err.message || 'Network error');

    const result: WebhookDispatchResult = {
      success: false,
      status: isTimeout ? 408 : 500,
      durationMs,
      errorMessage: errorMsg,
    };

    await store.createWebhookLog({
      alertId: params.alertId,
      userId: params.userId,
      url: params.url,
      payload: params.payload,
      status: result.status,
      success: false,
      durationMs,
      errorMessage: errorMsg,
    });

    return result;
  }
}
