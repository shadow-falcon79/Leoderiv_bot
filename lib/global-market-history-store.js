import { mkdir, readFile, open } from 'node:fs/promises';
import { dirname } from 'node:path';

const queues = new Map();
const idsByFile = new Map();
const MAX_BATCH = 30000;
const finite = value => Number.isFinite(Number(value));

function validateStream(symbol, granularity) {
  if (typeof symbol !== 'string' || !/^[A-Za-z0-9_]{2,40}$/.test(symbol)) throw new Error('MARKET_SYMBOL_INVALID');
  const frame = String(granularity);
  if (!(frame === 'ticks' || ['60', '300', '900'].includes(frame))) throw new Error('MARKET_GRANULARITY_INVALID');
  return frame;
}

function normalizeRows(rows, frame) {
  if (!Array.isArray(rows) || rows.length > MAX_BATCH) throw new Error('MARKET_ROWS_INVALID');
  const byEpoch = new Map();
  for (const raw of rows) {
    const epoch = Number(raw?.epoch);
    if (!Number.isSafeInteger(epoch) || epoch < 1) throw new Error('MARKET_EPOCH_INVALID');
    let row;
    if (frame === 'ticks') {
      const quote = Number(raw?.quote);
      if (!Number.isFinite(quote) || quote <= 0) throw new Error('MARKET_TICK_INVALID');
      row = { epoch, quote };
    } else {
      const open = Number(raw?.open), high = Number(raw?.high), low = Number(raw?.low), close = Number(raw?.close);
      if (![open, high, low, close].every(Number.isFinite) || high < Math.max(open, close) || low > Math.min(open, close) || low > high) throw new Error('MARKET_CANDLE_INVALID');
      row = { epoch, open, high, low, close };
    }
    byEpoch.set(epoch, row);
  }
  return [...byEpoch.values()].sort((a, b) => a.epoch - b.epoch);
}

async function loadIds(filePath) {
  let ids = idsByFile.get(filePath);
  if (ids) return ids;
  ids = new Set();
  let raw = '';
  try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const line of raw.split('\n')) {
    try { const row = JSON.parse(line); if (row.eventId) ids.add(row.eventId); } catch {}
  }
  idsByFile.set(filePath, ids);
  return ids;
}

export async function appendMarketHistory(filePath, { symbol, granularity, rows }, accountKey) {
  const frame = validateStream(symbol, granularity);
  if (typeof accountKey !== 'string' || !accountKey || accountKey.length > 256) throw new Error('ACCOUNT_KEY_INVALID');
  const normalized = normalizeRows(rows, frame);
  const previous = queues.get(filePath) || Promise.resolve();
  const task = previous.then(async () => {
    await mkdir(dirname(filePath), { recursive: true });
    const ids = await loadIds(filePath);
    const now = Date.now();
    const additions = [], addedIds = [];
    for (const point of normalized) {
      const eventId = `${accountKey}:${symbol}:${frame}:${point.epoch}`;
      if (ids.has(eventId)) continue;
      additions.push({ schemaVersion: 1, kind: 'point', eventId, accountKey, symbol, granularity: frame, ...point, storedAt: now });
      addedIds.push(eventId);
    }
    const syncId = `${accountKey}:${symbol}:${frame}:sync:${now}`;
    additions.push({ schemaVersion: 1, kind: 'sync', eventId: syncId, accountKey, symbol, granularity: frame, syncedAt: now,
      receivedRows: normalized.length, insertedRows: additions.length });
    const handle = await open(filePath, 'a', 0o600);
    try { await handle.writeFile(`${additions.map(row => JSON.stringify(row)).join('\n')}\n`, 'utf8'); await handle.sync(); }
    finally { await handle.close(); }
    for (const eventId of addedIds) ids.add(eventId);
    return { symbol, granularity: frame, receivedRows: normalized.length, insertedRows: additions.length - 1, duplicateRows: normalized.length - additions.length + 1, syncedAt: now };
  });
  queues.set(filePath, task.catch(() => {}));
  return task;
}

export async function readMarketHistory(filePath, accountKey, { symbol, granularity, limit = 20000 } = {}) {
  const frame = validateStream(symbol, granularity);
  if (typeof accountKey !== 'string' || !accountKey) throw new Error('ACCOUNT_KEY_INVALID');
  const cap = Math.max(1, Math.min(100000, Number(limit) || 20000));
  let raw = '';
  try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return { rows: [], checkpoint: null }; throw error; }
  const points = [], syncs = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if (row.accountKey !== accountKey || row.symbol !== symbol || row.granularity !== frame) continue;
      if (row.kind === 'point') points.push(row);
      else if (row.kind === 'sync') syncs.push(row);
    } catch {}
  }
  points.sort((a, b) => a.epoch - b.epoch);
  const selected = points.slice(-cap).map(row => frame === 'ticks'
    ? { epoch: row.epoch, quote: row.quote }
    : { epoch: row.epoch, open: row.open, high: row.high, low: row.low, close: row.close });
  const latest = points.at(-1), earliest = points[0], lastSync = syncs.at(-1);
  const checkpoint = latest ? {
    oldestEpoch: earliest.epoch, newestEpoch: latest.epoch, storedPoints: points.length,
    lastSyncAt: lastSync?.syncedAt || latest.storedAt || null,
    interruptionMs: lastSync?.syncedAt ? Math.max(0, Date.now() - lastSync.syncedAt) : null,
    gapSeconds: Math.max(0, Math.floor(Date.now() / 1000) - latest.epoch)
  } : null;
  return { rows: selected, checkpoint };
}
