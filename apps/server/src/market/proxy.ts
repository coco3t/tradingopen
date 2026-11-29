import { HttpsProxyAgent } from 'https-proxy-agent';
import { ProxyAgent } from 'undici';
import { config } from '../config';

export function getProxyUrl(): string | undefined {
  return config.httpsProxy || config.httpProxy || undefined;
}

export function getUndiciDispatcher(): ProxyAgent | undefined {
  const proxyUrl = getProxyUrl();
  if (proxyUrl) {
    try {
      return new ProxyAgent(proxyUrl);
    } catch (e) {
      console.warn('[Proxy] Failed to initialize ProxyAgent for:', proxyUrl, e);
    }
  }
  return undefined;
}

export function getWsProxyAgent(): HttpsProxyAgent<string> | undefined {
  const proxyUrl = getProxyUrl();
  if (proxyUrl) {
    try {
      return new HttpsProxyAgent(proxyUrl);
    } catch (e) {
      console.warn('[Proxy] Failed to initialize HttpsProxyAgent for WebSocket:', proxyUrl, e);
    }
  }
  return undefined;
}
