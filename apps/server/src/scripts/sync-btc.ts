/**
 * Bitcoin Data Sync Script
 * Pulls up to 5000 K-lines for each Bitcoin timeframe from Binance and caches to disk.
 */

import { klineStore } from '../market/kline-store';

async function main() {
  console.log('====================================================');
  console.log('🚀 Starting Bitcoin (BTCUSDT) 5000 K-Lines Full Sync');
  console.log('====================================================\n');

  const startTime = Date.now();
  const results = await klineStore.syncAllBitcoinIntervals(5000);

  console.log('\n====================================================');
  console.log('✅ Bitcoin Data Sync Completed Successfully!');
  console.log('====================================================');
  console.table(
    Object.entries(results).map(([interval, count]) => ({
      Interval: interval,
      'Bars Count': count,
      Status: count >= 3000 || interval === '1d' || interval === '1w' || interval === '1M' ? 'COMPLETE' : 'PARTIAL',
    }))
  );

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`⏱️ Total duration: ${durationSec}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Sync failed:', err);
  process.exit(1);
});
