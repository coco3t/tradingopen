import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { isSsrfSafeUrl, dispatchWebhook } from '../src/services/webhook';
import { store } from '../src/db/store';

describe('SSRF-Safe Webhook Dispatcher Tests', () => {
  it('should block localhost and loopback addresses', () => {
    expect(isSsrfSafeUrl('http://localhost:3000').safe).toBe(false);
    expect(isSsrfSafeUrl('http://127.0.0.1:8080').safe).toBe(false);
    expect(isSsrfSafeUrl('http://127.0.0.2').safe).toBe(false);
    expect(isSsrfSafeUrl('http://[::1]:80').safe).toBe(false);
  });

  it('should block AWS and cloud metadata endpoints', () => {
    expect(isSsrfSafeUrl('http://169.254.169.254/latest/meta-data/').safe).toBe(false);
    expect(isSsrfSafeUrl('http://metadata.google.internal/computeMetadata/v1/').safe).toBe(false);
  });

  it('should block private RFC1918 networks', () => {
    expect(isSsrfSafeUrl('http://10.0.0.1/api').safe).toBe(false);
    expect(isSsrfSafeUrl('http://172.16.0.1/secret').safe).toBe(false);
    expect(isSsrfSafeUrl('http://172.31.255.255').safe).toBe(false);
    expect(isSsrfSafeUrl('http://192.168.1.1').safe).toBe(false);
  });

  it('should block non-http/https protocols', () => {
    expect(isSsrfSafeUrl('file:///etc/passwd').safe).toBe(false);
    expect(isSsrfSafeUrl('gopher://127.0.0.1:6379').safe).toBe(false);
    expect(isSsrfSafeUrl('ftp://example.com/file').safe).toBe(false);
  });

  it('should allow valid public HTTPS webhooks', () => {
    expect(isSsrfSafeUrl('https://hooks.slack.com/services/T00/B00/X00').safe).toBe(true);
    expect(isSsrfSafeUrl('https://discord.com/api/webhooks/123/abc').safe).toBe(true);
    expect(isSsrfSafeUrl('https://api.telegram.org/bot123/sendMessage').safe).toBe(true);
  });

  it('dispatchWebhook should reject SSRF target and create alert_log with error status', async () => {
    const alertId = 'test-alert-1';
    const userId = 'test-user-1';

    const result = await dispatchWebhook({
      alertId,
      userId,
      url: 'http://169.254.169.254/secret',
      payload: { test: true },
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.errorMessage).toContain('SSRF Security Block');

    // Check alert logs
    const logs = await store.getAlertWebhookLogs(alertId);
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].success).toBe(false);
    expect(logs[0].errorMessage).toContain('SSRF Security Block');
  });
});
