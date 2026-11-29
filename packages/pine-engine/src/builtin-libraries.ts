import {
  MapImportResolver,
  ChainImportResolver,
  GitHubImportResolver,
  type IImportResolver,
} from 'pinets';

/**
 * Official open-source Pine Script v5 library `Fontiramisu/fontilab` (MPL-2.0)
 * Author: @Fontiramisu (Pivot Calculation from @ZenAndTheArtOfTrading)
 * Used by Range Detector Indicator [Misu] and combined chart scripts.
 */
export const FONTILAB_12_SOURCE = `// This source code is subject to the terms of the Mozilla Public License 2.0 at https://mozilla.org/MPL/2.0/
// Author : @Fontiramisu
// Pivot Calculation is from ©ZenAndTheArtOfTrading
// Trend interpretation is from @Fontiramisu
//@version=5

// @description Provides function's indicators for pivot - trend - resistance.
library("fontilab")

// --------- Util Functions ------------- [
export getHighLowFromNbCandles(bool isLong, int nbCandles) =>
    highLow = isLong ? low : high
    for counter = 1 to nbCandles + 10
        if isLong
            highLow := low[counter] < highLow ? low[counter] : highLow
        else
            highLow := high[counter] > highLow ? high[counter] : highLow
    highLow

// --- Manipulation Reusable Functions ---
export getElIntArrayFromEnd(int[] arrayWanted, int nbLast) =>
    result = 99
    if array.size(arrayWanted) >= nbLast + 1
        result := array.get(arrayWanted, array.size(arrayWanted) - nbLast - 1)
    result

export getElFloatArrayFromEnd(float[] arrayWanted, int nbLast) =>
    result = 99.99
    if array.size(arrayWanted) >= nbLast + 1
        result := array.get(arrayWanted, array.size(arrayWanted) - nbLast - 1)
    result

export getElBoolArrayFromEnd(bool[] arrayWanted, int nbLast) =>
    var bool result = na
    if array.size(arrayWanted) >= nbLast + 1
        result := array.get(arrayWanted, array.size(arrayWanted) - nbLast - 1)
    result

// ] -------------- FUNCTIONS : Moving Avg ------------------ [
export dema(float src, simple int length) =>
    ema1 = ta.ema(src, length)
    ema2 = ta.ema(ema1, length)
    dema = (2 * ema1) - ema2
    dema

export tema(float src, simple int len) =>
    ema1 = ta.ema(src, len)
    ema2 = ta.ema(ema1, len)
    ema3 = ta.ema(ema2, len)
    tema = 3 * (ema1 - ema2) + ema3
    tema

export zlSma(float src, simple int len) =>
    lsma = ta.linreg(src, len, 0)
    lsma2 = ta.linreg(lsma, len, 0)
    eq = lsma - lsma2
    zlsma = lsma + eq
    zlsma

export zlDema(float src, simple int len) =>
    zdema1 = ta.ema(src, len)
    zdema2 = ta.ema(zdema1, len)
    dema1 = 2 * zdema1 - zdema2
    zdema12 = ta.ema(dema1, len)
    zdema22 = ta.ema(zdema12, len)
    zldema = 2 * zdema12 - zdema22
    zldema

export zlTema(float src, simple int len) =>
    ema1 = ta.ema(src, len)
    ema2 = ta.ema(ema1, len)
    ema3 = ta.ema(ema2, len)
    tema1 = 3 * (ema1 - ema2) + ema3
    ema1a = ta.ema(tema1, len)
    ema2a = ta.ema(ema1a, len)
    ema3a = ta.ema(ema2a, len)
    zltema = 3 * (ema1a - ema2a) + ema3a
    zltema

export mcginley(float src, simple int len) =>
    mg = 0.0
    t = ta.ema(src, len)
    mg := na(mg[1]) ? t : mg[1] + (src - mg[1]) / (len * math.pow(src / mg[1], 4))
    mg

// ] -------------- FUNCTIONS : Assembly Functions ---------------- [
export multiMa(float source, simple int length, string type) =>
    switch type
        "SMA"        => ta.sma(source, length)
        "EMA"        => ta.ema(source, length)
        "SMMA (RMA)" => ta.rma(source, length)
        "WMA"        => ta.wma(source, length)
        "VWMA"       => ta.vwma(source, length)
        "DEMA"       => dema(source, length)
        "TEMA"       => tema(source, length)
        "ZLSMA"      => zlSma(source, length)
        "ZLDEMA"     => zlDema(source, length)
        "ZLTEMA"     => zlTema(source, length)
        "McGinley-D" => mcginley(source, length)
        "HMA"        => ta.hma(source, length)

// ] -------------- FUNCTIONS : Math Functions ---------------- [
export getSlope(float source) =>
    multiplicator = 100000
    dyPer = (source - source[1]) / source
    slopeMa = dyPer / 1 * multiplicator
    slopeMa

export getMZL(float src, simple int lengthFast, simple int lengthSlow) =>
    demaFast = dema(src, lengthFast)
    demaSlow = dema(src, lengthSlow)
    demaFast - demaSlow

export getRSI(float source, simple int rsiLength, string maType, simple int maLength) =>
    up = ta.rma(math.max(ta.change(source), 0), rsiLength)
    down = ta.rma(-math.min(ta.change(source), 0), rsiLength)
    rsi = down == 0 ? 100 : up == 0 ? 0 : 100 - (100 / (1 + up / down))
    rsiMA = multiMa(rsi, maLength, maType)
    [rsi, rsiMA]

export getMACD(float source, simple int fastLength, simple int slowLength, simple int signalLength, string maType) =>
    fast_ma = multiMa(source, fastLength, maType)
    slow_ma = multiMa(source, slowLength, maType)
    macd = fast_ma - slow_ma
    signal = multiMa(macd, signalLength, maType)
    hist = macd - signal
    [macd, signal, hist]

// ] -------------- FUNCTIONS : Indicator ---------------- [
export demaSupertrend(simple int lenAtr, simple int lenMas, float mult, float highP, float lowP, float closeP) =>
    atr = ta.atr(lenAtr)
    bandOffset = mult * atr
    upperBand = dema(highP + bandOffset, lenMas)
    lowerBand = dema(lowP - bandOffset, lenMas)
    prevLowerBand = nz(lowerBand[1])
    prevUpperBand = nz(upperBand[1])
    lowerBand := lowerBand > prevLowerBand or closeP[1] < prevLowerBand ? lowerBand : prevLowerBand
    upperBand := upperBand < prevUpperBand or closeP[1] > prevUpperBand ? upperBand : prevUpperBand
    midBand = (lowerBand + upperBand) / 2
    [lowerBand, upperBand, midBand]

export getTrendBands(float src, float delta) =>
    float upperb = 0.0
    float lowerb = 0.0
    upperb := nz(upperb[1])
    lowerb := nz(lowerb[1])
    if src > nz(upperb[1])
        upperb := math.max(nz(upperb[1]), math.max(src, nz(src[1])))
        lowerb := upperb - delta
        if lowerb < nz(lowerb[1]) or lowerb > nz(lowerb[1]) and upperb == nz(upperb[1])
            lowerb := nz(lowerb[1])
    else if src < nz(lowerb[1])
        lowerb := math.min(nz(lowerb[1]), math.min(src, nz(src[1])))
        upperb := lowerb + delta
        if upperb > nz(upperb[1]) or upperb < nz(upperb[1]) and lowerb == nz(lowerb[1])
            upperb := nz(upperb[1])
    midb = (lowerb + upperb) / 2
    [midb, upperb, lowerb]

export getInterTrend(float src, float upB, float lowB, float pLast, bool tDirUp, int pDirStrike, bool isPFound, bool isHighP, int nStrike, float rPerOffset, int depth) =>
    upBNew = upB
    lowBNew = lowB
    pDirStrikeNew = pDirStrike
    tDirUpNew = tDirUp

    bFactorUp = (100 + rPerOffset) / 100
    bFactorLow = (100 - rPerOffset) / 100
    tHesitate = pDirStrike == 1

    isUpMove = isPFound and not tHesitate ? (isHighP ? pLast > upB[depth] : pLast > lowB[depth]) : (src > upB ? true : src < lowB ? false : tDirUp)

    pDirStrikeNew := isPFound and not tHesitate ? (tDirUp and isUpMove or not tDirUp and not isUpMove ? pDirStrike + 1 : 1) : (src > upB or src < lowB ? nStrike : pDirStrikeNew)
    tDirUpNew := isUpMove

    upBNew := isPFound ? ((pDirStrikeNew >= nStrike and isHighP and not (pLast > upB[depth])) ? pLast * bFactorUp : upBNew) : (src > upB ? src * bFactorUp : upBNew)
    lowBNew := isPFound ? ((pDirStrikeNew >= nStrike and not isHighP and not (pLast < lowB[depth])) ? pLast * bFactorLow : lowBNew) : (src < lowB ? src * bFactorLow : lowBNew)
    midBNew = (upBNew + lowBNew) / 2

    // Note: Return 1/0 for tDirUpNew so PineJS strict === matches Pine v5's \`tDirUp == 1\` AND boolean checks (\`not tDirUp\`, \`tDirUp and ...\`).
    [midBNew, upBNew, lowBNew, pDirStrikeNew, tDirUpNew ? 1 : 0]

// ] ------- Calculate Pivots ----------- [
export pivots(float src, float length, bool isHigh) =>
    l2 = length * 2
    c = nz(src[length])
    ok = true
    for i = 0 to l2
        if isHigh and src[i] > c
            ok := false
        if not isHigh and src[i] < c
            ok := false
    if ok
        [bar_index[length], c]
    else
        [int(na), float(na)]

export calcDevThreshold(float tresholdMultiplier, float closePrice) =>
    ta.atr(10) / closePrice * 100 * tresholdMultiplier

export calcDev(float basePrice, float price) =>
    100 * (price - basePrice) / price

export pivotFoundWithLines(float dev, bool isHigh, int index, float price, float dev_threshold, bool isHighLast, float pLast, int iLast, line lineLast) =>
    if isHighLast == isHigh
        if isHighLast ? price > pLast : price < pLast
            if not na(lineLast)
                line.set_xy2(lineLast, index, price)
            [lineLast, isHighLast, true]
        else
            [line(na), bool(na), false]
    else
        if math.abs(dev) > dev_threshold
            id = line.new(iLast, pLast, index, price, color=color.gray, width=1, style=line.style_dashed)
            [id, isHigh, true]
        else
            [line(na), bool(na), false]

export getDeviationPivots(
     float thresholdMultiplier,
     float depth,
     line lineLast,
     bool isHighLast,
     int iLast,
     float pLast,
     bool deleteLines,
     float closePrice,
     float highPrice,
     float lowPrice
     ) =>
    line newLineLast = na
    bool newIsHighLast = na
    int newILast = na
    float newPLast = na
    int newIPrev = na
    float newPLastHigh = na
    float newPLastLow = na

    devThreshold = calcDevThreshold(thresholdMultiplier, closePrice)

    [iH, pH] = pivots(highPrice, depth / 2, true)
    [iL, pL] = pivots(lowPrice, depth / 2, false)

    if not na(iH)
        dev = calcDev(pLast, pH)
        [id, isHigh, isNewPivot] = pivotFoundWithLines(dev, true, iH, pH, devThreshold, isHighLast, pLast, iLast, lineLast)
        if isNewPivot
            if deleteLines and not na(id)
                line.delete(id)
            newLineLast := id
            newIsHighLast := isHigh
            newIPrev := iLast
            newILast := iH
            newPLast := pH
            newPLastHigh := pH
    else
        if not na(iL)
            dev = calcDev(pLast, pL)
            [id, isHigh, isNewPivot] = pivotFoundWithLines(dev, false, iL, pL, devThreshold, isHighLast, pLast, iLast, lineLast)
            if isNewPivot
                if deleteLines and not na(id)
                    line.delete(id)
                newLineLast := id
                newIsHighLast := isHigh
                newIPrev := iLast
                newILast := iL
                newPLast := pL
                newPLastLow := pL

    [newLineLast, newIsHighLast, newIPrev, newILast, newPLast, newPLastHigh, newPLastLow]

// ]-------- Trend From Pivots----------- [
export isTrendContinuation(bool isTrendUp, float[] arrayBounds, float lastPrice, float precision) =>
    bool isContinuation = na
    if not na(arrayBounds)
        lastElementArrayBounds = array.get(arrayBounds, array.size(arrayBounds) - 1)
        scdLastElementArrayBounds = array.get(arrayBounds, array.size(arrayBounds) - 2)
        if isTrendUp and lastPrice > lastElementArrayBounds * (1 + precision) or not isTrendUp and lastPrice < lastElementArrayBounds - lastElementArrayBounds * precision
            isContinuation := true
        else if isTrendUp and lastPrice < scdLastElementArrayBounds - lastElementArrayBounds * precision or not isTrendUp and lastPrice > scdLastElementArrayBounds * (1 + precision)
            isContinuation := false
    isContinuation

isThreeArraysEmpty(array1, array2, array3) =>
    if array.size(array1) == 0 and array.size(array2) == 0 and array.size(array3) == 0
        true
    else
        false

pushThreeArrays(array1, array2, array3, el1, el2, el3) =>
    array.push(array1, el1)
    array.push(array2, el2)
    array.push(array3, el3)

replaceLastElThreeArrays(array1, array2, array3, el1, el2, el3) =>
    array.pop(array1)
    array.push(array1, el1)
    array.pop(array2)
    array.push(array2, el2)
    array.pop(array3)
    array.push(array3, el3)

clearThreeArrays(array1, array2, array3) =>
    array.clear(array1)
    array.clear(array2)
    array.clear(array3)

keepLastNbElArray(array1, nbToKeep) =>
    for counter = 1 to array.size(array1) - nbToKeep
        array.shift(array1)

keepLastNbElThreeArray(array1, array2, array3, nbToKeep) =>
    for counter = 1 to array.size(array1) - nbToKeep
        array.shift(array1)
        array.shift(array2)
        array.shift(array3)

export getTrendPivots(
     int[] trendBarIndexes,
     float[] trendPrices,
     bool[] trendPricesIsHigh,
     int[] interBarIndexes,
     float[] interPrices,
     bool[] interPricesIsHigh,
     bool isTrendHesitate,
     bool isTrendUp,
     float trendPrecision,
     float pLast,
     int iLast,
     bool isHighLast
     ) =>
    trendBarIndexesNew = trendBarIndexes
    trendPricesNew = trendPrices
    trendPricesNewIsHigh = trendPricesIsHigh
    interBarIndexesNew = interBarIndexes
    interPricesNew = interPrices
    interPricesNewIsHigh = interPricesIsHigh
    isTrendHesitateNew = isTrendHesitate
    isTrendUpNew = isTrendUp

    isEmptyTrendArrays = isThreeArraysEmpty(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh)
    lastTrendBarIndex = getElIntArrayFromEnd(trendBarIndexesNew, 0)
    lastTrendPriceIsHigh = getElBoolArrayFromEnd(trendPricesNewIsHigh, 0)
    lastTrendPrice = getElFloatArrayFromEnd(trendPricesNew, 0)

    if pLast != 0 and lastTrendPrice != pLast
        if array.size(trendPricesNew) < 3
            if not isEmptyTrendArrays and lastTrendPriceIsHigh == isHighLast
                replaceLastElThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
            else
                pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
        else if array.size(trendPricesNew) >= 3
            isContinuation = isTrendContinuation(isTrendUpNew, trendPricesNew, pLast, trendPrecision)
            if na(isContinuation)
                if array.size(interPricesNew) == 0
                    if getElBoolArrayFromEnd(trendPricesNewIsHigh, 0) != isHighLast
                        pushThreeArrays(interBarIndexesNew, interPricesNew, interPricesNewIsHigh, iLast, pLast, isHighLast)
                else if getElBoolArrayFromEnd(interPricesNewIsHigh, 0) == isHighLast
                    replaceLastElThreeArrays(interBarIndexesNew, interPricesNew, interPricesNewIsHigh, iLast, pLast, isHighLast)
                else
                    pushThreeArrays(interBarIndexesNew, interPricesNew, interPricesNewIsHigh, iLast, pLast, isHighLast)
                if array.size(interPricesNew) <= 1
                    isTrendHesitateNew := false
                else
                    isTrendHesitateNew := true
            else if array.size(interPricesNew) == 0 and isHighLast == getElBoolArrayFromEnd(trendPricesNewIsHigh, 0)
                replaceLastElThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
            else if not isContinuation
                isTrendHesitateNew := false
                if array.size(interPricesNew) > 0
                    if isHighLast != getElBoolArrayFromEnd(interPricesNewIsHigh, 0)
                        keepLastNbElThreeArray(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, 1)
                        pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, getElIntArrayFromEnd(interBarIndexesNew, 1), getElFloatArrayFromEnd(interPricesNew, 1), getElBoolArrayFromEnd(interPricesNewIsHigh, 1))
                        pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, getElIntArrayFromEnd(interBarIndexesNew, 0), getElFloatArrayFromEnd(interPricesNew, 0), getElBoolArrayFromEnd(interPricesNewIsHigh, 0))
                        pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
                    else
                        keepLastNbElThreeArray(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, 2)
                        pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
                    clearThreeArrays(interBarIndexesNew, interPricesNew, interPricesNewIsHigh)
                else
                    pushThreeArrays(trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
            else
                isTrendHesitateNew := false
                if array.size(interPricesNew) > 0
                    if isHighLast != getElBoolArrayFromEnd(interPricesNewIsHigh, 0)
                        pushThreeArrays(trendBarIndexes, trendPricesNew, trendPricesNewIsHigh, getElIntArrayFromEnd(interBarIndexesNew, 0), getElFloatArrayFromEnd(interPricesNew, 0), getElBoolArrayFromEnd(interPricesNewIsHigh, 0))
                        pushThreeArrays(trendBarIndexes, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
                    else
                        pushThreeArrays(trendBarIndexes, trendPricesNew, trendPricesNewIsHigh, getElIntArrayFromEnd(interBarIndexesNew, 1), getElFloatArrayFromEnd(interPricesNew, 1), getElBoolArrayFromEnd(interPricesNewIsHigh, 1))
                        pushThreeArrays(trendBarIndexes, trendPricesNew, trendPricesNewIsHigh, iLast, pLast, isHighLast)
                    clearThreeArrays(interBarIndexesNew, interPricesNew, interPricesNewIsHigh)
            isTrendUpNew := getElBoolArrayFromEnd(trendPricesIsHigh, 0)

    [trendBarIndexesNew, trendPricesNew, trendPricesNewIsHigh, interBarIndexesNew, interPricesNew, interPricesNewIsHigh, isTrendHesitateNew, isTrendUpNew]

// ] ------- Do Some Drawings------------ [
export drawBoundLines(
     int startIndex,
     float startPrice,
     int endIndex,
     float endPrice,
     int breakingPivotIndex,
     float breakingPivotPrice,
     bool isTrendUp,
     color breakingLineColor
     ) =>
    firstBoundColor = isTrendUp ? color.red : color.green
    scdBoundColor = isTrendUp ? color.green : color.red
    firstLineDup = line.new(startIndex, startPrice, endIndex, startPrice, extend=extend.right, color=firstBoundColor)
    scdLineDup = line.new(endIndex, endPrice, endIndex + 1, endPrice, extend=extend.right, color=scdBoundColor)
    breakingLineDup = line.new(breakingPivotIndex, breakingPivotPrice, endIndex, breakingPivotPrice, extend=extend.right, color=breakingLineColor)
    line.delete(firstLineDup[1])
    line.delete(scdLineDup[1])
    line.delete(breakingLineDup[1])
    [firstLineDup, scdLineDup, breakingLineDup]

// ] ------- Pivot Resistance Algo ------ [
export getResistances(
     float[] resPrices,
     int[] resBarIndexes,
     int[] resWeights,
     int[] resNbLows,
     int[] resNbHighs,
     int maxResis,
     float rangePercentResis,
     float pLast,
     int iLast,
     bool isHighLast
     ) =>
    float[] newResPrices = resPrices
    int[] newResBarIndexes = resBarIndexes
    int[] newResWeights = resWeights
    int[] newResNbLows = resNbLows
    int[] newResNbHighs = resNbHighs

    isStackedResFound = false
    float newResPrice = pLast
    int newResWeight = 0
    int newResBarIndex = na
    int newResNbHigh = 0
    int newResNbLow = 0
    int[] indexesToRemove = array.new<int>(0, 0)

    sizeNewResPrices = array.size(newResPrices)
    if sizeNewResPrices > 0
        for i = 0 to sizeNewResPrices - 1
            array.set(newResBarIndexes, i, iLast)
            resPrice = array.get(newResPrices, i)
            resisRangeValid = resPrice * rangePercentResis / 2
            if resPrice + resisRangeValid > pLast and pLast > resPrice - resisRangeValid
                resNbhigh = array.get(newResNbHighs, i)
                resNbLow = array.get(newResNbLows, i)
                resWeight = array.get(newResWeights, i)
                newResPrice := newResPrice > 500 ? math.round((newResPrice + resPrice) / 2) : ((newResPrice + resPrice) / 2)
                newResWeight := not isStackedResFound ? newResWeight + resWeight + 1 : newResWeight + resWeight
                newResBarIndex := iLast
                newResNbHigh := isHighLast and not isStackedResFound ? newResNbHigh + 1 + resNbhigh : newResNbHigh + resNbhigh
                newResNbLow := not isHighLast and not isStackedResFound ? newResNbLow + 1 + resNbLow : newResNbLow + resNbLow
                array.push(indexesToRemove, i)
                isStackedResFound := true
        if isStackedResFound
            sizeIndexesToRemove = array.size(indexesToRemove)
            if sizeIndexesToRemove > 0
                array.sort(indexesToRemove, order.descending)
                for i = 0 to sizeIndexesToRemove - 1
                    indexToRemove = array.get(indexesToRemove, i)
                    array.remove(newResPrices, indexToRemove)
                    array.remove(newResWeights, indexToRemove)
                    array.remove(newResBarIndexes, indexToRemove)
                    array.remove(newResNbHighs, indexToRemove)
                    array.remove(newResNbLows, indexToRemove)
            array.push(newResPrices, newResPrice)
            array.push(newResWeights, newResWeight)
            array.push(newResBarIndexes, newResBarIndex)
            array.push(newResNbHighs, newResNbHigh)
            array.push(newResNbLows, newResNbLow)

    if not isStackedResFound
        array.push(newResPrices, pLast)
        array.push(newResWeights, 1)
        array.push(newResBarIndexes, iLast)
        array.push(newResNbLows, isHighLast ? 1 : 0)
        array.push(newResNbHighs, isHighLast ? 0 : 1)
        if sizeNewResPrices > maxResis
            array.shift(newResPrices)
            array.shift(newResWeights)
            array.shift(newResBarIndexes)
            array.shift(newResNbLows)
            array.shift(newResNbHighs)

    [newResPrices, newResWeights, newResBarIndexes, newResNbLows, newResNbHighs]

export getTopRes(int nbShowRes, int minTopWeight, int[] resWeights, float[] resPrices, int[] resBarIndexes) =>
    float[] topResPrices = array.new_float(1, 0)
    int[] topBarIndexes = array.new_int(1, 0)
    int[] topResWeights = array.new_int(1, 0)

    sizeRes = array.size(resWeights)
    for j = 0 to sizeRes - 1
        curWeightRes = array.get(resWeights, j)
        curPriceRes = array.get(resPrices, j)
        curBarIndexRes = array.get(resBarIndexes, j)
        sizeTopRes = array.size(topResWeights)
        if sizeTopRes < nbShowRes and curWeightRes > minTopWeight
            array.push(topResPrices, curPriceRes)
            array.push(topResWeights, curWeightRes)
            array.push(topBarIndexes, curBarIndexRes)
        else
            for k = 0 to sizeTopRes - 1
                curTopResPrice = array.get(topResPrices, k)
                curTopResWeight = array.get(topResWeights, k)
                if curWeightRes > curTopResWeight
                    array.remove(topResPrices, k)
                    array.remove(topBarIndexes, k)
                    array.remove(topResWeights, k)
                    array.push(topResPrices, curPriceRes)
                    array.push(topResWeights, curWeightRes)
                    array.push(topBarIndexes, curBarIndexRes)
                break

    [topResPrices, topResWeights, topBarIndexes]

export drawResLines(float[] resPrices, int[] resBarIndexes) =>
    int lineNo = 0
    while lineNo < array.size(line.all)
        line.delete(array.get(line.all, lineNo))
    for i = 0 to array.size(resPrices) - 1
        startIndex = array.get(resBarIndexes, i)
        startPrice = array.get(resPrices, i)
        endIndex = array.get(resBarIndexes, i) + 1
        lineResi = line.new(startIndex, startPrice, endIndex, startPrice, extend=extend.both, color=color.purple)

// ] ------- DIVERGENCE ----------------- [
_inRange(cond, barOffset, rangeLower, rangeUpper) =>
    bars = ta.barssince(cond)
    rangeLower <= bars + barOffset and bars + barOffset <= rangeUpper

export plotDivergences(
     float osc,
     int lbR,
     bool plFound,
     bool phFound,
     bool plFoundPot,
     bool phFoundPot,
     int rangeLower,
     int rangeUpper
     ) =>
    oscHL = osc[lbR] > ta.valuewhen(plFound, osc[lbR], 1) and _inRange(plFound[1], 0, rangeLower, rangeUpper)
    oscHLPot = osc[1] > ta.valuewhen(plFound, osc[lbR], 0) and _inRange(plFound[0], 4, rangeLower, rangeUpper)
    priceLL = low[lbR] < ta.valuewhen(plFound, low[lbR], 1)
    priceLLPot = low[1] < ta.valuewhen(plFound, low[lbR], 0)
    bullCond = priceLL and oscHL and plFound
    bullCondPot = priceLLPot and oscHLPot and plFoundPot

    oscLL = osc[lbR] < ta.valuewhen(plFound, osc[lbR], 1) and _inRange(plFound[1], 0, rangeLower, rangeUpper)
    oscLLPot = osc[1] < ta.valuewhen(plFound, osc[lbR], 0) and _inRange(plFound[0], 4, rangeLower, rangeUpper)
    priceHL = low[lbR] > ta.valuewhen(plFound, low[lbR], 1)
    priceHLPot = low[1] > ta.valuewhen(plFound, low[lbR], 0)
    hiddenBullCond = priceHL and oscLL and plFound
    hiddenBullCondPot = priceHLPot and oscLLPot and plFoundPot

    oscLH = osc[lbR] < ta.valuewhen(phFound, osc[lbR], 1) and _inRange(phFound[1], 0, rangeLower, rangeUpper)
    oscLHPot = osc[1] < ta.valuewhen(phFound, osc[lbR], 0) and _inRange(phFound[0], 4, rangeLower, rangeUpper)
    priceHH = high[lbR] > ta.valuewhen(phFound, high[lbR], 1)
    priceHHPot = high[1] > ta.valuewhen(phFound, high[lbR], 0)
    bearCond = priceHH and oscLH and phFound
    bearCondPot = priceHHPot and oscLHPot and phFoundPot

    oscHH = osc[lbR] > ta.valuewhen(phFound, osc[lbR], 1) and _inRange(phFound[1], 0, rangeLower, rangeUpper)
    oscHHPot = osc[1] > ta.valuewhen(phFound, osc[lbR], 0) and _inRange(phFound[0], 4, rangeLower, rangeUpper)
    priceLH = high[lbR] < ta.valuewhen(phFound, high[lbR], 1)
    priceLHPot = high[1] < ta.valuewhen(phFound, high[lbR], 0)
    hiddenBearCond = priceLH and oscHH and phFound
    hiddenBearCondPot = priceLHPot and oscHHPot and phFoundPot

    [bullCond, bullCondPot, hiddenBullCond, hiddenBullCondPot, bearCond, bearCondPot, hiddenBearCond, hiddenBearCondPot]

export getOscPivots(float osc, int lbL, int lbR) =>
    plFound = na(ta.pivotlow(osc, lbL, lbR)) ? false : true
    phFound = na(ta.pivothigh(osc, lbL, lbR)) ? false : true
    plFoundPot = na(ta.pivotlow(osc, 1, 1)) ? false : true
    phFoundPot = na(ta.pivothigh(osc, 1, 1)) ? false : true
    [plFound, phFound, plFoundPot, phFoundPot]
`;

export const BUILTIN_PINE_LIBRARIES: Record<string, string> = {
  'Fontiramisu/fontilab/12': FONTILAB_12_SOURCE,
  'Fontiramisu/fontilab': FONTILAB_12_SOURCE,
};

let cachedResolver: IImportResolver | null = null;

export function getDefaultPineImportResolver(): IImportResolver {
  if (!cachedResolver) {
    cachedResolver = new ChainImportResolver({
      resolvers: [
        new MapImportResolver({ libraries: BUILTIN_PINE_LIBRARIES }),
        new GitHubImportResolver({}),
      ],
    });
  }
  return cachedResolver;
}
