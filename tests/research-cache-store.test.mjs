import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendResearchCache, readResearchCache, validateResearchCacheEntry } from '../lib/research-cache-store.js';

const fingerprint = 'a'.repeat(64);
test('cache de recherche persiste un résultat par configuration et empreinte de données', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-research-cache-'));
  const file = join(dir, 'cache.jsonl');
  try {
    const entry = { engine: 'forex', symbol: 'frxEURUSD', configKey: 'STRAT_A', fingerprint, result: { test: { signals: 42, netUnits: 8 } } };
    assert.deepEqual(validateResearchCacheEntry(entry), { valid: true });
    const first = await appendResearchCache(file, entry, 'account-hash-a');
    const duplicate = await appendResearchCache(file, entry, 'account-hash-a');
    assert.equal(first.duplicate, false);
    assert.equal(duplicate.duplicate, true);
    const found = await readResearchCache(file, 'account-hash-a', { engine: 'forex', symbol: 'frxEURUSD', fingerprint });
    assert.equal(found.count, 1);
    assert.deepEqual(found.entries[0].result, entry.result);
    const summary = await readResearchCache(file, 'account-hash-a', { engine: 'forex', symbol: 'frxEURUSD', includeResults: false });
    assert.equal(summary.count, 1);
    assert.equal('result' in summary.entries[0], false);
    const isolated = await readResearchCache(file, 'account-hash-b', { engine: 'forex', symbol: 'frxEURUSD' });
    assert.equal(isolated.count, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('nouvelle empreinte produit une nouvelle preuve sans écraser la précédente', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-research-cache-'));
  const file = join(dir, 'cache.jsonl');
  try {
    for (const [fp, net] of [[fingerprint, 4], ['b'.repeat(64), 7]]) {
      await appendResearchCache(file, { engine: 'synthetic', symbol: '1HZ50V', configKey: 'S|CALL|RISE|3t', fingerprint: fp, result: { net } }, 'acct');
    }
    const all = await readResearchCache(file, 'acct', { engine: 'synthetic', symbol: '1HZ50V' });
    assert.equal(all.count, 2);
    const current = await readResearchCache(file, 'acct', { engine: 'synthetic', symbol: '1HZ50V', fingerprint: 'b'.repeat(64) });
    assert.equal(current.entries[0].result.net, 7);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejette les empreintes, moteurs et résultats invalides', async () => {
  assert.equal(validateResearchCacheEntry({ engine: 'bad', symbol: 'frxEURUSD', configKey: 'x', fingerprint, result: {} }).valid, false);
  assert.equal(validateResearchCacheEntry({ engine: 'forex', symbol: 'frxEURUSD', configKey: 'x', fingerprint: 'bad', result: {} }).valid, false);
  assert.equal(validateResearchCacheEntry({ engine: 'forex', symbol: 'frxEURUSD', configKey: 'x', fingerprint, result: null }).valid, false);
});
