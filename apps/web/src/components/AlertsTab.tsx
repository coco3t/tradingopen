/**
 * AlertsTab Component
 * Create price/pine alerts, configure webhook URLs, and view trigger logs
 */

import React, { useState } from 'react';
import {
  Bell,
  Plus,
  Trash2,
  CheckCircle,
  AlertCircle,
  Clock,
  Send,
  ExternalLink,
} from 'lucide-react';
import { useAlertStore, LocalAlertItem } from '../stores/alertStore';
import { useChartStore } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';

export const AlertsTab: React.FC = () => {
  const { alerts, logs, pineNotifications, createAlert, toggleAlert, deleteAlert, openCreateModal } = useAlertStore();
  const { symbol } = useChartStore();
  const { t } = useTranslation();

  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [targetPrice, setTargetPrice] = useState('92000');
  const [condition, setCondition] = useState<'crossing_up' | 'crossing_down' | 'pine_alert'>(
    'crossing_up'
  );
  const [webhookUrl, setWebhookUrl] = useState('');
  const [updateError, setUpdateError] = useState('');

  const changeAlert = async (action: (id: string) => Promise<void>, id: string) => {
    setUpdateError('');
    try {
      await action(id);
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await createAlert({
      name: name || `${symbol} Alert`,
      symbol,
      exchange: 'BINANCE',
      targetPrice: Number(targetPrice),
      condition,
      webhookUrl: webhookUrl.trim() || undefined,
    });
    setIsCreating(false);
    setName('');
    setWebhookUrl('');
  };

  return (
    <div className="flex flex-col h-full bg-trading-surface text-trading-text text-xs">
      {/* Top Header */}
      <div className="h-9 border-b border-trading-border flex items-center justify-between px-3">
        <div className="flex items-center space-x-1.5 font-bold text-white">
          <Bell className="w-3.5 h-3.5 text-trading-blue" />
          <span>{t('alertsAndWebhooks')}</span>
        </div>
        <button
          onClick={openCreateModal}
          className="flex items-center space-x-1 px-2.5 py-1 bg-trading-blue hover:bg-trading-blueHover text-white rounded font-medium transition"
          data-keep-white="true"
        >
          <Plus className="w-3 h-3" />
          <span>{t('newAlert')}</span>
        </button>
      </div>

      {/* Create Alert Form */}
      {isCreating && (
        <form onSubmit={handleCreate} className="p-3 bg-trading-bg/80 border-b border-trading-border space-y-2.5 animate-fadeIn">
          <div>
            <label className="block text-[11px] text-trading-textMuted mb-1">Alert Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${symbol} Price Target`}
              className="w-full px-2 py-1 bg-trading-surface border border-trading-border rounded focus:outline-none focus:border-trading-blue"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-trading-textMuted mb-1">Condition</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as any)}
                className="w-full px-2 py-1 bg-trading-surface border border-trading-border rounded focus:outline-none focus:border-trading-blue"
              >
                <option value="crossing_up">Crossing Up</option>
                <option value="crossing_down">Crossing Down</option>
                <option value="pine_alert">Pine Alertcondition</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-trading-textMuted mb-1">Price (USDT)</label>
              <input
                type="number"
                step="any"
                required
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="w-full px-2 py-1 bg-trading-surface border border-trading-border rounded focus:outline-none focus:border-trading-blue font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-trading-textMuted mb-1">Webhook URL (Optional)</label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://webhook.site/..."
              className="w-full px-2 py-1 bg-trading-surface border border-trading-border rounded focus:outline-none focus:border-trading-blue"
            />
          </div>

          <div className="flex justify-end space-x-2 pt-1">
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="px-2.5 py-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 bg-trading-blue hover:bg-trading-blueHover text-white rounded font-bold"
            >
              Save Alert
            </button>
          </div>
        </form>
      )}

      {/* Active Alerts List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        <div className="text-[10px] font-bold text-trading-textMuted uppercase px-1">
          Active Alerts ({alerts.length})
        </div>

        {alerts.map((alt) => (
          <div
            key={alt.id}
            className="p-2.5 rounded bg-trading-bg/60 border border-trading-border hover:border-trading-borderLight transition space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white text-xs">{alt.name}</span>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={alt.isActive}
                  onChange={() => void changeAlert(toggleAlert, alt.id)}
                  className="rounded bg-trading-surface border-trading-border text-trading-blue cursor-pointer"
                  title="Toggle Alert Active"
                />
                <button
                  onClick={() => void changeAlert(deleteAlert, alt.id)}
                  className="p-1 rounded hover:bg-trading-surface text-trading-textMuted hover:text-trading-red transition"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-trading-textMuted">
              <span>{alt.symbol}</span>
              <span className="text-white font-semibold">
                {alt.condition.replace('_', ' ')} ${alt.targetPrice.toLocaleString()}
              </span>
            </div>

            {alt.webhookUrl && (
              <div className="flex items-center space-x-1 text-[10px] text-teal-400 font-mono truncate">
                <Send className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{alt.webhookUrl}</span>
              </div>
            )}
          </div>
        ))}

        {updateError && <p role="alert" className="text-trading-red">{updateError}</p>}

        {pineNotifications.length > 0 && (
          <div className="space-y-1.5 border-t border-trading-border pt-3">
            <div className="px-1 text-[10px] font-bold uppercase text-trading-textMuted">Pine Alerts</div>
            {pineNotifications.map((notification) => (
              <div key={notification.id} className="space-y-1 rounded border border-trading-border p-2">
                <div className="flex justify-between gap-2 text-trading-textMuted">
                  <span>{notification.scriptTitle}</span>
                  <time dateTime={new Date(notification.timestamp).toISOString()}>
                    {new Date(notification.timestamp).toLocaleTimeString()}
                  </time>
                </div>
                <div className="break-words">{notification.message}</div>
                {notification.deliveryError && <p className="text-trading-red">{notification.deliveryError}</p>}
              </div>
            ))}
          </div>
        )}

        {/* Trigger Logs */}
        <div className="pt-3 border-t border-trading-border">
          <div className="text-[10px] font-bold text-trading-textMuted uppercase px-1 mb-2">
            Trigger Logs & Webhooks
          </div>

          <div className="space-y-1.5 font-mono">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-2 rounded bg-trading-bg/40 border border-trading-border/60 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-1.5 text-trading-green font-bold">
                    <CheckCircle className="w-3 h-3" />
                    <span>HTTP {log.status} OK</span>
                  </div>
                  <span className="text-trading-textMuted text-[10px]">
                    {log.durationMs}ms
                  </span>
                </div>
                <div className="text-[10px] text-trading-textMuted truncate">{log.url}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
