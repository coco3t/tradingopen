import { MarkSession, type BarMark, type TimescaleMark, type MarkCapabilities, type MarkChannel, type MarkId, type MarkProvider, type MarkRequest } from './mark-session';

/** Provider access only. Canvas owns range selection, projection, drawing and hit testing. */
export class RustMarkController {
  private session: MarkSession<unknown> | null = null;
  private capabilities = { supports_marks: false, supports_timescale_marks: false };
  private click: ((channel: MarkChannel, id: MarkId) => void) | undefined;
  private disposed = false;

  register<S>(provider: MarkProvider<S> | null, capabilities: MarkCapabilities = {}, onClick?: (channel: MarkChannel, id: MarkId) => void): void {
    if (this.disposed) throw new Error('Chart has been disposed');
    this.session?.dispose();
    this.capabilities = {
      supports_marks: !!provider && capabilities.supports_marks === true && typeof provider.getMarks === 'function',
      supports_timescale_marks: !!provider && capabilities.supports_timescale_marks === true && typeof provider.getTimescaleMarks === 'function',
    };
    this.click = provider ? onClick : undefined;
    this.session = provider ? new MarkSession(provider as MarkProvider<unknown>, this.capabilities) : null;
  }
  getCapabilities(): Readonly<{ supports_marks: boolean; supports_timescale_marks: boolean }> { return { ...this.capabilities }; }
  requestBar<S>(request: MarkRequest<S>, barTimes: ReadonlySet<number>, onData: (marks: BarMark[]) => void, onError?: (error: unknown) => void): boolean {
    if (!this.capabilities.supports_marks || !this.session) return false;
    this.session.requestBar(request, new Set(barTimes), onData, onError);
    return true;
  }
  requestTimescale<S>(request: MarkRequest<S>, onData: (marks: TimescaleMark[]) => void, onError?: (error: unknown) => void): boolean {
    if (!this.capabilities.supports_timescale_marks || !this.session) return false;
    this.session.requestTimescale(request, onData, onError);
    return true;
  }
  cancel(channel?: MarkChannel): void { this.session?.cancel(channel); }
  dispatchClick(channel: MarkChannel, id: MarkId): boolean {
    if (!this.click || !(channel === 'bar' ? this.capabilities.supports_marks : channel === 'timescale' && this.capabilities.supports_timescale_marks) ||
      !(typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))) return false;
    this.click(channel, id);
    return true;
  }
  dispose(): void {
    this.session?.dispose();
    this.session = null;
    this.capabilities = { supports_marks: false, supports_timescale_marks: false };
    this.click = undefined;
    this.disposed = true;
  }
}
