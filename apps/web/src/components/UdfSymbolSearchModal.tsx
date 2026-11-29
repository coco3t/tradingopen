import React, { useEffect, useRef, useState } from 'react';
import type { SearchSymbolResultItem } from 'datafeed-api';
import type { ReplayDatafeed } from '../chart/replay-datafeed';
import { useChartStore } from '../stores/chartStore';

/** UDF searches use the selected feed and preserve the server-provided full symbol. */
export function UdfSymbolSearchModal({ isOpen, onClose, feed, error, clearError }: { isOpen: boolean; onClose: () => void; feed: ReplayDatafeed; error: string | null; clearError: () => void }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SearchSymbolResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sequence = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const setSymbol = useChartStore((state) => state.setSymbol);
  useEffect(() => {
    if (!isOpen) { setQuery(''); setItems([]); setLoading(false); setSearchError(null); return; }
    const version = ++sequence.current;
    const controller = new AbortController();
    activeRequest.current = controller;
    clearError();
    setSearchError(null);
    setLoading(true);
    const timer = window.setTimeout(() => {
      const udf = feed.udfComparisonFeed;
      const request = udf ? udf.searchPrivateSymbols(query, '', '', controller.signal) : Promise.reject(new Error('UDF search is unavailable'));
      void request.then((results) => {
        if (sequence.current !== version || controller.signal.aborted) return;
        setItems(results); setLoading(false);
      }).catch((reason: unknown) => {
        if (sequence.current !== version || controller.signal.aborted) return;
        setItems([]); setSearchError(reason instanceof Error ? reason.message : String(reason)); setLoading(false);
      });
    }, 200);
    return () => { ++sequence.current; window.clearTimeout(timer); controller.abort(); if (activeRequest.current === controller) activeRequest.current = null; };
  }, [isOpen, query, feed, clearError]);
  if (!isOpen) return null;
  const cancel = () => { ++sequence.current; activeRequest.current?.abort(); };
  const close = () => { cancel(); onClose(); };
  const select = (symbol: string) => { setSymbol(symbol); close(); };
  return <div className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] bg-black/50" onClick={close} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
    <div role="dialog" aria-modal="true" aria-label="UDF symbol search" className="w-full max-w-[620px] mx-4 bg-trading-surface border border-trading-border rounded-lg p-4" onClick={(event) => event.stopPropagation()}>
      <div className="flex justify-between"><h2>Symbol Search</h2><button onClick={close} aria-label="Close">×</button></div>
      <input autoFocus aria-label="Search symbols" className="w-full bg-transparent py-3" value={query} onChange={(event) => { cancel(); setQuery(event.target.value); }} />
      {(searchError || error) && <p role="alert" className="text-red-400">{searchError || error}</p>}
      {loading ? <p role="status">Searching…</p> : <div className="max-h-[50vh] overflow-auto">{items.map((item) => { const fullName = (item as SearchSymbolResultItem & { full_name?: string }).full_name; const symbol = fullName || item.ticker || item.symbol; return <button key={`${item.exchange}:${symbol}`} className="w-full text-left p-2 hover:bg-trading-surfaceHover" onClick={() => select(symbol)}><strong>{item.symbol}</strong> <span>{item.description} · {item.exchange}</span></button>; })}{items.length === 0 && !error && !searchError && <p>No matching symbols</p>}</div>}
    </div>
  </div>;
}
