/** Images are loaded anonymously so cross-origin failures cannot taint the chart canvas. */
export interface MarkImageCacheOptions {
  createImage?: () => HTMLImageElement;
  onChange?: () => void;
  maxEntries?: number;
  maxPixels?: number;
}
interface Entry { image: HTMLImageElement; state: 'loading' | 'ready' | 'failed' }
export class MarkImageCache {
  private entries = new Map<string, Entry>();
  private disposed = false;
  private readonly createImage: () => HTMLImageElement;
  private readonly onChange?: () => void;
  private readonly maxEntries: number;
  private readonly maxPixels: number;
  constructor(options: MarkImageCacheOptions = {}) {
    this.createImage = options.createImage ?? (() => new Image());
    this.onChange = options.onChange;
    this.maxEntries = Number.isFinite(options.maxEntries) ? Math.max(1, Math.min(256, Math.floor(options.maxEntries!))) : 64;
    this.maxPixels = Number.isFinite(options.maxPixels) ? Math.max(1, options.maxPixels!) : 4_194_304;
  }
  /** Returns only successfully loaded CORS-enabled images. Failed loads stay cached until invalidated. */
  get(url?: string): HTMLImageElement | undefined {
    if (this.disposed || !url || url.length > 4096) return;
    // Restrict to network URLs; anonymous CORS must succeed before drawing.
    try { const parsed = new URL(url, globalThis.location?.href ?? 'http://localhost/'); if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return; } catch { return; }
    let entry = this.entries.get(url);
    if (entry) {
      this.entries.delete(url); this.entries.set(url, entry);
      return entry.state === 'ready' ? entry.image : undefined;
    }
    while (this.entries.size >= this.maxEntries) this.invalidate(this.entries.keys().next().value!);
    try {
      const image = this.createImage();
      entry = { image, state: 'loading' };
      this.entries.set(url, entry);
      const current = entry;
      const finish = (success: boolean) => {
        if (this.disposed || this.entries.get(url) !== current || current.state !== 'loading') return;
        const pixels = image.naturalWidth * image.naturalHeight;
        current.state = success && image.naturalWidth > 0 && image.naturalHeight > 0 && Number.isFinite(pixels) && pixels <= this.maxPixels ? 'ready' : 'failed';
        image.onload = null; image.onerror = null;
        this.onChange?.();
      };
      image.crossOrigin = 'anonymous';
      image.onload = () => finish(true); image.onerror = () => finish(false);
      image.src = url;
      return current.state === 'ready' ? image : undefined;
    } catch {
      if (entry) entry.state = 'failed';
      return;
    }
  }
  invalidate(url?: string): void {
    const keys = url === undefined ? [...this.entries.keys()] : [url];
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (!entry) continue;
      this.entries.delete(key);
      entry.image.onload = null; entry.image.onerror = null;
      // Removing src cancels pending fetches and releases the decoded resource.
      entry.image.removeAttribute('src');
    }
  }
  dispose(): void { if (!this.disposed) { this.disposed = true; this.invalidate(); } }
}
