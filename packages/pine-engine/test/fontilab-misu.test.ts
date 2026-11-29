import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/index';

const MISU_RANGE_SCRIPT = `//@version=5
indicator("Range Detector Indicator [Misu]", shorttitle="Range DI [Misu]", overlay=true)
import Fontiramisu/fontilab/12 as fontilab

src = input.source(close, "Source")
thresholdMultiplier = input.float(title="Deviation", defval=2.5, minval=0)
depth = input.int(title="Depth", defval=50, minval=1)
isRange = input.bool(true, "Activate Range Detection")
rPerOffset = input.float(title="Bands % Offset", defval=0.5, step=0.1)
colorbars = input.bool(true, "Color Bars")
upperBShow = input.bool(true, "Upper Band")
lowerBShow = input.bool(true, "Lower Band")
midBShow = input.bool(false, "Mid Band")

var line lineLast = na
var int iLast = 0
var int iPrev = 0
var float pLast = 0
var float pLastHigh = 0
var float pLastLow = 0
var isHighLast = false
isPivotFound = false

[dupLineLast, dupIsHighLast, dupIPrev, dupILast, dupPLast, dupPLastHigh, dupPLastLow] =
     fontilab.getDeviationPivots(thresholdMultiplier, depth, lineLast, isHighLast, iLast, pLast, true, close, high, low)

if not na(dupIsHighLast)
    lineLast := dupLineLast
    isHighLast := dupIsHighLast
    iPrev := dupIPrev
    iLast := dupILast
    pLast := dupPLast
    pLastHigh := dupPLastHigh
    pLastLow := dupPLastLow
    isPivotFound := true

var tDirUp = true
var pDirStrike = 0
var upB = close
var lowB = close
var midB = close
var nStrike = isRange ? 2 : 1

[midBDup, upBDup, lowBDup, pDirStrikeDup, tDirUpDup] = fontilab.getInterTrend(src, upB, lowB, pLast, tDirUp, pDirStrike, isPivotFound, isHighLast, nStrike, rPerOffset, depth)

pDirStrike := nz(pDirStrikeDup)
tDirUp := nz(tDirUpDup)
upB := nz(upBDup)
lowB := nz(lowBDup)
midB := nz(midBDup)

var stateITB = 0
stateITB := pDirStrike < nStrike ? 0 : not tDirUp ? -1 : tDirUp == 1 ? 1 : nz(stateITB[1])
isTurnGreenITB = (stateITB[1] == 0 or stateITB[1] == -1) and stateITB == 1
isTurnRedITB = (stateITB[1] == 0 or stateITB[1] == 1) and stateITB == -1
isTurnOrangeITB = (stateITB[1] == 1 or stateITB[1] == -1) and stateITB == 0

var color colorTrend = na
colorTrend := pDirStrike < nStrike ? color.orange : not tDirUp ? color.red : tDirUp == 1 ? color.green : nz(colorTrend[1])

barcolor(colorbars ? colorTrend : na)
plot(upperBShow ? upB : na, "Upper Band", color = colorTrend, linewidth = 2)
plot(lowerBShow ? lowB : na, "Lower Band", color = colorTrend, linewidth = 2)
plot(midBShow ? midB : na, "Mid Band", color = colorTrend, linewidth = 2)
`;

describe('Official Fontiramisu/fontilab/12 + Range Detector [Misu]', () => {
  it('executes exact Range Detector [Misu] script and produces green/orange/red states without NaN spikes', async () => {
    const bars = [];
    for (let i = 0; i < 400; i++) {
      // Trend up, then oscillate in a range, then break down
      let base = 60000;
      if (i < 120) base = 58000 + i * 25 + Math.sin(i / 6) * 300;
      else if (i < 280) base = 61000 + Math.sin(i / 10) * 450;
      else base = 61000 - (i - 280) * 30 + Math.sin(i / 6) * 300;
      bars.push({
        time: 1_700_000_000_000 + i * 300_000,
        open: base - 40,
        high: base + 120,
        low: base - 120,
        close: base + 40,
        volume: 100,
      });
    }

    const compiled = PineEngine.compile(MISU_RANGE_SCRIPT);
    expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    const result = await PineEngine.executeCompiled(compiled, bars);
    const plotKeys = Object.keys(result.plotsData);
    expect(plotKeys.length).toBeGreaterThanOrEqual(2);
    const upPlot = result.plotsData[plotKeys[0]] as (number | null)[];
    const lowPlot = result.plotsData[plotKeys[1]] as (number | null)[];
    const upColors = (result.plotColors?.[plotKeys[0]] ?? []) as (string | null)[];
    const upFinite = upPlot.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const lowFinite = lowPlot.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    expect(upFinite.length).toBe(bars.length);
    expect(lowFinite.length).toBe(bars.length);
    expect(upFinite[bars.length - 1]).toBeGreaterThanOrEqual(lowFinite[bars.length - 1]);

    const barColors = (result.barColors ?? []).filter(Boolean);
    const uniqueBarColors = new Set(barColors);
    console.log('MISU_DIAG:', {
      resultKeys: Object.keys(result),
      uniqueBarColors: [...uniqueBarColors],
      sampleUp: [upFinite[50], upFinite[150], upFinite[250], upFinite[350]].map((v) => Math.round(v)),
      sampleLow: [lowFinite[50], lowFinite[150], lowFinite[250], lowFinite[350]].map((v) => Math.round(v)),
    });
    expect(uniqueBarColors.has('#4CAF50')).toBe(true);
    expect(uniqueBarColors.has('#FF9800')).toBe(true);
    expect(uniqueBarColors.has('#FF5252')).toBe(true);
  });
});
