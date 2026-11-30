import { appendFile, mkdir, readFile, open } from 'node:fs/promises';
import { dirname } from 'node:path';

const TYPES = new Set(['trade.opened', 'trade.closed', 'scanner.completed', 'trader.event']);
const appendQueues = new Map();
const journalEventIds = new Map();
const PRIVATE_KEYS = new Set(['accountid','loginid','accesstoken','refreshtoken','authorization','password','token']);

export function sanitizeJournalPayload(value) {
  if (Array.isArray(value)) return value.map(sanitizeJournalPayload);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const [key, child] of Object.entries(value)) if (!PRIVATE_KEYS.has(key.toLowerCase())) clean[key] = sanitizeJournalPayload(child);
  return clean;
}

export function validateJournalEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { valid: false, reason: 'ENTRY_INVALID' };
  if (typeof entry.eventId !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(entry.eventId)) return { valid: false, reason: 'EVENT_ID_INVALID' };
  if (!TYPES.has(entry.type)) return { valid: false, reason: 'EVENT_TYPE_INVALID' };
  if (!entry.payload || typeof entry.payload !== 'object' || Array.isArray(entry.payload)) return { valid: false, reason: 'PAYLOAD_INVALID' };
  if (JSON.stringify(entry.payload).length > 12000) return { valid: false, reason: 'PAYLOAD_TOO_LARGE' };
  return { valid: true };
}

export async function appendJournalEntry(filePath, entry) {
  const check = validateJournalEntry(entry);
  if (!check.valid) throw new Error(check.reason);
  const previous=appendQueues.get(filePath)||Promise.resolve();
  const task=previous.then(async()=>{
    await mkdir(dirname(filePath), { recursive: true });
    const row = { eventId: entry.eventId, type: entry.type, at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : Date.now(), accountKey: String(entry.accountKey), payload: sanitizeJournalPayload(entry.payload) };
    if (!row.accountKey || row.accountKey.length > 256) throw new Error('ACCOUNT_KEY_INVALID');
    let ids=journalEventIds.get(filePath);
    if(!ids){ids=new Set();let existing='';try{existing=await readFile(filePath,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
      for(const line of existing.split('\n')){try{const old=JSON.parse(line);if(old.eventId)ids.add(old.eventId);}catch{}}journalEventIds.set(filePath,ids);}
    if(ids.has(row.eventId))return row;
    const handle=await open(filePath,'a',0o600);
    try{await handle.writeFile(JSON.stringify(row)+'\n','utf8');await handle.sync();}finally{await handle.close();}
    ids.add(row.eventId);return row;
  });
  appendQueues.set(filePath,task.catch(()=>{}));
  return task;
}

export async function readJournalEntries(filePath, accountKey, limit = 5000) {
  let raw;
  try { raw = await readFile(filePath, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const rows = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try { const row = JSON.parse(line); if (row.accountKey === String(accountKey)) rows.push(row); }
    catch { /* Une ligne tronquée n'empêche pas la lecture des événements suivants. */ }
  }
  const maxRows = limit === Infinity ? rows.length : Math.max(1, Math.min(5000, Number(limit) || 5000));
  return rows.slice(-maxRows);
}
