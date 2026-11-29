// SPDX-License-Identifier: AGPL-3.0-only

import { dmi } from './dmi';

/**
 * Average Directional Index (ADX) helper wrapping `ta.dmi`.
 */
export function adx(context: any) {
    const computeDmi = dmi(context);
    return (diLength: any, adxSmoothing?: any, callId?: string) => {
        const res = computeDmi(diLength, adxSmoothing ?? diLength, callId);
        return Array.isArray(res) && Array.isArray(res[0]) ? res[0][2] : NaN;
    };
}
