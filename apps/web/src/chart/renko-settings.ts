export type RenkoSource = 'close' | 'high_low';
export interface RenkoSettings { size: number; atrLength: number; source?: RenkoSource }
export interface RenkoSettingsTarget {
  setRenkoBrickSize(size: number): void;
  setRenkoAtrLength(length: number): void;
  setRenkoSource?(source: RenkoSource): void;
  getRenkoFixedSizePreference(): number | null;
  restoreRenkoFixedSizePreference(size: number | null): void;
}

/** Apply in an order that validates the size only when it becomes active.
 * Each successful step is reversed if a later step fails. */
export function applyRenkoSettings(target: RenkoSettingsTarget, from: RenkoSettings, to: RenkoSettings): () => void {
  const undo: Array<() => void> = [];
  const preference = target.getRenkoFixedSizePreference();
  const setAtr = () => { target.setRenkoAtrLength(to.atrLength); undo.push(() => target.setRenkoAtrLength(from.atrLength)); };
  const setSize = () => { target.setRenkoBrickSize(to.size); undo.push(() => target.setRenkoBrickSize(from.size)); };
  const setSource = () => {
    if (!target.setRenkoSource || !to.source) return;
    const prev = from.source ?? 'close';
    target.setRenkoSource(to.source);
    undo.push(() => target.setRenkoSource?.(prev));
  };
  const rollback = () => { while (undo.length) undo.pop()!(); target.restoreRenkoFixedSizePreference(preference); };
  try {
    if (to.source && to.source !== (from.source ?? 'close')) setSource();
    if (to.atrLength && to.atrLength !== from.atrLength) setAtr();
    if (to.size !== from.size || (from.atrLength > 0 && to.atrLength === 0 && preference === null)) setSize();
    if (!to.atrLength && to.atrLength !== from.atrLength) setAtr();
  } catch (error) {
    rollback();
    throw error;
  }
  return rollback;
}
/** Resolve a positive internal fixed size for activation. An ATR-only fallback
 * is not a saved user preference and must not be persisted as a fixed size. */
export function resolveRenkoBrickSize(saved: number | undefined, price: number | undefined, atrLength: number): { size: number; persistSize: boolean } {
  if (saved !== undefined && Number.isFinite(saved) && saved > 0) return { size: saved, persistSize: true };
  if (atrLength > 0) return { size: 1, persistSize: false };
  if (price !== undefined && Number.isFinite(price) && price > 0) {
    const size = Number((price * 0.01).toPrecision(2));
    if (Number.isFinite(size) && size > 0) return { size, persistSize: true };
  }
  throw new Error('Wait for positive price data or set a fixed Renko brick size.');
}
