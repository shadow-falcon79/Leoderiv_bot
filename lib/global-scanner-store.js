import { appendFile, mkdir, readFile, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';

const queues = new Map();
const idsByFile = new Map();
const PERIODS = new Set(['daily', 'weekly', 'monthly', 'yearly']);
const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

export function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function periodKeys(timestamp = Date.now()) {
  const date = new Date(Number(timestamp));
  if (!Number.isFinite(date.getTime())) throw new Error('TIMESTAMP_INVALID');
  const year = date.getUTCFullYear();
  return {
    daily: date.toISOString().slice(0, 10),
    weekly: isoWeekKey(date),
    monthly: `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
    yearly: String(year)
  };
}

export function validateGlobalSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return { valid: false, reason: 'SNAPSHOT_INVALID' };
  if (typeof snapshot.scanId !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(snapshot.scanId)) return { valid: false, reason: 'SCAN_ID_INVALID' };
  if (!finite(snapshot.issuedAt) || !finite(snapshot.completedAt) || Number(snapshot.completedAt) < Number(snapshot.issuedAt)) return { valid: false, reason: 'SCAN_TIME_INVALID' };
  if (!Array.isArray(snapshot.configurations) || snapshot.configurations.length > 5000) return { valid: false, reason: 'CONFIGURATIONS_INVALID' };
  if (JSON.stringify(snapshot).length > 1_000_000) return { valid: false, reason: 'SNAPSHOT_TOO_LARGE' };
  for (const row of snapshot.configurations) {
    if (!row || typeof row !== 'object' || typeof row.symbol !== 'string' || typeof row.engine !== 'string') return { valid: false, reason: 'CONFIGURATION_INVALID' };
  }
  return { valid: true };
}

export async function appendGlobalSnapshot(filePath, snapshot, accountKey) {
  const checked = validateGlobalSnapshot(snapshot);
  if (!checked.valid) throw new Error(checked.reason);
  if (typeof accountKey !== 'string' || !accountKey || accountKey.length > 256) throw new Error('ACCOUNT_KEY_INVALID');
  const previous = queues.get(filePath) || Promise.resolve();
  const task = previous.then(async () => {
    await mkdir(dirname(filePath), { recursive: true });
    let ids = idsByFile.get(filePath);
    if (!ids) {
      ids = new Set();
      let raw = '';
      try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      for (const line of raw.split('\n')) { try { const row = JSON.parse(line); if (row.eventId) ids.add(row.eventId); } catch {} }
      idsByFile.set(filePath, ids);
    }
    const eventId = `${accountKey}:${snapshot.scanId}`;
    if (ids.has(eventId)) return { eventId, duplicate: true };
    const at = Number(snapshot.completedAt);
    const row = { schemaVersion: 1, eventId, accountKey, scanId: snapshot.scanId, issuedAt: Number(snapshot.issuedAt), completedAt: at,
      durationMs: at - Number(snapshot.issuedAt), periods: periodKeys(at), status: snapshot.status || 'COMPLETED',
      configurations: snapshot.configurations, rejected: Array.isArray(snapshot.rejected) ? snapshot.rejected.slice(0, 100) : [] };
    const handle = await open(filePath, 'a', 0o600);
    try { await handle.writeFile(`${JSON.stringify(row)}\n`, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    ids.add(eventId);
    return { eventId, duplicate: false, periods: row.periods };
  });
  queues.set(filePath, task.catch(() => {}));
  return task;
}

export async function readGlobalHistory(filePath, accountKey, { period = 'daily', key, limit = 100 } = {}) {
  if (!PERIODS.has(period)) throw new Error('PERIOD_INVALID');
  if (typeof key !== 'string' || !/^\d{4}(?:-\d{2}(?:-\d{2})?|-W\d{2})?$/.test(key)) throw new Error('PERIOD_KEY_INVALID');
  let raw = '';
  try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const rows = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if (row.accountKey === accountKey && row.periods?.[period] === key) rows.push(row);
    } catch {}
  }
  if (limit === Infinity) return rows;
  return rows.slice(-Math.max(1, Math.min(5000, Number(limit) || 100)));
}

function stableEvidenceFingerprint(item, configurationKey) {
  if (typeof item.evidenceFingerprint === 'string' && item.evidenceFingerprint.trim()) return item.evidenceFingerprint.trim();
  const payload = {
    configurationKey,
    evidenceType: item.evidenceType || 'HISTORICAL_BACKTEST',
    sampleSignals: finite(item.sampleSignals) ? Number(item.sampleSignals) : null,
    wins: finite(item.wins) ? Number(item.wins) : null,
    losses: finite(item.losses) ? Number(item.losses) : null,
    netUnits: finite(item.netUnits) ? Number(item.netUnits) : null,
    evidenceStartEpoch: finite(item.evidenceStartEpoch) ? Number(item.evidenceStartEpoch) : null,
    evidenceEndEpoch: finite(item.evidenceEndEpoch) ? Number(item.evidenceEndEpoch) : null
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * Historical backtest snapshots are overlapping evidence, not independent trades.
 * Count distinct evidence fingerprints, and expose the newest cumulative result;
 * never sum the sample/win/loss totals from repeated full-history scans.
 */
export function aggregateGlobalHistory(rows = []) {
  const configs = new Map();
  const uniqueScans = new Map();
  for (const scan of rows) {
    const scanId = String(scan?.scanId || scan?.eventId || '');
    if (!scanId) continue;
    const previous = uniqueScans.get(scanId);
    if (!previous || Number(scan.completedAt || 0) > Number(previous.completedAt || 0)) uniqueScans.set(scanId, scan);
  }
  const orderedScans = [...uniqueScans.values()].sort((a,b) => Number(a.completedAt || 0) - Number(b.completedAt || 0));
  for (const scan of orderedScans) for (const item of scan.configurations || []) {
    const key = [item.engine, item.symbol, item.strategyId, item.contractType, item.duration, item.durationUnit, item.direction, item.barrierMultiple ?? ''].join('|');
    const row = configs.get(key) || { key, engine: item.engine, symbol: item.symbol, strategyId: item.strategyId || null,
      contractType: item.contractType || null, duration: item.duration ?? null, durationUnit: item.durationUnit || null,
      direction: item.direction || null, barrierMultiple: item.barrierMultiple ?? null, barrier: item.barrier ?? null,
      observations: 0, evidenceIds: new Set(), evidenceRevisionAt: new Map(), revisionIds: new Set(), scanIds: new Set(), sampleSignals: 0, wins: 0, losses: 0, netUnits: 0,
      lastSeenAt: 0, evidenceType: item.evidenceType || 'HISTORICAL_BACKTEST' };
    row.scanIds.add(String(scan.scanId));
    const evidenceId = stableEvidenceFingerprint(item, key);
    const isNewEvidence = !row.evidenceIds.has(evidenceId);
    const priorRevisionAt = Number(row.evidenceRevisionAt.get(evidenceId) || 0);
    const explicitEvidenceAt = Number(item.evidenceAt);
    const hasExplicitRevision = Number.isFinite(explicitEvidenceAt) && explicitEvidenceAt > 0;
    const evidenceAt = hasExplicitRevision ? explicitEvidenceAt : (priorRevisionAt || Number(scan.completedAt || 0));
    const isNewRevision = isNewEvidence || (hasExplicitRevision && explicitEvidenceAt > priorRevisionAt);
    if (isNewEvidence) row.evidenceIds.add(evidenceId);
    if (isNewRevision) {
      row.evidenceRevisionAt.set(evidenceId, evidenceAt);
      row.revisionIds.add(`${evidenceId}|${evidenceAt}`);
      if (evidenceAt >= row.lastSeenAt) {
        row.sampleSignals = finite(item.sampleSignals) ? Number(item.sampleSignals) : 0;
        row.wins = finite(item.wins) ? Number(item.wins) : 0;
        row.losses = finite(item.losses) ? Number(item.losses) : 0;
        row.netUnits = finite(item.netUnits) ? Number(item.netUnits) : 0;
        row.lastSeenAt = evidenceAt;
        row.evidenceType = item.evidenceType || 'HISTORICAL_BACKTEST';
      }
    }
    configs.set(key, row);
  }
  return [...configs.values()].map(row => {
    const { scanIds, evidenceIds, evidenceRevisionAt, revisionIds, ...rest } = row;
    return { ...rest, observations: revisionIds.size, evidenceFingerprints: evidenceIds.size, scanObservations: scanIds.size,
      winRate: row.wins + row.losses ? row.wins / (row.wins + row.losses) : null };
  });
}

/**
 * Prospective Demo ledger: only certain terminal `contract.settled` events count.
 * `trade.closed` is a lifecycle/UI event and is deliberately not financial proof.
 * Contract IDs are unique; duplicate settlement notifications update one record.
 */
export function aggregateSettledDemoTrades(journalRows = [], { period, key } = {}) {
  if (period && !PERIODS.has(period)) throw new Error('PERIOD_INVALID');
  if (period && (typeof key !== 'string' || !/^\d{4}(?:-\d{2}(?:-\d{2})?|-W\d{2})?$/.test(key))) throw new Error('PERIOD_KEY_INVALID');
  const opened = new Map(), settlements = new Map(), seenEvents = new Set();
  for (const event of journalRows) {
    const payload = event?.payload || {};
    const id = String(payload.contractId || '');
    if (!id) continue;
    if (event.eventId && seenEvents.has(String(event.eventId))) continue;
    if (event.eventId) seenEvents.add(String(event.eventId));
    if (event.type === 'trade.opened' && payload.accountType === 'DÉMO' && payload.demoOnly === true) {
      const previous = opened.get(id);
      if (!previous || Number(event.at || 0) >= Number(previous.eventAt || 0)) opened.set(id, { ...payload, eventAt: Number(event.at || 0) });
    }
    if (event.type === 'trader.event' && payload.event === 'contract.settled' && payload.accountingCertain === true
      && payload.profit != null && Number.isFinite(Number(payload.profit))) {
      const settledAt = Number(payload.settledAt ?? payload.closedAt ?? event.at);
      if (!Number.isFinite(settledAt) || settledAt <= 0) continue;
      const previous = settlements.get(id);
      const eventId = String(event.eventId || `${id}:${settledAt}`);
      if (!previous || settledAt > previous.settledAt || (settledAt === previous.settledAt && eventId > previous.eventId)) {
        settlements.set(id, { contractId: id, settledAt, profit: Number(payload.profit), status: String(payload.status || 'SETTLED'),
          currency: payload.currency || null, eventId });
      }
    }
  }
  const groups = new Map();
  for (const [contractId, result] of settlements) {
    const entry = opened.get(contractId);
    if (!entry) continue;
    const settledAt = result.settledAt;
    if (period && periodKeys(settledAt)[period] !== key) continue;
    const stake = Number(entry.stake);
    if (!Number.isFinite(stake) || stake <= 0) continue;
    const identity = { engine: entry.engine, symbol: entry.symbol, strategyId: entry.strategyId, contractType: entry.contractType,
      duration: entry.duration ?? entry.durationMinutes, durationUnit: entry.durationUnit || 'm', direction: entry.direction,
      barrierMultiple: entry.barrierMultiple ?? null, barrier: entry.barrier ?? null };
    if (!identity.engine || !identity.symbol || !identity.strategyId || !identity.contractType || !identity.direction) continue;
    const configKey = [identity.engine, identity.symbol, identity.strategyId, identity.contractType, identity.duration,
      identity.durationUnit, identity.direction, identity.barrierMultiple ?? ''].join('|');
    const group = groups.get(configKey) || { key: configKey, ...identity, trades: [] };
    group.trades.push({ contractId, closedAt: settledAt, profit: result.profit, stake, units: result.profit / stake,
      status: result.status, currency: result.currency || entry.currency || null, payout: finite(entry.payout) ? Number(entry.payout) : null });
    groups.set(configKey, group);
  }
  return [...groups.values()].map(group => {
    group.trades.sort((a,b) => a.closedAt - b.closedAt || a.contractId.localeCompare(b.contractId));
    const wins = group.trades.filter(row => row.profit > 0).length;
    const losses = group.trades.filter(row => row.profit < 0).length;
    const flats = group.trades.length - wins - losses;
    const netProfit = group.trades.reduce((sum,row) => sum + row.profit, 0);
    const netUnits = group.trades.reduce((sum,row) => sum + row.units, 0);
    let equity = 0, peak = 0, maxDrawdown = 0;
    for (const trade of group.trades) { equity += trade.profit; peak = Math.max(peak, equity); maxDrawdown = Math.max(maxDrawdown, peak - equity); }
    const payouts = group.trades.map(row => row.payout).filter(Number.isFinite);
    return { ...group, tradeCount: group.trades.length, settledTrades: group.trades.length, wins, losses, flats,
      netProfit, netUnits, maxDrawdown, averagePayout: payouts.length ? payouts.reduce((sum,value)=>sum+value,0)/payouts.length : null,
      resolvedTrades: wins + losses, winRate: wins + losses ? wins / (wins + losses) : null };
  });
}
