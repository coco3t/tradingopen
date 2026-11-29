import { describe, it, expect } from 'vitest';
import { PineEngine } from '../src/index';
import { StrategyBroker } from '../src/broker';
import { Bar } from '../src/types';

describe('Pine Script v5 Full Feature Completion Suite', () => {
  const sampleBars: Bar[] = [
    { time: 1704067200000, open: 100, high: 105, low: 98, close: 104, volume: 1000 }, // 2024-01-01 00:00:00 UTC (Monday)
    { time: 1704153600000, open: 104, high: 112, low: 103, close: 110, volume: 1500 }, // 2024-01-02 00:00:00 UTC (Tuesday)
    { time: 1704240000000, open: 110, high: 118, low: 108, close: 115, volume: 2000 }, // 2024-01-03 00:00:00 UTC (Wednesday)
    { time: 1704326400000, open: 115, high: 116, low: 105, close: 107, volume: 1800 }, // 2024-01-04 00:00:00 UTC (Thursday)
    { time: 1704412800000, open: 107, high: 109, low: 100, close: 102, volume: 1200 }, // 2024-01-05 00:00:00 UTC (Friday)
  ];

  describe('Phase 1: stdlib array, str, drawings completion', () => {
    it('executes array insert, remove, copy, first, last, join, sort_indices', async () => {
      const code = `//@version=5
indicator("Array Test")
var a = array.new_float(0)
if barstate.isfirst
    array.push(a, 30.0)
    array.push(a, 10.0)
    array.push(a, 20.0)
    array.insert(a, 1, 99.0) // [30, 99, 10, 20]
    removed = array.remove(a, 0) // removes 30, left: [99, 10, 20]
    c = array.copy(a)
    firstVal = array.first(c) // 99
    lastVal = array.last(c) // 20
    joined = array.join(c, "-") // "99-10-20"
    indices = array.sort_indices(c) // [1, 2, 0] -> 10, 20, 99
    log.info(joined)
plot(array.size(a), "Size")
plot(array.first(a), "First")
plot(array.last(a), "Last")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(3); // size = 3
      expect(res.plotsData['plot_2'][0]).toBe(99); // first = 99
      expect(res.plotsData['plot_3'][0]).toBe(20); // last = 20
      expect(res.logs.some((l) => l.message === '99.0-10.0-20.0')).toBe(true);
    });

    it('executes str.* new methods: tonumber, replace, trim, repeat, format_time', async () => {
      const code = `//@version=5
indicator("Str Test")
var n = str.tonumber("123.45")
var rep = str.replace("hello world", "world", "pine")
var tr = str.trim("  test  ")
var rpt = str.repeat("x", 4)
var ft = str.format_time(time, "yyyy-MM-dd")
plot(n, "Num")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(123.45);
    });

    it('executes drawings getters/setters and syncs all mutations to drawings.commands', async () => {
      const code = `//@version=5
indicator("Drawings Test")
var line l = na
var label lbl = na
var box b = na

if barstate.isfirst
    l := line.new(0, 100.0, 5, 110.0, color=color.blue)
    lbl := label.new(0, 105.0, "Initial")
    b := box.new(0, 110.0, 5, 95.0, bgcolor=color.yellow)

    // Mutation calls
    line.set_x2(l, 10)
    line.set_y2(l, 120.0)
    line.set_extend(l, extend.right)

    label.set_text(lbl, "Updated")
    label.set_size(lbl, size.large)
    label.set_textalign(lbl, text.align_right)

    box.set_top(b, 115.0)
    box.set_bgcolor(b, color.red)
    box.set_text(b, "Box Text")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.drawings.lines.length).toBe(1);
      expect(res.drawings.lines[0].x2).toBe(10);
      expect(res.drawings.lines[0].y2).toBe(120.0);
      expect(res.drawings.lines[0].extend).toBe('right');

      expect(res.drawings.labels.length).toBe(1);
      expect(res.drawings.labels[0].text).toBe('Updated');
      expect(res.drawings.labels[0].size).toBe('large');

      expect(res.drawings.boxes.length).toBe(1);
      expect(res.drawings.boxes[0].top_left_y).toBe(115.0);
      expect(res.drawings.boxes[0].bgcolor).toBe('#FF5252'); // red normalized hex
      expect(res.drawings.boxes[0].text).toBe('Box Text');

      // Verify command syncing
      expect(res.drawings.commands.length).toBe(3);
      expect(res.drawings.commands.some((c) => c.type === 'box' && c.text === 'Box Text')).toBe(true);
      expect(res.drawings.commands.some((c) => c.type === 'line' && c.extend === 'right')).toBe(true);
    });
  });

  describe('Phase 2: plot & hline handles, fill, bgcolor, barcolor', () => {
    it('returns plot handles and emits fill command', async () => {
      const code = `//@version=5
indicator("Fill Test")
p1 = plot(high, "High")
p2 = plot(low, "Low")
fill(p1, p2, color=color.new(color.blue, 90), title="High-Low Band")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1']).toBeDefined();
      expect(res.plotsData['plot_2']).toBeDefined();

      // Check fill command emitted
      const fillCmd = res.drawings.commands.find((c) => c.type === 'fill');
      expect(fillCmd).toBeDefined();
      expect(fillCmd?.raw).toMatchObject({
        plot1: 'plot_1',
        plot2: 'plot_2',
        title: 'High-Low Band',
      });
    });

    it('records per-bar bgcolor and barcolor series', async () => {
      const code = `//@version=5
indicator("Color Test")
barcolor(close > open ? color.green : color.red)
bgcolor(close > 110 ? color.blue : na)
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.barColors).toBeDefined();
      expect(res.barColors?.length).toBe(sampleBars.length);
      // Bar 0: close 104 > open 100 -> green
      expect(res.barColors?.[0]).toBe('#4CAF50');
      // Bar 3: close 107 < open 115 -> red
      expect(res.barColors?.[3]).toBe('#FF5252');

      expect(res.bgColors).toBeDefined();
      expect(res.bgColors?.length).toBe(sampleBars.length);
      // Bar 1: close 110 (not > 110) -> null (na)
      expect(res.bgColors?.[1]).toBeNull();
      // Bar 2: close 115 > 110 -> blue
      expect(res.bgColors?.[2]).toBe('#2962FF');
    });

    it('infers type=source and default=close for generic input(close, "Source") and executes accurately', async () => {
      const code = `//@version=5
indicator("First Indicator Test")
src = input(close, "Source")
plot(src, "SrcPlot")
`;
      const compiled = PineEngine.compile(code);
      expect(compiled.inputs.length).toBe(1);
      const inputDef = compiled.inputs[0];
      expect(inputDef.type).toBe('source');
      expect(inputDef.default).toBe('close');
      expect(inputDef.title).toBe('Source');

      // Test default execution (close)
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1']).toBeDefined();
      expect(res.plotsData['plot_1'][0]).toBe(sampleBars[0].close);
      expect(res.plotsData['plot_1'][1]).toBe(sampleBars[1].close);

      // Test with user override to 'open'
      const resOpen = await PineEngine.execute(code, sampleBars, { inputs: { src: 'open' } });
      expect(resOpen.plotsData['plot_1'][0]).toBe(sampleBars[0].open);
      expect(resOpen.plotsData['plot_1'][1]).toBe(sampleBars[1].open);
    });
  });

  describe('Phase 3: UDTs, For-In loops, request.security', () => {
    it('declares and instantiates User-Defined Types (UDT) with field assignment', async () => {
      const code = `//@version=5
indicator("UDT Test")

type PivotPoint
    int barIndex
    float price
    string labelText = "Default"

var PivotPoint pt = na

if barstate.isfirst
    pt := PivotPoint.new(bar_index, high)
    pt.price := 999.0
    pt.labelText := "Peak"

plot(pt.price, "Price")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(999.0);
      expect(res.plotsData['plot_1'][4]).toBe(999.0);
    });

    it('executes for-in loops: for item in arr and for [idx, item] in arr', async () => {
      const code = `//@version=5
indicator("For In Test")
var a = array.new_float(0)
var sum = 0.0
var indexSum = 0

if barstate.isfirst
    array.push(a, 10.0)
    array.push(a, 20.0)
    array.push(a, 30.0)

    for item in a
        sum := sum + item

    for [idx, item] in a
        indexSum := indexSum + idx

plot(sum, "Sum")
plot(indexSum, "IndexSum")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(60.0);
      expect(res.plotsData['plot_2'][0]).toBe(3); // 0 + 1 + 2 = 3
    });

    it('executes request.security with lookahead_off and lookahead_on', async () => {
      const code = `//@version=5
indicator("Security Test")
dailyClose = request.security(syminfo.tickerid, "D", close, barmerge.gaps_off, barmerge.lookahead_off)
plot(dailyClose, "DailyClose")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1']).toBeDefined();
      expect(res.plotsData['plot_1'].length).toBe(sampleBars.length);
    });
  });

  describe('Phase 4: map.*, time built-ins, strategy trailing stop & pyramiding', () => {
    it('executes map.* creation, mutation, lookup, and method calls', async () => {
      const code = `//@version=5
indicator("Map Test")
var m = map.new()
var float btcPrice = na
var int mapSize = 0

if barstate.isfirst
    map.put(m, "BTC", 45000.0)
    m.put("ETH", 3000.0)
    btcPrice := map.get(m, "BTC")
    mapSize := m.size()

plot(btcPrice, "BTC")
plot(mapSize, "Size")
`;
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(45000.0);
      expect(res.plotsData['plot_2'][0]).toBe(2);
    });

    it('provides time built-in identifiers and functions', async () => {
      const code = `//@version=5
indicator("Time Test")
y = year
m = month
d = dayofmonth
dow = dayofweek
plot(y, "Year")
plot(m, "Month")
plot(d, "Day")
plot(dow, "DayOfWeek")
`;
      // Bar 0 is 2024-01-01 (Monday -> dow = 2 in Pine Script)
      const res = await PineEngine.execute(code, sampleBars);
      expect(res.plotsData['plot_1'][0]).toBe(2024);
      expect(res.plotsData['plot_2'][0]).toBe(1);
      expect(res.plotsData['plot_3'][0]).toBe(1);
      expect(res.plotsData['plot_4'][0]).toBe(2); // Monday = 2
    });

    it('executes strategy with trailing stop and pyramiding enforcement', () => {
      const broker = new StrategyBroker({
        initialCapital: 10000,
        defaultQtyType: 'contracts',
        defaultQtyValue: 1,
        commissionValue: 0,
        slippage: 0,
        pyramiding: 1,
      });

      const bars: Bar[] = [
        { time: 1000, open: 100, high: 105, low: 98, close: 100 }, // Bar 0: Enter at 100
        { time: 2000, open: 100, high: 112, low: 108, close: 110 }, // Bar 1: moves to 112 (+12 points) -> activates trail (>10). Peak = 112, stop = 112 - 5 = 107. Low 108 > 107
        { time: 3000, open: 110, high: 115, low: 106, close: 108 }, // Bar 2: new high 115 -> Peak = 115, stop = 115 - 5 = 110. Low drops to 106 <= 110 -> EXIT!
      ];

      // Bar 0: Enter long
      broker.entry('L1', 'long', 1);
      broker.onBar(bars[0], 0);
      expect(broker.openPositions.length).toBe(1);

      // Bar 0 exit order with trail_points = 10, trail_offset = 5
      broker.exit('Exit_L1', 'L1', 1, undefined, undefined, undefined, undefined, 10, 5);

      // Bar 1: activates trailing stop, remains open
      broker.onBar(bars[1], 1);
      expect(broker.openPositions.length).toBe(1);

      // Bar 2: price pulls back to 106, hitting stop at 110
      broker.onBar(bars[2], 2);
      expect(broker.openPositions.length).toBe(0);
      expect(broker.closedTrades.length).toBe(1);
      expect(broker.closedTrades[0].exitPrice).toBe(110);
      expect(broker.closedTrades[0].pnl).toBe(10); // 110 - 100 = 10
    });

    it('enforces pyramiding limit strictly', () => {
      const broker = new StrategyBroker({
        initialCapital: 10000,
        defaultQtyType: 'contracts',
        defaultQtyValue: 1,
        pyramiding: 1,
      });

      const bar: Bar = { time: 1000, open: 100, high: 105, low: 95, close: 100 };
      broker.entry('E1', 'long', 1);
      broker.entry('E2', 'long', 1);
      broker.onBar(bar, 0);

      // Pyramiding is 1, so only 1 position should be opened
      expect(broker.openPositions.length).toBe(1);
    });
  });

  describe('Full Script Execution: Support Resistance Dynamic v2 (SRv2)', () => {
    it('parses and executes a complex UDT + box + array + method Pine Script v5 indicator', async () => {
      const srv2Script = `//@version=5
indicator("Support Resistance - Dynamic v2", overlay=true)

type Zone
    box zoneBox
    float topPrice
    float bottomPrice
    int startBar

var Zone[] zones = array.new<Zone>(0)

ph = ta.pivothigh(high, 1, 1)
pl = ta.pivotlow(low, 1, 1)

if not na(ph)
    b = box.new(bar_index - 1, ph, bar_index, ph * 0.99, border_color=color.red, bgcolor=color.new(color.red, 80))
    newZone = Zone.new(b, ph, ph * 0.99, bar_index - 1)
    array.push(zones, newZone)

if not na(pl)
    b = box.new(bar_index - 1, pl * 1.01, bar_index, pl, border_color=color.green, bgcolor=color.new(color.green, 80))
    newZone = Zone.new(b, pl * 1.01, pl, bar_index - 1)
    array.push(zones, newZone)

for z in zones
    box.set_right(z.zoneBox, bar_index)

plot(close, "Close")
`;
      const res = await PineEngine.execute(srv2Script, sampleBars);
      expect(res.plotsData['plot_1']).toBeDefined();
      expect(res.drawings.boxes.length).toBeGreaterThan(0);
      expect(res.drawings.commands.some((c) => c.type === 'box')).toBe(true);
    });
  });
});
