import { mkdir, readFile, open } from 'node:fs/promises';
import { dirname } from 'node:path';

const queues = new Map();
const idsByFile = new Map();
const engines = new Set(['forex', 'synthetic']);
const safe = (value, max = 180) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\r\n]/.test(value);


async function loadIds(filePath) {
  let ids = idsByFile.get(filePath);
  if (ids) return ids;
  ids = new Set();
  let raw = '';
  try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const line of raw.split('\n')) { try { const row = JSON.parse(line); if (row.eventId) ids.add(row.eventId); } catch {} }
  idsByFile.set(filePath, ids);
  return ids;
}

export function validateResearchCacheEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { valid: false, reason: 'CACHE_ENTRY_INVALID' };
  if (!engines.has(entry.engine)) return { valid: false, reason: 'CACHE_ENGINE_INVALID' };
  if (!safe(entry.symbol, 40) || !safe(entry.configKey, 240) || !/^[a-f0-9]{64}$/.test(String(entry.fingerprint || ''))) return { valid: false, reason: 'CACHE_IDENTITY_INVALID' };
  if (!entry.result || typeof entry.result !== 'object' || Array.isArray(entry.result)) return { valid: false, reason: 'CACHE_RESULT_INVALID' };
  if (JSON.stringify(entry.result).length > 450_000) return { valid: false, reason: 'CACHE_RESULT_TOO_LARGE' };
  return { valid: true };
}

export async function appendResearchCache(filePath, entry, accountKey) {
  const checked = validateResearchCacheEntry(entry);
  if (!checked.valid) throw new Error(checked.reason);
  if (!safe(accountKey, 256)) throw new Error('ACCOUNT_KEY_INVALID');
  const identity = `${accountKey}|${entry.engine}|${entry.symbol}|${entry.configKey}|${entry.fingerprint}`;
  const eventId = Buffer.from(identity).toString('base64url');
  const previous = queues.get(filePath) || Promise.resolve();
  const task = previous.then(async () => {
    await mkdir(dirname(filePath), { recursive: true });
    const ids = await loadIds(filePath);
    if (ids.has(eventId)) return { duplicate: true, eventId };
    const row = { schemaVersion: 1, eventId, accountKey, engine: entry.engine, symbol: entry.symbol,
      configKey: entry.configKey, fingerprint: entry.fingerprint, result: entry.result, savedAt: Date.now() };
    const handle = await open(filePath, 'a', 0o600);
    try { await handle.writeFile(`${JSON.stringify(row)}\n`, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    ids.add(eventId);
    return { duplicate: false, eventId, savedAt: row.savedAt };
  });
  queues.set(filePath, task.catch(() => {}));
  return task;
}

export async function readResearchCache(filePath, accountKey, { engine, symbol, fingerprint, limit = 2000, includeResults = true } = {}) {
  if (!engines.has(engine) || !safe(symbol, 40)) throw new Error('CACHE_QUERY_INVALID');
  if (fingerprint != null && !/^[a-f0-9]{64}$/.test(String(fingerprint))) throw new Error('CACHE_FINGERPRINT_INVALID');
  let raw = '';
  try { raw = await readFile(filePath, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return { entries: [], count: 0 }; throw error; }
  const latest = new Map();
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if (row.accountKey !== accountKey || row.engine !== engine || row.symbol !== symbol || (fingerprint && row.fingerprint !== fingerprint)) continue;
      const key = `${row.configKey}|${row.fingerprint}`;
      const previous = latest.get(key);
      if (!previous || Number(row.savedAt) > Number(previous.savedAt)) latest.set(key, row);
    } catch {}
  }
  const entries = [...latest.values()].sort((a, b) => Number(a.savedAt) - Number(b.savedAt)).slice(-Math.max(1, Math.min(5000, Number(limit) || 2000)));
  return { entries: entries.map(({ configKey, fingerprint: fp, result, savedAt }) => includeResults ? ({ configKey, fingerprint: fp, result, savedAt }) : ({ configKey, fingerprint: fp, savedAt })), count: entries.length };
}
