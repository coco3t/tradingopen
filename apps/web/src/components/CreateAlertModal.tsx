/**
 * CreateAlertModal Component
 * TradingView Desktop-style Create Alert dialog matching:
 * - Main view: Symbol pill, Condition (Source / Operator / Value), Trigger dropdown,
 *   Expiration dropdown, Message sub-view, Notifications sub-view.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Check,
  Calendar,
  AlarmClock,
  Repeat,
  ArrowLeftRight,
} from 'lucide-react';
import { useAlertStore } from '../stores/alertStore';
import { useChartStore } from '../stores/chartStore';
import { parseMarketChartSymbol } from '../services/pineMarketData';
import { useWatchlistStore } from '../stores/watchlistStore';
import { usePineStore } from '../stores/pineStore';

type ModalView = 'main' | 'notifications' | 'message';
type TriggerMode = 'once' | 'every_time';
type ExpirationPreset = 'open_ended' | 'end_of_day' | '1w' | '1m' | 'custom';
type OperatorType = 'crossing' | 'crossing_up' | 'crossing_down' | 'greater_than' | 'less_than';

function formatZhDateTime(date: Date): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}年${m}月${d}日 ${hh}:${mm}`;
}

function formatShortDate(date: Date): string {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${m}月${d}日 ${hh}:${mm}`;
}

export const CreateAlertModal: React.FC = () => {
  const isOpen = useAlertStore((s) => s.isCreateModalOpen);
  const closeModal = useAlertStore((s) => s.closeCreateModal);
  const createAlert = useAlertStore((s) => s.createAlert);

  const symbol = useChartStore((s) => s.symbol);
  const interval = useChartStore((s) => s.interval);
  const theme = useChartStore((s) => s.theme);
  const locale = useChartStore((s) => s.locale);
  const openRightSidebarTab = useChartStore((s) => s.openRightSidebarTab);
  const quotes = useWatchlistStore((s) => s.quotes);
  const activeIndicators = usePineStore((s) => s.activeIndicators);

  const isZh = locale === 'zh';
  const isLight = theme === 'light';

  const [view, setView] = useState<ModalView>('main');
  const [source, setSource] = useState<string>('price');
  const [operator, setOperator] = useState<OperatorType>('crossing');
  const [priceStr, setPriceStr] = useState<string>('');
  const priceEdited = useRef(false);
  const [triggerMode, setTriggerMode] = useState<TriggerMode>('every_time');
  const [triggerOpen, setTriggerOpen] = useState(false);
  const [expPreset, setExpPreset] = useState<ExpirationPreset>('1m');
  const [expOpen, setExpOpen] = useState(false);
  const [customExp, setCustomExp] = useState<string>('');

  // Message state
  const [alertName, setAlertName] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Notifications state
  const [notifyApp, setNotifyApp] = useState(true);
  const [notifyPopup, setNotifyPopup] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [notifyWebhook, setNotifyWebhook] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [notifySound, setNotifySound] = useState(true);
  const [soundTone, setSoundTone] = useState<'beep' | 'chime' | 'bell'>('beep');
  const [soundFreq, setSoundFreq] = useState<'once' | 'loop'>('once');
  const [notifyPlainText, setNotifyPlainText] = useState(false);
  const [schedule, setSchedule] = useState('24/7');

  useEffect(() => {
    if (!isOpen) return;
    setView('main');
    setTriggerOpen(false);
    setExpOpen(false);
    priceEdited.current = false;
    setPriceStr('');
    setAlertName('');
    setCustomMessage('');
    setSubmitError('');
  }, [isOpen, symbol, interval]);

  useEffect(() => {
    if (!isOpen || priceEdited.current) return;
    let market;
    try { market = parseMarketChartSymbol(symbol); } catch { return; }
    const quote = quotes[market.symbol];
    const price = quote?.exchange === market.exchange ? quote.lastPrice : undefined;
    if (price === undefined || !Number.isFinite(price) || price <= 0) return;
    const decimals = price >= 1000 ? 1 : price >= 1 ? 2 : 4;
    setPriceStr(price.toFixed(decimals));
  }, [isOpen, symbol, interval, quotes]);

  if (!isOpen) return null;

  const now = new Date();
  const eod = new Date(now);
  eod.setHours(23, 59, 0, 0);
  const oneWeek = new Date(now.getTime() + 7 * 86400 * 1000);
  const oneMonth = new Date(now);
  oneMonth.setMonth(oneMonth.getMonth() + 1);

  const getExpLabel = () => {
    if (expPreset === 'open_ended') return isZh ? '无限制' : 'Open-ended';
    if (expPreset === 'end_of_day') return formatZhDateTime(eod);
    if (expPreset === '1w') return formatZhDateTime(oneWeek);
    if (expPreset === '1m') return formatZhDateTime(oneMonth);
    if (customExp) return customExp.replace('T', ' ');
    return formatZhDateTime(oneMonth);
  };

  const operatorLabels: Record<OperatorType, string> = isZh
    ? {
        crossing: '穿过',
        crossing_up: '上穿',
        crossing_down: '下穿',
        greater_than: '大于',
        less_than: '小于',
      }
    : {
        crossing: 'Crossing',
        crossing_up: 'Crossing Up',
        crossing_down: 'Crossing Down',
        greater_than: 'Greater Than',
        less_than: 'Less Than',
      };

  const defaultMessageText = `${symbol} ${operatorLabels[operator]} ${priceStr || '—'}`;

  const notifySummary = [
    notifyApp ? 'App' : null,
    notifyPopup ? (isZh ? '弹窗' : 'Popup') : null,
    notifyEmail ? (isZh ? '邮件' : 'Email') : null,
    notifyWebhook ? 'Webhook' : null,
    notifySound ? (isZh ? '声音' : 'Sound') : null,
  ]
    .filter(Boolean)
    .join(', ');

  const handleSubmit = async () => {
    const numPrice = parseFloat(priceStr);
    const mappedCond: 'crossing_up' | 'crossing_down' | 'pine_alert' =
      source !== 'price'
        ? 'pine_alert'
        : operator === 'crossing_down' || operator === 'less_than'
          ? 'crossing_down'
          : 'crossing_up';

    if (source === 'price' && (!Number.isFinite(numPrice) || numPrice <= 0)) {
      setSubmitError(isZh ? '请输入有效价格。' : 'Enter a valid price.');
      return;
    }
    const indicator = activeIndicators.find((item) => item.scriptId === source);
    if (mappedCond === 'pine_alert' && !indicator) {
      setSubmitError(isZh ? '请选择图表上的 Pine 脚本。' : 'Select a Pine script on the chart.');
      return;
    }
    const market = parseMarketChartSymbol(symbol);
    setSubmitError('');
    setIsSubmitting(true);
    try {
      await createAlert({
        name: alertName.trim() || customMessage.trim() || indicator?.title || defaultMessageText,
        ...market,
        targetPrice: Number.isFinite(numPrice) ? numPrice : 0,
        condition: mappedCond,
        scriptId: indicator?.scriptId,
        resolution: interval,
        once: triggerMode === 'once',
        messageTemplate: customMessage.trim() || undefined,
        webhookUrl: notifyWebhook && webhookUrl.trim() ? webhookUrl.trim() : undefined,
      });
      closeModal();
      const current = useChartStore.getState();
      if (!current.isRightSidebarOpen || current.rightSidebarTab !== 'alerts') openRightSidebarTab('alerts');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const cardBg = isLight ? 'bg-white text-[#131722]' : 'bg-[#1e222d] text-[#d1d4dc]';
  const borderCol = isLight ? 'border-[#e0e3eb]' : 'border-[#2a2e39]';
  const inputCls = isLight
    ? 'h-[36px] rounded-[6px] border border-[#e0e3eb] bg-white px-3 text-[13px] text-[#131722] focus:border-[#2962ff] focus:outline-none'
    : 'h-[36px] rounded-[6px] border border-[#363a45] bg-[#131722] px-3 text-[13px] text-[#d1d4dc] focus:border-[#2962ff] focus:outline-none';

  const renderCheckbox = (
    checked: boolean,
    onChange: (v: boolean) => void,
    title: string,
    desc?: string
  ) => (
    <label className="flex items-start space-x-2.5 cursor-pointer select-none">
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`mt-0.5 w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center shrink-0 transition ${
          checked
            ? isLight
              ? 'bg-[#131722] border-[#131722] text-white'
              : 'bg-[#2962ff] border-[#2962ff] text-white'
            : isLight
              ? 'bg-white border-[#b2b5be]'
              : 'bg-[#131722] border-[#434651]'
        }`}
        data-keep-white={checked ? 'true' : undefined}
      >
        {checked && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
      </button>
      <div className="min-w-0">
        <div className="text-[13px] font-medium leading-snug">{title}</div>
        {desc && <div className="text-[11px] text-trading-textMuted mt-0.5 leading-snug">{desc}</div>}
      </div>
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        className={`w-[440px] max-w-[94vw] rounded-[12px] border ${borderCol} ${cardBg} shadow-2xl overflow-visible flex flex-col`}
      >
        {/* MAIN VIEW */}
        {view === 'main' && (
          <>
            {/* Header */}
            <div className={`flex items-center justify-between px-5 py-4 border-b ${borderCol}`}>
              <div className="flex items-center space-x-2 min-w-0">
                <h2 className="text-[16px] font-bold shrink-0">
                  {isZh ? '在创建警报' : 'Create Alert on'}
                </h2>
                <div className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full bg-trading-surfaceHover text-xs font-bold">
                  <span
                    className="w-4 h-4 rounded-full bg-[#f7931a] text-white flex items-center justify-center text-[9px]"
                    data-keep-white="true"
                  >
                    {symbol.slice(0, 1)}
                  </span>
                  <span>{symbol}</span>
                </div>
              </div>
              <button
                onClick={closeModal}
                className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-4">
              {/* Condition Block */}
              <div className="grid grid-cols-[76px_1fr] gap-x-3 gap-y-2.5 items-start">
                <span className="text-[13px] text-trading-textMuted pt-2">
                  {isZh ? '条件' : 'Condition'}
                </span>
                <div className="space-y-2">
                  {/* Source: Price or Active Indicator */}
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    className={`${inputCls} w-full`}
                  >
                    <option value="price">{isZh ? '价格' : 'Price'}</option>
                    {activeIndicators.map((ind) => (
                      <option key={ind.scriptId} value={ind.scriptId}>
                        {ind.title}
                      </option>
                    ))}
                  </select>

                  {/* Operator */}
                  <div className="relative">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-trading-textMuted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={operator}
                      onChange={(e) => setOperator(e.target.value as OperatorType)}
                      className={`${inputCls} w-full pl-8`}
                    >
                      {(['crossing', 'crossing_up', 'crossing_down', 'greater_than', 'less_than'] as OperatorType[]).map(
                        (op) => (
                          <option key={op} value={op}>
                            {operatorLabels[op]}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  {/* Value Row */}
                  {source === 'price' && (
                    <div className="grid grid-cols-[1fr_1.35fr] gap-2">
                      <select className={`${inputCls} w-full`} defaultValue="value">
                        <option value="value">{isZh ? '值' : 'Value'}</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        value={priceStr}
                        onChange={(e) => { priceEdited.current = true; setPriceStr(e.target.value); }}
                        className={`${inputCls} w-full font-mono`}
                        placeholder="0.0"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className={`border-t ${borderCol}`} />

              {/* Trigger / Expiration / Message / Notifications */}
              <div className="space-y-3 text-[13px]">
                {/* Trigger */}
                <div className="grid grid-cols-[76px_1fr] gap-x-3 items-center relative">
                  <span className="text-trading-textMuted">{isZh ? '触发' : 'Trigger'}</span>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setTriggerOpen(!triggerOpen);
                        setExpOpen(false);
                      }}
                      className="inline-flex items-center space-x-1 px-2 py-1 -ml-2 rounded hover:bg-trading-surfaceHover font-medium transition"
                    >
                      <span>
                        {triggerMode === 'once'
                          ? isZh
                            ? '仅一次'
                            : 'Only once'
                          : isZh
                            ? '每次'
                            : 'Every time'}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-trading-textMuted" />
                    </button>

                    {triggerOpen && (
                      <div
                        className={`absolute left-0 top-9 w-[290px] rounded-[10px] border ${borderCol} ${cardBg} shadow-2xl p-1.5 z-50 space-y-1`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setTriggerMode('once');
                            setTriggerOpen(false);
                          }}
                          className={`w-full flex items-start space-x-2.5 p-2.5 rounded-[8px] text-left transition ${
                            triggerMode === 'once'
                              ? 'bg-[#131722] text-white'
                              : 'hover:bg-trading-surfaceHover'
                          }`}
                          data-keep-white={triggerMode === 'once' ? 'true' : undefined}
                        >
                          <AlarmClock className="w-4 h-4 mt-0.5 shrink-0" />
                          <div>
                            <div className="text-xs font-bold">{isZh ? '仅一次' : 'Only once'}</div>
                            <div className="text-[11px] opacity-75 mt-0.5">
                              {isZh ? '满足条件时触发一次' : 'Trigger once when condition is met'}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTriggerMode('every_time');
                            setTriggerOpen(false);
                          }}
                          className={`w-full flex items-start space-x-2.5 p-2.5 rounded-[8px] text-left transition ${
                            triggerMode === 'every_time'
                              ? 'bg-[#131722] text-white'
                              : 'hover:bg-trading-surfaceHover'
                          }`}
                          data-keep-white={triggerMode === 'every_time' ? 'true' : undefined}
                        >
                          <Repeat className="w-4 h-4 mt-0.5 shrink-0" />
                          <div>
                            <div className="text-xs font-bold">{isZh ? '每次' : 'Every time'}</div>
                            <div className="text-[11px] opacity-75 mt-0.5">
                              {isZh
                                ? '当满足条件时，每分钟触发一次'
                                : 'Trigger every time condition is met (once per minute)'}
                            </div>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Expiration */}
                <div className="grid grid-cols-[76px_1fr] gap-x-3 items-center relative">
                  <span className="text-trading-textMuted">{isZh ? '到期时间' : 'Expiration'}</span>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setExpOpen(!expOpen);
                        setTriggerOpen(false);
                      }}
                      className="inline-flex items-center space-x-1 px-2 py-1 -ml-2 rounded hover:bg-trading-surfaceHover font-medium transition"
                    >
                      <span>{getExpLabel()}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-trading-textMuted" />
                    </button>

                    {expOpen && (
                      <div
                        className={`absolute left-0 top-9 w-[260px] rounded-[10px] border ${borderCol} ${cardBg} shadow-2xl p-1.5 z-50 space-y-0.5`}
                      >
                        {(
                          [
                            { id: 'open_ended', label: isZh ? '无限制' : 'Open-ended', sub: isZh ? '不会过期' : 'Never expires' },
                            { id: 'end_of_day', label: isZh ? '日终' : 'End of day', sub: formatShortDate(eod) },
                            { id: '1w', label: isZh ? '1周' : '1 week', sub: formatShortDate(oneWeek) },
                            { id: '1m', label: isZh ? '1个月' : '1 month', sub: formatShortDate(oneMonth) },
                          ] as const
                        ).map((opt) => {
                          const active = expPreset === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setExpPreset(opt.id);
                                setExpOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-[7px] text-xs transition ${
                                active ? 'bg-[#131722] text-white font-semibold' : 'hover:bg-trading-surfaceHover'
                              }`}
                              data-keep-white={active ? 'true' : undefined}
                            >
                              <span>{opt.label}</span>
                              <span className={active ? 'opacity-85' : 'text-trading-textMuted'}>{opt.sub}</span>
                            </button>
                          );
                        })}

                        <div className={`pt-1 mt-1 border-t ${borderCol} px-2 py-1.5`}>
                          <div className="flex items-center justify-between text-xs text-trading-textMuted mb-1">
                            <span>{isZh ? '自定义日期' : 'Custom date'}</span>
                            <Calendar className="w-3.5 h-3.5" />
                          </div>
                          <input
                            type="datetime-local"
                            value={customExp}
                            onChange={(e) => {
                              setCustomExp(e.target.value);
                              setExpPreset('custom');
                            }}
                            className={`${inputCls} w-full h-8 text-xs`}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Message Row */}
                <div className="grid grid-cols-[76px_1fr] gap-x-3 items-center">
                  <span className="text-trading-textMuted">{isZh ? '消息' : 'Message'}</span>
                  <button
                    type="button"
                    onClick={() => setView('message')}
                    className="inline-flex items-center justify-between px-2 py-1 -ml-2 rounded hover:bg-trading-surfaceHover text-left transition min-w-0"
                  >
                    <span className="truncate font-medium">
                      {customMessage.trim() || defaultMessageText}
                    </span>
                    <ChevronRight className="w-4 h-4 text-trading-textMuted shrink-0 ml-1" />
                  </button>
                </div>

                {/* Notifications Row */}
                <div className="grid grid-cols-[76px_1fr] gap-x-3 items-center">
                  <span className="text-trading-textMuted">{isZh ? '通知' : 'Notifications'}</span>
                  <button
                    type="button"
                    onClick={() => setView('notifications')}
                    className="inline-flex items-center justify-between px-2 py-1 -ml-2 rounded hover:bg-trading-surfaceHover text-left transition min-w-0"
                  >
                    <span className="truncate font-medium">
                      {notifySummary || (isZh ? '未开启通知' : 'None')}
                    </span>
                    <ChevronRight className="w-4 h-4 text-trading-textMuted shrink-0 ml-1" />
                  </button>
                </div>
              </div>
            </div>

            {submitError && <p role="alert" className="px-5 pb-2 text-xs text-trading-red">{submitError}</p>}
            <div className={`flex items-center justify-end space-x-2 px-5 py-3.5 border-t ${borderCol}`}>
              <button
                type="button"
                onClick={closeModal}
                className={`px-4 py-1.5 rounded-[7px] border ${borderCol} text-xs font-medium hover:bg-trading-surfaceHover transition`}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="px-4 py-1.5 rounded-[7px] bg-[#131722] hover:bg-[#2a2e39] dark:bg-[#2962ff] dark:hover:bg-[#1e53e5] text-white text-xs font-semibold transition disabled:opacity-50"
                data-keep-white="true"
              >
                {isZh ? '创建' : 'Create'}
              </button>
            </div>
          </>
        )}

        {/* NOTIFICATIONS SUB-VIEW */}
        {view === 'notifications' && (
          <>
            <div className={`flex items-center justify-between px-4 py-3.5 border-b ${borderCol}`}>
              <button
                type="button"
                onClick={() => setView('main')}
                className="flex items-center space-x-1.5 text-[15px] font-bold hover:text-trading-blue transition"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{isZh ? '通知' : 'Notifications'}</span>
              </button>
              <button
                onClick={closeModal}
                className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4 max-h-[65vh] overflow-y-auto">
              {renderCheckbox(
                notifyApp,
                setNotifyApp,
                isZh ? '在app中通知' : 'Notify in app',
                isZh ? '在移动app中提供推送通知。' : 'Get push notifications in the mobile app.'
              )}
              {renderCheckbox(
                notifyPopup,
                setNotifyPopup,
                isZh ? '显示弹窗通知' : 'Show toast notification',
                isZh ? '在页面角落显示现场通知。' : 'Show live toast notifications in the corner.'
              )}
              {renderCheckbox(
                notifyEmail,
                setNotifyEmail,
                isZh ? '发送电子邮件' : 'Send email',
                isZh ? '向您在账户设置指定的地址发送电子邮件通知。' : 'Send email to your account address.'
              )}

              <div className="space-y-2">
                {renderCheckbox(
                  notifyWebhook,
                  setNotifyWebhook,
                  'Webhook URL',
                  isZh ? '当警报触发时，向您指定的URL发送POST请求。' : 'Send a POST request to your URL when triggered.'
                )}
                {notifyWebhook && (
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://webhook.site/..."
                    className={`${inputCls} w-full ml-6 max-w-[calc(100%-24px)]`}
                  />
                )}
              </div>

              <div className="space-y-2">
                {renderCheckbox(
                  notifySound,
                  setNotifySound,
                  isZh ? '播放声音' : 'Play sound',
                  isZh ? '当您的警报触发时播放声音提示。' : 'Play an audio alert when triggered.'
                )}
                {notifySound && (
                  <div className="grid grid-cols-2 gap-2 pl-6">
                    <select
                      value={soundTone}
                      onChange={(e) => setSoundTone(e.target.value as any)}
                      className={`${inputCls} w-full`}
                    >
                      <option value="beep">{isZh ? '单音' : 'Beep'}</option>
                      <option value="chime">{isZh ? '提示音' : 'Chime'}</option>
                      <option value="bell">{isZh ? '铃声' : 'Bell'}</option>
                    </select>
                    <select
                      value={soundFreq}
                      onChange={(e) => setSoundFreq(e.target.value as any)}
                      className={`${inputCls} w-full`}
                    >
                      <option value="once">{isZh ? '仅一次' : 'Once'}</option>
                      <option value="loop">{isZh ? '持续' : 'Loop'}</option>
                    </select>
                  </div>
                )}
              </div>

              {renderCheckbox(
                notifyPlainText,
                setNotifyPlainText,
                isZh ? '发送纯文本' : 'Send plain text',
                isZh ? '将纯文本发送到备用电子邮箱。' : 'Send plain text to alternate email.'
              )}

              <div className={`pt-3 border-t ${borderCol} space-y-1.5`}>
                <div className="flex items-center space-x-3">
                  <span className="text-[13px] font-medium shrink-0">{isZh ? '通知日程' : 'Schedule'}</span>
                  <select
                    value={schedule}
                    onChange={(e) => setSchedule(e.target.value)}
                    className={`${inputCls} flex-1`}
                  >
                    <option value="24/7">24/7</option>
                    <option value="trading_hours">{isZh ? '仅交易时段' : 'Trading hours only'}</option>
                  </select>
                </div>
                <div className="text-[11px] text-trading-textMuted">
                  {isZh ? '此时间段之外的通知将被静音。' : 'Notifications outside this window will be muted.'}
                </div>
              </div>
            </div>

            <div className={`flex items-center justify-end space-x-2 px-5 py-3.5 border-t ${borderCol}`}>
              <button
                type="button"
                onClick={() => setView('main')}
                className={`px-4 py-1.5 rounded-[7px] border ${borderCol} text-xs font-medium hover:bg-trading-surfaceHover transition`}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => setView('main')}
                className="px-4 py-1.5 rounded-[7px] bg-[#131722] hover:bg-[#2a2e39] dark:bg-[#2962ff] dark:hover:bg-[#1e53e5] text-white text-xs font-semibold transition"
                data-keep-white="true"
              >
                {isZh ? '应用' : 'Apply'}
              </button>
            </div>
          </>
        )}

        {/* MESSAGE SUB-VIEW */}
        {view === 'message' && (
          <>
            <div className={`flex items-center justify-between px-4 py-3.5 border-b ${borderCol}`}>
              <button
                type="button"
                onClick={() => setView('main')}
                className="flex items-center space-x-1.5 text-[15px] font-bold hover:text-trading-blue transition"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{isZh ? '消息' : 'Message'}</span>
              </button>
              <button
                onClick={closeModal}
                className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <div>
                <label className="block text-xs text-trading-textMuted mb-1">
                  {isZh ? '警报名称' : 'Alert Name'}
                </label>
                <input
                  type="text"
                  value={alertName}
                  onChange={(e) => setAlertName(e.target.value)}
                  placeholder={defaultMessageText}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="block text-xs text-trading-textMuted mb-1">
                  {isZh ? '触发消息内容' : 'Trigger Message'}
                </label>
                <textarea
                  rows={3}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder={defaultMessageText}
                  className={`w-full rounded-[6px] border ${borderCol} p-2.5 text-xs bg-transparent focus:border-[#2962ff] focus:outline-none resize-none`}
                />
              </div>
            </div>

            <div className={`flex items-center justify-end space-x-2 px-5 py-3.5 border-t ${borderCol}`}>
              <button
                type="button"
                onClick={() => setView('main')}
                className={`px-4 py-1.5 rounded-[7px] border ${borderCol} text-xs font-medium hover:bg-trading-surfaceHover transition`}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => setView('main')}
                className="px-4 py-1.5 rounded-[7px] bg-[#131722] hover:bg-[#2a2e39] dark:bg-[#2962ff] dark:hover:bg-[#1e53e5] text-white text-xs font-semibold transition"
                data-keep-white="true"
              >
                {isZh ? '应用' : 'Apply'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
