import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { runIsolatedPine } from './node';

describe('isolated missing volume', () => {
  beforeAll(() => {
    const env = { ...process.env };
    delete env.BUILD;
    delete env.FORMAT;
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve('rollup/dist/bin/rollup'), '-c'], { cwd: process.cwd(), env, stdio: 'pipe' });
  }, 30_000);
  it('restores NaN after JSON transport and rejects infinity', async () => {
    const bars = [NaN, 0].map((volume, i) => ({ openTime: i * 60_000, closeTime: (i + 1) * 60_000, open: 1, high: 1, low: 1, close: 1, volume }));
    const job = { source: '//@version=6\nindicator("test")\nplot(na(volume) ? 1 : 0)', bars, tickerId: 'TEST', timeframe: '1' };
    const result = await runIsolatedPine(job);
    const plot = Object.values(result.plots)[0] as { data: Array<{ value: number }> };
    expect(plot.data.map(point => point.value)).toEqual([1, 0]);
    await expect(runIsolatedPine({ ...job, bars: [{ ...bars[0], volume: Infinity }] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

