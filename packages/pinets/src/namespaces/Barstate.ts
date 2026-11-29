import { Series } from '../Series';

export class Barstate {
    private _live: boolean = false;

    constructor(private context: any) {}
    public setLive() {
        this._live = true;
    }
    public get isnew() {
        return !this._live;
    }

    public get islast() {
        return this.context.idx === this.context.length - 1;
    }

    public get isfirst() {
        return this.context.idx === 0;
    }

    public get ishistory() {
        return !this.isrealtime;
    }

    // Realtime bars start at the last loaded bar when it receives live data (not closed yet, market open),
    // and include every bar that arrives with live updates — also the execution that closes a bar after the
    // next one has arrived. With the market closed, or a historical range, no bar is realtime.
    public get isrealtime() {
        const from = this.context._realtimeFromIdx;
        if (from !== undefined) return this.context.idx >= from;
        // Use context.length (total bar count) instead of the incrementally-built
        // context.data series, which only hold bars 0..idx during execution.
        return this.context.idx === this.context.length - 1 && !this.isconfirmed;
    }

    public get isconfirmed() {
        // Check if the CURRENT bar (not the last bar) has closed.
        // Historical bars are always confirmed; only the live bar is unconfirmed.
        // closeTime is a Series object — access .data[] for raw array indexing.
        return this.isBarConfirmed(this.context.idx);
    }

    private isBarConfirmed(index: number): boolean {
        const bar = this.context.marketData?.[index];
        return bar?.isClosed ?? ((bar?.closeTime ?? this.context.data.closeTime.data[index]) <= Date.now());
    }

    public get islastconfirmedhistory() {
        // True on exactly ONE bar: the last confirmed historical bar.
        // Per Pine Script docs: "Returns true if script is executing on the
        // dataset's last bar when market is closed, or on the bar immediately
        // preceding the real-time bar if market is open."
        //
        // Uses context.length (total bar count, set before iteration) instead
        // of the incrementally-built context.data arrays, which only contain
        // bars 0..idx during execution and would falsely return true on every bar.
        const idx = this.context.idx;
        const totalBars = this.context.length;

        if (idx === totalBars - 1) {
            // Last bar in the dataset — true only if market is closed
            // (i.e., this bar's close time is in the past → it's confirmed)
            return this.isBarConfirmed(idx);
        }

        if (idx === totalBars - 2) {
            // Second-to-last bar — true if the last bar is a live/realtime bar
            // (i.e., the last bar's close time is still in the future).
            // Read from context.marketData (full raw candle array, available
            // before iteration starts) to peek at the last bar's close time.
            return !!this.context.marketData?.[totalBars - 1] && !this.isBarConfirmed(totalBars - 1);
        }

        return false;
    }
}
