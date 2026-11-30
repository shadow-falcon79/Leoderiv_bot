import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { appendJournalEntry, readJournalEntries, sanitizeJournalPayload, validateJournalEntry } from '../public/journal-store.js';

test('journal append-only conserve les événements et isole les comptes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-journal-'));
  try {
    const file = join(dir, 'data', 'journal.jsonl');
    await appendJournalEntry(file, { eventId:'trade.opened:12345678', type:'trade.opened', accountKey:'account-A', payload:{ contractId:'123' } });
    await appendJournalEntry(file, { eventId:'trade.closed:12345678', type:'trade.closed', accountKey:'account-A', payload:{ contractId:'123', profit:0.8 } });
    await appendJournalEntry(file, { eventId:'trade.opened:87654321', type:'trade.opened', accountKey:'account-B', payload:{ contractId:'999' } });
    const a = await readJournalEntries(file, 'account-A');
    assert.equal(a.length, 2);
    assert.deepEqual(a.map(x => x.type), ['trade.opened','trade.closed']);
    assert.equal((await readJournalEntries(file, 'account-B')).length, 1);
  } finally { await rm(dir, { recursive:true, force:true }); }
});

test('journal refuse les types, identifiants et charges invalides', () => {
  assert.equal(validateJournalEntry({ eventId:'12345678', type:'unknown', payload:{} }).valid, false);
  assert.equal(validateJournalEntry({ eventId:'bad', type:'trade.opened', payload:{} }).reason, 'EVENT_ID_INVALID');
  assert.equal(validateJournalEntry({ eventId:'valid-id-123', type:'trade.opened', payload:{ text:'x'.repeat(13000) } }).reason, 'PAYLOAD_TOO_LARGE');
});

test('journal tolère une ligne endommagée et applique la limite de lecture', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-journal-'));
  try {
    const file = join(dir, 'journal.jsonl');
    await appendJournalEntry(file, { eventId:'event-one-123', type:'trader.event', accountKey:'A', payload:{ n:1 } });
    await appendJournalEntry(file, { eventId:'event-two-123', type:'trader.event', accountKey:'A', payload:{ n:2 } });
    const { appendFile } = await import('node:fs/promises'); await appendFile(file, '{broken json\n');
    assert.equal((await readJournalEntries(file, 'A', 1)).length, 1);
  } finally { await rm(dir, { recursive:true, force:true }); }
});

test('journal retire les identifiants de compte et secrets des payloads persistés', () => {
  const clean = sanitizeJournalPayload({ accountId:'VRTC123', nested:{ loginid:'VRTC123', accessToken:'secret', symbol:'frxEURUSD' } });
  assert.deepEqual(clean, { nested:{ symbol:'frxEURUSD' } });
});

test('écritures concurrentes et répétition du même eventId restent atomiques et idempotentes', async t => {
  const {mkdtemp,readFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'leogoldx-journal-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'events.jsonl');
  const {appendJournalEntry,readJournalEntries}=await import('../public/journal-store.js');
  const rows=Array.from({length:30},(_,i)=>({eventId:`concurrent-${String(i).padStart(8,'0')}`,type:'trader.event',accountKey:'acct',payload:{event:'test',i}}));
  await Promise.all(rows.map(x=>appendJournalEntry(file,x)));await appendJournalEntry(file,rows[0]);
  const raw=await readFile(file,'utf8');assert.equal(raw.trim().split('\n').length,30);assert.equal((await readJournalEntries(file,'acct')).length,30);
});


test('lecture historique complète peut parcourir le journal append-only sans limite des 5000 événements UI', async () => {
  const { readJournalEntries } = await import('../public/journal-store.js');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'leogoldx-journal-all-'));
  const file = join(dir, 'journal.jsonl');
  try {
    await writeFile(file, Array.from({length:5100},(_,i)=>JSON.stringify({eventId:`event-${i}`,accountKey:'acct',type:'trader.event',at:i,payload:{event:i}})).join('\n')+'\n');
    assert.equal((await readJournalEntries(file,'acct',5000)).length,5000);
    assert.equal((await readJournalEntries(file,'acct',Infinity)).length,5100);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
