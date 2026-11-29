/**
 * PineReferenceDrawer Component
 * Interactive Pine Script standard library reference & documentation drawer.
 * Categorized by ta.*, strategy.*, drawings (line/label/table), inputs, request.*, and built-in variables.
 * Features instant search filtering, signature display, examples, and one-click snippet insertion into Monaco.
 */

import React, { useMemo, useState } from 'react';
import {
  X,
  Search,
  BookOpen,
  Code2,
  Copy,
  Check,
  PlusCircle,
  ExternalLink,
} from 'lucide-react';
import {
  PINE_REFERENCE_ITEMS,
  PINE_REFERENCE_CATEGORIES,
  type PineReferenceItem,
} from '../services/pineReferenceData';
import { useChartStore } from '../stores/chartStore';

interface PineReferenceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertSnippet: (snippet: string) => void;
}

export const PineReferenceDrawer: React.FC<PineReferenceDrawerProps> = ({
  isOpen,
  onClose,
  onInsertSnippet,
}) => {
  const theme = useChartStore((s) => s.theme);
  const locale = useChartStore((s) => s.locale);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isLight = theme === 'light';
  const isZh = locale === 'zh';

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return PINE_REFERENCE_ITEMS.filter((item) => {
      const matchCat = selectedCategory === 'all' || item.category === selectedCategory;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.signature.toLowerCase().includes(q) ||
        item.descriptionZh.toLowerCase().includes(q) ||
        item.descriptionEn.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory]);

  const handleCopy = (item: PineReferenceItem) => {
    void navigator.clipboard.writeText(item.snippet);
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px] animate-fadeIn"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-[460px] max-w-[95vw] h-full shadow-2xl flex flex-col border-l transition-transform ${
          isLight
            ? 'bg-white border-[#e0e3eb] text-[#131722]'
            : 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc]'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b shrink-0 ${
            isLight ? 'border-[#e0e3eb]' : 'border-[#2a2e39]'
          }`}
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#2962ff]" />
            <div>
              <h3 className="text-[15px] font-semibold">
                {isZh ? 'Pine Script 函数与语法手册' : 'Pine Script Reference Manual'}
              </h3>
              <p className="text-[11px] text-[#787b86]">
                {isZh
                  ? `共收录 ${PINE_REFERENCE_ITEMS.length} 个常用函数与变量`
                  : `${PINE_REFERENCE_ITEMS.length} built-in functions & variables`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-md transition-colors ${
              isLight
                ? 'text-[#787b86] hover:bg-[#f0f3fa] hover:text-[#131722]'
                : 'text-[#787b86] hover:bg-[#2a2e39] hover:text-white'
            }`}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="p-3 shrink-0">
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-[6px] border ${
              isLight
                ? 'bg-[#f0f3fa] border-[#e0e3eb] focus-within:border-[#2962ff]'
                : 'bg-[#131722] border-[#2a2e39] focus-within:border-[#2962ff]'
            }`}
          >
            <Search className="w-4 h-4 text-[#787b86] shrink-0" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isZh ? '搜索函数 (如 ta.ema, strategy, close)...' : 'Search functions...'}
              className="bg-transparent border-none outline-none text-xs w-full placeholder:text-[#787b86]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[#787b86] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Categories Chips */}
        <div
          className={`flex items-center gap-1.5 px-3 pb-2.5 overflow-x-auto scrollbar-none shrink-0 border-b ${
            isLight ? 'border-[#e0e3eb]' : 'border-[#2a2e39]'
          }`}
        >
          {PINE_REFERENCE_CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                  isSelected
                    ? isLight
                      ? 'bg-[#131722] text-white shadow-sm'
                      : 'bg-[#2962ff] text-white shadow-sm'
                    : isLight
                      ? 'bg-[#f0f3fa] text-[#787b86] hover:text-[#131722]'
                      : 'bg-[#131722] text-[#787b86] hover:text-white'
                }`}
              >
                {isZh ? cat.labelZh : cat.labelEn}
              </button>
            );
          })}
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {filteredItems.length === 0 ? (
            <div className="py-16 text-center text-xs text-[#787b86]">
              {isZh ? '未找到匹配的函数或变量' : 'No matching functions found'}
            </div>
          ) : (
            filteredItems.map((item) => {
              const isCopied = copiedId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-[8px] border p-3 transition-colors ${
                    isLight
                      ? 'bg-[#f8f9fd] border-[#e0e3eb] hover:border-[#b2b5be]'
                      : 'bg-[#131722]/80 border-[#2a2e39] hover:border-[#434651]'
                  }`}
                >
                  {/* Title & Actions */}
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[13px] text-[#2962ff]">
                        {item.name}
                      </span>
                      <span
                        className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                          isLight
                            ? 'bg-[#e0e3eb] text-[#131722]'
                            : 'bg-[#2a2e39] text-[#d1d4dc]'
                        }`}
                      >
                        {item.category}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {/* Copy Button */}
                      <button
                        type="button"
                        onClick={() => handleCopy(item)}
                        className={`p-1 rounded text-xs transition-colors ${
                          isLight
                            ? 'hover:bg-[#e0e3eb] text-[#787b86]'
                            : 'hover:bg-[#2a2e39] text-[#787b86]'
                        }`}
                        title={isZh ? '复制到剪贴板' : 'Copy snippet'}
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {/* Insert Button */}
                      <button
                        type="button"
                        onClick={() => onInsertSnippet(item.snippet)}
                        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                          isLight
                            ? 'bg-[#131722] text-white hover:bg-[#2a2e39]'
                            : 'bg-[#2962ff] text-white hover:bg-[#1e53e5]'
                        }`}
                        title={isZh ? '在光标处插入代码' : 'Insert snippet at cursor'}
                      >
                        <PlusCircle className="w-3 h-3" />
                        <span>{isZh ? '插入' : 'Insert'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Signature */}
                  <div
                    className={`font-mono text-[11px] px-2 py-1 rounded mb-2 overflow-x-auto ${
                      isLight ? 'bg-white text-[#0052cc]' : 'bg-[#1e222d] text-[#64b5f6]'
                    }`}
                  >
                    {item.signature}
                  </div>

                  {/* Description */}
                  <p className="text-[12px] leading-relaxed mb-2 text-[#787b86]">
                    {isZh ? item.descriptionZh : item.descriptionEn}
                  </p>

                  {/* Example Code Box */}
                  {item.example && (
                    <div
                      className={`font-mono text-[11px] p-2 rounded whitespace-pre-wrap leading-tight border ${
                        isLight
                          ? 'bg-white/80 border-[#e0e3eb] text-[#131722]'
                          : 'bg-[#1e222d]/70 border-[#2a2e39] text-[#d1d4dc]'
                      }`}
                    >
                      <div className="text-[10px] uppercase font-sans text-[#787b86] mb-1">
                        {isZh ? '示例' : 'Example'}
                      </div>
                      <code>{item.example}</code>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
