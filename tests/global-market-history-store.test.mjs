import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendMarketHistory, readMarketHistory } from '../lib/global-market-history-store.js';

test('archive durable des bougies, déduplique les epochs et retourne un checkpoint de reprise', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-market-history-'));
  const file = join(dir, 'market.jsonl');
  try {
    const rows = [
      { epoch: 1_800_000_000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },
      { epoch: 1_800_000_060, open: 1.15, high: 1.25, low: 1.1, close: 1.2 }
    ];
    const first = await appendMarketHistory(file, { symbol: 'frxEURUSD', granularity: '60', rows }, 'acct-a');
    assert.equal(first.insertedRows, 2);
    const replay = await appendMarketHistory(file, { symbol: 'frxEURUSD', granularity: '60', rows }, 'acct-a');
    assert.equal(replay.insertedRows, 0);
    const stored = await readMarketHistory(file, 'acct-a', { symbol: 'frxEURUSD', granularity: '60', limit: 10 });
    assert.equal(stored.rows.length, 2);
    assert.equal(stored.checkpoint.oldestEpoch, rows[0].epoch);
    assert.equal(stored.checkpoint.newestEpoch, rows[1].epoch);
    assert.equal(stored.checkpoint.storedPoints, 2);
    const isolated = await readMarketHistory(file, 'acct-b', { symbol: 'frxEURUSD', granularity: '60' });
    assert.equal(isolated.rows.length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('archive Synthetic conserve les ticks uniques et limite la lecture aux derniers points', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-market-ticks-'));
  const file = join(dir, 'market.jsonl');
  try {
    const rows = Array.from({ length: 8 }, (_, index) => ({ epoch: 1_800_000_000 + index, quote: 100 + index }));
    const result = await appendMarketHistory(file, { symbol: '1HZ50V', granularity: 'ticks', rows }, 'acct-demo');
    assert.equal(result.insertedRows, 8);
    const stored = await readMarketHistory(file, 'acct-demo', { symbol: '1HZ50V', granularity: 'ticks', limit: 3 });
    assert.deepEqual(stored.rows.map(row => row.quote), [105, 106, 107]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejette les symboles, unités et prix historiques invalides', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-market-invalid-'));
  const file = join(dir, 'market.jsonl');
  try {
    await assert.rejects(appendMarketHistory(file, { symbol: '../secret', granularity: '60', rows: [] }, 'acct-a'), /MARKET_SYMBOL_INVALID/);
    await assert.rejects(appendMarketHistory(file, { symbol: 'frxEURUSD', granularity: '1', rows: [] }, 'acct-a'), /MARKET_GRANULARITY_INVALID/);
    await assert.rejects(appendMarketHistory(file, { symbol: '1HZ50V', granularity: 'ticks', rows: [{ epoch: 1, quote: 0 }] }, 'acct-a'), /MARKET_TICK_INVALID/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
