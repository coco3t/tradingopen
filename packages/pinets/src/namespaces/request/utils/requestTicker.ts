import { plainTickerId, splitTickerModifier } from '../../../tickerModifier';

/** Keep the venue as part of the request identity, including for same-symbol checks. */
export function resolveRequestTicker(context: any, rawSymbol: string) {
    const chartTicker = plainTickerId(context.pine?.syminfo?.tickerid || context.tickerId || '');
    const requested = plainTickerId(rawSymbol === '' ? chartTicker : rawSymbol);
    const chart = splitTickerModifier(chartTicker);
    const request = splitTickerModifier(requested);
    const prefix = chart.symbol.includes(':') ? chart.symbol.split(':', 1)[0] + ':' : '';
    const target = request.symbol.includes(':') ? request.symbol : prefix + request.symbol;
    const modifier = request.modifier === 'standard' ? null : request.modifier;
    const chartModifier = chart.modifier === 'standard' ? null : chart.modifier;
    const sameTicker = target.toUpperCase() === chart.symbol.toUpperCase() && modifier === chartModifier;
    const bareTarget = target.slice(target.indexOf(':') + 1);
    const ticker = context.source?.acceptsQualifiedTickers ? target : bareTarget;

    return {
        sameTicker,
        identity: modifier ? `${target};${modifier}` : target,
        ticker: modifier ? `${ticker};${modifier}` : ticker,
    };
}
