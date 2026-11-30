import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendGlobalSnapshot, readGlobalHistory, aggregateGlobalHistory, periodKeys, validateGlobalSnapshot } from '../lib/global-scanner-store.js';

test('periodKeys produces daily, ISO weekly, monthly and yearly buckets in UTC', () => {
  const keys = periodKeys(Date.UTC(2026, 10, 24, 12));
  assert.deepEqual(keys, { daily: '2026-11-24', weekly: '2026-W48', monthly: '2026-11', yearly: '2026' });
});

test('global snapshot validation rejects malformed and oversized configuration payloads', () => {
  assert.equal(validateGlobalSnapshot({ scanId: 'bad', issuedAt: 1, completedAt: 2, configurations: [] }).valid, false);
  assert.equal(validateGlobalSnapshot({ scanId: 'scan-12345678', issuedAt: 2, completedAt: 1, configurations: [] }).valid, false);
  assert.equal(validateGlobalSnapshot({ scanId: 'scan-12345678', issuedAt: 1, completedAt: 2, configurations: [{ symbol: 'frxEURUSD', engine: 'forex' }] }).valid, true);
});

test('snapshots persist per account, deduplicate scans and can be queried by all period buckets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-global-'));
  const file = join(dir, 'global.jsonl');
  const completedAt = Date.UTC(2026, 10, 24, 12);
  const snapshot = { scanId: 'scan-12345678', issuedAt: completedAt - 1000, completedAt, configurations: [
    { engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', duration: 5, durationUnit: 'm', direction: 'RISE', sampleSignals: 50, wins: 30, losses: 20, netUnits: 5, evidenceType: 'HISTORICAL_BACKTEST' }
  ], rejected: [] };
  try {
    assert.equal((await appendGlobalSnapshot(file, snapshot, 'acct-a')).duplicate, false);
    assert.equal((await appendGlobalSnapshot(file, snapshot, 'acct-a')).duplicate, true);
    assert.equal((await appendGlobalSnapshot(file, snapshot, 'acct-b')).duplicate, false);
    for (const [period, key] of Object.entries(periodKeys(completedAt))) {
      const rows = await readGlobalHistory(file, 'acct-a', { period, key });
      assert.equal(rows.length, 1, `period ${period}`);
      const summary = aggregateGlobalHistory(rows);
      assert.equal(summary[0].sampleSignals, 50);
      assert.equal(summary[0].winRate, 0.6);
    }
    const other = await readGlobalHistory(file, 'acct-b', { period: 'daily', key: '2026-11-24' });
    assert.equal(other.length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('historical aggregation does not add identical backtest samples across repeated scans', () => {
  const rows = [1, 2, 3].map((n) => ({ scanId: `scan-${n}`, completedAt: n, configurations: [
    { engine: 'synthetic', symbol: 'R_50', strategyId: 's1', contractType: 'CALL', duration: 5, durationUnit: 't', direction: 'RISE', sampleSignals: 100, wins: 60, losses: 40, netUnits: 10 }
  ] }));
  const [summary] = aggregateGlobalHistory(rows);
  assert.equal(summary.observations, 1);
  assert.equal(summary.scanObservations, 3);
  assert.equal(summary.sampleSignals, 100);
  assert.equal(summary.wins, 60);
});

test('historique prospectif : seul contract.settled certain compte, dédupliqué par contractId', async () => {
  const { aggregateSettledDemoTrades } = await import('../lib/global-scanner-store.js');
  const opened = { eventId: 'open-101-unique', type: 'trade.opened', at: Date.UTC(2026,10,24,11), payload: { contractId: '101', accountType: 'DÉMO', demoOnly: true, stake: 2, payout: 3.8, engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', duration: 5, durationUnit: 'm', direction: 'RISE' } };
  const closed = { eventId: 'close-101-unique', type: 'trade.closed', at: Date.UTC(2026,10,24,12), payload: { contractId: '101', closedAt: Date.UTC(2026,10,24,12), status: 'WON', profit: 1.8, currency: 'USD' } };
  const settled = { eventId: 'settled-101-unique', type: 'trader.event', at: Date.UTC(2026,10,24,12), payload: { event: 'contract.settled', contractId: '101', status: 'WON', profit: 1.8, currency: 'USD', accountingCertain: true } };
  const duplicate = { ...settled, eventId: 'settled-101-duplicate' };
  const uncertain = { eventId: 'settled-102-unique', type: 'trader.event', at: Date.UTC(2026,10,24,12), payload: { event: 'contract.settled', contractId: '102', status: 'LOST', profit: -2, accountingCertain: false } };
  const realOrUnmarked = { type: 'trade.opened', payload: { ...opened.payload, contractId: '103', accountType: 'RÉEL', demoOnly: false } };
  const rows = aggregateSettledDemoTrades([opened, closed, settled, duplicate, uncertain, realOrUnmarked], { period: 'daily', key: '2026-11-24' });
  assert.equal(rows.length, 1); assert.equal(rows[0].tradeCount, 1); assert.equal(rows[0].wins, 1); assert.equal(rows[0].netProfit, 1.8);
  assert.equal(rows[0].netUnits, 0.9); assert.equal(rows[0].maxDrawdown, 0); assert.equal(rows[0].averagePayout, 3.8);
});

test('trade.closed seul, contrat ouvert ou règlement comptablement incertain ne compte pas', async () => {
  const { aggregateSettledDemoTrades } = await import('../lib/global-scanner-store.js');
  const closedOnly = { type: 'trade.closed', payload: { contractId: '201', closedAt: Date.UTC(2026,10,24), profit: 2 } };
  const openedOnly = { type: 'trade.opened', payload: { contractId: '202', accountType: 'DÉMO', demoOnly: true, stake: 2, engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', direction: 'RISE' } };
  const uncertain = { type: 'trader.event', payload: { event: 'contract.settled', contractId: '202', status: 'LOST', profit: -2, accountingCertain: false }, at: Date.UTC(2026,10,24) };
  assert.deepEqual(aggregateSettledDemoTrades([closedOnly, openedOnly, uncertain], { period: 'daily', key: '2026-11-24' }), []);
});

test('même empreinte de backtest répétée ne crée pas une nouvelle observation ni une fraîcheur artificielle', () => {
  const fingerprint = 'stable-dataset-sha256';
  const rows = [1, 2, 3].map((n) => ({ scanId: `repeat-${n}`, completedAt: n * 1000, configurations: [
    { engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', duration: 1, durationUnit: 'm', direction: 'RISE', sampleSignals: 40, wins: 25, losses: 15, netUnits: 10, evidenceFingerprint: fingerprint, evidenceAt: 500 }
  ] }));
  const [summary] = aggregateGlobalHistory(rows);
  assert.equal(summary.observations, 1);
  assert.equal(summary.scanObservations, 3);
  assert.equal(summary.lastSeenAt, 500);
  assert.equal(summary.sampleSignals, 40);
});

test('nouvelle empreinte quotidienne ajoute une observation historique distincte', () => {
  const rows = ['day-a', 'day-b'].map((fingerprint, index) => ({ scanId: `daily-${index}`, completedAt: (index + 1) * 1000, configurations: [
    { engine: 'synthetic', symbol: '1HZ50V', strategyId: 's1', contractType: 'CALL', duration: 3, durationUnit: 't', direction: 'RISE', sampleSignals: 45, wins: 28, losses: 17, netUnits: 11, evidenceFingerprint: fingerprint, evidenceAt: (index + 1) * 86400000 }
  ] }));
  const [summary] = aggregateGlobalHistory(rows);
  assert.equal(summary.observations, 2);
  assert.equal(summary.sampleSignals, 45);
  assert.equal(summary.lastSeenAt, 2 * 86400000);
});


test('sans fingerprint explicite, même contenu backtest répété est dédupliqué par empreinte stable', () => {
  const rows = [1, 2, 3].map(n => ({ scanId: `same-content-${n}`, completedAt: n * 1000, configurations: [
    { engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', duration: 5, durationUnit: 'm', direction: 'RISE', sampleSignals: 80, wins: 50, losses: 30, netUnits: 20 }
  ] }));
  rows.push({ ...rows[0], completedAt: 9999 });
  const [summary] = aggregateGlobalHistory(rows);
  assert.equal(summary.observations, 1);
  assert.equal(summary.scanObservations, 3);
  assert.equal(summary.sampleSignals, 80);
});


test('la lecture quantitative peut agréger toute la période sans tronquer aux snapshots affichés', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-history-all-'));
  const file = join(dir, 'global.jsonl');
  try {
    for (let n = 0; n < 520; n++) {
      const at = Date.UTC(2026, 10, 24, 12) + n;
      await appendGlobalSnapshot(file, { scanId: `long-scan-${String(n).padStart(8,'0')}`, issuedAt: at-1, completedAt: at,
        configurations: [{ engine: 'forex', symbol: 'frxEURUSD', strategyId: 's1', contractType: 'CALL', duration: 1, durationUnit: 'm', direction: 'RISE', sampleSignals: 40, wins: 24, losses: 16, netUnits: 8, evidenceFingerprint: `fp-${n}`, evidenceAt: at }] }, 'account-long');
    }
    const all = await readGlobalHistory(file, 'account-long', { period: 'daily', key: '2026-11-24', limit: Infinity });
    const visible = await readGlobalHistory(file, 'account-long', { period: 'daily', key: '2026-11-24', limit: 100 });
    assert.equal(all.length, 520); assert.equal(visible.length, 100);
    assert.equal(aggregateGlobalHistory(all)[0].observations, 520);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('empreinte de configuration stable accepte une nouvelle révision cumulative sans gonfler le nombre de preuves',()=>{
  const fingerprint='stable-config-fingerprint';
  const rows=[
    {scanId:'rev-scan-1',completedAt:1000,configurations:[{engine:'forex',symbol:'frxEURUSD',strategyId:'s1',contractType:'CALL',duration:1,durationUnit:'m',direction:'RISE',sampleSignals:40,wins:24,losses:16,netUnits:8,evidenceFingerprint:fingerprint,evidenceAt:100}]},
    {scanId:'rev-scan-2',completedAt:2000,configurations:[{engine:'forex',symbol:'frxEURUSD',strategyId:'s1',contractType:'CALL',duration:1,durationUnit:'m',direction:'RISE',sampleSignals:60,wins:39,losses:21,netUnits:18,evidenceFingerprint:fingerprint,evidenceAt:200}]},
    {scanId:'rev-scan-3',completedAt:3000,configurations:[{engine:'forex',symbol:'frxEURUSD',strategyId:'s1',contractType:'CALL',duration:1,durationUnit:'m',direction:'RISE',sampleSignals:60,wins:39,losses:21,netUnits:18,evidenceFingerprint:fingerprint,evidenceAt:200}]}
  ];
  const [summary]=aggregateGlobalHistory(rows);
  assert.equal(summary.observations,2);assert.equal(summary.evidenceFingerprints,1);assert.equal(summary.scanObservations,3);
  assert.equal(summary.sampleSignals,60);assert.equal(summary.wins,39);assert.equal(summary.netUnits,18);assert.equal(summary.lastSeenAt,200);
});
